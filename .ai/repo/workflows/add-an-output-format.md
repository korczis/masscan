# Add an output format

1. Write `out-<name>.c` with one `const struct OutputType`; `out-ndjson.c` is a compact example.
2. Declare it at the end of `output.h`, add a value to `enum OutputFormat` in `masscan.h`, and select it
   in the `switch` in `output.c`.
3. In `main-conf.c`, accept the name in the `output-format` setter and print it there for `--echo`. Add a
   `-o<letter>` short form only if a letter is free.
4. Escape banners for the format with `normalize_string()` or a stricter function. They come from the
   target and may contain markup or control characters.
5. Document the format in `README.md` and `doc/masscan.8.markdown`, and add the file to `vs10/` and
   `xcode4/`.
6. Follow [`verify-a-change.md`](verify-a-change.md). A saved binary scan read with `--readscan` exercises
   the format without a network.
