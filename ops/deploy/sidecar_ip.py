"""Read-only Docker admission. Print the previous IP policy, or a safe blocker code."""

import ipaddress
import json
import subprocess
import sys


# These two addresses must stay off limits even when a pilot container is absent.
PILOT_IPS = {"10.254.254.18", "10.254.254.19"}


def docker(*args):
    return subprocess.run(["docker", *args], check=True, capture_output=True, text=True).stdout


def block(code):
    print("SIDECAR_IP_" + code)
    sys.exit(1)


def check(network, container, requested, rollback=False):
    dynamic = rollback and requested == "dynamic"
    if not dynamic:
        try:
            address = ipaddress.IPv4Address(requested)
        except ValueError:
            block("INVALID")
        if str(address) != requested:
            block("INVALID")

    info, = json.loads(docker("network", "inspect", network))
    if info["Name"] != network:
        block("NETWORK_MISMATCH")
    subnets = info["IPAM"]["Config"]
    if not dynamic:
        for config in subnets:
            subnet = ipaddress.ip_network(config["Subnet"])
            if address in subnet:
                if (address in (subnet.network_address, subnet.broadcast_address)
                        or requested == config.get("Gateway")
                        or requested in (config.get("AuxiliaryAddresses") or {}).values()
                        or requested in PILOT_IPS):
                    block("RESERVED")
                break
        else:
            block("OUTSIDE_SUBNET")

    active = {peer["IPv4Address"].split("/")[0]: peer["Name"]
              for peer in (info["Containers"] or {}).values()}
    if dynamic:
        # Legacy rollback re-enables automatic allocation. Never do that with a pilot IP free.
        if any(ipaddress.ip_address("10.254.254.19") in ipaddress.ip_network(c["Subnet"]) for c in subnets):
            if not PILOT_IPS.issubset(active):
                block("PILOT_IP_FREE")
        return "dynamic"

    # Network inspect omits stopped containers. Inspect all IDs in one batch, projecting
    # only the name and this network's fixed address (never Config.Env).
    ids = docker("ps", "-aq", "--no-trunc").split()
    if not ids:
        block("INSPECT_FAILED")
    template = ('{{.Name}}|{{with .NetworkSettings.Networks}}{{with index . ' + json.dumps(network)
                + '}}{{with .IPAMConfig}}{{.IPv4Address}}{{end}}{{end}}{{end}}')
    rows = docker("inspect", "--type", "container", "-f", template, *ids).splitlines()
    if len(rows) != len(ids):
        block("INSPECT_FAILED")
    previous = "dynamic"
    for row in rows:
        name, fixed = row.split("|", 1)
        if name == "/" + container:
            previous = fixed or "dynamic"
        elif fixed == requested:
            block("FIXED_CONFLICT")
    if requested in active and active[requested] != container:
        block("IN_USE")
    return previous


if __name__ == "__main__":
    try:
        print(check(*sys.argv[1:4], rollback=sys.argv[4] == "ROLLBACK"))
    except (OSError, ValueError, KeyError, TypeError, AttributeError, subprocess.CalledProcessError):
        block("INSPECT_FAILED")
