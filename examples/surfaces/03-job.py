#!/usr/bin/env python3
"""3. Asynchronous: start a job, look at it until it is finished, page through its records."""

import json
import os
import time
import urllib.request

URL = os.environ.get("MASSCAND_URL", "http://127.0.0.1:8642")
SCAN = {"range": ["10.0.0.0/30"], "ports": "80,443", "offline": True, "wait": 1}
SCAN.update(json.loads(os.environ.get("SCAN", "{}")))


def ask(method, path, body=None):
    request = urllib.request.Request(URL + path, method=method)
    request.add_header("authorization", "Bearer " + os.environ.get("MASSCAND_TOKEN", ""))
    data = None
    if body is not None:
        request.add_header("content-type", "application/json")
        data = json.dumps(body).encode()
    with urllib.request.urlopen(request, data) as response:
        return json.load(response)


# The key makes a retry safe: the same request answers the same job and never scans twice.
job = ask("POST", "/api/v1/scans", {**SCAN, "idempotency-key": f"example-{os.getpid()}"})
patience = time.monotonic() + float(os.environ.get("PATIENCE", "600"))
while job["finished"] is None:
    if time.monotonic() > patience:
        raise SystemExit(f"{job['id']} is still {job['state']}; it goes on, look again later")
    time.sleep(0.5)
    job = ask("GET", f"/api/v1/jobs/{job['id']}")
print(job["state"], job["progress"]["sent"], "probes")

offset = 0
while offset is not None:
    page = ask("GET", f"/api/v1/jobs/{job['id']}/results?offset={offset}&limit=1000")
    for record in page["records"]:
        print(record["ip"], f"{record['proto']}/{record['port']}", record["kind"])
    offset = page["next"]
