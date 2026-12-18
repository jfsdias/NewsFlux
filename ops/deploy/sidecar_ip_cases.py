"""Shared network fixtures and contract tests for the three sidecar deploy scripts."""

import json
from pathlib import Path

# Insert before each service's command handlers. A stopped peer has no live endpoint.
NETWORK_COMMANDS = r'''
if [[ "$*" == "network inspect newsflux_pilot_summary_private" ]]; then
  if [[ -n "${FAKE_AFTER_BUILD:-}" ]] && grep -q '^build ' "$FAKE_LOG"; then
    echo "$FAKE_AFTER_BUILD"
  else
    echo "$FAKE_NETWORK"
  fi
  exit 0
fi
if [[ "$*" == "ps -aq --no-trunc" ]]; then
  echo reader-id
  echo stopped-id
  [[ -f "$FAKE_RUNNING" ]] && echo sidecar-id
  exit 0
fi
if [[ "$*" == "inspect --type container -f "* ]]; then
  [[ "$*" == *'index . "newsflux_pilot_summary_private"'* && "$*" == *'.IPAMConfig'* ]] || exit 1
  [[ "$*" == *'reader-id stopped-id'* ]] || exit 1
  [[ -n "${FAKE_INSPECT_ERROR:-}" ]] && { echo "private-error" >&2; exit 1; }
  echo "/newsflux|$FAKE_READER_IP"
  echo "/stopped|${FAKE_FIXED:-}"
  [[ -f "$FAKE_RUNNING" ]] && echo "/$FAKE_SIDECAR|${FAKE_SELF_IP:-}"
  exit 0
fi
'''


def network(ip=None, name="other", summary=True):
    peers = {"reader": {"Name": "newsflux", "IPv4Address": "10.254.254.18/28"}}
    if summary:
        peers["summary"] = {"Name": "summary-api", "IPv4Address": "10.254.254.19/28"}
    if ip:
        peers["peer"] = {"Name": name, "IPv4Address": ip + "/28"}
    return json.dumps([{
        "Name": "newsflux_pilot_summary_private",
        "IPAM": {"Config": [{"Subnet": "10.254.254.16/28", "Gateway": "10.254.254.17"}]},
        "Containers": peers,
    }])


class SidecarIPCases:
    def setup_network(self, prefix, name, default):
        self.ip_var = prefix + "_READER_IP"
        self.default = default
        self.env.pop(self.ip_var, None)
        self.env.update(FAKE_NETWORK=network(), FAKE_SIDECAR=name)

    def test_ip_blockers_before_any_write(self):
        cases = [
            ("IN_USE", {"FAKE_NETWORK": network(self.default)}),
            ("FIXED_CONFLICT", {"FAKE_FIXED": self.default}),
            ("OUTSIDE_SUBNET", {self.ip_var: "10.254.254.32"}),
            ("INVALID", {self.ip_var: "dynamic"}),
            ("INVALID", {self.ip_var: "10.254.254.25/28"}),
            ("INSPECT_FAILED", {"FAKE_INSPECT_ERROR": "1"}),
        ]
        for last in (16, 17, 18, 19, 31):
            cases.append(("RESERVED", {self.ip_var: f"10.254.254.{last}", "FAKE_NETWORK": network(summary=False)}))
        for reason, env in cases:
            with self.subTest(reason=reason, ip=env.get(self.ip_var)):
                code, out = self.run_script("apply", **env)
                self.assertNotEqual(code, 0)
                self.assertIn("CODE=SIDECAR_IP_" + reason, out)
                self.assertNotIn("private-error", out)
                self.assertFalse(self.state.exists())
                self.assertFalse(any(c.startswith(("build", "compose", "create", "rm", "run", "start", "network connect"))
                                     for c in self.docker_calls()))

    def test_preflight_allows_managed_self(self):
        Path(self.env["FAKE_RUNNING"]).write_text(self.env["FAKE_IMAGE"])
        code, out = self.run_script("preflight", APPROVED_SHA="", FAKE_SELF_IP=self.default,
                                    FAKE_NETWORK=network(self.default, self.env["FAKE_SIDECAR"]))
        self.assertEqual(code, 0, out)
        self.assertIn("SIDECAR_IP=" + self.default, out)
        self.assertFalse(self.state.exists())

    def test_rechecks_address_after_build(self):
        code, out = self.run_script("apply", FAKE_AFTER_BUILD=network(self.default))
        self.assertNotEqual(code, 0)
        self.assertIn("CODE=SIDECAR_IP_IN_USE", out)
        self.assertFalse(any(c.startswith(("compose", "create", "rm")) for c in self.docker_calls()))

    def assert_ip(self, ip, rollback=False):
        if self.ip_var == "READING_SIGNALS_READER_IP":
            path = self.release / ("reading-signals.rollback.env" if rollback else "reading-signals.env")
            self.assertIn(f"{self.ip_var}={ip}", path.read_text().splitlines())
        else:
            create = [c for c in self.docker_calls() if c.startswith("create ")][-1]
            if ip:
                self.assertIn("--ip " + ip + " ", create)
            else:
                self.assertNotIn("--ip ", create)

    def test_override_reapply_and_rollback_to_previous_fixed_ip(self):
        previous, target = "10.254.254.24", "10.254.254.25"
        Path(self.env["FAKE_RUNNING"]).write_text("sha256:" + "cd" * 32)
        for current in (previous, target):
            code, out = self.run_script("apply", FAKE_SELF_IP=current, **{self.ip_var: target})
            self.assertEqual(code, 0, out)
            self.assert_ip(target)
        code, out = self.run_script("rollback", FAKE_FIXED=previous)
        self.assertNotEqual(code, 0)
        self.assertIn("CODE=SIDECAR_IP_FIXED_CONFLICT", out)
        code, out = self.run_script("rollback", **{self.ip_var: target})
        self.assertEqual(code, 0, out)
        self.assert_ip(previous, rollback=True)

    def test_dynamic_rollback_requires_occupied_pilot_addresses(self):
        Path(self.env["FAKE_RUNNING"]).write_text("sha256:" + "cd" * 32)
        code, out = self.run_script("apply")
        self.assertEqual(code, 0, out)
        self.assert_ip(self.default)
        code, out = self.run_script("rollback", FAKE_NETWORK=network(summary=False))
        self.assertNotEqual(code, 0)
        self.assertIn("CODE=SIDECAR_IP_PILOT_IP_FREE", out)
        code, out = self.run_script("rollback")
        self.assertEqual(code, 0, out)
        self.assert_ip("", rollback=True)
