"""Offline tests for the fail-closed G2C read-only parser."""

import unittest

from audit import NEWSFLUX, container_status, expanded_host_block, names_container, proxy_pass_targets

# The retired fallback container (ledger 2026-11-29) must never be required.
RETIRED = "newsflux-pr188-content-fallback"


def sample(name, *, network=True, volume=True):
    return {
        "Name": "/" + name,
        "State": {"Running": True},
        "NetworkSettings": {"Networks": {"npm-proxyyml_default": {}} if network else {}},
        "Mounts": [{"Type": "volume", "Destination": "/data", "RW": True}] if volume else [],
    }


class Npm111AuditTests(unittest.TestCase):
    def test_only_active_proxy_pass(self):
        text = """# proxy_pass http://newsflux:8080;
proxy_pass http://newsflux:8080;
# proxy_pass http://decoy:8080;"""
        self.assertEqual(proxy_pass_targets(text), ["http://newsflux:8080"])

    def test_exact_host_not_alias_substring(self):
        self.assertFalse(names_container("http://prefix-" + NEWSFLUX + ":8080", NEWSFLUX))
        self.assertFalse(names_container("http://" + NEWSFLUX + "-decoy:8080", NEWSFLUX))
        self.assertTrue(names_container("http://" + NEWSFLUX + ":8080", NEWSFLUX))
        # The retired fallback name is not the current upstream and must not match.
        self.assertFalse(names_container("http://" + RETIRED + ":8790", NEWSFLUX))
        self.assertTrue(names_container("http://" + RETIRED + ":8790", RETIRED))

    def test_section_specificity(self):
        dump = """# configuration file /etc/nginx/nginx.conf:
proxy_pass http://unrelated;
# configuration file /data/nginx/proxy_host/111.conf:
proxy_pass http://newsflux:8080;
# configuration file /data/nginx/proxy_host/37.conf:
proxy_pass http://other;"""
        self.assertEqual(proxy_pass_targets(expanded_host_block(dump)),
                         ["http://newsflux:8080"])

    def test_duplicate_section_fails(self):
        dump = """# configuration file /data/nginx/proxy_host/111.conf:
proxy_pass http://one;
# configuration file /data/nginx/proxy_host/111.conf:
proxy_pass http://two;"""
        self.assertIsNone(expanded_host_block(dump))

    def test_other_host_is_not_111(self):
        dump = """# configuration file /data/nginx/proxy_host/37.conf:
proxy_pass http://newsflux:8080;"""
        self.assertIsNone(expanded_host_block(dump))

    def test_running_network_and_volume(self):
        self.assertTrue(all(container_status([sample("npm"), sample(NEWSFLUX)]).values()))
        self.assertFalse(container_status([sample("npm"), sample(NEWSFLUX, network=False)])["NEWSFLUX_NPM_NETWORK"])
        self.assertFalse(container_status([sample("npm"), sample(NEWSFLUX, volume=False)])["NEWSFLUX_RW_DATA_VOLUME"])

    def test_missing_container_fails(self):
        with self.assertRaises(ValueError):
            container_status([sample("npm"), sample("different")])

    def test_retired_fallback_absent_does_not_block_identity(self):
        # Current inventory is exactly {npm, newsflux}; the retired container is absent.
        status = container_status([sample("npm"), sample(NEWSFLUX)])
        self.assertTrue(all(status.values()))
        with self.assertRaises(ValueError):
            container_status([sample("npm"), sample(RETIRED)])


if __name__ == "__main__":
    unittest.main()
