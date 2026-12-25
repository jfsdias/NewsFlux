from __future__ import annotations

import asyncio
import json
import logging
import re
import time
from contextlib import asynccontextmanager
from collections.abc import Iterable
from typing import Any

from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse
from jsonschema.exceptions import ValidationError

from services.article_intel_auth.auth import AuthError, AuthSettings, MinifluxAuthService
from services.article_intel_auth.config import AuthConfigurationError, canonicalize_web_origin
from services.article_intel_summary.contracts import validate_error, validate_request
from services.article_intel_summary.litellm_adapter import (
    LiteLLMInferenceAdapter,
    S5MistralFallbackAdapter,
    TransientLiteLLMFailure,
    configured_timeout_seconds,
    create_configured_inference_adapter,
)
from services.article_intel_summary.catalog import ModelNotAvailable, create_model_router
from services.article_intel_summary.profiles import ProfileInvalid, parse_profile
from services.article_intel_summary.service import ModelOutputInvalid, SummaryService
from services.article_intel_summary.supervision import OperationBusy, OperationDeadline, Supervisor
from services.article_intel_summary.tasks import (
    TASK_BRIEFING,
    AiTaskService,
    TaskBackup,
    TaskRequestInvalid,
    briefing_fingerprint,
    resolve_translation_snapshot,
)
from services.article_intel_summary.admin_api import create_admin_router
from services.article_intel_summary.admin_settings import ManagedSettingsStore, ManagedSettingsError

