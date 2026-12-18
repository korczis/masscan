#ifndef MAIN_SURFACES_H
#define MAIN_SURFACES_H

/**
 * The front door to masscan's other surfaces. `--serve`, `--mcp` and `--call`,
 * as the first argument, hand the rest of the command line to `masscand`, the
 * server in rust/masscand: HTTP API and web page, MCP over standard input and
 * output, and one operation of the contract.
 *
 * masscan itself still builds and runs without it.
 *
 * @return
 *      -1 when the command line asks for none of them, so masscan goes on as
 *      ever. Otherwise the exit status, because the server could not be
 *      started: on success this function does not return.
 */
int main_surfaces(int argc, char *argv[]);

#endif
