/*
    The front door to masscan's other surfaces: see main-surfaces.h.

    The server is a program of its own. It drives this one, holds no raw
    socket, and is found beside this executable or on the PATH.
*/
#include "main-surfaces.h"
#include "util-malloc.h"
#include <errno.h>
#include <stdio.h>
#include <string.h>

#if defined(WIN32)

int
main_surfaces(int argc, char *argv[])
{
    if (argc > 1 && (strcmp(argv[1], "--serve") == 0
                || strcmp(argv[1], "--mcp") == 0
                || strcmp(argv[1], "--call") == 0)) {
        fprintf(stderr, "FAIL: %s: start masscand.exe itself on Windows\n", argv[1]);
        return 1;
    }
    return -1;
}

#else
#include <unistd.h>

int
main_surfaces(int argc, char *argv[])
{
    static const char server[] = "masscand";
    const char *slash;
    char **args;
    int count = 0;
    int i;

    if (argc < 2)
        return -1;

    /* One more than argc: "--serve" becomes "serve", and a null ends it */
    args = CALLOC((size_t)argc + 1, sizeof(*args));
    args[count++] = argv[0];
    if (strcmp(argv[1], "--serve") == 0)
        args[count++] = "serve";
    else if (strcmp(argv[1], "--mcp") == 0)
        args[count++] = "mcp";
    else if (strcmp(argv[1], "--call") != 0) {
        free(args);
        return -1;
    }
    for (i=2; i<argc; i++)
        args[count++] = argv[i];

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

    fprintf(stderr, "FAIL: %s: cannot start %s: %s\n", argv[1], server, strerror(errno));
    fprintf(stderr, " [hint] build it with \"make surfaces\", or see docs/surfaces/install.md\n");
    free(args);
    return 1;
}
#endif
