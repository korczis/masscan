/*
    The front door to masscan's other surfaces: see main-surfaces.h.

    The server is a program of its own. It drives this one, holds no raw
    socket, and is found beside this executable or on the PATH. It replaces
    this process, so whoever started masscan, a supervisor included, keeps
    the same process to watch, to signal and to take the exit status from.
*/
#include "main-surfaces.h"
#include "util-malloc.h"
#include <errno.h>
#include <stdio.h>
#include <string.h>

/* Any of these, anywhere on the command line, makes it the command line of
 * a service. masscan has no option of these names, and a test compares the
 * list with the server's own (.ai/repo/surface/switches.yaml). */
static const char *const service_words[] = {
    "--api", "--mcp", "--webmcp", "--mcp-transport", "--server-config",
    "--check-server-config", "--systemd-unit", "--service-executable",
    0
};

/**
 * The argument that asks for another surface, or null when none does.
 * A word counts alone and with a value, as in "--systemd-unit=user".
 */
static const char *
find_surface(int argc, char *argv[])
{
    int i;

    if (argc > 1 && strcmp(argv[1], "--call") == 0)
        return argv[1];
    for (i=1; i<argc; i++) {
        size_t j;
        for (j=0; service_words[j]; j++) {
            size_t length = strlen(service_words[j]);
            if (strncmp(argv[i], service_words[j], length) != 0)
                continue;
            if (argv[i][length] == '\0' || argv[i][length] == '=')
                return argv[i];
        }
    }
    return 0;
}

#if defined(WIN32)

int
main_surfaces(int argc, char *argv[])
{
    const char *word = find_surface(argc, argv);

    if (word == 0)
        return -1;
    fprintf(stderr, "FAIL: %s: start masscand.exe itself on Windows\n", word);
    return 1;
}

#else
#include <unistd.h>

int
main_surfaces(int argc, char *argv[])
{
    static const char server[] = "masscand";
    const char *word = find_surface(argc, argv);
    const char *slash;
    char **args;
    int count = 0;
    int i;

    if (word == 0)
        return -1;

    /* The same words, "--call" left out, and a null to end them */
    args = CALLOC((size_t)argc + 1, sizeof(*args));
    args[count++] = argv[0];
    for (i=1; i<argc; i++) {
        if (i == 1 && strcmp(argv[i], "--call") == 0)
            continue;
        args[count++] = argv[i];
    }

    /* Beside this executable first, so that a build tree uses its own */
    slash = strrchr(argv[0], '/');
    if (slash) {
        size_t dir_length = (size_t)(slash - argv[0]) + 1;
        char *path = MALLOC(dir_length + sizeof(server));
        memcpy(path, argv[0], dir_length);
        memcpy(path + dir_length, server, sizeof(server));
        args[0] = path;
        execv(path, args);
        free(path);
    }
    args[0] = (char *)server;
    execvp(server, args);

    fprintf(stderr, "FAIL: %s: cannot start %s: %s\n", word, server, strerror(errno));
    fprintf(stderr, " [hint] build it with \"make surfaces\", or see docs/surfaces/install.md\n");
    free(args);
    return 1;
}
#endif
