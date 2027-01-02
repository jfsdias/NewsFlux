# Owner Web Push

Implementation of [ADR 0003](../../docs/adr/0003-web-push-priority-sources.md); the deploy script is
`ops/deploy/web-push/deploy.sh`. One instance and one SQLite volume per owner.
A dedicated read-only Miniflux token identifies the owner via GET /v1/me at startup. While Miniflux
does not answer (a server that is booting), the service waits and asks again instead of exiting, and
listens only after the answer; a refused token stops the start.
Use a fresh volume if changing accounts. The service reads feeds every five minutes and
selects the first 200 by ID in the case-insensitive Priority category. Leaving that set
drops cursor and cooldown state. Rejoining starts at the latest entry.

## Configuration

- `WEB_PUSH_MINIFLUX_URL` is the canonical HTTPS base URL claimed by the browser.
- `NEWSFLUX_AI_MINIFLUX_FORMER_BASE_URLS` optionally lists the base URLs the same Miniflux had
  before it moved. Subscriptions made under one are moved to the current one at startup.
- `WEB_PUSH_MINIFLUX_API_KEY_FILE` points to the dedicated read-only token.
- `WEB_PUSH_VAPID_PRIVATE_KEY_FILE` points to the unencrypted P-256 PKCS#8 PEM.
- `WEB_PUSH_VAPID_SUBJECT` is the operator's mailto: or HTTPS contact URI.
- `NEWSFLUX_AI_ALLOWED_WEB_ORIGINS` lists exact HTTPS reader origins, comma separated.
- `WEB_PUSH_TRUSTED_PROXY_IPS` lists literal Caddy peer IPs, comma separated.
- `WEB_PUSH_DB_PATH` defaults to /data/web-push.sqlite3. Protect the volume like a secret.
- `WEB_PUSH_BACKUP_KEEP` is how many daily backups are kept (default 7); `0` turns the scheduled
  backup off. An invalid value stops the start with a clear message.
- Caddy uses `WEB_PUSH_UPSTREAM` (default web-push:8790) and the existing
  `NEWSFLUX_PILOT_TRUSTED_PROXY_IP` for its upstream TLS edge.

Serve through same-origin Caddy only. All calls require X-Miniflux-API-Key,
X-NewsFlux-Miniflux-Server and trusted HTTPS. The shared origin policy validates every
supplied Origin. Browsers can omit it on same-origin GET. Mutations require it.
GET /api/push/v1/key returns the public point. PUT /api/push/v1/subscription takes
endpoint and keys (p256dh, auth). DELETE on that path and POST /api/push/v1/test
take endpoint alone. The 20-device limit returns 409. The test limit is in memory
and resets on restart. No quiet hours. Device lock screens can display story titles.

Delivery is best effort. Failed batches retain the cursor and wait 15 minutes.
A successful device can see a repeat after a partial failure or crash. A 404 or
410 removes that endpoint. No subscriptions means the cursor follows current news.

## Backups and restore

Once a day, on its own daemon thread, the service backs up its database into the `backups` folder
next to the database file, as `web-push-<UTC time>.sqlite3`. It looks at start and then every
hour, and makes a copy when the newest one is 24 h old or there is none. Each backup is
a consistent snapshot made with the SQLite backup API while the service keeps running, verified
with `PRAGMA quick_check`, self-contained (journal mode DELETE) and mode 0600; the newest
`WEB_PUSH_BACKUP_KEEP` are kept. The start never waits for the backup. A failing backup is logged
in one line (no path, no endpoint) and tried again an hour later; it never stops the service.

**Restore.** Stop the service, replace the database file with the chosen backup, delete the
`-journal` file next to it if there is one (and `-wal` or `-shm`), and start the service. A killed
service can leave a `-journal`: SQLite would apply it to the restored copy and bring back data
written after the backup, so removing it is part of the restore, not an optional cleanup. Data
written after the backup is lost; devices that subscribed later subscribe again. The restore test
in `tests/test_web_push.py` proves both.

## Operator preparation for a separately authorized rollout

In a new private secrets directory outside the repository, with shell tracing disabled,
run once. The intermediate key passes through a pipe only. Never print either secret.

```sh
set -eu
umask 077
test ! -e vapid.pem
openssl ecparam -name prime256v1 -genkey -noout |
  openssl pkcs8 -topk8 -nocrypt -out vapid.pem
chmod 0600 vapid.pem
openssl pkey -in vapid.pem -check -noout
```

Back up the PEM securely. Rotation requires every device to resubscribe.
Provision the token file separately with mode 0600. Ensure UID 10001 can read both
mounted files, including with file-backed Compose secrets. Keep the service on the
private network shared with Caddy, with outbound HTTPS to Miniflux and push providers.
Example fragment for the maintainer, using repository root as build context.

```yaml
services:
  web-push:
    profiles: [web-push]
    build:
      context: .
      dockerfile: services/web_push/Dockerfile
    restart: unless-stopped
    environment:
      WEB_PUSH_MINIFLUX_URL: ${WEB_PUSH_MINIFLUX_URL}
      WEB_PUSH_MINIFLUX_API_KEY_FILE: /run/secrets/push_miniflux
      WEB_PUSH_VAPID_PRIVATE_KEY_FILE: /run/secrets/push_vapid
      WEB_PUSH_VAPID_SUBJECT: ${WEB_PUSH_VAPID_SUBJECT}
      WEB_PUSH_TRUSTED_PROXY_IPS: ${WEB_PUSH_TRUSTED_PROXY_IPS}
      NEWSFLUX_AI_ALLOWED_WEB_ORIGINS: ${NEWSFLUX_AI_ALLOWED_WEB_ORIGINS}
    secrets: [push_miniflux, push_vapid]
    volumes: [push-data:/data]
volumes:
  push-data: {}
secrets:
  push_miniflux:
    file: ${WEB_PUSH_MINIFLUX_API_KEY_FILE}
  push_vapid:
    file: ${WEB_PUSH_VAPID_PRIVATE_KEY_FILE}
```

Stop the service to suspend delivery. Preserve the volume and both secrets for rollback.

If `ops/deploy/web-push/deploy.sh deploy` fails once the container was replaced, the former version comes back by itself (`AUTO_ROLLBACK=PASS`) and the deploy still ends in failure; the last 200 log lines of the failed container stay in `<release dir>/failed-container.log`. The version that was already running is never removed (`AUTO_ROLLBACK=NOT_POSSIBLE`), and `AUTO_ROLLBACK=0` keeps the failed container. `rollback` does the same by hand; there is no env file, so it needs the same variables as `deploy` and names the one that is missing.

The container's health check only asks whether this sidecar answers, never Miniflux or the push providers. Keep it so: a failed health check undoes the deploy.

## Offline tests

From repository root in a Python 3.12+ virtual environment:

```sh
python3 -m pip install --only-binary=:all: --require-hashes -r services/web_push/requirements.txt
PYTHONDONTWRITEBYTECODE=1 python3 -W error::ResourceWarning -m unittest discover -s services/web_push/tests -p 'test_*.py' -v
```