MAX_REQUEST_BODY_BYTES = 8 * 1024
MAX_IN_FLIGHT_SUMMARIES = 2
ACCOUNT_FAILURE_HEADER = "X-NewsFlux-Account-Failure"
_LOG = logging.getLogger(__name__)
_ENTRY_ID_RE = re.compile(r"^[1-9][0-9]{0,18}$")
_REQUEST_ID_RE = re.compile(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89aAbB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$")


class _ClientClosed(Exception):
    """The browser went away (navigation, a newer request): nobody reads the response."""


class _ApiError(Exception):
    def __init__(self, code: str, status_code: int, request_id: str | None = None, retryable: bool = False) -> None:
        self.code = code
        self.status_code = status_code
        self.request_id = request_id
        self.retryable = retryable
        super().__init__(code)


def create_app(
    *,
    auth_service: MinifluxAuthService | None = None,
    summary_service: SummaryService | None = None,
    settings: AuthSettings | None = None,
    # Below the 60 s a reverse proxy usually waits: the reader gets this service's answer, not the proxy's.
    request_timeout_seconds: float = 55.0,
    max_in_flight: int = MAX_IN_FLIGHT_SUMMARIES,
    revalidation_reserve_seconds: float = 10.0,
    admin_store: ManagedSettingsStore | None = None,
) -> FastAPI:
    if admin_store is None:
        admin_store = ManagedSettingsStore()
    if auth_service is None:
        trusted_settings = settings or AuthSettings.from_env()
        auth_service = MinifluxAuthService(trusted_settings)
    elif settings is not None and settings != auth_service.settings:
        raise AuthConfigurationError("Provided app settings differ from the authentication service settings")
    if summary_service is None:
        adapter = create_configured_inference_adapter()
        router, adapter = create_model_router(
            default_adapter=adapter,
            config_values_provider=admin_store.effective_values,
        )
        primary = adapter.primary if isinstance(adapter, S5MistralFallbackAdapter) else adapter
        if isinstance(primary, LiteLLMInferenceAdapter):
            summary_service = SummaryService(adapter, timeout_seconds=primary.settings.timeout_seconds, router=router)
        else:
            summary_service = SummaryService(adapter, timeout_seconds=configured_timeout_seconds(), router=router)
    origins = frozenset(auth_service.settings.allowed_web_origins)
    supervisor = Supervisor(limit=max_in_flight)
    task_service = AiTaskService(summary_service)

    @asynccontextmanager
    async def lifespan(_app):
        yield
        await supervisor.shutdown()
        adapter = summary_service.adapter
        primary = adapter.primary if isinstance(adapter, S5MistralFallbackAdapter) else adapter
        owner = getattr(primary, "_owner", None)
        if owner is not None:
            owner.__exit__()
        router_owner = getattr(summary_service.router, "ledger_owner", None)
        if router_owner is not None and router_owner is not owner:
            router_owner.__exit__()

    app = FastAPI(title="NewsFlux Article Intelligence API", version="1", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
    app.state.auth_service = auth_service
    app.state.summary_service = summary_service
    app.state.supervisor = supervisor
    app.state.admin_store = admin_store
    app.include_router(create_admin_router(auth_service, admin_store))

    @app.get("/healthz", include_in_schema=False)
    async def healthz() -> Response:
        return JSONResponse({"status": "ok"}, headers={"Cache-Control": "no-store"})

    @app.get("/api/ai/v1/models")
    async def model_catalog(request: Request) -> Response:
        origin = request.headers.get("origin")
        allowed_origin = origin if _is_allowed_origin(auth_service, origin) else None
        try:
            if request.url.query:
                raise _ApiError("INVALID_REQUEST", 400)
            if request.url.scheme.casefold() != "https":
                raise _ApiError("HTTPS_REQUIRED", 400)
            _validate_host(request, origins)
            auth_service.origin_policy.validate_origin(origin)

            def authenticate(deadline):
                return auth_service.authenticate(
                    api_key=request.headers.get("x-miniflux-api-key"),
                    claimed_miniflux_base_url=request.headers.get("x-newsflux-miniflux-server"),
                    request_origin=origin,
                    request_is_secure=True,
                    deadline=deadline,
                )

            try:
                await _supervised_request(request, supervisor, authenticate, request_timeout_seconds)
            except OperationBusy:
                raise _ApiError("SUMMARY_BUSY", 429, retryable=True) from None
            except OperationDeadline:
                raise _ApiError("SUMMARY_BUSY", 504) from None
            router = summary_service.router
            if router is None:
                raise _ApiError("MODEL_NOT_AVAILABLE", 503)
            response = JSONResponse(router.catalog_document(), status_code=200)
            return _add_security_headers(response, auth_service, allowed_origin)
        except _ApiError as exc:
            return _error_response(exc, auth_service, canonical_origin=allowed_origin)
        except AuthError as exc:
            return _error_response(_auth_api_error(exc, None), auth_service, canonical_origin=allowed_origin)

    @app.api_route("/api/ai/v1/entries/{entry_id}/summary", methods=["POST", "OPTIONS"])
    async def summarize_entry(entry_id: str, request: Request) -> Response:
        request_id: str | None = None
        origin = request.headers.get("origin")
        started = time.monotonic()
        try:
            if request.url.query:
                raise _ApiError("INVALID_REQUEST", 400)
            if request.url.scheme.casefold() != "https":
                raise _ApiError("HTTPS_REQUIRED", 400)
            _validate_host(request, origins)
            canonical_origin = auth_service.origin_policy.validate_origin(origin)

            if request.method == "OPTIONS":
                requested_method = request.headers.get("access-control-request-method", "").strip().upper()
                if requested_method != "POST":
                    raise _ApiError("NOT_AUTHORIZED", 403)
                headers = auth_service.origin_policy.preflight_headers(
                    origin,
                    requested_method,
                    request.headers.get("access-control-request-headers", ""),
                )
                headers["Access-Control-Allow-Methods"] = "POST, OPTIONS"
                return Response(status_code=204, headers=_security_headers(headers))

            if not _ENTRY_ID_RE.fullmatch(entry_id):
                raise _ApiError("INVALID_REQUEST", 400)
            parsed_entry_id = int(entry_id)
            if parsed_entry_id > 9_223_372_036_854_775_807:
                raise _ApiError("INVALID_REQUEST", 400)
            if request.headers.get("content-type", "").split(";", 1)[0].strip().casefold() != "application/json":
                raise _ApiError("INVALID_REQUEST", 415)
            try:
                document = await asyncio.wait_for(_read_request_json(request), timeout=max(0.001, request_timeout_seconds - (time.monotonic() - started)))
            except asyncio.TimeoutError:
                raise _ApiError("SUMMARY_BUSY", 504) from None
            request_id = document["request_id"]
            is_v2 = document["schema_version"] == "2"
            is_v3 = document["schema_version"] == "3"
            # v4: an on-tap task (Essentials briefing or translation) with one selected catalog model and,
            # when the request names one, its backup.
            is_v4 = document["schema_version"] == "4"
            # V1's startup-configured adapter cannot see a managed key change.
            # Fail closed instead of continuing to dispatch using the retired key.
            if not is_v2 and not is_v3 and not is_v4:
                try:
                    if admin_store.status()["managed"]:
                        raise _ApiError("MODEL_NOT_AUTHORIZED", 403, request_id)
                except ManagedSettingsError:
                    raise _ApiError("MODEL_NOT_AVAILABLE", 503, request_id) from None
            profile = parse_profile(document["profile"]) if (is_v2 or is_v3) else None
            if (is_v3 and document["fallback_model_id"] == document["primary_model_id"]) or (
                is_v4 and document.get("fallback_model_id") == document["model_id"]
            ):
                raise _ApiError("INVALID_REQUEST", 422, request_id)
            if is_v4 and document["task"] == TASK_BRIEFING and document["entry_ids"][0] != parsed_entry_id:
                # The route entry leads the briefing, so the existing route authorization covers it.
                raise _ApiError("INVALID_REQUEST", 422, request_id)
            if is_v2 or is_v3 or is_v4:
                # Refuse unauthorized or unavailable models before any Miniflux or model access.
                # (Only the primary is required here; a v3 or v4 fallback is revalidated at its attempt.)
                try:
                    if summary_service.router is None:
                        raise ModelNotAvailable("MODEL_NOT_AVAILABLE")
                    summary_service.router.adapter_for(document["primary_model_id"] if is_v3 else document["model_id"])
                except ModelNotAvailable as exc:
                    raise _ApiError(exc.code, 403 if exc.code == "MODEL_NOT_AUTHORIZED" else 409, request_id) from None

            def work(deadline):
                deadline.remaining()
                authorized_entry = auth_service.authorize_entry(
                    api_key=request.headers.get("x-miniflux-api-key"),
                    claimed_miniflux_base_url=request.headers.get("x-newsflux-miniflux-server"),
                    request_origin=origin,
                    entry_id=parsed_entry_id,
                    request_is_secure=True,
                    deadline=deadline,
                )
                deadline.remaining()

                if is_v4:
                    return run_task(authorized_entry, deadline)

                def revalidate(expected_fingerprint):
                    # Before a fallback attempt: same user, same entry, same content, still authorized.
                    deadline.remaining()
                    current = auth_service.authorize_entry(
                        api_key=request.headers.get("x-miniflux-api-key"),
                        claimed_miniflux_base_url=request.headers.get("x-newsflux-miniflux-server"),
                        request_origin=origin,
                        entry_id=parsed_entry_id,
                        request_is_secure=True,
                        deadline=deadline,
                    )
                    snapshot = summary_service.resolver.resolve(current)
                    if current.user_id != authorized_entry.user_id or snapshot.content_fingerprint != expected_fingerprint:
                        raise _ApiError("STALE_SNAPSHOT", 409, request_id)

                if is_v3:
                    outcome = summary_service.summarize_v3(
                        authorized_entry,
                        request_id=request_id,
                        primary_model_id=document["primary_model_id"],
                        fallback_model_id=document["fallback_model_id"],
                        consent_paid=document["fallback_consent"]["paid"],
                        consent_cross_provider=document["fallback_consent"]["cross_provider"],
                        profile=profile,
                        deadline=deadline,
                        revalidation_reserve_seconds=revalidation_reserve_seconds,
                        revalidate=revalidate,
                    )
                elif is_v2:
                    outcome = summary_service.summarize_v2(
                        authorized_entry,
                        request_id=request_id,
                        model_id=document["model_id"],
                        profile=profile,
                        deadline=deadline,
                        revalidation_reserve_seconds=revalidation_reserve_seconds,
                    )
                else:
                    outcome = summary_service.summarize(
                        authorized_entry,
                        request_id=request_id,
                        deadline=deadline,
                        revalidation_reserve_seconds=revalidation_reserve_seconds,
                    )
                if outcome.http_status == 200:
                    deadline.remaining()
                    current_entry = auth_service.authorize_entry(
                        api_key=request.headers.get("x-miniflux-api-key"),
                        claimed_miniflux_base_url=request.headers.get("x-newsflux-miniflux-server"),
                        request_origin=origin,
                        entry_id=parsed_entry_id,
                        request_is_secure=True,
                        deadline=deadline,
                    )
                    deadline.remaining()
                    current_snapshot = summary_service.resolver.resolve(current_entry)
                    if (
                        current_entry.user_id != authorized_entry.user_id
                        or current_snapshot.content_fingerprint
                        != outcome.payload["provenance"]["content_fingerprint"]
                    ):
                        raise _ApiError("STALE_SNAPSHOT", 409, request_id)
                deadline.remaining()
                return outcome

            def run_task(authorized_entry, deadline):
                def authorize(entry_id):
                    deadline.remaining()
                    return auth_service.authorize_entry(
                        api_key=request.headers.get("x-miniflux-api-key"),
                        claimed_miniflux_base_url=request.headers.get("x-newsflux-miniflux-server"),
                        request_origin=origin,
                        entry_id=entry_id,
                        request_is_secure=True,
                        deadline=deadline,
                    )

                backup = None
                if "fallback_model_id" in document:
                    consent = document["fallback_consent"]
                    backup = TaskBackup(document["fallback_model_id"], consent["paid"], consent["cross_provider"])

                # Before a backup attempt and after an answer: same user, same stories, same content.
                if document["task"] == TASK_BRIEFING:

                    def revalidate(expected_fingerprint):
                        current = [authorize(entry_id) for entry_id in document["entry_ids"]]
                        fingerprint = briefing_fingerprint([summary_service.resolver.resolve(entry) for entry in current])
                        if any(entry.user_id != authorized_entry.user_id for entry in current) or fingerprint != expected_fingerprint:
                            raise _ApiError("STALE_SNAPSHOT", 409, request_id)

                    # Every cited entry is authorized for this user with the request's own key.
                    entries = [authorized_entry, *(authorize(entry_id) for entry_id in document["entry_ids"][1:])]
                    outcome = task_service.briefing(
                        entries,
                        request_id=request_id,
                        model_id=document["model_id"],
                        language=document["language"],
                        deadline=deadline,
                        reserve_seconds=revalidation_reserve_seconds,
                        backup=backup,
                        revalidate=revalidate,
                    )
                else:

                    def revalidate(expected_fingerprint):
                        current = authorize(parsed_entry_id)
                        if (
                            current.user_id != authorized_entry.user_id
                            or resolve_translation_snapshot(current).content_fingerprint != expected_fingerprint
                        ):
                            raise _ApiError("STALE_SNAPSHOT", 409, request_id)

                    outcome = task_service.translate(
                        authorized_entry,
                        request_id=request_id,
                        model_id=document["model_id"],
                        target_language=document["target_language"],
                        chunk_index=document["chunk_index"],
                        deadline=deadline,
                        reserve_seconds=revalidation_reserve_seconds,
                        backup=backup,
                        revalidate=revalidate,
                    )
                if outcome.http_status == 200:
                    revalidate(outcome.payload["provenance"]["content_fingerprint"])
                deadline.remaining()
                return outcome

            remaining = request_timeout_seconds - (time.monotonic() - started)
            if remaining <= 0:
                raise _ApiError("SUMMARY_BUSY", 504, request_id)
            try:
                outcome = await _supervised_request(request, supervisor, work, remaining)
            except _ClientClosed:
                # Expected when the reader moves on; not an application error (no traceback).
                _LOG.info("summary api client closed the request")
                return Response(status_code=499)
            except OperationBusy:
                raise _ApiError("SUMMARY_BUSY", 429, request_id, retryable=True) from None
            except OperationDeadline:
                raise _ApiError("SUMMARY_BUSY", 504, request_id) from None
            except TransientLiteLLMFailure as failure:
                # v2 only: its model was too slow (504) or its provider is refusing for now (429).
                slow = failure.kind == "TIMEOUT"
                raise _ApiError("SUMMARY_BUSY", 504 if slow else 429, request_id, retryable=not slow) from None

            response = JSONResponse(outcome.payload, status_code=outcome.http_status)
            if outcome.account_failure is not None:
                response.headers[ACCOUNT_FAILURE_HEADER] = outcome.account_failure
            return _add_security_headers(response, auth_service, canonical_origin)
        except _ApiError as exc:
            return _error_response(exc, auth_service, canonical_origin=origin if _is_allowed_origin(auth_service, origin) else None)
        except AuthError as exc:
            return _error_response(_auth_api_error(exc, request_id), auth_service, canonical_origin=origin if _is_allowed_origin(auth_service, origin) else None)
        except (ValidationError, ProfileInvalid, TaskRequestInvalid):
            return _error_response(_ApiError("INVALID_REQUEST", 422, request_id), auth_service, canonical_origin=origin if _is_allowed_origin(auth_service, origin) else None)
        except ModelNotAvailable as exc:
            return _error_response(_ApiError(exc.code, 403 if exc.code == "MODEL_NOT_AUTHORIZED" else 409, request_id), auth_service, canonical_origin=origin if _is_allowed_origin(auth_service, origin) else None)
        except ModelOutputInvalid:
            return _error_response(_ApiError("MODEL_OUTPUT_INVALID", 502, request_id), auth_service, canonical_origin=origin if _is_allowed_origin(auth_service, origin) else None)

    return app


async def _supervised_request(request: Request, supervisor: Supervisor, work, timeout: float):
    operation = asyncio.create_task(supervisor.run(work, timeout=timeout))

    async def disconnected():
        while True:
            if await request.is_disconnected():
                return
            await asyncio.sleep(0.1)

    watcher = asyncio.create_task(disconnected())
    try:
        done, _ = await asyncio.wait({operation, watcher}, return_when=asyncio.FIRST_COMPLETED)
        if watcher in done and operation not in done:
            operation.cancel()
            await asyncio.gather(operation, return_exceptions=True)
            raise _ClientClosed()
        return await operation
    finally:
        watcher.cancel()
        if not operation.done():
            operation.cancel()
        await asyncio.gather(watcher, operation, return_exceptions=True)


async def _read_request_json(request: Request) -> dict[str, Any]:
    raw_length = request.headers.get("content-length")
    if raw_length is not None:
        if not raw_length.isascii() or not raw_length.isdecimal():
            raise _ApiError("INVALID_REQUEST", 400)
        if int(raw_length) > MAX_REQUEST_BODY_BYTES:
            raise _ApiError("REQUEST_TOO_LARGE", 413)

    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > MAX_REQUEST_BODY_BYTES:
            raise _ApiError("REQUEST_TOO_LARGE", 413)
        body.extend(chunk)
    try:
        document = json.loads(
            body.decode("utf-8", errors="strict"),
            object_pairs_hook=_reject_duplicate_keys,
            parse_constant=_reject_nonfinite_number,
        )
    except (UnicodeDecodeError, json.JSONDecodeError, ValueError):
        raise _ApiError("INVALID_JSON", 400) from None
    try:
        return validate_request(document)
    except ValidationError:
        raise _ApiError("INVALID_REQUEST", 422) from None


def _reject_duplicate_keys(pairs: Iterable[tuple[str, object]]) -> dict[str, object]:
    result: dict[str, object] = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate JSON key")
        result[key] = value
    return result


def _reject_nonfinite_number(value: str) -> None:
    raise ValueError(f"non-finite JSON number {value}")


def _validate_host(request: Request, allowed_origins: frozenset[str]) -> None:
    host = request.headers.get("host", "")
    try:
        request_origin = canonicalize_web_origin(f"{request.url.scheme}://{host}")
    except AuthConfigurationError:
        raise _ApiError("HOST_NOT_AUTHORIZED", 400) from None
    if request_origin not in allowed_origins:
        raise _ApiError("HOST_NOT_AUTHORIZED", 400)


def _auth_api_error(error: AuthError, request_id: str | None) -> _ApiError:
    mapping = {
        "unauthenticated": ("UNAUTHENTICATED", 401),
        "request_origin_not_allowed": ("NOT_AUTHORIZED", 403),
        "miniflux_origin_not_authorized": ("NOT_AUTHORIZED", 403),
        "entry_not_accessible": ("ENTRY_NOT_ACCESSIBLE", 404),
        "stale_snapshot": ("STALE_SNAPSHOT", 409),
        "invalid_request": ("INVALID_REQUEST", 400),
        "https_required": ("HTTPS_REQUIRED", 400),
        "miniflux_unavailable": ("MINIFLUX_UNAVAILABLE", 502),
        "invalid_miniflux_response": ("MINIFLUX_UNAVAILABLE", 502),
    }
    code, status = mapping.get(error.code, ("NOT_AUTHORIZED", error.status_code))
    return _ApiError(code, status, request_id, retryable=status >= 500)


def _error_response(
    error: _ApiError,
    auth_service: MinifluxAuthService,
    *,
    canonical_origin: str | None,
) -> JSONResponse:
    # Code and status only: never headers, keys, origins or article content.
    _LOG.warning("summary api refused: code=%s status=%s", error.code, error.status_code)
    payload = {
        "schema_version": "1",
        "request_id": error.request_id if isinstance(error.request_id, str) and _REQUEST_ID_RE.fullmatch(error.request_id) else None,
        "error": {"code": error.code, "retryable": error.retryable},
    }
    validate_error(payload)
    response = JSONResponse(payload, status_code=error.status_code)
    return _add_security_headers(response, auth_service, canonical_origin)


def _add_security_headers(
    response: Response,
    auth_service: MinifluxAuthService,
    origin: str | None,
) -> Response:
    if origin is not None:
        response.headers.update(auth_service.origin_policy.cors_headers(origin))
        response.headers["Access-Control-Allow-Methods"] = "POST, OPTIONS"
    response.headers.update(_security_headers({}))
    return response


def _security_headers(headers: dict[str, str]) -> dict[str, str]:
    return {
        **headers,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "Vary": "Origin",
    }


def _is_allowed_origin(auth_service: MinifluxAuthService, origin: str | None) -> bool:
    try:
        return auth_service.origin_policy.validate_origin(origin) is not None
    except AuthError:
        return False
