#!/bin/sh
# A network of two hosts on one Linux machine: this one, and one in a namespace of its own that runs
# host.mjs. Nothing leaves the machine. It needs root through sudo, and is made for a CI runner:
# it lets bin/masscan and tcpdump open the interface, and nothing takes the changes back.
#
#   sh tests/net/namespaces.sh && . tests/net/env.sh && node --test tests/lan/endpoints.test.mjs
set -eu
cd "$(dirname "$0")/../.."
sudo ip netns add other
sudo ip link add scan0 type veth peer name host0 netns other
sudo ip addr add 10.77.0.1/24 dev scan0
sudo ip addr add fd77::1/64 dev scan0 nodad
sudo ip link set scan0 up
sudo ip -n other addr add 10.77.0.2/24 dev host0
sudo ip -n other addr add fd77::2/64 dev host0 nodad
sudo ip -n other link set host0 up
# It is a host and no router: a probe for another address is not sent on, which would show it twice.
sudo ip netns exec other sh -c 'echo 0 > /proc/sys/net/ipv4/ip_forward'
keys=$(mktemp -d)
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj '/CN=test-host.example' \
  -keyout "$keys/key.pem" -out "$keys/cert.pem" 2>/dev/null
sudo ip netns exec other "$(command -v node)" tests/net/host.mjs "$keys" >"$keys/log" 2>&1 &
timeout 20 sh -c 'until curl -sf http://10.77.0.2:80/ && curl -sf http://10.77.0.2:8080/; do sleep 0.1; done' >/dev/null ||
  { cat "$keys/log" >&2; exit 1; }
sudo setcap cap_net_raw,cap_net_admin+ep bin/masscan
sudo setcap cap_net_raw,cap_net_admin+ep "$(readlink -f "$(command -v tcpdump)")"
