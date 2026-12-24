import sqlite3
import time
from contextlib import closing, contextmanager


class Store:
    def __init__(self, path):
        self.path = path
        with self.transaction() as db:
            version = db.execute("PRAGMA user_version").fetchone()[0]
            if version == 0:
                db.execute("""CREATE TABLE subscriptions(account_digest TEXT NOT NULL,
                    endpoint TEXT UNIQUE NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL,
                    created_at INTEGER NOT NULL)""")
                db.execute("CREATE TABLE cursors(feed_id INTEGER PRIMARY KEY, last_entry_id INTEGER NOT NULL)")
                db.execute("CREATE TABLE sent(feed_id INTEGER PRIMARY KEY, last_sent_at INTEGER NOT NULL)")
                db.execute("PRAGMA user_version=1")
            elif version != 1:
                raise RuntimeError("Unsupported schema")

    @contextmanager
    def transaction(self):
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute("BEGIN IMMEDIATE")
            yield db

    def put(self, account, endpoint, point, secret):
        with self.transaction() as db:
            updated = db.execute("""UPDATE subscriptions SET p256dh=?, auth=?
                WHERE account_digest=? AND endpoint=?""", (point, secret, account, endpoint))
            if updated.rowcount:
                return True
            if db.execute("SELECT count(*) FROM subscriptions").fetchone()[0] >= 20:
                return False
            return bool(db.execute("INSERT OR IGNORE INTO subscriptions VALUES(?,?,?,?,?)",
                                   (account, endpoint, point, secret, int(time.time()))).rowcount)

    def subscriptions(self, account):
        with self.transaction() as db:
            return db.execute("SELECT endpoint,p256dh,auth FROM subscriptions WHERE account_digest=?",
                              (account,)).fetchall()

    def adopt(self, former_accounts, account):
        """Moves subscriptions stored under the digests the owner had at a former Miniflux address."""
        with self.transaction() as db:
            return sum(db.execute("UPDATE subscriptions SET account_digest=? WHERE account_digest=?",
                                  (account, former)).rowcount for former in set(former_accounts) - {account})

    def delete(self, account, endpoint):
        with self.transaction() as db:
            db.execute("DELETE FROM subscriptions WHERE account_digest=? AND endpoint=?", (account, endpoint))

    def retain(self, ids):
        if len(ids) > 200:
            raise ValueError
        with self.transaction() as db:
            for table in ("cursors", "sent"):
                db.execute(f"DELETE FROM {table} WHERE feed_id NOT IN ({','.join('?' for _ in ids)})", ids)

    def state(self, feed):
        with self.transaction() as db:
            return db.execute("""SELECT last_entry_id,last_sent_at FROM cursors LEFT JOIN sent USING(feed_id)
                WHERE feed_id=?""", (feed,)).fetchone() or (None, None)

    def record(self, feed, entry, sent_at=None):
        with self.transaction() as db:
            if entry is not None:
                db.execute("INSERT OR REPLACE INTO cursors VALUES(?,?)", (feed, entry))
            if sent_at is not None:
                db.execute("INSERT OR REPLACE INTO sent VALUES(?,?)", (feed, sent_at))
