import json
import logging
import time
from urllib.request import Request, build_opener

from .push import NoRedirect

LOG = logging.getLogger("newsflux.web_push")


class Miniflux:
    def __init__(self, url, key):
        self.url, self.key = url, key
        self.http = build_opener(NoRedirect())

    def get(self, path):
        request = Request(self.url + "/v1/" + path, headers={"X-Auth-Token": self.key})
        with self.http.open(request, timeout=10) as response:
            data = response.read(8_388_609)
            if len(data) > 8_388_608:
                raise ValueError
            return json.loads(data)

    def feeds(self):
        return [f for f in self.get("feeds") if f["category"]["title"].casefold() == "priority"]

    def newest(self, feed, cursor):
        result = self.get(f"entries?feed_id={feed}&after_entry_id={cursor}&order=id&direction=desc&limit=1")
        return result["total"], next(iter(result["entries"]), None)


def notification(feed, entry, count):
    fid = feed["id"]
    url = f"/feed/{fid}"
    if count == 1:
        url += f'/entry/{entry["id"]}'
    return {"title": feed["title"][:120], "body": entry["title"][:320] if count == 1 else f"{count} new stories",
            "url": url, "tag": f"feed-{fid}"}


def deliver(store, account, send, sub, payload):
    status = send(sub, payload)
    if status in (404, 410):
        store.delete(account, sub[0])
        return True
    return 200 <= status < 300


class Poller:
    def __init__(self, store, account, client, send, clock=time.time):
        self.store, self.account = store, account
        self.client, self.send, self.clock = client, send, clock

    def cycle(self):
        feeds = sorted(self.client.feeds(), key=lambda f: f["id"])[:200]
        self.store.retain([f["id"] for f in feeds])
        for feed in feeds:
            try:
                self.process(feed)
            except Exception:
                LOG.warning("feed poll failed")

    def process(self, feed):
        fid = feed["id"]
        cursor, last = self.store.state(fid)
        if last is not None and self.clock() - last < 900:
            return  # Leave pending entries in Miniflux until the next slot.
        count, entry = self.client.newest(fid, cursor or 0)
        if cursor is None:
            self.store.record(fid, entry["id"] if entry else 0)
            return
        if not entry or entry["id"] <= cursor:
            return
        payload = notification(feed, entry, count)
        complete = True
        subscriptions = self.store.subscriptions(self.account)
        for sub in subscriptions:
            try:
                complete &= deliver(self.store, self.account, self.send, sub, payload)
            except Exception:
                complete = False
        # Reserve the slot even on partial failure. A retry may duplicate a successful delivery.
        self.store.record(fid, entry["id"] if complete else None, self.clock() if subscriptions else None)
        if not complete:
            LOG.warning("delivery incomplete")

    def run(self):
        while True:
            start = time.monotonic()
            try:
                self.cycle()
            except Exception:
                LOG.warning("poll failed")
            time.sleep(max(1, 300 - (time.monotonic() - start)))
