# talkers

Notices a source that sends SYN to more distinct ports than `ports` (10 by default). It remembers the
ports of each source for as long as the capture runs (`state: capture`) and says once, at the record
that passed the limit:

```json
{"kind": "syn-scan", "severity": "notice", "record": 17, "fields": {"source": "192.0.2.10", "ports": 11}}
```

At most `sources` sources (1000 by default) are remembered; a source that was told is no longer
counted, so the state stays bounded. The second fixture runs the same capture with `{"ports": 2}`.
