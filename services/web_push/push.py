"""Single-record Web Push (RFC 8291) and VAPID (RFC 8292)."""
import base64
import json
import os
import re
import time
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, utils
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def encode(raw):
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def decode(value):
    if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9_-]+", value):
        raise ValueError
    raw = base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))
    if encode(raw) != value:
        raise ValueError
    return raw


def public(key):
    return key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)


def audience(endpoint):
    if not isinstance(endpoint, str) or not re.fullmatch(r"https://[!-~]+", endpoint):
        raise ValueError
    parsed = urlsplit(endpoint)
    host = parsed.netloc.lower().removesuffix(":443")
    if "#" in endpoint or "\\" in endpoint or not parsed.path or not (
        host in {"web.push.apple.com", "fcm.googleapis.com", "updates.push.services.mozilla.com"}
        or re.fullmatch(r"(?:[a-z0-9-]+\.)+notify\.windows\.com", host)
    ):
        raise ValueError
    return "https://" + host


def subscription_keys(p256dh, auth):
    point, secret = decode(p256dh), decode(auth)
    if len(point) != 65 or len(secret) != 16:
        raise ValueError
    return ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), point), secret


def encrypt(message, receiver, secret, *, ephemeral=None, salt=None):
    ephemeral = ephemeral or ec.generate_private_key(ec.SECP256R1())
    salt = salt or os.urandom(16)
    sender = public(ephemeral)
    point = receiver.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    info = b"WebPush: info\0" + point + sender
    ikm = HKDF(hashes.SHA256(), 32, secret, info).derive(ephemeral.exchange(ec.ECDH(), receiver))
    key = HKDF(hashes.SHA256(), 16, salt, b"Content-Encoding: aes128gcm\0").derive(ikm)
    nonce = HKDF(hashes.SHA256(), 12, salt, b"Content-Encoding: nonce\0").derive(ikm)
    return salt + b"\x00\x00\x10\x00\x41" + sender + AESGCM(key).encrypt(nonce, message + b"\x02", None)


def compact(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()


class Sender:
    def __init__(self, key, subject):
        if not isinstance(key, ec.EllipticCurvePrivateKey) or not isinstance(key.curve, ec.SECP256R1):
            raise ValueError
        if not re.fullmatch(r"mailto:[^@\s]+@[^@\s]+|https://[^/\s?#]+\S*", subject):
            raise ValueError
        self.key, self.subject = key, subject
        self.public_key = encode(public(key))
        self.http = build_opener(NoRedirect())

    def authorization(self, origin):
        claims = {"aud": origin, "exp": int(time.time()) + 3600, "sub": self.subject}
        token = encode(compact({"typ": "JWT", "alg": "ES256"})) + "." + encode(compact(claims))
        signature = self.key.sign(token.encode(), ec.ECDSA(hashes.SHA256()))
        raw = b"".join(n.to_bytes(32, "big") for n in utils.decode_dss_signature(signature))
        return f"vapid t={token}.{encode(raw)},k={self.public_key}"

    def __call__(self, sub, payload):
        endpoint, point, auth = sub
        origin = audience(endpoint)
        raw = compact(payload)
        if len(raw) >= 3000:
            raise ValueError
        data = encrypt(raw, *subscription_keys(point, auth))
        request = Request(endpoint, data, {
            "Authorization": self.authorization(origin), "Content-Encoding": "aes128gcm",
            "Content-Type": "application/octet-stream", "TTL": "3600", "Urgency": "normal",
        })
        try:
            with self.http.open(request, timeout=10) as response:
                return response.status
        except HTTPError as error:
            error.close()
            return error.code
