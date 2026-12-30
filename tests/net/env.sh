# What namespaces.sh made, for the tests that scan it. Read it with `.`
export LAN=10.77.0.0/28
export LAN_HOST=10.77.0.2
export LAN_FREE_IP=10.77.0.9
# Another free one, which a single check asks from: an answer to it is an answer to that check.
export LAN_QUIET_IP=10.77.0.10
export LAN_OPTIONS='{"adapter": ["scan0"], "router-ip": ["10.77.0.2"]}'
export LAN_IS='two network namespaces of one Linux machine'
