#ifndef MAIN_SURFACES_H
#define MAIN_SURFACES_H

/**
 * The front door to masscan's other surfaces. `--api`, `--mcp` and `--webmcp`,
 * in any order and together, hand the whole command line to `masscand`, the
 * server in rust/masscand, which then runs in the foreground in place of this
 * process. The words that go with them (`--server-config`,
 * `--check-server-config`, `--systemd-unit` and so on) do the same.
 * `--call`, as the first argument, carries out one operation there.
 *
 * Without any of these words masscan is what it always was, and it still
 * builds and runs without the server.
 *
 * @return
 *      -1 when the command line asks for none of them, so masscan goes on as
 *      ever. Otherwise the exit status, because the server could not be
 *      started: on success this function does not return.
 */
int main_surfaces(int argc, char *argv[]);

#endif
