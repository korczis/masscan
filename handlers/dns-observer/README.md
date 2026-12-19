# dns-observer

Takes DNS messages (`input: dns`). For a question it says `dns-query` with the name and type asked;
for an answer, `dns-answer` with the name, the code and the number of answers. An answer whose code is
`NXDOMAIN` is also a `nxdomain` notice.

```json
{"kind": "nxdomain", "severity": "notice", "record": 3, "fields": {"name": "missing.example.com"}}
```
