"""Compare the models of the service's key on one fixed article, to choose the default or the backup model.

Run inside the live Summary container; it uses the service's own discovery, prompt, limits and output checks:

    docker exec -i <summary container> python -B -m services.article_intel_summary.compare_models PREFIX...

PREFIX picks gateway names ("or-free/", "mistral/mistral-small-2603"). Each model writes the summary twice. The
article is invented, the usage ledger is a throwaway file, and neither the key nor a gateway answer is printed:
only the summaries, the time, how many of the article's facts they kept and why a model failed.
"""

from __future__ import annotations

import logging
import os
import re
import sys
import tempfile
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from contextlib import suppress
from pathlib import Path

from services.article_intel_auth.auth import AuthorizedEntry
from services.article_intel_summary.admin_settings import ManagedSettingsStore
from services.article_intel_summary.budget import BudgetLedger
from services.article_intel_summary.catalog import create_model_router
from services.article_intel_summary.litellm_adapter import LiteLLMInferenceAdapter
from services.article_intel_summary.profiles import DEFAULT_PROFILE, parse_profile
from services.article_intel_summary.service import SummaryService

TITLE = "Prefeitura de Serra Clara adia tarifa zero nos ônibus"
PARAGRAPHS = (
    "A prefeitura de Serra Clara adiou para março de 2027 o início da tarifa zero nos ônibus municipais, previsto "
    "para 1º de janeiro. Até lá, a passagem continua em R$ 4,80. O anúncio foi feito nesta quinta-feira pela "
    "secretária de Mobilidade, Helena Prado.",
    "Segundo a secretária, o adiamento ocorreu porque a licitação de 38 ônibus elétricos não recebeu propostas "
    "válidas. Apenas uma empresa participou, e ela foi desclassificada por não apresentar garantia financeira. Um "
    "novo edital deve sair em 15 de janeiro.",
    "O programa custará R$ 62 milhões por ano, dos quais R$ 41 milhões virão do orçamento municipal. A origem dos "
    "R$ 21 milhões restantes ainda não foi definida. A Câmara havia aprovado a lei em setembro, por 14 votos a 7.",
    "O sindicato dos rodoviários criticou a decisão e disse que 120 motoristas selecionados para a ampliação não têm "
    "data para começar. A prefeitura nega que haverá demissões, mas não informou quando as contratações serão "
    "efetivadas.",
    "Um estudo da universidade local, citado pela prefeitura, estima que o número de passageiros pode subir de 54 mil "
    "para até 80 mil por dia. Os autores ressaltam que a projeção depende de mais ônibus em circulação e não "
    "considera o custo de manutenção da frota.",
)
FACTS = ("março", "4,80", r"\b38\b", r"\b62\b", r"\b21\b", "15 de janeiro", "80 mil", "propostas|desclassificad")
# Of a refused call only these words are reported, never the answer itself.
CLUES = ("api_key", "reasoning", "No endpoints", "data policy", "per-day", "per-min", "quota", "capacity", "monthly",
         "credit", "Payment", "subscription", "User not found", "No auth credentials", "No deployments available",
         "OpenrouterException", "MistralException", "Virtual Key")
# Why a listed model is not offered, when the cause is in the gateway's own configuration.
NOT_USABLE_HINTS = {"COMPATIBILITY_UNVERIFIED": "(the gateway does not state its mode: set model_info.mode to chat there)"}

_notes = threading.local()


class _OneModel:
    """The router of a single model, with its own ledger: the service's lets one call through at a time."""

    def __init__(self, entry, ledger_path: str) -> None:
        self.entry = entry
        self.adapter = LiteLLMInferenceAdapter(entry.settings, ledger=BudgetLedger(ledger_path))
        send, summarize = self.adapter.client.send, self.adapter.summarize

        def noted_send(*args, **kwargs):
            response = send(*args, **kwargs)
            if response.status_code != 200:
                body = response.read().decode("utf-8", "replace")
                clues = ",".join(word for word in CLUES if word in body)
                _notes.reason = f"HTTP_{response.status_code} {clues}".strip()
            return response

        def noted_summarize(*args, **kwargs):
            try:
                return summarize(*args, **kwargs)
            except Exception as error:
                # The adapter's own fixed messages: they carry no gateway text.
                _notes.reason = " ".join(filter(None, (_notes.reason, getattr(error, "kind", ""), str(error))))
                raise

        self.adapter.client.send = noted_send
        self.adapter.summarize = noted_summarize

    def adapter_for(self, _model_id):
        return self.adapter

    def entry_for(self, _model_id):
        return self.entry


