#!/bin/sh
# 1. Synchronous HTTP: what would this scan do? Sends nothing.
set -eu
url=${MASSCAND_URL:-http://127.0.0.1:8765}

curl -sS --fail-with-body "$url/api/v1/scans/plan" \
  -H "authorization: Bearer ${MASSCAND_TOKEN:-}" \
  -H 'content-type: application/json' \
  -d '{"range": ["10.0.0.0/24"], "exclude": ["10.0.0.1"], "ports": "80,443", "rate": 500}'
