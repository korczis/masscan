# Add a banner protocol

For TCP, two lookups are involved: the **port** selects the hello to send (`payloads.tcp[]`), and the
**first bytes received** select the parser (`patterns[]`). A protocol can need either or both.

1. Add the identifier at the end of `enum ApplicationProtocol` in `masscan-app.h`, and its name in both
   functions of `masscan-app.c` (rule `project.protocol-ids-are-append-only`).
2. Write `proto-<name>.c` and `.h` with one `struct ProtocolParserStream`. `proto-ssh.c` is a small
   example, `proto-smb.c` one that also sends.
3. Keep parser state in `struct StreamState`; add a member to its `sub` union in `proto-banner1.h` if
   needed. Write text with `banout_append()` and reply with `tcpapi_send()`.
4. In `proto-banner1.c`:
   - add the opening bytes to `patterns[]`, if the server can be recognised by them;
   - add a `case` in `banner1_parse()`;
   - in `banner1_create()`, set `payloads.tcp[<port>]` if a hello must be sent, and call `init`;
   - call the selftest from `banner1_selftest()`.
5. Add the new file to `vs10/` and `xcode4/`, and the protocol to the list in `docs/masscan.md`.
6. Follow [`verify-a-change.md`](verify-a-change.md). In the selftest, feed the parser one byte at a time
   as well as whole.

For UDP, add the probe to `templ-payloads.c` (with a `set_cookie` callback if the protocol echoes a
field), the response handler to the port `switch` in `proto-udp.c`, and the selftest to the list in
`main.c`.