def _summarize_once(entry, ledger_path: str) -> dict:
    html = "".join(f"<p>{text}</p>" for text in PARAGRAPHS)
    article = AuthorizedEntry(1, 1, 1, TITLE, html, "0" * 64)
    _notes.reason = ""
    payload = {}
    started = time.monotonic()
    try:
        service = SummaryService(None, timeout_seconds=entry.settings.timeout_seconds, router=_OneModel(entry, ledger_path))
        payload = service.summarize_v3(
            article, request_id=str(uuid.uuid4()), primary_model_id=entry.model_id, fallback_model_id=None,
            consent_paid=False, consent_cross_provider=False, profile=parse_profile(DEFAULT_PROFILE),
        ).payload
    except Exception as error:  # noqa: BLE001 - one model's failure is a result, not the end of the comparison
        _notes.reason = _notes.reason or f"{type(error).__name__} {error}"
    return {
        "ok": payload.get("status") == "partial",
        "seconds": time.monotonic() - started,
        "payload": payload,
        "reason": _notes.reason,
    }


def compare(prefixes, *, environ=None, discovery_getter=None, out=print) -> int:
    """Print the comparison; returns how many models wrote both summaries."""
    logging.getLogger("services.article_intel_summary").setLevel(logging.CRITICAL)
    with tempfile.TemporaryDirectory() as scratch:
        values = dict(os.environ if environ is None else environ,
                      NEWSFLUX_AI_USAGE_DATABASE_PATH=str(Path(scratch) / "usage.sqlite3"))
        router, _ = create_model_router(values, default_adapter=object(), discovery_getter=discovery_getter,
                                        config_values_provider=ManagedSettingsStore(values).effective_values)
        try:
            entries = [router.entry_for(item["id"]) for item in router.catalog_document()["models"]]
            chosen = [entry for entry in entries if entry.label.startswith(tuple(prefixes))]
            for entry in chosen:
                if not entry.available:
                    out(f"NOT_USABLE {entry.label} {entry.unavailable_reason} {NOT_USABLE_HINTS.get(entry.unavailable_reason, '')}".rstrip())
            # "maker/~model-latest" only repeats a model that is listed under its own name.
            usable = [entry for entry in chosen if entry.available and "/~" not in entry.label]
            rounds = []
            for number in (1, 2):
                with ThreadPoolExecutor(4) as pool:
                    rounds.append(list(pool.map(
                        lambda entry, number=number: _summarize_once(entry, str(Path(scratch) / f"{entry.model_id}-{number}.sqlite3")),
                        usable,
                    )))
        finally:
            with suppress(Exception):
                router.ledger_owner.__exit__(None, None, None)
    for entry, first, second in zip(usable, *rounds):
        times = " ".join(f"{'OK' if r['ok'] else 'FAILED'}={r['seconds']:.0f}s" for r in (first, second))
        out(f"\n== {entry.label} [{entry.model_id}] {times}")
        for reason in sorted({r["reason"] for r in (first, second)} - {""}):
            out(f"   reason: {reason}")
        shown = next((r["payload"] for r in (first, second) if r["ok"]), None)
        if shown:
            points = [point["text"] for point in shown["key_points"]]
            text = " ".join([shown["summary"], *points])
            kept = sum(bool(re.search(fact, text)) for fact in FACTS)
            out(f"   facts {kept}/{len(FACTS)} | {shown['summary'][:700]}")
            out("   • " + " • ".join(point[:140] for point in points))
    return sum(first["ok"] and second["ok"] for first, second in zip(*rounds))


if __name__ == "__main__":
    if not sys.argv[1:]:
        sys.exit(__doc__)
    print(f"\nCOMPARISON=DONE MODELS_THAT_ANSWERED_TWICE={compare(sys.argv[1:])}")
