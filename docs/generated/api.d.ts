// Generated from openapi.json by web/docs.mjs. Do not edit.
export interface paths {
    "/api/v1/scans/run": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Scan and wait
         * @description Runs one scan and answers with its records. Closing the request cancels the scan.
         */
        post: operations["scan.run"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/scans": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Start a scan
         * @description Queues a scan and answers at once with its job. The job outlives the request.
         */
        post: operations["scan.start"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/scans/stream": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Scan and stream
         * @description Runs one scan and streams its events while it runs. Closing the stream cancels the scan.
         */
        post: operations["scan.stream"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/scans/plan": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Plan a scan
         * @description Says what a scan would do, and whether this server would admit it, without sending anything.
         */
        post: operations["scan.plan"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/jobs/{job}/resume": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Resume a scan
         * @description Continues a cancelled or interrupted scan from where masscan paused it, as a new job.
         */
        post: operations["scan.resume"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/targets/list": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * List targets
         * @description The first address and port pairs, in the order a scan would probe them.
         */
        post: operations["targets.list"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/targets/ranges": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Normalise ranges
         * @description The targets as masscan merged them, after exclusions.
         */
        post: operations["targets.ranges"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/targets/cidr": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Ranges as CIDR
         * @description The targets after exclusions, as the fewest CIDR blocks.
         */
        post: operations["targets.cidr"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/config/echo": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Echo the configuration
         * @description The configuration masscan understood, in its own file format. Secrets are left out.
         */
        post: operations["config.echo"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/config/parse": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Read a configuration
         * @description Turns the text of a masscan configuration file into typed options, and says which lines it left out and why.
         */
        post: operations["config.parse"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/results/convert": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Convert saved results
         * @description Reads a binary scan file, a job's or one sent along, and writes it in another format.
         */
        post: operations["results.convert"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/jobs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List jobs
         * @description The jobs this server knows, newest first.
         */
        get: operations["jobs.list"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/jobs/{job}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Show a job
         * @description One job with its state, plan and progress.
         */
        get: operations["jobs.get"];
        put?: never;
        post?: never;
        /**
         * Delete a job
         * @description Removes a finished job and its files.
         */
        delete: operations["jobs.delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/jobs/{job}/results": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Read records
         * @description The records of a job, page by page, also while it runs.
         */
        get: operations["jobs.results"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/jobs/{job}/events": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Read events
         * @description A job's events after a cursor; with wait-ms the answer is held until there is one.
         */
        get: operations["jobs.events"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/jobs/{job}/stream": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Follow a job
         * @description Streams a job's events from a cursor until it ends. Closing the stream leaves the job alone.
         */
        get: operations["jobs.stream"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/jobs/{job}/artifacts/{name}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Read an artifact
         * @description A file a job kept, in pieces.
         */
        get: operations["jobs.artifact"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/jobs/{job}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Cancel a job
         * @description Stops the job's whole process group; what was found so far stays, marked partial.
         */
        post: operations["jobs.cancel"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/system/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Server status
         * @description What this server is, what it may do, and what it is missing.
         */
        get: operations["system.status"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/system/adapters": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List adapters
         * @description The network adapters masscan can see.
         */
        get: operations["system.adapters"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/system/adapter-check": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Check an adapter
         * @description Opens the adapter and says what masscan detects on it. It resolves the gateway by ARP, so it needs an allowed scope.
         */
        post: operations["system.adapter_check"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/system/version": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * masscan's version
         * @description Version, compiler and platform of the masscan this server drives.
         */
        get: operations["system.version"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/system/selftest": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Run the self-test
         * @description masscan's own regression test.
         */
        post: operations["system.selftest"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/system/benchmark": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Run the benchmark
         * @description masscan's own benchmark of its permutation and pattern matcher.
         */
        post: operations["system.benchmark"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/system/help": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * masscan's help
         * @description The help text of the command line.
         */
        get: operations["system.help"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/system/capture-parse": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Parse a capture
         * @description Feeds a capture through masscan's frame parser (--banner1) and says whether it survived.
         */
        post: operations["system.capture_parse"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/bpf/compile": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Compile a filter
         * @description Turns a filter expression as tcpdump takes it, or bytecode, into a program, with each instruction in words and the part of the expression it came from.
         */
        post: operations["bpf.compile"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/bpf/run": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Try a filter on a capture
         * @description Runs a filter over a pcap file and says which packets it lets through; trace follows one packet through the program. Nothing is captured.
         */
        post: operations["bpf.run"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/bpf/derive": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * The filter that fits a scan
         * @description Writes the filter that lets through the answers to a scan, to be given to it as the option bpf. It may pass too much, never too little.
         */
        post: operations["bpf.derive"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/bpf/language": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The words of a filter
         * @description Every word a filter expression can use, with the number it stands for, and the words of tcpdump this compiler refuses.
         */
        get: operations["bpf.language"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/scripts/run": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Run a script
         * @description Runs a Rhai script whose functions are these operations, and answers with its value, what it printed and what it called. Closing the request ends it.
         */
        post: operations["script.run"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/scripts/stream": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Run a script and stream
         * @description Runs a Rhai script and streams what it prints and calls while it runs. Closing the stream ends it.
         */
        post: operations["script.stream"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/scripts/check": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Check a script
         * @description Says what is wrong with a Rhai script and which operations it names, without running it.
         */
        post: operations["script.check"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/scripts/functions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * A script's functions
         * @description Every function a script can call, with the operation behind it and what it takes.
         */
        get: operations["script.functions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/scripts/library": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The server's scripts
         * @description The scripts that come with the server, ready to run or to change.
         */
        get: operations["script.library"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/captures/plan": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Plan a capture
         * @description Resolves handlers to revisions and filters to programs, and shows the graph of stages and the limits a capture would run with. Nothing is read or started.
         */
        post: operations["capture.plan"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/captures": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List captures
         * @description Every session this server keeps, running or ended, newest last.
         */
        get: operations["capture.list"];
        put?: never;
        /**
         * Start a capture
         * @description Reads an uploaded pcap through the operator's filter, each rule's filter and its handler, and keeps what the handlers say as a stream. Answers at once; the session goes on without the caller.
         */
        post: operations["capture.start"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/captures/{session}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Show a capture
         * @description One session with its plan, what each stage did, each rule's generation, what was dropped and where its stream stands.
         */
        get: operations["capture.status"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/captures/{session}/stop": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Stop a capture
         * @description Stops reading the source and abandons what was read and not handled yet, counting each such record as dropped, so a slow handler never holds a stop up. A reader that leaves never stops a session; this does.
         */
        post: operations["capture.stop"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/captures/{session}/events": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Read a capture's stream
         * @description The events of a session from a cursor on, bounded by count and bytes; with wait-ms the answer is held until there is one. Events the journal no longer holds are a gap of exact size.
         */
        get: operations["stream.read"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/captures/{session}/follow": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Follow a capture's stream
         * @description Streams a session's events from a cursor for at most a window of time, then answers where it stopped. Closing the stream detaches the reader; the session goes on.
         */
        post: operations["stream.follow"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/captures/{session}/rules/{rule}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Replace a rule's handler
         * @description Prepares a handler (validate, compile, instantiate, warm on its own fixtures) away from the capture and makes it the rule's next generation if the active one is still the one the caller saw. It must read the capture's link type and let its queue wait. Asking again for the handler and settings that run changes nothing and answers steps [unchanged]. A failure changes nothing.
         */
        post: operations["bindings.upsert"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extensions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List handlers
         * @description Every handler package this server has, with its revisions, the active one and its manifest.
         */
        get: operations["extensions.list"];
        put?: never;
        /**
         * Install a handler package
         * @description Checks a package as extensions.validate does, keeps it as the next revision of its id and makes it the one new rules get; rules that run keep theirs until bindings.upsert replaces it. Needs --allow-handlers for a sent package.
         */
        post: operations["extensions.install"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extensions/validate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Check a handler package
         * @description Reads a package, checks its manifest and code, and runs it on its own fixtures. Nothing is kept. Needs --allow-handlers for a sent package, since its code runs; two checks run at once and more wait.
         */
        post: operations["extensions.validate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extensions/{id}/activate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Activate a handler revision
         * @description Makes a kept revision the one new rules get. Rules that run keep theirs until bindings.upsert replaces it.
         */
        post: operations["extensions.activate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extensions/{id}/rollback": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Roll a handler back
         * @description Activates the revision that was active before the current one, as a new activation. Nothing a handler already said is undone.
         */
        post: operations["extensions.rollback"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/contract/options": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Describe the options
         * @description Every name masscan's command line knows, and how it is reached here.
         */
        get: operations["contract.options"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/contract/operations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Describe the operations
         * @description Every operation with its name on each surface, its effect and its availability on this server.
         */
        get: operations["contract.operations"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        /** @description A job's id. */
        JobId: string;
        /** @description A note kept with the job. */
        Label: string;
        /** @description Stop after this many seconds; never past the server's own limit. */
        Deadline: number;
        /** @description What masscan printed. */
        Text: {
            /** @description The text as masscan wrote it. */
            text: string;
        };
        /** @description Address ranges. */
        Ranges: {
            /** @description One range or block in each. */
            ranges: string[];
        };
        /** @description One probe a scan would send. */
        Target: {
            /** @description IPv4 or IPv6 address. */
            ip: string;
            /** @description Port, or the protocol number of an IP protocol scan. */
            port: number;
            /** @description tcp, udp, sctp, oproto, or another protocol masscan names. */
            proto: string;
        };
        /** @description What a scan would do, and whether this server would run it. */
        Plan: {
            /** @description What masscan will scan, after exclusions. */
            ranges: string[];
            /** @description What masscan will probe on each address. */
            ports: string;
            /** @description Number of addresses, as a decimal string. */
            addresses: string;
            /** @description Addresses times ports times tries, as a decimal string. */
            probes: string;
            /** @description Probes a second. */
            rate: number;
            /** @description Least time the probes take at this rate. */
            seconds: number;
            /** @description Whether packets would leave this host. */
            transmits: boolean;
            /** @description Whether this server would run it. */
            admitted: boolean;
            /** @description Why not. */
            refusal: string | null;
            /** @description SHA-256 of the exact configuration. */
            fingerprint: string;
            /** @description SHA-256 of the operator's policy it was judged by. */
            policy: string;
        };
        /** @description One scan this server keeps. */
        Job: {
            id: components["schemas"]["JobId"];
            /** @description The operation that made it. */
            operation: string;
            /**
             * @description Where it stands.
             * @enum {string}
             */
            state: "queued" | "running" | "succeeded" | "failed" | "cancelled" | "interrupted";
            /** @description Part of the plan was not carried out. */
            partial: boolean;
            /** @description Why it did not succeed. */
            reason: string | null;
            /** @description The note its caller gave it. */
            label: string | null;
            /** @description Which surface asked. */
            caller: string;
            /** @description Unix milliseconds. */
            created: number;
            /** @description Unix milliseconds; null while it waits. */
            started: number | null;
            /** @description Unix milliseconds; null until it ends. */
            finished: number | null;
            /** @description How many records it has. */
            records: number;
            progress: components["schemas"]["Progress"];
            plan: components["schemas"]["Plan"];
            /** @description Names to ask jobs.artifact for. */
            artifacts: string[];
            /** @description Sequence number of the last event. */
            events: number;
            /** @description Whether scan.resume can continue it. */
            resumable: boolean;
        };
        /** @description How far a scan has come. */
        Progress: {
            /** @description Probes sent, in percent of all. */
            percent: number;
            /** @description Probes sent. */
            sent: number;
            /** @description Probes to send. */
            total: number;
            /** @description Answers counted by masscan. */
            found: number;
            /** @description Probes a second now. */
            pps: number;
            /** @description waiting to start, running, or listening for late answers. */
            phase: string;
        };
        /** @description One answer of a scanned host. */
        Record: {
            /** @description The host that answered. */
            ip: string;
            /** @description The port it answered from. */
            port: number;
            /** @description tcp, udp, sctp, icmp or arp. */
            proto: string;
            /** @description Unix seconds. */
            time: number;
            /**
             * @description A port state or a banner.
             * @enum {string}
             */
            kind: "status" | "banner";
            /** @description open or closed, or up for an ARP answer; only for a port state. */
            status?: string;
            /** @description What the answer was, such as syn-ack; only for a port state. */
            reason?: string;
            /** @description Time to live of the answer; only for a port state. */
            ttl?: number;
            /** @description The protocol that the banner belongs to; only for a banner. */
            service?: string;
            /** @description Untrusted text sent by the scanned host. */
            banner?: string;
        };
        /** @description One step of a job or of a script. */
        Event: {
            /** @description Its number; each job and each script counts from 1. */
            seq: number;
            /** @description Unix milliseconds. */
            time: number;
            /**
             * @description What happened; missed says that older events are gone, print and call come from a script.
             * @enum {string}
             */
            type: "state" | "progress" | "record" | "log" | "missed" | "print" | "call";
            /** @description What the type calls for, such as a record or the progress. */
            data: Record<string, never>;
        };
        /** @description A scan that ended, with its records. */
        Finished: {
            job: components["schemas"]["Job"];
            /** @description The first 10000. */
            records: components["schemas"]["Record"][];
            /** @description More records exist; read them with jobs.results. */
            truncated: boolean;
        };
        /** @description A piece of a file that a scan wrote. */
        Artifact: {
            /** @description The file. */
            name: string;
            /** @description Bytes in the whole file. */
            size: number;
            /**
             * @description How content is written.
             * @enum {string}
             */
            encoding: "utf-8" | "base64";
            /** @description The piece. */
            content: string;
            /** @description Pass as `offset` for the next piece. */
            next: number | null;
        };
        /** @description What this server is and allows. */
        Status: {
            /** @description Always masscand. */
            name: string;
            /** @description Version of the server. */
            version: string;
            /** @description Version of the driven masscan. */
            masscan: string | null;
            /** @description Scans that transmit can be admitted. */
            ready: boolean;
            /** @description What is missing for that. */
            missing: string[];
            /** @description What the operator allows. */
            policy: {
                /** @description Ranges that may receive packets. */
                allow: string[];
                /** @description Most packets a second, over all jobs. */
                "max-rate": number;
                /** @description Most packets of one scan. */
                "max-packets": number;
                /** @description Most seconds of one scan. */
                "max-duration": number;
                /** @description Most scans at the same time. */
                "max-jobs": number;
                /** @description Most bytes of output of one scan. */
                "max-output": number;
                /** @description Whether a caller may send a Lua script. */
                "allow-scripts": boolean;
                /** @description Whether a caller may send a handler package; the operator's own install either way. */
                "allow-handlers": boolean;
                /** @description Whether the operator named a folder of handler packages, installed at start. */
                handlers: boolean;
                /** @description The rights a handler may have if its manifest asks for them (extend::rights). */
                "handler-rights": string[];
                /** @description A bearer token is required. */
                token: boolean;
                /** @description SHA-256 of this policy. */
                fingerprint: string;
            };
            /** @description How many jobs are in each state. */
            jobs: {
                [key: string]: number;
            };
            /** @description Where the source of this server is (AGPL-3.0). */
            source: string;
            /** @description What this process serves; null when the command line carries out one operation. */
            service: {
                /** @description The surfaces switched on. */
                surfaces: ("api" | "mcp" | "webmcp")[];
                /**
                 * @description How they are reached.
                 * @enum {string}
                 */
                transport: "http" | "stdio";
                /** @description The one address of all of them; null on standard streams. */
                address: string | null;
                /** @description The server was told to stop and takes no new scan. */
                stopping: boolean;
                /** @description SHA-256 of the contract this build carries. */
                contract: string;
            } | null;
            /** @description The masscan that does the scans, a process of its own for each. */
            worker: {
                /** @description It answers and this server can drive it. */
                available: boolean;
                /** @description Why it cannot be used. */
                reason: string | null;
                /** @description The operator named it, so the server is not ready without it. */
                required: boolean;
                /** @description Whether it may send raw packets, which every scan that transmits needs. null when this system gives no way to tell. */
                "raw-packets": boolean | null;
                /** @description What gives it that right, or what is missing. */
                how: string;
            };
            /** @description Options of a scan that apply when the caller leaves them out. */
            "job-defaults": Record<string, never>;
        };
        /** @description Why a request was refused or failed. */
        Error: {
            /** @description The refusal or the failure. */
            error: {
                /**
                 * @description What kind it is, for a program.
                 * @enum {string}
                 */
                code: "invalid_input" | "unauthorized" | "scope_denied" | "not_found" | "conflict" | "prerequisite_missing" | "failed" | "internal";
                /** @description What happened, for a person. */
                message: string;
                /** @description The same request may succeed later. */
                retry: boolean;
                /** @description Each part of it, such as each wrong field. */
                details: string[];
            };
        };
        /** @description A filter as tcpdump takes it, such as tcp src port 80. */
        Expression: string;
        /** @description The program as numbers, as tcpdump -ddd writes it and as iptables -m bpf takes it. */
        Bytecode: string;
        /**
         * @description What the packets start with; raw is an IP header.
         * @default ethernet
         * @enum {string}
         */
        Link: "ethernet" | "raw";
        /** @description A filter as a kernel loads it. */
        Program: {
            link: components["schemas"]["Link"];
            /** @description In the order of the program. */
            instructions: components["schemas"]["Instruction"][];
            bytecode: components["schemas"]["Bytecode"];
        };
        /** @description One instruction of a filter. */
        Instruction: {
            /** @description Its number, from 0. */
            pc: number;
            /** @description Its name. */
            op: string;
            /** @description What it works on. */
            arg: string;
            /** @description The line as tcpdump -d writes it. */
            text: string;
            /** @description Where the program may go on; of two the first is for yes. */
            next: number[];
            /** @description Its code. */
            code: number;
            /** @description Instructions to skip if it holds. */
            jt: number;
            /** @description Instructions to skip if not. */
            jf: number;
            /** @description Its constant. */
            k: number;
            /** @description First character of the part of the expression it came from, from 0. */
            from?: number;
            /** @description The character after that part. */
            to?: number;
        };
        /** @description The script, in Rhai. */
        Source: string;
        /** @description What the script finds in its constant params. */
        Params: Record<string, never>;
        /** @description A script that ended. */
        Ran: {
            /**
             * @description How it ended; interrupted means that its deadline passed.
             * @enum {string}
             */
            state: "succeeded" | "failed" | "interrupted";
            /** @description The value of its last expression, any JSON. */
            value: unknown;
            /** @description Why it did not succeed. */
            error: {
                /** @description What went wrong. */
                message: string;
                /** @description The refusal's code when an operation refused. */
                code: string | null;
                /** @description From 1. */
                line: number | null;
                /** @description From 1. */
                column: number | null;
            } | null;
            /** @description The lines it printed. */
            output: string[];
            /** @description It printed more than is kept. */
            truncated: boolean;
            /** @description The operations it carried out, in order. */
            calls: {
                /** @description The operation. */
                operation: string;
                /** @description Whether it was carried out. */
                ok: boolean;
                /** @description The code of its refusal. */
                error: string | null;
                /** @description Milliseconds it took. */
                ms: number;
            }[];
            /** @description Milliseconds the script took. */
            ms: number;
        };
        /** @description A capture session's id. */
        SessionId: string;
        /** @description A handler package's id, as its manifest says. */
        HandlerId: string;
        /** @description A handler's id, which stands for its active revision, or id@revision. */
        HandlerName: string;
        /** @description Settings for the handler; its manifest's config schema judges them. */
        HandlerConfig: Record<string, never>;
        /** @description A rule's name within its session. */
        RuleName: string;
        /** @description Rules, each with its own filter and handler; instead of handler and config. */
        CaptureRules: {
            name?: components["schemas"]["RuleName"];
            handler: components["schemas"]["HandlerName"];
            filter?: components["schemas"]["Expression"];
            config?: components["schemas"]["HandlerConfig"];
        }[];
        /** @description What the session's stream keeps at most; less than the server allows is taken, more is cut to it. */
        Retention: {
            /** @description Events kept. */
            events?: number;
            /** @description Bytes of events kept. */
            bytes?: number;
        };
        /** @description The id of a package in the operator's folder, or base64 of a package as extend::package::pack writes it. */
        PackageData: string;
        /** @description What a capture would run: the operator's filter, each rule's handler and input, and the typed graph of stages that serves them. */
        CapturePlan: {
            /** @description The operator's filter, applied before every rule's own. */
            filter: string | null;
            /** @description Each rule as it would run. */
            rules: Record<string, never>[];
            /** @description The stages and the edges between them; only what the handlers need. */
            plan: Record<string, never>;
            /** @description Every bound the session would keep. */
            limits: Record<string, never>;
        };
        /** @description A session that started, with what a reader needs to follow it. Nothing here changes while it runs. */
        CaptureStarted: {
            session: components["schemas"]["SessionId"];
            /** @description Where its packets come from. */
            source: string;
            /** @description The operator's filter, applied before every rule's own. */
            filter: string | null;
            /** @description Each rule with the handler revision, digest and generation it started with. */
            rules: Record<string, never>[];
            /** @description The stages and edges it runs. */
            plan: Record<string, never>;
            /** @description Every bound it keeps. */
            limits: Record<string, never>;
            /** @description How to read it - the first cursor, the operations that read it and what its journal keeps. */
            stream: Record<string, never>;
        };
        /** @description One capture session. */
        CaptureSession: {
            session: components["schemas"]["SessionId"];
            /**
             * @description Whether it still reads its source.
             * @enum {string}
             */
            state: "running" | "ended";
            /** @description Why it ended. */
            reason?: string | null;
            /** @description Where its packets come from. */
            source?: string;
            /** @description Unix milliseconds. */
            created?: number;
            /** @description The operator's filter. */
            filter?: string | null;
            /** @description Each rule with its active generation, what drains, and what it dropped. */
            rules: Record<string, never>[];
            /** @description What each stage did; every packet not passed on is counted once. */
            counters: Record<string, never>;
            /** @description What its source says it lost, as the source last said it: null where the source cannot know (a recording knows nothing of a kernel), never 0 in its place. Such a loss names no packet or flow; each rise starts a new epoch of the stream. */
            loss: {
                /** @description Packets the system received for this capture. */
                received: number | null;
                /** @description Dropped by the system because nobody read them in time. */
                kernel: number | null;
                /** @description Dropped by the interface or its driver. */
                interface: number | null;
            };
            /** @description The stages and edges it runs. */
            plan?: Record<string, never>;
            /** @description Every bound it keeps. */
            limits?: Record<string, never>;
            /** @description The first event held, the next one, and what the journal holds. */
            stream: Record<string, never>;
        };
        /** @description One read of a session's stream: events from the cursor on, where to go on, and what the journal no longer holds. */
        StreamPage: {
            session: components["schemas"]["SessionId"];
            /** @description Oldest first. Fields that came from a handler are untrusted text. */
            events: components["schemas"]["StreamEvent"][];
            /** @description Pass as cursor next time. */
            cursor: number;
            /** @description Events after the cursor asked for that the journal no longer holds. */
            gap: number;
            /** @description Events after these are there already. */
            more: boolean;
            /** @description The session still reads its source. */
            running: boolean;
        };
        /** @description One event of a session's stream, envelope masscan.event/v1. kind masscan.* is the runtime's own (session, reload, fault, gap, and refused in place of an event too long to keep); any other kind is what a handler said, and its fields are untrusted text. */
        StreamEvent: {
            /** @description Its place in the journal; a reader that sees one twice after a reconnect knows it is a repeat. */
            seq?: number;
            /** @description Milliseconds since 1970 when the journal kept it. */
            time?: number;
            /** @description What happened; masscan.* is the runtime's own, anything else a handler's word. */
            kind: string;
            /**
             * @description How much it matters, as the handler or the runtime judged it.
             * @enum {string}
             */
            severity: "info" | "notice" | "warning" | "alert";
            /** @description The rule whose handler said it. */
            rule?: string;
            /** @description The handler generation the work was admitted under. */
            generation?: number;
            /** @description The capture's loss epoch when it was said; it grows each time the source reported loss it cannot attribute. */
            epoch?: number;
            /** @description The record within the batch the handler was given. */
            record?: number | null;
            /** @description The capture's number of that record's packet (for a message, its last packet), the same however the capture was cut into batches. */
            packet?: number | null;
            /** @description What was said, as fields; a handler's are untrusted text, bounded by the event's size. */
            fields: Record<string, never>;
            /** @description Present and true on what a handler said. */
            untrusted?: boolean;
            /** @description Present and true on an event the reader said it already holds (stream.read held). */
            duplicate?: boolean;
        };
        /** @description A rule of a running session and the handler generations it holds. */
        Binding: {
            session: components["schemas"]["SessionId"];
            rule: components["schemas"]["RuleName"];
            /** @description The generation now active. */
            generation: number;
            /** @description The generation it replaced, which drains. */
            previous: number;
            /** @description The steps the new handler passed, in order, or [unchanged] when it already ran with the same settings. */
            steps: string[];
            /** @description Generations no work names any more, gone now. */
            retired: number[];
            /** @description The handler, its revision and digest. */
            bound: Record<string, never>;
        };
        /** @description One handler package with its revisions. */
        Extension: {
            id: components["schemas"]["HandlerId"];
            /** @description The revision new rules get. */
            active: number | null;
            /** @description Each kept revision with its digest and manifest. */
            revisions: Record<string, never>[];
            /** @description The revision of every activation, oldest first. */
            activations?: number[];
        };
        /** @description What a handler package's trial said: whether it passed, each fixture's outcome and the steps it went through. */
        Validation: {
            id: components["schemas"]["HandlerId"];
            /** @description SHA-256 of the package's code. */
            digest: string;
            /** @description It compiled and its fixtures said what they expect. */
            passed: boolean;
            /** @description Each fixture's outcome. */
            trial: Record<string, never>;
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    "scan.run": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: {
            content: {
                /**
                 * @example {
                 *       "range": [
                 *         "10.0.0.0/30"
                 *       ],
                 *       "ports": "80,443",
                 *       "offline": true,
                 *       "wait": 0
                 *     }
                 */
                "application/json": {
                    "deadline-seconds"?: components["schemas"]["Deadline"];
                    label?: components["schemas"]["Label"];
                    /**
                     * @description Addresses to scan: single, CIDR or first-last, IPv4 or IPv6.
                     * @example [
                     *       "10.0.0.0/30"
                     *     ]
                     */
                    range?: string[];
                    /**
                     * @description Ports to scan; U: and S: prefixes select UDP and SCTP.
                     * @example 80,443,U:53
                     */
                    ports?: string;
                    /**
                     * @description TCP ports to scan.
                     * @example 22,80
                     */
                    "tcp-ports"?: string;
                    /**
                     * @description UDP ports to scan.
                     * @example 53,161
                     */
                    "udp-ports"?: string;
                    /**
                     * @description Other IP protocol numbers to scan.
                     * @example 47
                     */
                    oprotos?: string;
                    /**
                     * @description The N most common ports; true means 20.
                     * @example 20
                     */
                    "top-ports"?: number | boolean;
                    /**
                     * @description Addresses never to scan, whatever the targets say.
                     * @example [
                     *       "10.0.0.1"
                     *     ]
                     */
                    exclude?: string[];
                    /**
                     * @description Ports never to scan.
                     * @example 25
                     */
                    "exclude-ports"?: string;
                    /**
                     * @description The content of a target file, one range per line.
                     * @example 10.0.0.0/31
                     */
                    includefile?: string;
                    /**
                     * @description The content of an exclusion file, one range per line.
                     * @example 10.0.0.1
                     */
                    excludefile?: string;
                    /**
                     * @description What an unprefixed port means: tcp, udp, sctp or another IP protocol.
                     * @example [
                     *       "udp"
                     *     ]
                     */
                    "scan-types"?: ("tcp" | "udp" | "sctp" | "oproto")[];
                    /**
                     * @description Send ICMP echo requests too.
                     * @example true
                     */
                    ping?: boolean;
                    /**
                     * @description ARP-scan the local segment instead of scanning ports.
                     * @example false
                     */
                    arpscan?: boolean;
                    /**
                     * @description Run one built-in vulnerability check.
                     * @example ntp-monlist
                     * @enum {string}
                     */
                    vuln?: "heartbleed" | "ticketbleed" | "poodle" | "sslv3" | "ntp-monlist";
                    /**
                     * @description Check TLS servers for Heartbleed.
                     * @example false
                     */
                    heartbleed?: boolean;
                    /**
                     * @description Check TLS servers for Ticketbleed.
                     * @example false
                     */
                    ticketbleed?: boolean;
                    /**
                     * @description Packets per second; the server's budget is the upper bound.
                     * @example 100
                     */
                    rate?: number;
                    /**
                     * @description Seconds to listen after the last packet; `forever` until the deadline.
                     * @example 0
                     */
                    wait?: number | "forever";
                    /**
                     * @description How often to repeat each probe.
                     * @example 0
                     */
                    retries?: number;
                    /**
                     * @description Seed of the scan order and the SYN cookies; `time` for the clock.
                     * @example 7
                     */
                    seed?: number | "time";
                    /**
                     * @description This scan's part of the whole, as 1/4.
                     * @example 1/2
                     */
                    shard?: string;
                    /**
                     * @description Start at this position of the permuted order.
                     * @example 0
                     */
                    "resume-index"?: number;
                    /**
                     * @description Stop after this many probes.
                     * @example 10
                     */
                    "resume-count"?: number;
                    /**
                     * @description Repeat the scan until the deadline or a cancel.
                     * @example false
                     */
                    infinite?: boolean;
                    /**
                     * @description Rounds of the permutation that orders the scan.
                     * @example 14
                     */
                    "blackrock-rounds"?: number;
                    /**
                     * @description Do everything except transmit.
                     * @example true
                     */
                    offline?: boolean;
                    /**
                     * @description Result format. `ndjson` is streamed as records; any other is kept as an artifact.
                     * @example ndjson
                     * @enum {string}
                     */
                    "output-format"?: "ndjson" | "json" | "xml" | "binary" | "grepable" | "list" | "unicornscan" | "certs" | "hostonly" | "none";
                    /**
                     * @description Port states to report.
                     * @example [
                     *       "open",
                     *       "closed"
                     *     ]
                     */
                    "output-show"?: ("open" | "closed" | "host" | "all")[];
                    /**
                     * @description Port states to leave out.
                     * @example [
                     *       "closed"
                     *     ]
                     */
                    "output-noshow"?: ("open" | "closed" | "host" | "all")[];
                    /**
                     * @description Report open ports only.
                     * @example true
                     */
                    "output-show-open"?: boolean;
                    /**
                     * Format: uri
                     * @description Stylesheet reference written into XML output.
                     * @example https://example.org/style.xsl
                     */
                    stylesheet?: string;
                    /**
                     * @description Write no stylesheet reference into XML output.
                     * @example false
                     */
                    "no-stylesheet"?: boolean;
                    /**
                     * @description Refer to nmap's public stylesheet in XML output.
                     * @example false
                     */
                    webxml?: boolean;
                    /**
                     * @description Start a new result file at this interval; needs a file format.
                     * @example hourly
                     */
                    rotate?: string;
                    /**
                     * @description Offset of the rotation from the hour.
                     * @example 5min
                     */
                    "rotate-offset"?: string;
                    /**
                     * @description Start a new result file at this size.
                     * @example 10m
                     */
                    "rotate-size"?: string;
                    /**
                     * @description Send results to a Redis server, IPv4 with an optional port; it must be inside the allowed scope.
                     * @example 10.0.0.9:6379
                     */
                    redis?: string;
                    /** @description Password of the Redis server; never stored in a record or a log. */
                    "redis-pwd"?: string;
                    /**
                     * @description Complete the connection and read what the service says.
                     * @example true
                     */
                    banners?: boolean;
                    /**
                     * @description Do not grab banners.
                     * @example false
                     */
                    nobanners?: boolean;
                    /**
                     * @description Report unparsed UDP answers as banners.
                     * @example false
                     */
                    rawudp?: boolean;
                    /**
                     * @description Only these banner protocols.
                     * @example [
                     *       "http"
                     *     ]
                     */
                    "banner-types"?: ("ssh1" | "ssh2" | "ssh" | "http" | "ftp" | "dns-ver" | "snmp" | "nbtstat" | "ssl" | "smtp" | "smb" | "pop" | "imap" | "x509" | "zeroaccess" | "title" | "html" | "ntp" | "vuln" | "heartbleed" | "ticketbleed" | "vnc-old" | "safe" | "memcached" | "scripting" | "versioning" | "coap" | "telnet" | "rdp" | "minecraft" | "vnc" | "vnc-info" | "isakmp")[];
                    /**
                     * @description Banner parts to keep.
                     * @example [
                     *       "html"
                     *     ]
                     */
                    capture?: ("cert" | "servername" | "html" | "heartbleed" | "ticketbleed")[];
                    /**
                     * @description Banner parts to drop.
                     * @example [
                     *       "cert"
                     *     ]
                     */
                    nocapture?: ("cert" | "servername" | "html" | "heartbleed" | "ticketbleed")[];
                    /**
                     * @description Seconds a banner connection may last.
                     * @example 30
                     */
                    "connection-timeout"?: number;
                    /**
                     * @description What to say first on every port.
                     * @example http
                     * @enum {string}
                     */
                    hello?: "ssl" | "smbv1" | "http";
                    /**
                     * @description Base64 of what to say first, per TCP port.
                     * @example [
                     *       {
                     *         "port": 80,
                     *         "data": "R0VUIC8gSFRUUC8xLjANCg0K"
                     *       }
                     *     ]
                     */
                    "hello-string"?: {
                        /** @description The TCP port that gets these bytes. */
                        port: number;
                        /** @description The bytes, in base64. */
                        data: string;
                    }[];
                    /**
                     * @description Base64 content of a file to send first, per TCP port.
                     * @example [
                     *       {
                     *         "port": 80,
                     *         "data": "R0VUIC8gSFRUUC8xLjANCg0K"
                     *       }
                     *     ]
                     */
                    "hello-file"?: {
                        /** @description The TCP port that gets these bytes. */
                        port: number;
                        /** @description The bytes, in base64. */
                        data: string;
                    }[];
                    /**
                     * @description Seconds to wait for the server to speak first.
                     * @example 2
                     */
                    "hello-timeout"?: number;
                    /**
                     * @description HTTP method.
                     * @example HEAD
                     */
                    "http-method"?: string;
                    /**
                     * @description HTTP request target.
                     * @example /status
                     */
                    "http-url"?: string;
                    /**
                     * @description HTTP version text.
                     * @example HTTP/1.1
                     */
                    "http-version"?: string;
                    /**
                     * @description HTTP Host header.
                     * @example example.org
                     */
                    "http-host"?: string;
                    /**
                     * @description HTTP User-Agent header.
                     * @example masscan-example
                     */
                    "http-user-agent"?: string;
                    /**
                     * @description Further HTTP headers, each `Name:value`.
                     * @example [
                     *       "Accept:text/html"
                     *     ]
                     */
                    "http-header"?: string[];
                    /**
                     * @description Names of HTTP headers to leave out; each removes the first field with that name.
                     * @example [
                     *       "User-Agent"
                     *     ]
                     */
                    "http-field-remove"?: string[];
                    /**
                     * @description HTTP cookies.
                     * @example [
                     *       "a=b"
                     *     ]
                     */
                    "http-cookie"?: string[];
                    /**
                     * @description HTTP request body.
                     * @example q=1
                     */
                    "http-payload"?: string;
                    /**
                     * @description IP time to live.
                     * @example 64
                     */
                    ttl?: number;
                    /**
                     * @description Send wrong checksums.
                     * @example false
                     */
                    badsum?: boolean;
                    /**
                     * @description TCP MSS option: a value, or true/false to add or remove it.
                     * @example 1460
                     */
                    "tcp-mss"?: number | boolean;
                    /**
                     * @description TCP window scale option: a value, or true/false.
                     * @example 3
                     */
                    "tcp-wscale"?: number | boolean;
                    /**
                     * @description TCP timestamp option: a value, or true/false.
                     * @example true
                     */
                    "tcp-tsecho"?: number | boolean;
                    /**
                     * @description TCP SACK-permitted option.
                     * @example true
                     */
                    "tcp-sackok"?: boolean;
                    /**
                     * @description Do not reset connections after a SYN-ACK.
                     * @example false
                     */
                    noreset?: boolean;
                    /**
                     * @description BPF filter for what is received, as tcpdump takes it; bpf.derive writes the one that fits a scan. Needs libpcap, not PF_RING.
                     * @example tcp
                     */
                    bpf?: string;
                    /**
                     * @description Network interfaces to send from.
                     * @example [
                     *       "eth0"
                     *     ]
                     */
                    adapter?: string[];
                    /**
                     * @description Source addresses, one entry per adapter.
                     * @example [
                     *       "10.0.0.9"
                     *     ]
                     */
                    "adapter-ip"?: string[];
                    /**
                     * @description Source port or a power-of-two range, one entry per adapter.
                     * @example [
                     *       "40000"
                     *     ]
                     */
                    "adapter-port"?: string[];
                    /**
                     * @description Source MAC addresses, one entry per adapter.
                     * @example [
                     *       "00-11-22-33-44-55"
                     *     ]
                     */
                    "adapter-mac"?: string[];
                    /**
                     * @description VLAN tags, one entry per adapter.
                     * @example [
                     *       10
                     *     ]
                     */
                    vlan?: number[];
                    /**
                     * @description Gateway MAC addresses, one entry per adapter.
                     * @example [
                     *       "66-55-44-33-22-11"
                     *     ]
                     */
                    "router-mac"?: string[];
                    /**
                     * @description Gateway MAC addresses for IPv4.
                     * @example [
                     *       "66-55-44-33-22-11"
                     *     ]
                     */
                    "router-mac-ipv4"?: string[];
                    /**
                     * @description Gateway MAC addresses for IPv6.
                     * @example [
                     *       "66-55-44-33-22-11"
                     *     ]
                     */
                    "router-mac-ipv6"?: string[];
                    /**
                     * @description Gateway IPv4 addresses whose MAC is resolved by ARP.
                     * @example [
                     *       "10.0.0.1"
                     *     ]
                     */
                    "router-ip"?: string[];
                    /**
                     * @description Use the PF_RING driver.
                     * @example false
                     */
                    pfring?: boolean;
                    /**
                     * @description Use the Windows send queue.
                     * @example false
                     */
                    sendq?: boolean;
                    /**
                     * @description The content of an nmap-payloads file.
                     * @example udp 9999 "x"
                     */
                    "nmap-payloads"?: string;
                    /**
                     * @description Base64 of a capture whose UDP payloads are used.
                     * @example 1MOyoQIABAAAAAAAAAAAAP//AAABAAAA
                     */
                    "pcap-payloads"?: string;
                    /**
                     * @description Keep the received packets as the artifact capture.pcap.
                     * @example false
                     */
                    "pcap-filename"?: boolean;
                    /**
                     * @description The content of a Lua script; it runs as the server's user, so the operator enables it with --allow-scripts.
                     * @example -- nothing
                     */
                    script?: string;
                    /**
                     * @description Log level; the lines arrive as log events.
                     * @example 1
                     */
                    verbosity?: number;
                    /**
                     * @description Log every packet.
                     * @example false
                     */
                    "packet-trace"?: boolean;
                    /**
                     * @description Log the user-mode TCP stack.
                     * @example false
                     */
                    "debug-tcp"?: boolean;
                };
            };
        };
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Finished"];
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "scan.start": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: {
            content: {
                /**
                 * @example {
                 *       "range": [
                 *         "10.0.0.0/30"
                 *       ],
                 *       "ports": "80",
                 *       "offline": true,
                 *       "wait": 0
                 *     }
                 */
                "application/json": {
                    "deadline-seconds"?: components["schemas"]["Deadline"];
                    label?: components["schemas"]["Label"];
                    /** @description The same key with the same input answers the same job; with another input it is a conflict. Secrets are not compared. */
                    "idempotency-key"?: string;
                    /**
                     * @description Addresses to scan: single, CIDR or first-last, IPv4 or IPv6.
                     * @example [
                     *       "10.0.0.0/30"
                     *     ]
                     */
                    range?: string[];
                    /**
                     * @description Ports to scan; U: and S: prefixes select UDP and SCTP.
                     * @example 80,443,U:53
                     */
                    ports?: string;
                    /**
                     * @description TCP ports to scan.
                     * @example 22,80
                     */
                    "tcp-ports"?: string;
                    /**
                     * @description UDP ports to scan.
                     * @example 53,161
                     */
                    "udp-ports"?: string;
                    /**
                     * @description Other IP protocol numbers to scan.
                     * @example 47
                     */
                    oprotos?: string;
                    /**
                     * @description The N most common ports; true means 20.
                     * @example 20
                     */
                    "top-ports"?: number | boolean;
                    /**
                     * @description Addresses never to scan, whatever the targets say.
                     * @example [
                     *       "10.0.0.1"
                     *     ]
                     */
                    exclude?: string[];
                    /**
                     * @description Ports never to scan.
                     * @example 25
                     */
                    "exclude-ports"?: string;
                    /**
                     * @description The content of a target file, one range per line.
                     * @example 10.0.0.0/31
                     */
                    includefile?: string;
                    /**
                     * @description The content of an exclusion file, one range per line.
                     * @example 10.0.0.1
                     */
                    excludefile?: string;
                    /**
                     * @description What an unprefixed port means: tcp, udp, sctp or another IP protocol.
                     * @example [
                     *       "udp"
                     *     ]
                     */
                    "scan-types"?: ("tcp" | "udp" | "sctp" | "oproto")[];
                    /**
                     * @description Send ICMP echo requests too.
                     * @example true
                     */
                    ping?: boolean;
                    /**
                     * @description ARP-scan the local segment instead of scanning ports.
                     * @example false
                     */
                    arpscan?: boolean;
                    /**
                     * @description Run one built-in vulnerability check.
                     * @example ntp-monlist
                     * @enum {string}
                     */
                    vuln?: "heartbleed" | "ticketbleed" | "poodle" | "sslv3" | "ntp-monlist";
                    /**
                     * @description Check TLS servers for Heartbleed.
                     * @example false
                     */
                    heartbleed?: boolean;
                    /**
                     * @description Check TLS servers for Ticketbleed.
                     * @example false
                     */
                    ticketbleed?: boolean;
                    /**
                     * @description Packets per second; the server's budget is the upper bound.
                     * @example 100
                     */
                    rate?: number;
                    /**
                     * @description Seconds to listen after the last packet; `forever` until the deadline.
                     * @example 0
                     */
                    wait?: number | "forever";
                    /**
                     * @description How often to repeat each probe.
                     * @example 0
                     */
                    retries?: number;
                    /**
                     * @description Seed of the scan order and the SYN cookies; `time` for the clock.
                     * @example 7
                     */
                    seed?: number | "time";
                    /**
                     * @description This scan's part of the whole, as 1/4.
                     * @example 1/2
                     */
                    shard?: string;
                    /**
                     * @description Start at this position of the permuted order.
                     * @example 0
                     */
                    "resume-index"?: number;
                    /**
                     * @description Stop after this many probes.
                     * @example 10
                     */
                    "resume-count"?: number;
                    /**
                     * @description Repeat the scan until the deadline or a cancel.
                     * @example false
                     */
                    infinite?: boolean;
                    /**
                     * @description Rounds of the permutation that orders the scan.
                     * @example 14
                     */
                    "blackrock-rounds"?: number;
                    /**
                     * @description Do everything except transmit.
                     * @example true
                     */
                    offline?: boolean;
                    /**
                     * @description Result format. `ndjson` is streamed as records; any other is kept as an artifact.
                     * @example ndjson
                     * @enum {string}
                     */
                    "output-format"?: "ndjson" | "json" | "xml" | "binary" | "grepable" | "list" | "unicornscan" | "certs" | "hostonly" | "none";
                    /**
                     * @description Port states to report.
                     * @example [
                     *       "open",
                     *       "closed"
                     *     ]
                     */
                    "output-show"?: ("open" | "closed" | "host" | "all")[];
                    /**
                     * @description Port states to leave out.
                     * @example [
                     *       "closed"
                     *     ]
                     */
                    "output-noshow"?: ("open" | "closed" | "host" | "all")[];
                    /**
                     * @description Report open ports only.
                     * @example true
                     */
                    "output-show-open"?: boolean;
                    /**
                     * Format: uri
                     * @description Stylesheet reference written into XML output.
                     * @example https://example.org/style.xsl
                     */
                    stylesheet?: string;
                    /**
                     * @description Write no stylesheet reference into XML output.
                     * @example false
                     */
                    "no-stylesheet"?: boolean;
                    /**
                     * @description Refer to nmap's public stylesheet in XML output.
                     * @example false
                     */
                    webxml?: boolean;
                    /**
                     * @description Start a new result file at this interval; needs a file format.
                     * @example hourly
                     */
                    rotate?: string;
                    /**
                     * @description Offset of the rotation from the hour.
                     * @example 5min
                     */
                    "rotate-offset"?: string;
                    /**
                     * @description Start a new result file at this size.
                     * @example 10m
                     */
                    "rotate-size"?: string;
                    /**
                     * @description Send results to a Redis server, IPv4 with an optional port; it must be inside the allowed scope.
                     * @example 10.0.0.9:6379
                     */
                    redis?: string;
                    /** @description Password of the Redis server; never stored in a record or a log. */
                    "redis-pwd"?: string;
                    /**
                     * @description Complete the connection and read what the service says.
                     * @example true
                     */
                    banners?: boolean;
                    /**
                     * @description Do not grab banners.
                     * @example false
                     */
                    nobanners?: boolean;
                    /**
                     * @description Report unparsed UDP answers as banners.
                     * @example false
                     */
                    rawudp?: boolean;
                    /**
                     * @description Only these banner protocols.
                     * @example [
                     *       "http"
                     *     ]
                     */
                    "banner-types"?: ("ssh1" | "ssh2" | "ssh" | "http" | "ftp" | "dns-ver" | "snmp" | "nbtstat" | "ssl" | "smtp" | "smb" | "pop" | "imap" | "x509" | "zeroaccess" | "title" | "html" | "ntp" | "vuln" | "heartbleed" | "ticketbleed" | "vnc-old" | "safe" | "memcached" | "scripting" | "versioning" | "coap" | "telnet" | "rdp" | "minecraft" | "vnc" | "vnc-info" | "isakmp")[];
                    /**
                     * @description Banner parts to keep.
                     * @example [
                     *       "html"
                     *     ]
                     */
                    capture?: ("cert" | "servername" | "html" | "heartbleed" | "ticketbleed")[];
                    /**
                     * @description Banner parts to drop.
                     * @example [
                     *       "cert"
                     *     ]
                     */
                    nocapture?: ("cert" | "servername" | "html" | "heartbleed" | "ticketbleed")[];
                    /**
                     * @description Seconds a banner connection may last.
                     * @example 30
                     */
                    "connection-timeout"?: number;
                    /**
                     * @description What to say first on every port.
                     * @example http
                     * @enum {string}
                     */
                    hello?: "ssl" | "smbv1" | "http";
                    /**
                     * @description Base64 of what to say first, per TCP port.
                     * @example [
                     *       {
                     *         "port": 80,
                     *         "data": "R0VUIC8gSFRUUC8xLjANCg0K"
                     *       }
                     *     ]
                     */
                    "hello-string"?: {
                        /** @description The TCP port that gets these bytes. */
                        port: number;
                        /** @description The bytes, in base64. */
                        data: string;
                    }[];
                    /**
                     * @description Base64 content of a file to send first, per TCP port.
                     * @example [
                     *       {
                     *         "port": 80,
                     *         "data": "R0VUIC8gSFRUUC8xLjANCg0K"
                     *       }
                     *     ]
                     */
                    "hello-file"?: {
                        /** @description The TCP port that gets these bytes. */
                        port: number;
                        /** @description The bytes, in base64. */
                        data: string;
                    }[];
                    /**
                     * @description Seconds to wait for the server to speak first.
                     * @example 2
                     */
                    "hello-timeout"?: number;
                    /**
                     * @description HTTP method.
                     * @example HEAD
                     */
                    "http-method"?: string;
                    /**
                     * @description HTTP request target.
                     * @example /status
                     */
                    "http-url"?: string;
                    /**
                     * @description HTTP version text.
                     * @example HTTP/1.1
                     */
                    "http-version"?: string;
                    /**
                     * @description HTTP Host header.
                     * @example example.org
                     */
                    "http-host"?: string;
                    /**
                     * @description HTTP User-Agent header.
                     * @example masscan-example
                     */
                    "http-user-agent"?: string;
                    /**
                     * @description Further HTTP headers, each `Name:value`.
                     * @example [
                     *       "Accept:text/html"
                     *     ]
                     */
                    "http-header"?: string[];
                    /**
                     * @description Names of HTTP headers to leave out; each removes the first field with that name.
                     * @example [
                     *       "User-Agent"
                     *     ]
                     */
                    "http-field-remove"?: string[];
                    /**
                     * @description HTTP cookies.
                     * @example [
                     *       "a=b"
                     *     ]
                     */
                    "http-cookie"?: string[];
                    /**
                     * @description HTTP request body.
                     * @example q=1
                     */
                    "http-payload"?: string;
                    /**
                     * @description IP time to live.
                     * @example 64
                     */
                    ttl?: number;
                    /**
                     * @description Send wrong checksums.
                     * @example false
                     */
                    badsum?: boolean;
                    /**
                     * @description TCP MSS option: a value, or true/false to add or remove it.
                     * @example 1460
                     */
                    "tcp-mss"?: number | boolean;
                    /**
                     * @description TCP window scale option: a value, or true/false.
                     * @example 3
                     */
                    "tcp-wscale"?: number | boolean;
                    /**
                     * @description TCP timestamp option: a value, or true/false.
                     * @example true
                     */
                    "tcp-tsecho"?: number | boolean;
                    /**
                     * @description TCP SACK-permitted option.
                     * @example true
                     */
                    "tcp-sackok"?: boolean;
                    /**
                     * @description Do not reset connections after a SYN-ACK.
                     * @example false
                     */
                    noreset?: boolean;
                    /**
                     * @description BPF filter for what is received, as tcpdump takes it; bpf.derive writes the one that fits a scan. Needs libpcap, not PF_RING.
                     * @example tcp
                     */
                    bpf?: string;
                    /**
                     * @description Network interfaces to send from.
                     * @example [
                     *       "eth0"
                     *     ]
                     */
                    adapter?: string[];
                    /**
                     * @description Source addresses, one entry per adapter.
                     * @example [
                     *       "10.0.0.9"
                     *     ]
                     */
                    "adapter-ip"?: string[];
                    /**
                     * @description Source port or a power-of-two range, one entry per adapter.
                     * @example [
                     *       "40000"
                     *     ]
                     */
                    "adapter-port"?: string[];
                    /**
                     * @description Source MAC addresses, one entry per adapter.
                     * @example [
                     *       "00-11-22-33-44-55"
                     *     ]
                     */
                    "adapter-mac"?: string[];
                    /**
                     * @description VLAN tags, one entry per adapter.
                     * @example [
                     *       10
                     *     ]
                     */
                    vlan?: number[];
                    /**
                     * @description Gateway MAC addresses, one entry per adapter.
                     * @example [
                     *       "66-55-44-33-22-11"
                     *     ]
                     */
                    "router-mac"?: string[];
                    /**
                     * @description Gateway MAC addresses for IPv4.
                     * @example [
                     *       "66-55-44-33-22-11"
                     *     ]
                     */
                    "router-mac-ipv4"?: string[];
                    /**
                     * @description Gateway MAC addresses for IPv6.
                     * @example [
                     *       "66-55-44-33-22-11"
                     *     ]
                     */
                    "router-mac-ipv6"?: string[];
                    /**
                     * @description Gateway IPv4 addresses whose MAC is resolved by ARP.
                     * @example [
                     *       "10.0.0.1"
                     *     ]
                     */
                    "router-ip"?: string[];
                    /**
                     * @description Use the PF_RING driver.
                     * @example false
                     */
                    pfring?: boolean;
                    /**
                     * @description Use the Windows send queue.
                     * @example false
                     */
                    sendq?: boolean;
                    /**
                     * @description The content of an nmap-payloads file.
                     * @example udp 9999 "x"
                     */
                    "nmap-payloads"?: string;
                    /**
                     * @description Base64 of a capture whose UDP payloads are used.
                     * @example 1MOyoQIABAAAAAAAAAAAAP//AAABAAAA
                     */
                    "pcap-payloads"?: string;
                    /**
                     * @description Keep the received packets as the artifact capture.pcap.
                     * @example false
                     */
                    "pcap-filename"?: boolean;
                    /**
                     * @description The content of a Lua script; it runs as the server's user, so the operator enables it with --allow-scripts.
                     * @example -- nothing
                     */
                    script?: string;
                    /**
                     * @description Log level; the lines arrive as log events.
                     * @example 1
                     */
                    verbosity?: number;
                    /**
                     * @description Log every packet.
                     * @example false
                     */
                    "packet-trace"?: boolean;
                    /**
                     * @description Log the user-mode TCP stack.
                     * @example false
                     */
                    "debug-tcp"?: boolean;
                };
            };
        };
        responses: {
            /** @description The answer. */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Job"];
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "scan.stream": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: {
            content: {
                /**
                 * @example {
                 *       "range": [
                 *         "10.0.0.0/30"
                 *       ],
                 *       "ports": "80",
                 *       "offline": true,
                 *       "wait": 0
                 *     }
                 */
                "application/json": {
                    "deadline-seconds"?: components["schemas"]["Deadline"];
                    label?: components["schemas"]["Label"];
                    /**
                     * @description Addresses to scan: single, CIDR or first-last, IPv4 or IPv6.
                     * @example [
                     *       "10.0.0.0/30"
                     *     ]
                     */
                    range?: string[];
                    /**
                     * @description Ports to scan; U: and S: prefixes select UDP and SCTP.
                     * @example 80,443,U:53
                     */
                    ports?: string;
                    /**
                     * @description TCP ports to scan.
                     * @example 22,80
                     */
                    "tcp-ports"?: string;
                    /**
                     * @description UDP ports to scan.
                     * @example 53,161
                     */
                    "udp-ports"?: string;
                    /**
                     * @description Other IP protocol numbers to scan.
                     * @example 47
                     */
                    oprotos?: string;
                    /**
                     * @description The N most common ports; true means 20.
                     * @example 20
                     */
                    "top-ports"?: number | boolean;
                    /**
                     * @description Addresses never to scan, whatever the targets say.
                     * @example [
                     *       "10.0.0.1"
                     *     ]
                     */
                    exclude?: string[];
                    /**
                     * @description Ports never to scan.
                     * @example 25
                     */
                    "exclude-ports"?: string;
                    /**
                     * @description The content of a target file, one range per line.
                     * @example 10.0.0.0/31
                     */
                    includefile?: string;
                    /**
                     * @description The content of an exclusion file, one range per line.
                     * @example 10.0.0.1
                     */
                    excludefile?: string;
                    /**
                     * @description What an unprefixed port means: tcp, udp, sctp or another IP protocol.
                     * @example [
                     *       "udp"
                     *     ]
                     */
                    "scan-types"?: ("tcp" | "udp" | "sctp" | "oproto")[];
                    /**
                     * @description Send ICMP echo requests too.
                     * @example true
                     */
                    ping?: boolean;
                    /**
                     * @description ARP-scan the local segment instead of scanning ports.
                     * @example false
                     */
                    arpscan?: boolean;
                    /**
                     * @description Run one built-in vulnerability check.
                     * @example ntp-monlist
                     * @enum {string}
                     */
                    vuln?: "heartbleed" | "ticketbleed" | "poodle" | "sslv3" | "ntp-monlist";
                    /**
                     * @description Check TLS servers for Heartbleed.
                     * @example false
                     */
                    heartbleed?: boolean;
                    /**
                     * @description Check TLS servers for Ticketbleed.
                     * @example false
                     */
                    ticketbleed?: boolean;
                    /**
                     * @description Packets per second; the server's budget is the upper bound.
                     * @example 100
                     */
                    rate?: number;
                    /**
                     * @description Seconds to listen after the last packet; `forever` until the deadline.
                     * @example 0
                     */
                    wait?: number | "forever";
                    /**
                     * @description How often to repeat each probe.
                     * @example 0
                     */
                    retries?: number;
                    /**
                     * @description Seed of the scan order and the SYN cookies; `time` for the clock.
                     * @example 7
                     */
                    seed?: number | "time";
                    /**
                     * @description This scan's part of the whole, as 1/4.
                     * @example 1/2
                     */
                    shard?: string;
                    /**
                     * @description Start at this position of the permuted order.
                     * @example 0
                     */
                    "resume-index"?: number;
                    /**
                     * @description Stop after this many probes.
                     * @example 10
                     */
                    "resume-count"?: number;
                    /**
                     * @description Repeat the scan until the deadline or a cancel.
                     * @example false
                     */
                    infinite?: boolean;
                    /**
                     * @description Rounds of the permutation that orders the scan.
                     * @example 14
                     */
                    "blackrock-rounds"?: number;
                    /**
                     * @description Do everything except transmit.
                     * @example true
                     */
                    offline?: boolean;
                    /**
                     * @description Result format. `ndjson` is streamed as records; any other is kept as an artifact.
                     * @example ndjson
                     * @enum {string}
                     */
                    "output-format"?: "ndjson" | "json" | "xml" | "binary" | "grepable" | "list" | "unicornscan" | "certs" | "hostonly" | "none";
                    /**
                     * @description Port states to report.
                     * @example [
                     *       "open",
                     *       "closed"
                     *     ]
                     */
                    "output-show"?: ("open" | "closed" | "host" | "all")[];
                    /**
                     * @description Port states to leave out.
                     * @example [
                     *       "closed"
                     *     ]
                     */
                    "output-noshow"?: ("open" | "closed" | "host" | "all")[];
                    /**
                     * @description Report open ports only.
                     * @example true
                     */
                    "output-show-open"?: boolean;
                    /**
                     * Format: uri
                     * @description Stylesheet reference written into XML output.
                     * @example https://example.org/style.xsl
                     */
                    stylesheet?: string;
                    /**
                     * @description Write no stylesheet reference into XML output.
                     * @example false
                     */
                    "no-stylesheet"?: boolean;
                    /**
                     * @description Refer to nmap's public stylesheet in XML output.
                     * @example false
                     */
                    webxml?: boolean;
                    /**
                     * @description Start a new result file at this interval; needs a file format.
                     * @example hourly
                     */
                    rotate?: string;
                    /**
                     * @description Offset of the rotation from the hour.
                     * @example 5min
                     */
                    "rotate-offset"?: string;
                    /**
                     * @description Start a new result file at this size.
                     * @example 10m
                     */
                    "rotate-size"?: string;
                    /**
                     * @description Send results to a Redis server, IPv4 with an optional port; it must be inside the allowed scope.
                     * @example 10.0.0.9:6379
                     */
                    redis?: string;
                    /** @description Password of the Redis server; never stored in a record or a log. */
                    "redis-pwd"?: string;
                    /**
                     * @description Complete the connection and read what the service says.
                     * @example true
                     */
                    banners?: boolean;
                    /**
                     * @description Do not grab banners.
                     * @example false
                     */
                    nobanners?: boolean;
                    /**
                     * @description Report unparsed UDP answers as banners.
                     * @example false
                     */
                    rawudp?: boolean;
                    /**
                     * @description Only these banner protocols.
                     * @example [
                     *       "http"
                     *     ]
                     */
                    "banner-types"?: ("ssh1" | "ssh2" | "ssh" | "http" | "ftp" | "dns-ver" | "snmp" | "nbtstat" | "ssl" | "smtp" | "smb" | "pop" | "imap" | "x509" | "zeroaccess" | "title" | "html" | "ntp" | "vuln" | "heartbleed" | "ticketbleed" | "vnc-old" | "safe" | "memcached" | "scripting" | "versioning" | "coap" | "telnet" | "rdp" | "minecraft" | "vnc" | "vnc-info" | "isakmp")[];
                    /**
                     * @description Banner parts to keep.
                     * @example [
                     *       "html"
                     *     ]
                     */
                    capture?: ("cert" | "servername" | "html" | "heartbleed" | "ticketbleed")[];
                    /**
                     * @description Banner parts to drop.
                     * @example [
                     *       "cert"
                     *     ]
                     */
                    nocapture?: ("cert" | "servername" | "html" | "heartbleed" | "ticketbleed")[];
                    /**
                     * @description Seconds a banner connection may last.
                     * @example 30
                     */
                    "connection-timeout"?: number;
                    /**
                     * @description What to say first on every port.
                     * @example http
                     * @enum {string}
                     */
                    hello?: "ssl" | "smbv1" | "http";
                    /**
                     * @description Base64 of what to say first, per TCP port.
                     * @example [
                     *       {
                     *         "port": 80,
                     *         "data": "R0VUIC8gSFRUUC8xLjANCg0K"
                     *       }
                     *     ]
                     */
                    "hello-string"?: {
                        /** @description The TCP port that gets these bytes. */
                        port: number;
                        /** @description The bytes, in base64. */
                        data: string;
                    }[];
                    /**
                     * @description Base64 content of a file to send first, per TCP port.
                     * @example [
                     *       {
                     *         "port": 80,
                     *         "data": "R0VUIC8gSFRUUC8xLjANCg0K"
                     *       }
                     *     ]
                     */
                    "hello-file"?: {
                        /** @description The TCP port that gets these bytes. */
                        port: number;
                        /** @description The bytes, in base64. */
                        data: string;
                    }[];
                    /**
                     * @description Seconds to wait for the server to speak first.
                     * @example 2
                     */
                    "hello-timeout"?: number;
                    /**
                     * @description HTTP method.
                     * @example HEAD
                     */
                    "http-method"?: string;
                    /**
                     * @description HTTP request target.
                     * @example /status
                     */
                    "http-url"?: string;
                    /**
                     * @description HTTP version text.
                     * @example HTTP/1.1
                     */
                    "http-version"?: string;
                    /**
                     * @description HTTP Host header.
                     * @example example.org
                     */
                    "http-host"?: string;
                    /**
                     * @description HTTP User-Agent header.
                     * @example masscan-example
                     */
                    "http-user-agent"?: string;
                    /**
                     * @description Further HTTP headers, each `Name:value`.
                     * @example [
                     *       "Accept:text/html"
                     *     ]
                     */
                    "http-header"?: string[];
                    /**
                     * @description Names of HTTP headers to leave out; each removes the first field with that name.
                     * @example [
                     *       "User-Agent"
                     *     ]
                     */
                    "http-field-remove"?: string[];
                    /**
                     * @description HTTP cookies.
                     * @example [
                     *       "a=b"
                     *     ]
                     */
                    "http-cookie"?: string[];
                    /**
                     * @description HTTP request body.
                     * @example q=1
                     */
                    "http-payload"?: string;
                    /**
                     * @description IP time to live.
                     * @example 64
                     */
                    ttl?: number;
                    /**
                     * @description Send wrong checksums.
                     * @example false
                     */
                    badsum?: boolean;
                    /**
                     * @description TCP MSS option: a value, or true/false to add or remove it.
                     * @example 1460
                     */
                    "tcp-mss"?: number | boolean;
                    /**
                     * @description TCP window scale option: a value, or true/false.
                     * @example 3
                     */
                    "tcp-wscale"?: number | boolean;
                    /**
                     * @description TCP timestamp option: a value, or true/false.
                     * @example true
                     */
                    "tcp-tsecho"?: number | boolean;
                    /**
                     * @description TCP SACK-permitted option.
                     * @example true
                     */
                    "tcp-sackok"?: boolean;
                    /**
                     * @description Do not reset connections after a SYN-ACK.
                     * @example false
                     */
                    noreset?: boolean;
                    /**
                     * @description BPF filter for what is received, as tcpdump takes it; bpf.derive writes the one that fits a scan. Needs libpcap, not PF_RING.
                     * @example tcp
                     */
                    bpf?: string;
                    /**
                     * @description Network interfaces to send from.
                     * @example [
                     *       "eth0"
                     *     ]
                     */
                    adapter?: string[];
                    /**
                     * @description Source addresses, one entry per adapter.
                     * @example [
                     *       "10.0.0.9"
                     *     ]
                     */
                    "adapter-ip"?: string[];
                    /**
                     * @description Source port or a power-of-two range, one entry per adapter.
                     * @example [
                     *       "40000"
                     *     ]
                     */
                    "adapter-port"?: string[];
                    /**
                     * @description Source MAC addresses, one entry per adapter.
                     * @example [
                     *       "00-11-22-33-44-55"
                     *     ]
                     */
                    "adapter-mac"?: string[];
                    /**
                     * @description VLAN tags, one entry per adapter.
                     * @example [
                     *       10
                     *     ]
                     */
                    vlan?: number[];
                    /**
                     * @description Gateway MAC addresses, one entry per adapter.
                     * @example [
                     *       "66-55-44-33-22-11"
                     *     ]
                     */
                    "router-mac"?: string[];
                    /**
                     * @description Gateway MAC addresses for IPv4.
                     * @example [
                     *       "66-55-44-33-22-11"
                     *     ]
                     */
                    "router-mac-ipv4"?: string[];
                    /**
                     * @description Gateway MAC addresses for IPv6.
                     * @example [
                     *       "66-55-44-33-22-11"
                     *     ]
                     */
                    "router-mac-ipv6"?: string[];
                    /**
                     * @description Gateway IPv4 addresses whose MAC is resolved by ARP.
                     * @example [
                     *       "10.0.0.1"
                     *     ]
                     */
                    "router-ip"?: string[];
                    /**
                     * @description Use the PF_RING driver.
                     * @example false
                     */
                    pfring?: boolean;
                    /**
                     * @description Use the Windows send queue.
                     * @example false
                     */
                    sendq?: boolean;
                    /**
                     * @description The content of an nmap-payloads file.
                     * @example udp 9999 "x"
                     */
                    "nmap-payloads"?: string;
                    /**
                     * @description Base64 of a capture whose UDP payloads are used.
                     * @example 1MOyoQIABAAAAAAAAAAAAP//AAABAAAA
                     */
                    "pcap-payloads"?: string;
                    /**
                     * @description Keep the received packets as the artifact capture.pcap.
                     * @example false
                     */
                    "pcap-filename"?: boolean;
                    /**
                     * @description The content of a Lua script; it runs as the server's user, so the operator enables it with --allow-scripts.
                     * @example -- nothing
                     */
                    script?: string;
                    /**
                     * @description Log level; the lines arrive as log events.
                     * @example 1
                     */
                    verbosity?: number;
                    /**
                     * @description Log every packet.
                     * @example false
                     */
                    "packet-trace"?: boolean;
                    /**
                     * @description Log the user-mode TCP stack.
                     * @example false
                     */
                    "debug-tcp"?: boolean;
                };
            };
        };
        responses: {
            /** @description Events named state, progress, record and log, then `done` with this value. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "text/event-stream": components["schemas"]["Finished"];
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "scan.plan": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: {
            content: {
                /**
                 * @example {
                 *       "range": [
                 *         "10.0.0.0/24"
                 *       ],
                 *       "ports": "1-1024",
                 *       "exclude": [
                 *         "10.0.0.1"
                 *       ]
                 *     }
                 */
                "application/json": {
                    /**
                     * @description Addresses to scan: single, CIDR or first-last, IPv4 or IPv6.
                     * @example [
                     *       "10.0.0.0/30"
                     *     ]
                     */
                    range?: string[];
                    /**
                     * @description Ports to scan; U: and S: prefixes select UDP and SCTP.
                     * @example 80,443,U:53
                     */
                    ports?: string;
                    /**
                     * @description TCP ports to scan.
                     * @example 22,80
                     */
                    "tcp-ports"?: string;
                    /**
                     * @description UDP ports to scan.
                     * @example 53,161
                     */
                    "udp-ports"?: string;
                    /**
                     * @description Other IP protocol numbers to scan.
                     * @example 47
                     */
                    oprotos?: string;
                    /**
                     * @description The N most common ports; true means 20.
                     * @example 20
                     */
                    "top-ports"?: number | boolean;
                    /**
                     * @description Addresses never to scan, whatever the targets say.
                     * @example [
                     *       "10.0.0.1"
                     *     ]
                     */
                    exclude?: string[];
                    /**
                     * @description Ports never to scan.
                     * @example 25
                     */
                    "exclude-ports"?: string;
                    /**
                     * @description The content of a target file, one range per line.
                     * @example 10.0.0.0/31
                     */
                    includefile?: string;
                    /**
                     * @description The content of an exclusion file, one range per line.
                     * @example 10.0.0.1
                     */
                    excludefile?: string;
                    /**
                     * @description What an unprefixed port means: tcp, udp, sctp or another IP protocol.
                     * @example [
                     *       "udp"
                     *     ]
                     */
                    "scan-types"?: ("tcp" | "udp" | "sctp" | "oproto")[];
                    /**
                     * @description Send ICMP echo requests too.
                     * @example true
                     */
                    ping?: boolean;
                    /**
                     * @description ARP-scan the local segment instead of scanning ports.
                     * @example false
                     */
                    arpscan?: boolean;
                    /**
                     * @description Run one built-in vulnerability check.
                     * @example ntp-monlist
                     * @enum {string}
                     */
                    vuln?: "heartbleed" | "ticketbleed" | "poodle" | "sslv3" | "ntp-monlist";
                    /**
                     * @description Check TLS servers for Heartbleed.
                     * @example false
                     */
                    heartbleed?: boolean;
                    /**
                     * @description Check TLS servers for Ticketbleed.
                     * @example false
                     */
                    ticketbleed?: boolean;
                    /**
                     * @description Packets per second; the server's budget is the upper bound.
                     * @example 100
                     */
                    rate?: number;
                    /**
                     * @description Seconds to listen after the last packet; `forever` until the deadline.
                     * @example 0
                     */
                    wait?: number | "forever";
                    /**
                     * @description How often to repeat each probe.
                     * @example 0
                     */
                    retries?: number;
                    /**
                     * @description Seed of the scan order and the SYN cookies; `time` for the clock.
                     * @example 7
                     */
                    seed?: number | "time";
                    /**
                     * @description This scan's part of the whole, as 1/4.
                     * @example 1/2
                     */
                    shard?: string;
                    /**
                     * @description Start at this position of the permuted order.
                     * @example 0
                     */
                    "resume-index"?: number;
                    /**
                     * @description Stop after this many probes.
                     * @example 10
                     */
                    "resume-count"?: number;
                    /**
                     * @description Repeat the scan until the deadline or a cancel.
                     * @example false
                     */
                    infinite?: boolean;
                    /**
                     * @description Rounds of the permutation that orders the scan.
                     * @example 14
                     */
                    "blackrock-rounds"?: number;
                    /**
                     * @description Do everything except transmit.
                     * @example true
                     */
                    offline?: boolean;
                    /**
                     * @description Result format. `ndjson` is streamed as records; any other is kept as an artifact.
                     * @example ndjson
                     * @enum {string}
                     */
                    "output-format"?: "ndjson" | "json" | "xml" | "binary" | "grepable" | "list" | "unicornscan" | "certs" | "hostonly" | "none";
                    /**
                     * @description Port states to report.
                     * @example [
                     *       "open",
                     *       "closed"
                     *     ]
                     */
                    "output-show"?: ("open" | "closed" | "host" | "all")[];
                    /**
                     * @description Port states to leave out.
                     * @example [
                     *       "closed"
                     *     ]
                     */
                    "output-noshow"?: ("open" | "closed" | "host" | "all")[];
                    /**
                     * @description Report open ports only.
                     * @example true
                     */
                    "output-show-open"?: boolean;
                    /**
                     * Format: uri
                     * @description Stylesheet reference written into XML output.
                     * @example https://example.org/style.xsl
                     */
                    stylesheet?: string;
                    /**
                     * @description Write no stylesheet reference into XML output.
                     * @example false
                     */
                    "no-stylesheet"?: boolean;
                    /**
                     * @description Refer to nmap's public stylesheet in XML output.
                     * @example false
                     */
                    webxml?: boolean;
                    /**
                     * @description Start a new result file at this interval; needs a file format.
                     * @example hourly
                     */
                    rotate?: string;
                    /**
                     * @description Offset of the rotation from the hour.
                     * @example 5min
                     */
                    "rotate-offset"?: string;
                    /**
                     * @description Start a new result file at this size.
                     * @example 10m
                     */
                    "rotate-size"?: string;
                    /**
                     * @description Send results to a Redis server, IPv4 with an optional port; it must be inside the allowed scope.
                     * @example 10.0.0.9:6379
                     */
                    redis?: string;
                    /** @description Password of the Redis server; never stored in a record or a log. */
                    "redis-pwd"?: string;
                    /**
                     * @description Complete the connection and read what the service says.
                     * @example true
                     */
                    banners?: boolean;
                    /**
                     * @description Do not grab banners.
                     * @example false
                     */
                    nobanners?: boolean;
                    /**
                     * @description Report unparsed UDP answers as banners.
                     * @example false
                     */
                    rawudp?: boolean;
                    /**
                     * @description Only these banner protocols.
                     * @example [
                     *       "http"
                     *     ]
                     */
                    "banner-types"?: ("ssh1" | "ssh2" | "ssh" | "http" | "ftp" | "dns-ver" | "snmp" | "nbtstat" | "ssl" | "smtp" | "smb" | "pop" | "imap" | "x509" | "zeroaccess" | "title" | "html" | "ntp" | "vuln" | "heartbleed" | "ticketbleed" | "vnc-old" | "safe" | "memcached" | "scripting" | "versioning" | "coap" | "telnet" | "rdp" | "minecraft" | "vnc" | "vnc-info" | "isakmp")[];
                    /**
                     * @description Banner parts to keep.
                     * @example [
                     *       "html"
                     *     ]
                     */
                    capture?: ("cert" | "servername" | "html" | "heartbleed" | "ticketbleed")[];
                    /**
                     * @description Banner parts to drop.
                     * @example [
                     *       "cert"
                     *     ]
                     */
                    nocapture?: ("cert" | "servername" | "html" | "heartbleed" | "ticketbleed")[];
                    /**
                     * @description Seconds a banner connection may last.
                     * @example 30
                     */
                    "connection-timeout"?: number;
                    /**
                     * @description What to say first on every port.
                     * @example http
                     * @enum {string}
                     */
                    hello?: "ssl" | "smbv1" | "http";
                    /**
                     * @description Base64 of what to say first, per TCP port.
                     * @example [
                     *       {
                     *         "port": 80,
                     *         "data": "R0VUIC8gSFRUUC8xLjANCg0K"
                     *       }
                     *     ]
                     */
                    "hello-string"?: {
                        /** @description The TCP port that gets these bytes. */
                        port: number;
                        /** @description The bytes, in base64. */
                        data: string;
                    }[];
                    /**
                     * @description Base64 content of a file to send first, per TCP port.
                     * @example [
                     *       {
                     *         "port": 80,
                     *         "data": "R0VUIC8gSFRUUC8xLjANCg0K"
                     *       }
                     *     ]
                     */
                    "hello-file"?: {
                        /** @description The TCP port that gets these bytes. */
                        port: number;
                        /** @description The bytes, in base64. */
                        data: string;
                    }[];
                    /**
                     * @description Seconds to wait for the server to speak first.
                     * @example 2
                     */
                    "hello-timeout"?: number;
                    /**
                     * @description HTTP method.
                     * @example HEAD
                     */
                    "http-method"?: string;
                    /**
                     * @description HTTP request target.
                     * @example /status
                     */
                    "http-url"?: string;
                    /**
                     * @description HTTP version text.
                     * @example HTTP/1.1
                     */
                    "http-version"?: string;
                    /**
                     * @description HTTP Host header.
                     * @example example.org
                     */
                    "http-host"?: string;
                    /**
                     * @description HTTP User-Agent header.
                     * @example masscan-example
                     */
                    "http-user-agent"?: string;
                    /**
                     * @description Further HTTP headers, each `Name:value`.
                     * @example [
                     *       "Accept:text/html"
                     *     ]
                     */
                    "http-header"?: string[];
                    /**
                     * @description Names of HTTP headers to leave out; each removes the first field with that name.
                     * @example [
                     *       "User-Agent"
                     *     ]
                     */
                    "http-field-remove"?: string[];
                    /**
                     * @description HTTP cookies.
                     * @example [
                     *       "a=b"
                     *     ]
                     */
                    "http-cookie"?: string[];
                    /**
                     * @description HTTP request body.
                     * @example q=1
                     */
                    "http-payload"?: string;
                    /**
                     * @description IP time to live.
                     * @example 64
                     */
                    ttl?: number;
                    /**
                     * @description Send wrong checksums.
                     * @example false
                     */
                    badsum?: boolean;
                    /**
                     * @description TCP MSS option: a value, or true/false to add or remove it.
                     * @example 1460
                     */
                    "tcp-mss"?: number | boolean;
                    /**
                     * @description TCP window scale option: a value, or true/false.
                     * @example 3
                     */
                    "tcp-wscale"?: number | boolean;
                    /**
                     * @description TCP timestamp option: a value, or true/false.
                     * @example true
                     */
                    "tcp-tsecho"?: number | boolean;
                    /**
                     * @description TCP SACK-permitted option.
                     * @example true
                     */
                    "tcp-sackok"?: boolean;
                    /**
                     * @description Do not reset connections after a SYN-ACK.
                     * @example false
                     */
                    noreset?: boolean;
                    /**
                     * @description BPF filter for what is received, as tcpdump takes it; bpf.derive writes the one that fits a scan. Needs libpcap, not PF_RING.
                     * @example tcp
                     */
                    bpf?: string;
                    /**
                     * @description Network interfaces to send from.
                     * @example [
                     *       "eth0"
                     *     ]
                     */
                    adapter?: string[];
                    /**
                     * @description Source addresses, one entry per adapter.
                     * @example [
                     *       "10.0.0.9"
                     *     ]
                     */
                    "adapter-ip"?: string[];
                    /**
                     * @description Source port or a power-of-two range, one entry per adapter.
                     * @example [
                     *       "40000"
                     *     ]
                     */
                    "adapter-port"?: string[];
                    /**
                     * @description Source MAC addresses, one entry per adapter.
                     * @example [
                     *       "00-11-22-33-44-55"
                     *     ]
                     */
                    "adapter-mac"?: string[];
                    /**
                     * @description VLAN tags, one entry per adapter.
                     * @example [
                     *       10
                     *     ]
                     */
                    vlan?: number[];
                    /**
                     * @description Gateway MAC addresses, one entry per adapter.
                     * @example [
                     *       "66-55-44-33-22-11"
                     *     ]
                     */
                    "router-mac"?: string[];
                    /**
                     * @description Gateway MAC addresses for IPv4.
                     * @example [
                     *       "66-55-44-33-22-11"
                     *     ]
                     */
                    "router-mac-ipv4"?: string[];
                    /**
                     * @description Gateway MAC addresses for IPv6.
                     * @example [
                     *       "66-55-44-33-22-11"
                     *     ]
                     */
                    "router-mac-ipv6"?: string[];
                    /**
                     * @description Gateway IPv4 addresses whose MAC is resolved by ARP.
                     * @example [
                     *       "10.0.0.1"
                     *     ]
                     */
                    "router-ip"?: string[];
                    /**
                     * @description Use the PF_RING driver.
                     * @example false
                     */
                    pfring?: boolean;
                    /**
                     * @description Use the Windows send queue.
                     * @example false
                     */
                    sendq?: boolean;
                    /**
                     * @description The content of an nmap-payloads file.
                     * @example udp 9999 "x"
                     */
                    "nmap-payloads"?: string;
                    /**
                     * @description Base64 of a capture whose UDP payloads are used.
                     * @example 1MOyoQIABAAAAAAAAAAAAP//AAABAAAA
                     */
                    "pcap-payloads"?: string;
                    /**
                     * @description Keep the received packets as the artifact capture.pcap.
                     * @example false
                     */
                    "pcap-filename"?: boolean;
                    /**
                     * @description The content of a Lua script; it runs as the server's user, so the operator enables it with --allow-scripts.
                     * @example -- nothing
                     */
                    script?: string;
                    /**
                     * @description Log level; the lines arrive as log events.
                     * @example 1
                     */
                    verbosity?: number;
                    /**
                     * @description Log every packet.
                     * @example false
                     */
                    "packet-trace"?: boolean;
                    /**
                     * @description Log the user-mode TCP stack.
                     * @example false
                     */
                    "debug-tcp"?: boolean;
                };
            };
        };
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Plan"];
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "scan.resume": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @example 20261218120000-0123456789ab */
                job: components["schemas"]["JobId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The answer. */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Job"];
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "targets.list": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: {
            content: {
                /**
                 * @example {
                 *       "range": [
                 *         "10.0.0.0/30"
                 *       ],
                 *       "ports": "80,U:53",
                 *       "seed": 7
                 *     }
                 */
                "application/json": {
                    /**
                     * @description Most targets to return.
                     * @default 100
                     */
                    limit?: number;
                    /**
                     * @description Addresses to scan: single, CIDR or first-last, IPv4 or IPv6.
                     * @example [
                     *       "10.0.0.0/30"
                     *     ]
                     */
                    range?: string[];
                    /**
                     * @description Ports to scan; U: and S: prefixes select UDP and SCTP.
                     * @example 80,443,U:53
                     */
                    ports?: string;
                    /**
                     * @description TCP ports to scan.
                     * @example 22,80
                     */
                    "tcp-ports"?: string;
                    /**
                     * @description UDP ports to scan.
                     * @example 53,161
                     */
                    "udp-ports"?: string;
                    /**
                     * @description Other IP protocol numbers to scan.
                     * @example 47
                     */
                    oprotos?: string;
                    /**
                     * @description The N most common ports; true means 20.
                     * @example 20
                     */
                    "top-ports"?: number | boolean;
                    /**
                     * @description Addresses never to scan, whatever the targets say.
                     * @example [
                     *       "10.0.0.1"
                     *     ]
                     */
                    exclude?: string[];
                    /**
                     * @description Ports never to scan.
                     * @example 25
                     */
                    "exclude-ports"?: string;
                    /**
                     * @description The content of a target file, one range per line.
                     * @example 10.0.0.0/31
                     */
                    includefile?: string;
                    /**
                     * @description The content of an exclusion file, one range per line.
                     * @example 10.0.0.1
                     */
                    excludefile?: string;
                    /**
                     * @description What an unprefixed port means: tcp, udp, sctp or another IP protocol.
                     * @example [
                     *       "udp"
                     *     ]
                     */
                    "scan-types"?: ("tcp" | "udp" | "sctp" | "oproto")[];
                    /**
                     * @description Send ICMP echo requests too.
                     * @example true
                     */
                    ping?: boolean;
                    /**
                     * @description ARP-scan the local segment instead of scanning ports.
                     * @example false
                     */
                    arpscan?: boolean;
                    /**
                     * @description Run one built-in vulnerability check.
                     * @example ntp-monlist
                     * @enum {string}
                     */
                    vuln?: "heartbleed" | "ticketbleed" | "poodle" | "sslv3" | "ntp-monlist";
                    /**
                     * @description Check TLS servers for Heartbleed.
                     * @example false
                     */
                    heartbleed?: boolean;
                    /**
                     * @description Check TLS servers for Ticketbleed.
                     * @example false
                     */
                    ticketbleed?: boolean;
                    /**
                     * @description Packets per second; the server's budget is the upper bound.
                     * @example 100
                     */
                    rate?: number;
                    /**
                     * @description Seconds to listen after the last packet; `forever` until the deadline.
                     * @example 0
                     */
                    wait?: number | "forever";
                    /**
                     * @description How often to repeat each probe.
                     * @example 0
                     */
                    retries?: number;
                    /**
                     * @description Seed of the scan order and the SYN cookies; `time` for the clock.
                     * @example 7
                     */
                    seed?: number | "time";
                    /**
                     * @description This scan's part of the whole, as 1/4.
                     * @example 1/2
                     */
                    shard?: string;
                    /**
                     * @description Start at this position of the permuted order.
                     * @example 0
                     */
                    "resume-index"?: number;
                    /**
                     * @description Stop after this many probes.
                     * @example 10
                     */
                    "resume-count"?: number;
                    /**
                     * @description Repeat the scan until the deadline or a cancel.
                     * @example false
                     */
                    infinite?: boolean;
                    /**
                     * @description Rounds of the permutation that orders the scan.
                     * @example 14
                     */
                    "blackrock-rounds"?: number;
                    /**
                     * @description Do everything except transmit.
                     * @example true
                     */
                    offline?: boolean;
                    /**
                     * @description Result format. `ndjson` is streamed as records; any other is kept as an artifact.
                     * @example ndjson
                     * @enum {string}
                     */
                    "output-format"?: "ndjson" | "json" | "xml" | "binary" | "grepable" | "list" | "unicornscan" | "certs" | "hostonly" | "none";
                    /**
                     * @description Port states to report.
                     * @example [
                     *       "open",
                     *       "closed"
                     *     ]
                     */
                    "output-show"?: ("open" | "closed" | "host" | "all")[];
                    /**
                     * @description Port states to leave out.
                     * @example [
                     *       "closed"
                     *     ]
                     */
                    "output-noshow"?: ("open" | "closed" | "host" | "all")[];
                    /**
                     * @description Report open ports only.
                     * @example true
                     */
                    "output-show-open"?: boolean;
                    /**
                     * Format: uri
                     * @description Stylesheet reference written into XML output.
                     * @example https://example.org/style.xsl
                     */
                    stylesheet?: string;
                    /**
                     * @description Write no stylesheet reference into XML output.
                     * @example false
                     */
                    "no-stylesheet"?: boolean;
                    /**
                     * @description Refer to nmap's public stylesheet in XML output.
                     * @example false
                     */
                    webxml?: boolean;
                    /**
                     * @description Start a new result file at this interval; needs a file format.
                     * @example hourly
                     */
                    rotate?: string;
                    /**
                     * @description Offset of the rotation from the hour.
                     * @example 5min
                     */
                    "rotate-offset"?: string;
                    /**
                     * @description Start a new result file at this size.
                     * @example 10m
                     */
                    "rotate-size"?: string;
                    /**
                     * @description Send results to a Redis server, IPv4 with an optional port; it must be inside the allowed scope.
                     * @example 10.0.0.9:6379
                     */
                    redis?: string;
                    /** @description Password of the Redis server; never stored in a record or a log. */
                    "redis-pwd"?: string;
                    /**
                     * @description Complete the connection and read what the service says.
                     * @example true
                     */
                    banners?: boolean;
                    /**
                     * @description Do not grab banners.
                     * @example false
                     */
                    nobanners?: boolean;
                    /**
                     * @description Report unparsed UDP answers as banners.
                     * @example false
                     */
                    rawudp?: boolean;
                    /**
                     * @description Only these banner protocols.
                     * @example [
                     *       "http"
                     *     ]
                     */
                    "banner-types"?: ("ssh1" | "ssh2" | "ssh" | "http" | "ftp" | "dns-ver" | "snmp" | "nbtstat" | "ssl" | "smtp" | "smb" | "pop" | "imap" | "x509" | "zeroaccess" | "title" | "html" | "ntp" | "vuln" | "heartbleed" | "ticketbleed" | "vnc-old" | "safe" | "memcached" | "scripting" | "versioning" | "coap" | "telnet" | "rdp" | "minecraft" | "vnc" | "vnc-info" | "isakmp")[];
                    /**
                     * @description Banner parts to keep.
                     * @example [
                     *       "html"
                     *     ]
                     */
                    capture?: ("cert" | "servername" | "html" | "heartbleed" | "ticketbleed")[];
                    /**
                     * @description Banner parts to drop.
                     * @example [
                     *       "cert"
                     *     ]
                     */
                    nocapture?: ("cert" | "servername" | "html" | "heartbleed" | "ticketbleed")[];
                    /**
                     * @description Seconds a banner connection may last.
                     * @example 30
                     */
                    "connection-timeout"?: number;
                    /**
                     * @description What to say first on every port.
                     * @example http
                     * @enum {string}
                     */
                    hello?: "ssl" | "smbv1" | "http";
                    /**
                     * @description Base64 of what to say first, per TCP port.
                     * @example [
                     *       {
                     *         "port": 80,
                     *         "data": "R0VUIC8gSFRUUC8xLjANCg0K"
                     *       }
                     *     ]
                     */
                    "hello-string"?: {
                        /** @description The TCP port that gets these bytes. */
                        port: number;
                        /** @description The bytes, in base64. */
                        data: string;
                    }[];
                    /**
                     * @description Base64 content of a file to send first, per TCP port.
                     * @example [
                     *       {
                     *         "port": 80,
                     *         "data": "R0VUIC8gSFRUUC8xLjANCg0K"
                     *       }
                     *     ]
                     */
                    "hello-file"?: {
                        /** @description The TCP port that gets these bytes. */
                        port: number;
                        /** @description The bytes, in base64. */
                        data: string;
                    }[];
                    /**
                     * @description Seconds to wait for the server to speak first.
                     * @example 2
                     */
                    "hello-timeout"?: number;
                    /**
                     * @description HTTP method.
                     * @example HEAD
                     */
                    "http-method"?: string;
                    /**
                     * @description HTTP request target.
                     * @example /status
                     */
                    "http-url"?: string;
                    /**
                     * @description HTTP version text.
                     * @example HTTP/1.1
                     */
                    "http-version"?: string;
                    /**
                     * @description HTTP Host header.
                     * @example example.org
                     */
                    "http-host"?: string;
                    /**
                     * @description HTTP User-Agent header.
                     * @example masscan-example
                     */
                    "http-user-agent"?: string;
                    /**
                     * @description Further HTTP headers, each `Name:value`.
                     * @example [
                     *       "Accept:text/html"
                     *     ]
                     */
                    "http-header"?: string[];
                    /**
                     * @description Names of HTTP headers to leave out; each removes the first field with that name.
                     * @example [
                     *       "User-Agent"
                     *     ]
                     */
                    "http-field-remove"?: string[];
                    /**
                     * @description HTTP cookies.
                     * @example [
                     *       "a=b"
                     *     ]
                     */
                    "http-cookie"?: string[];
                    /**
                     * @description HTTP request body.
                     * @example q=1
                     */
                    "http-payload"?: string;
                    /**
                     * @description IP time to live.
                     * @example 64
                     */
                    ttl?: number;
                    /**
                     * @description Send wrong checksums.
                     * @example false
                     */
                    badsum?: boolean;
                    /**
                     * @description TCP MSS option: a value, or true/false to add or remove it.
                     * @example 1460
                     */
                    "tcp-mss"?: number | boolean;
                    /**
                     * @description TCP window scale option: a value, or true/false.
                     * @example 3
                     */
                    "tcp-wscale"?: number | boolean;
                    /**
                     * @description TCP timestamp option: a value, or true/false.
                     * @example true
                     */
                    "tcp-tsecho"?: number | boolean;
                    /**
                     * @description TCP SACK-permitted option.
                     * @example true
                     */
                    "tcp-sackok"?: boolean;
                    /**
                     * @description Do not reset connections after a SYN-ACK.
                     * @example false
                     */
                    noreset?: boolean;
                    /**
                     * @description BPF filter for what is received, as tcpdump takes it; bpf.derive writes the one that fits a scan. Needs libpcap, not PF_RING.
                     * @example tcp
                     */
                    bpf?: string;
                    /**
                     * @description Network interfaces to send from.
                     * @example [
                     *       "eth0"
                     *     ]
                     */
                    adapter?: string[];
                    /**
                     * @description Source addresses, one entry per adapter.
                     * @example [
                     *       "10.0.0.9"
                     *     ]
                     */
                    "adapter-ip"?: string[];
                    /**
                     * @description Source port or a power-of-two range, one entry per adapter.
                     * @example [
                     *       "40000"
                     *     ]
                     */
                    "adapter-port"?: string[];
                    /**
                     * @description Source MAC addresses, one entry per adapter.
                     * @example [
                     *       "00-11-22-33-44-55"
                     *     ]
                     */
                    "adapter-mac"?: string[];
                    /**
                     * @description VLAN tags, one entry per adapter.
                     * @example [
                     *       10
                     *     ]
                     */
                    vlan?: number[];
                    /**
                     * @description Gateway MAC addresses, one entry per adapter.
                     * @example [
                     *       "66-55-44-33-22-11"
                     *     ]
                     */
                    "router-mac"?: string[];
                    /**
                     * @description Gateway MAC addresses for IPv4.
                     * @example [
                     *       "66-55-44-33-22-11"
                     *     ]
                     */
                    "router-mac-ipv4"?: string[];
                    /**
                     * @description Gateway MAC addresses for IPv6.
                     * @example [
                     *       "66-55-44-33-22-11"
                     *     ]
                     */
                    "router-mac-ipv6"?: string[];
                    /**
                     * @description Gateway IPv4 addresses whose MAC is resolved by ARP.
                     * @example [
                     *       "10.0.0.1"
                     *     ]
                     */
                    "router-ip"?: string[];
                    /**
                     * @description Use the PF_RING driver.
                     * @example false
                     */
                    pfring?: boolean;
                    /**
                     * @description Use the Windows send queue.
                     * @example false
                     */
                    sendq?: boolean;
                    /**
                     * @description The content of an nmap-payloads file.
                     * @example udp 9999 "x"
                     */
                    "nmap-payloads"?: string;
                    /**
                     * @description Base64 of a capture whose UDP payloads are used.
                     * @example 1MOyoQIABAAAAAAAAAAAAP//AAABAAAA
                     */
                    "pcap-payloads"?: string;
                    /**
                     * @description Keep the received packets as the artifact capture.pcap.
                     * @example false
                     */
                    "pcap-filename"?: boolean;
                    /**
                     * @description The content of a Lua script; it runs as the server's user, so the operator enables it with --allow-scripts.
                     * @example -- nothing
                     */
                    script?: string;
                    /**
                     * @description Log level; the lines arrive as log events.
                     * @example 1
                     */
                    verbosity?: number;
                    /**
                     * @description Log every packet.
                     * @example false
                     */
                    "packet-trace"?: boolean;
                    /**
                     * @description Log the user-mode TCP stack.
                     * @example false
                     */
                    "debug-tcp"?: boolean;
                };
            };
        };
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @description In the order of the scan. */
                        targets: components["schemas"]["Target"][];
                        /** @description More targets follow. */
                        truncated: boolean;
                    };
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "targets.ranges": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: {
            content: {
                /**
                 * @example {
                 *       "range": [
                 *         "10.0.0.0/25",
                 *         "10.0.0.128/25"
                 *       ]
                 *     }
                 */
                "application/json": {
                    /**
                     * @description Addresses to scan: single, CIDR or first-last, IPv4 or IPv6.
                     * @example [
                     *       "10.0.0.0/30"
                     *     ]
                     */
                    range?: string[];
                    /**
                     * @description Ports to scan; U: and S: prefixes select UDP and SCTP.
                     * @example 80,443,U:53
                     */
                    ports?: string;
                    /**
                     * @description TCP ports to scan.
                     * @example 22,80
                     */
                    "tcp-ports"?: string;
                    /**
                     * @description UDP ports to scan.
                     * @example 53,161
                     */
                    "udp-ports"?: string;
                    /**
                     * @description Other IP protocol numbers to scan.
                     * @example 47
                     */
                    oprotos?: string;
                    /**
                     * @description The N most common ports; true means 20.
                     * @example 20
                     */
                    "top-ports"?: number | boolean;
                    /**
                     * @description Addresses never to scan, whatever the targets say.
                     * @example [
                     *       "10.0.0.1"
                     *     ]
                     */
                    exclude?: string[];
                    /**
                     * @description Ports never to scan.
                     * @example 25
                     */
                    "exclude-ports"?: string;
                    /**
                     * @description The content of a target file, one range per line.
                     * @example 10.0.0.0/31
                     */
                    includefile?: string;
                    /**
                     * @description The content of an exclusion file, one range per line.
                     * @example 10.0.0.1
                     */
                    excludefile?: string;
                    /**
                     * @description What an unprefixed port means: tcp, udp, sctp or another IP protocol.
                     * @example [
                     *       "udp"
                     *     ]
                     */
                    "scan-types"?: ("tcp" | "udp" | "sctp" | "oproto")[];
                    /**
                     * @description Send ICMP echo requests too.
                     * @example true
                     */
                    ping?: boolean;
                    /**
                     * @description ARP-scan the local segment instead of scanning ports.
                     * @example false
                     */
                    arpscan?: boolean;
                    /**
                     * @description Run one built-in vulnerability check.
                     * @example ntp-monlist
                     * @enum {string}
                     */
                    vuln?: "heartbleed" | "ticketbleed" | "poodle" | "sslv3" | "ntp-monlist";
                    /**
                     * @description Check TLS servers for Heartbleed.
                     * @example false
                     */
                    heartbleed?: boolean;
                    /**
                     * @description Check TLS servers for Ticketbleed.
                     * @example false
                     */
                    ticketbleed?: boolean;
                    /**
                     * @description Packets per second; the server's budget is the upper bound.
                     * @example 100
                     */
                    rate?: number;
                    /**
                     * @description Seconds to listen after the last packet; `forever` until the deadline.
                     * @example 0
                     */
                    wait?: number | "forever";
                    /**
                     * @description How often to repeat each probe.
                     * @example 0
                     */
                    retries?: number;
                    /**
                     * @description Seed of the scan order and the SYN cookies; `time` for the clock.
                     * @example 7
                     */
                    seed?: number | "time";
                    /**
                     * @description This scan's part of the whole, as 1/4.
                     * @example 1/2
                     */
                    shard?: string;
                    /**
                     * @description Start at this position of the permuted order.
                     * @example 0
                     */
                    "resume-index"?: number;
                    /**
                     * @description Stop after this many probes.
                     * @example 10
                     */
                    "resume-count"?: number;
                    /**
                     * @description Repeat the scan until the deadline or a cancel.
                     * @example false
                     */
                    infinite?: boolean;
                    /**
                     * @description Rounds of the permutation that orders the scan.
                     * @example 14
                     */
                    "blackrock-rounds"?: number;
                    /**
                     * @description Do everything except transmit.
                     * @example true
                     */
                    offline?: boolean;
                    /**
                     * @description Result format. `ndjson` is streamed as records; any other is kept as an artifact.
                     * @example ndjson
                     * @enum {string}
                     */
                    "output-format"?: "ndjson" | "json" | "xml" | "binary" | "grepable" | "list" | "unicornscan" | "certs" | "hostonly" | "none";
                    /**
                     * @description Port states to report.
                     * @example [
                     *       "open",
                     *       "closed"
                     *     ]
                     */
                    "output-show"?: ("open" | "closed" | "host" | "all")[];
                    /**
                     * @description Port states to leave out.
                     * @example [
                     *       "closed"
                     *     ]
                     */
                    "output-noshow"?: ("open" | "closed" | "host" | "all")[];
                    /**
                     * @description Report open ports only.
                     * @example true
                     */
                    "output-show-open"?: boolean;
                    /**
                     * Format: uri
                     * @description Stylesheet reference written into XML output.
                     * @example https://example.org/style.xsl
                     */
                    stylesheet?: string;
                    /**
                     * @description Write no stylesheet reference into XML output.
                     * @example false
                     */
                    "no-stylesheet"?: boolean;
                    /**
                     * @description Refer to nmap's public stylesheet in XML output.
                     * @example false
                     */
                    webxml?: boolean;
                    /**
                     * @description Start a new result file at this interval; needs a file format.
                     * @example hourly
                     */
                    rotate?: string;
                    /**
                     * @description Offset of the rotation from the hour.
                     * @example 5min
                     */
                    "rotate-offset"?: string;
                    /**
                     * @description Start a new result file at this size.
                     * @example 10m
                     */
                    "rotate-size"?: string;
                    /**
                     * @description Send results to a Redis server, IPv4 with an optional port; it must be inside the allowed scope.
                     * @example 10.0.0.9:6379
                     */
                    redis?: string;
                    /** @description Password of the Redis server; never stored in a record or a log. */
                    "redis-pwd"?: string;
                    /**
                     * @description Complete the connection and read what the service says.
                     * @example true
                     */
                    banners?: boolean;
                    /**
                     * @description Do not grab banners.
                     * @example false
                     */
                    nobanners?: boolean;
                    /**
                     * @description Report unparsed UDP answers as banners.
                     * @example false
                     */
                    rawudp?: boolean;
                    /**
                     * @description Only these banner protocols.
                     * @example [
                     *       "http"
                     *     ]
                     */
                    "banner-types"?: ("ssh1" | "ssh2" | "ssh" | "http" | "ftp" | "dns-ver" | "snmp" | "nbtstat" | "ssl" | "smtp" | "smb" | "pop" | "imap" | "x509" | "zeroaccess" | "title" | "html" | "ntp" | "vuln" | "heartbleed" | "ticketbleed" | "vnc-old" | "safe" | "memcached" | "scripting" | "versioning" | "coap" | "telnet" | "rdp" | "minecraft" | "vnc" | "vnc-info" | "isakmp")[];
                    /**
                     * @description Banner parts to keep.
                     * @example [
                     *       "html"
                     *     ]
                     */
                    capture?: ("cert" | "servername" | "html" | "heartbleed" | "ticketbleed")[];
                    /**
                     * @description Banner parts to drop.
                     * @example [
                     *       "cert"
                     *     ]
                     */
                    nocapture?: ("cert" | "servername" | "html" | "heartbleed" | "ticketbleed")[];
                    /**
                     * @description Seconds a banner connection may last.
                     * @example 30
                     */
                    "connection-timeout"?: number;
                    /**
                     * @description What to say first on every port.
                     * @example http
                     * @enum {string}
                     */
                    hello?: "ssl" | "smbv1" | "http";
                    /**
                     * @description Base64 of what to say first, per TCP port.
                     * @example [
                     *       {
                     *         "port": 80,
                     *         "data": "R0VUIC8gSFRUUC8xLjANCg0K"
                     *       }
                     *     ]
                     */
                    "hello-string"?: {
                        /** @description The TCP port that gets these bytes. */
                        port: number;
                        /** @description The bytes, in base64. */
                        data: string;
                    }[];
                    /**
                     * @description Base64 content of a file to send first, per TCP port.
                     * @example [
                     *       {
                     *         "port": 80,
                     *         "data": "R0VUIC8gSFRUUC8xLjANCg0K"
                     *       }
                     *     ]
                     */
                    "hello-file"?: {
                        /** @description The TCP port that gets these bytes. */
                        port: number;
                        /** @description The bytes, in base64. */
                        data: string;
                    }[];
                    /**
                     * @description Seconds to wait for the server to speak first.
                     * @example 2
                     */
                    "hello-timeout"?: number;
                    /**
                     * @description HTTP method.
                     * @example HEAD
                     */
                    "http-method"?: string;
                    /**
                     * @description HTTP request target.
                     * @example /status
                     */
                    "http-url"?: string;
                    /**
                     * @description HTTP version text.
                     * @example HTTP/1.1
                     */
                    "http-version"?: string;
                    /**
                     * @description HTTP Host header.
                     * @example example.org
                     */
                    "http-host"?: string;
                    /**
                     * @description HTTP User-Agent header.
                     * @example masscan-example
                     */
                    "http-user-agent"?: string;
                    /**
                     * @description Further HTTP headers, each `Name:value`.
                     * @example [
                     *       "Accept:text/html"
                     *     ]
                     */
                    "http-header"?: string[];
                    /**
                     * @description Names of HTTP headers to leave out; each removes the first field with that name.
                     * @example [
                     *       "User-Agent"
                     *     ]
                     */
                    "http-field-remove"?: string[];
                    /**
                     * @description HTTP cookies.
                     * @example [
                     *       "a=b"
                     *     ]
                     */
                    "http-cookie"?: string[];
                    /**
                     * @description HTTP request body.
                     * @example q=1
                     */
                    "http-payload"?: string;
                    /**
                     * @description IP time to live.
                     * @example 64
                     */
                    ttl?: number;
                    /**
                     * @description Send wrong checksums.
                     * @example false
                     */
                    badsum?: boolean;
                    /**
                     * @description TCP MSS option: a value, or true/false to add or remove it.
                     * @example 1460
                     */
                    "tcp-mss"?: number | boolean;
                    /**
                     * @description TCP window scale option: a value, or true/false.
                     * @example 3
                     */
                    "tcp-wscale"?: number | boolean;
                    /**
                     * @description TCP timestamp option: a value, or true/false.
                     * @example true
                     */
                    "tcp-tsecho"?: number | boolean;
                    /**
                     * @description TCP SACK-permitted option.
                     * @example true
                     */
                    "tcp-sackok"?: boolean;
                    /**
                     * @description Do not reset connections after a SYN-ACK.
                     * @example false
                     */
                    noreset?: boolean;
                    /**
                     * @description BPF filter for what is received, as tcpdump takes it; bpf.derive writes the one that fits a scan. Needs libpcap, not PF_RING.
                     * @example tcp
                     */
                    bpf?: string;
                    /**
                     * @description Network interfaces to send from.
                     * @example [
                     *       "eth0"
                     *     ]
                     */
                    adapter?: string[];
                    /**
                     * @description Source addresses, one entry per adapter.
                     * @example [
                     *       "10.0.0.9"
                     *     ]
                     */
                    "adapter-ip"?: string[];
                    /**
                     * @description Source port or a power-of-two range, one entry per adapter.
                     * @example [
                     *       "40000"
                     *     ]
                     */
                    "adapter-port"?: string[];
                    /**
                     * @description Source MAC addresses, one entry per adapter.
                     * @example [
                     *       "00-11-22-33-44-55"
                     *     ]
                     */
                    "adapter-mac"?: string[];
                    /**
                     * @description VLAN tags, one entry per adapter.
                     * @example [
                     *       10
                     *     ]
                     */
                    vlan?: number[];
                    /**
                     * @description Gateway MAC addresses, one entry per adapter.
                     * @example [
                     *       "66-55-44-33-22-11"
                     *     ]
                     */
                    "router-mac"?: string[];
                    /**
                     * @description Gateway MAC addresses for IPv4.
                     * @example [
                     *       "66-55-44-33-22-11"
                     *     ]
                     */
                    "router-mac-ipv4"?: string[];
                    /**
                     * @description Gateway MAC addresses for IPv6.
                     * @example [
                     *       "66-55-44-33-22-11"
                     *     ]
                     */
                    "router-mac-ipv6"?: string[];
                    /**
                     * @description Gateway IPv4 addresses whose MAC is resolved by ARP.
                     * @example [
                     *       "10.0.0.1"
                     *     ]
                     */
                    "router-ip"?: string[];
                    /**
                     * @description Use the PF_RING driver.
                     * @example false
                     */
                    pfring?: boolean;
                    /**
                     * @description Use the Windows send queue.
                     * @example false
                     */
                    sendq?: boolean;
                    /**
                     * @description The content of an nmap-payloads file.
                     * @example udp 9999 "x"
                     */
                    "nmap-payloads"?: string;
                    /**
                     * @description Base64 of a capture whose UDP payloads are used.
                     * @example 1MOyoQIABAAAAAAAAAAAAP//AAABAAAA
                     */
                    "pcap-payloads"?: string;
                    /**
                     * @description Keep the received packets as the artifact capture.pcap.
                     * @example false
                     */
                    "pcap-filename"?: boolean;
                    /**
                     * @description The content of a Lua script; it runs as the server's user, so the operator enables it with --allow-scripts.
                     * @example -- nothing
                     */
                    script?: string;
                    /**
                     * @description Log level; the lines arrive as log events.
                     * @example 1
                     */
                    verbosity?: number;
                    /**
                     * @description Log every packet.
                     * @example false
                     */
                    "packet-trace"?: boolean;
                    /**
                     * @description Log the user-mode TCP stack.
                     * @example false
                     */
                    "debug-tcp"?: boolean;
                };
            };
        };
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Ranges"];
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "targets.cidr": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: {
            content: {
                /**
                 * @example {
                 *       "range": [
                 *         "10.0.0.0/24"
                 *       ],
                 *       "exclude": [
                 *         "10.0.0.0"
                 *       ]
                 *     }
                 */
                "application/json": {
                    /**
                     * @description Addresses to scan: single, CIDR or first-last, IPv4 or IPv6.
                     * @example [
                     *       "10.0.0.0/30"
                     *     ]
                     */
                    range?: string[];
                    /**
                     * @description Ports to scan; U: and S: prefixes select UDP and SCTP.
                     * @example 80,443,U:53
                     */
                    ports?: string;
                    /**
                     * @description TCP ports to scan.
                     * @example 22,80
                     */
                    "tcp-ports"?: string;
                    /**
                     * @description UDP ports to scan.
                     * @example 53,161
                     */
                    "udp-ports"?: string;
                    /**
                     * @description Other IP protocol numbers to scan.
                     * @example 47
                     */
                    oprotos?: string;
                    /**
                     * @description The N most common ports; true means 20.
                     * @example 20
                     */
                    "top-ports"?: number | boolean;
                    /**
                     * @description Addresses never to scan, whatever the targets say.
                     * @example [
                     *       "10.0.0.1"
                     *     ]
                     */
                    exclude?: string[];
                    /**
                     * @description Ports never to scan.
                     * @example 25
                     */
                    "exclude-ports"?: string;
                    /**
                     * @description The content of a target file, one range per line.
                     * @example 10.0.0.0/31
                     */
                    includefile?: string;
                    /**
                     * @description The content of an exclusion file, one range per line.
                     * @example 10.0.0.1
                     */
                    excludefile?: string;
                    /**
                     * @description What an unprefixed port means: tcp, udp, sctp or another IP protocol.
                     * @example [
                     *       "udp"
                     *     ]
                     */
                    "scan-types"?: ("tcp" | "udp" | "sctp" | "oproto")[];
                    /**
                     * @description Send ICMP echo requests too.
                     * @example true
                     */
                    ping?: boolean;
                    /**
                     * @description ARP-scan the local segment instead of scanning ports.
                     * @example false
                     */
                    arpscan?: boolean;
                    /**
                     * @description Run one built-in vulnerability check.
                     * @example ntp-monlist
                     * @enum {string}
                     */
                    vuln?: "heartbleed" | "ticketbleed" | "poodle" | "sslv3" | "ntp-monlist";
                    /**
                     * @description Check TLS servers for Heartbleed.
                     * @example false
                     */
                    heartbleed?: boolean;
                    /**
                     * @description Check TLS servers for Ticketbleed.
                     * @example false
                     */
                    ticketbleed?: boolean;
                    /**
                     * @description Packets per second; the server's budget is the upper bound.
                     * @example 100
                     */
                    rate?: number;
                    /**
                     * @description Seconds to listen after the last packet; `forever` until the deadline.
                     * @example 0
                     */
                    wait?: number | "forever";
                    /**
                     * @description How often to repeat each probe.
                     * @example 0
                     */
                    retries?: number;
                    /**
                     * @description Seed of the scan order and the SYN cookies; `time` for the clock.
                     * @example 7
                     */
                    seed?: number | "time";
                    /**
                     * @description This scan's part of the whole, as 1/4.
                     * @example 1/2
                     */
                    shard?: string;
                    /**
                     * @description Start at this position of the permuted order.
                     * @example 0
                     */
                    "resume-index"?: number;
                    /**
                     * @description Stop after this many probes.
                     * @example 10
                     */
                    "resume-count"?: number;
                    /**
                     * @description Repeat the scan until the deadline or a cancel.
                     * @example false
                     */
                    infinite?: boolean;
                    /**
                     * @description Rounds of the permutation that orders the scan.
                     * @example 14
                     */
                    "blackrock-rounds"?: number;
                    /**
                     * @description Do everything except transmit.
                     * @example true
                     */
                    offline?: boolean;
                    /**
                     * @description Result format. `ndjson` is streamed as records; any other is kept as an artifact.
                     * @example ndjson
                     * @enum {string}
                     */
                    "output-format"?: "ndjson" | "json" | "xml" | "binary" | "grepable" | "list" | "unicornscan" | "certs" | "hostonly" | "none";
                    /**
                     * @description Port states to report.
                     * @example [
                     *       "open",
                     *       "closed"
                     *     ]
                     */
                    "output-show"?: ("open" | "closed" | "host" | "all")[];
                    /**
                     * @description Port states to leave out.
                     * @example [
                     *       "closed"
                     *     ]
                     */
                    "output-noshow"?: ("open" | "closed" | "host" | "all")[];
                    /**
                     * @description Report open ports only.
                     * @example true
                     */
                    "output-show-open"?: boolean;
                    /**
                     * Format: uri
                     * @description Stylesheet reference written into XML output.
                     * @example https://example.org/style.xsl
                     */
                    stylesheet?: string;
                    /**
                     * @description Write no stylesheet reference into XML output.
                     * @example false
                     */
                    "no-stylesheet"?: boolean;
                    /**
                     * @description Refer to nmap's public stylesheet in XML output.
                     * @example false
                     */
                    webxml?: boolean;
                    /**
                     * @description Start a new result file at this interval; needs a file format.
                     * @example hourly
                     */
                    rotate?: string;
                    /**
                     * @description Offset of the rotation from the hour.
                     * @example 5min
                     */
                    "rotate-offset"?: string;
                    /**
                     * @description Start a new result file at this size.
                     * @example 10m
                     */
                    "rotate-size"?: string;
                    /**
                     * @description Send results to a Redis server, IPv4 with an optional port; it must be inside the allowed scope.
                     * @example 10.0.0.9:6379
                     */
                    redis?: string;
                    /** @description Password of the Redis server; never stored in a record or a log. */
                    "redis-pwd"?: string;
                    /**
                     * @description Complete the connection and read what the service says.
                     * @example true
                     */
                    banners?: boolean;
                    /**
                     * @description Do not grab banners.
                     * @example false
                     */
                    nobanners?: boolean;
                    /**
                     * @description Report unparsed UDP answers as banners.
                     * @example false
                     */
                    rawudp?: boolean;
                    /**
                     * @description Only these banner protocols.
                     * @example [
                     *       "http"
                     *     ]
                     */
                    "banner-types"?: ("ssh1" | "ssh2" | "ssh" | "http" | "ftp" | "dns-ver" | "snmp" | "nbtstat" | "ssl" | "smtp" | "smb" | "pop" | "imap" | "x509" | "zeroaccess" | "title" | "html" | "ntp" | "vuln" | "heartbleed" | "ticketbleed" | "vnc-old" | "safe" | "memcached" | "scripting" | "versioning" | "coap" | "telnet" | "rdp" | "minecraft" | "vnc" | "vnc-info" | "isakmp")[];
                    /**
                     * @description Banner parts to keep.
                     * @example [
                     *       "html"
                     *     ]
                     */
                    capture?: ("cert" | "servername" | "html" | "heartbleed" | "ticketbleed")[];
                    /**
                     * @description Banner parts to drop.
                     * @example [
                     *       "cert"
                     *     ]
                     */
                    nocapture?: ("cert" | "servername" | "html" | "heartbleed" | "ticketbleed")[];
                    /**
                     * @description Seconds a banner connection may last.
                     * @example 30
                     */
                    "connection-timeout"?: number;
                    /**
                     * @description What to say first on every port.
                     * @example http
                     * @enum {string}
                     */
                    hello?: "ssl" | "smbv1" | "http";
                    /**
                     * @description Base64 of what to say first, per TCP port.
                     * @example [
                     *       {
                     *         "port": 80,
                     *         "data": "R0VUIC8gSFRUUC8xLjANCg0K"
                     *       }
                     *     ]
                     */
                    "hello-string"?: {
                        /** @description The TCP port that gets these bytes. */
                        port: number;
                        /** @description The bytes, in base64. */
                        data: string;
                    }[];
                    /**
                     * @description Base64 content of a file to send first, per TCP port.
                     * @example [
                     *       {
                     *         "port": 80,
                     *         "data": "R0VUIC8gSFRUUC8xLjANCg0K"
                     *       }
                     *     ]
                     */
                    "hello-file"?: {
                        /** @description The TCP port that gets these bytes. */
                        port: number;
                        /** @description The bytes, in base64. */
                        data: string;
                    }[];
                    /**
                     * @description Seconds to wait for the server to speak first.
                     * @example 2
                     */
                    "hello-timeout"?: number;
                    /**
                     * @description HTTP method.
                     * @example HEAD
                     */
                    "http-method"?: string;
                    /**
                     * @description HTTP request target.
                     * @example /status
                     */
                    "http-url"?: string;
                    /**
                     * @description HTTP version text.
                     * @example HTTP/1.1
                     */
                    "http-version"?: string;
                    /**
                     * @description HTTP Host header.
                     * @example example.org
                     */
                    "http-host"?: string;
                    /**
                     * @description HTTP User-Agent header.
                     * @example masscan-example
                     */
                    "http-user-agent"?: string;
                    /**
                     * @description Further HTTP headers, each `Name:value`.
                     * @example [
                     *       "Accept:text/html"
                     *     ]
                     */
                    "http-header"?: string[];
                    /**
                     * @description Names of HTTP headers to leave out; each removes the first field with that name.
                     * @example [
                     *       "User-Agent"
                     *     ]
                     */
                    "http-field-remove"?: string[];
                    /**
                     * @description HTTP cookies.
                     * @example [
                     *       "a=b"
                     *     ]
                     */
                    "http-cookie"?: string[];
                    /**
                     * @description HTTP request body.
                     * @example q=1
                     */
                    "http-payload"?: string;
                    /**
                     * @description IP time to live.
                     * @example 64
                     */
                    ttl?: number;
                    /**
                     * @description Send wrong checksums.
                     * @example false
                     */
                    badsum?: boolean;
                    /**
                     * @description TCP MSS option: a value, or true/false to add or remove it.
                     * @example 1460
                     */
                    "tcp-mss"?: number | boolean;
                    /**
                     * @description TCP window scale option: a value, or true/false.
                     * @example 3
                     */
                    "tcp-wscale"?: number | boolean;
                    /**
                     * @description TCP timestamp option: a value, or true/false.
                     * @example true
                     */
                    "tcp-tsecho"?: number | boolean;
                    /**
                     * @description TCP SACK-permitted option.
                     * @example true
                     */
                    "tcp-sackok"?: boolean;
                    /**
                     * @description Do not reset connections after a SYN-ACK.
                     * @example false
                     */
                    noreset?: boolean;
                    /**
                     * @description BPF filter for what is received, as tcpdump takes it; bpf.derive writes the one that fits a scan. Needs libpcap, not PF_RING.
                     * @example tcp
                     */
                    bpf?: string;
                    /**
                     * @description Network interfaces to send from.
                     * @example [
                     *       "eth0"
                     *     ]
                     */
                    adapter?: string[];
                    /**
                     * @description Source addresses, one entry per adapter.
                     * @example [
                     *       "10.0.0.9"
                     *     ]
                     */
                    "adapter-ip"?: string[];
                    /**
                     * @description Source port or a power-of-two range, one entry per adapter.
                     * @example [
                     *       "40000"
                     *     ]
                     */
                    "adapter-port"?: string[];
                    /**
                     * @description Source MAC addresses, one entry per adapter.
                     * @example [
                     *       "00-11-22-33-44-55"
                     *     ]
                     */
                    "adapter-mac"?: string[];
                    /**
                     * @description VLAN tags, one entry per adapter.
                     * @example [
                     *       10
                     *     ]
                     */
                    vlan?: number[];
                    /**
                     * @description Gateway MAC addresses, one entry per adapter.
                     * @example [
                     *       "66-55-44-33-22-11"
                     *     ]
                     */
                    "router-mac"?: string[];
                    /**
                     * @description Gateway MAC addresses for IPv4.
                     * @example [
                     *       "66-55-44-33-22-11"
                     *     ]
                     */
                    "router-mac-ipv4"?: string[];
                    /**
                     * @description Gateway MAC addresses for IPv6.
                     * @example [
                     *       "66-55-44-33-22-11"
                     *     ]
                     */
                    "router-mac-ipv6"?: string[];
                    /**
                     * @description Gateway IPv4 addresses whose MAC is resolved by ARP.
                     * @example [
                     *       "10.0.0.1"
                     *     ]
                     */
                    "router-ip"?: string[];
                    /**
                     * @description Use the PF_RING driver.
                     * @example false
                     */
                    pfring?: boolean;
                    /**
                     * @description Use the Windows send queue.
                     * @example false
                     */
                    sendq?: boolean;
                    /**
                     * @description The content of an nmap-payloads file.
                     * @example udp 9999 "x"
                     */
                    "nmap-payloads"?: string;
                    /**
                     * @description Base64 of a capture whose UDP payloads are used.
                     * @example 1MOyoQIABAAAAAAAAAAAAP//AAABAAAA
                     */
                    "pcap-payloads"?: string;
                    /**
                     * @description Keep the received packets as the artifact capture.pcap.
                     * @example false
                     */
                    "pcap-filename"?: boolean;
                    /**
                     * @description The content of a Lua script; it runs as the server's user, so the operator enables it with --allow-scripts.
                     * @example -- nothing
                     */
                    script?: string;
                    /**
                     * @description Log level; the lines arrive as log events.
                     * @example 1
                     */
                    verbosity?: number;
                    /**
                     * @description Log every packet.
                     * @example false
                     */
                    "packet-trace"?: boolean;
                    /**
                     * @description Log the user-mode TCP stack.
                     * @example false
                     */
                    "debug-tcp"?: boolean;
                };
            };
        };
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Ranges"];
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "config.echo": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: {
            content: {
                /**
                 * @example {
                 *       "range": [
                 *         "10.0.0.0/30"
                 *       ],
                 *       "ports": "80",
                 *       "rate": 100
                 *     }
                 */
                "application/json": {
                    /**
                     * @description Ask for every setting (--echo-all).
                     * @default false
                     */
                    all?: boolean;
                    /**
                     * @description Addresses to scan: single, CIDR or first-last, IPv4 or IPv6.
                     * @example [
                     *       "10.0.0.0/30"
                     *     ]
                     */
                    range?: string[];
                    /**
                     * @description Ports to scan; U: and S: prefixes select UDP and SCTP.
                     * @example 80,443,U:53
                     */
                    ports?: string;
                    /**
                     * @description TCP ports to scan.
                     * @example 22,80
                     */
                    "tcp-ports"?: string;
                    /**
                     * @description UDP ports to scan.
                     * @example 53,161
                     */
                    "udp-ports"?: string;
                    /**
                     * @description Other IP protocol numbers to scan.
                     * @example 47
                     */
                    oprotos?: string;
                    /**
                     * @description The N most common ports; true means 20.
                     * @example 20
                     */
                    "top-ports"?: number | boolean;
                    /**
                     * @description Addresses never to scan, whatever the targets say.
                     * @example [
                     *       "10.0.0.1"
                     *     ]
                     */
                    exclude?: string[];
                    /**
                     * @description Ports never to scan.
                     * @example 25
                     */
                    "exclude-ports"?: string;
                    /**
                     * @description The content of a target file, one range per line.
                     * @example 10.0.0.0/31
                     */
                    includefile?: string;
                    /**
                     * @description The content of an exclusion file, one range per line.
                     * @example 10.0.0.1
                     */
                    excludefile?: string;
                    /**
                     * @description What an unprefixed port means: tcp, udp, sctp or another IP protocol.
                     * @example [
                     *       "udp"
                     *     ]
                     */
                    "scan-types"?: ("tcp" | "udp" | "sctp" | "oproto")[];
                    /**
                     * @description Send ICMP echo requests too.
                     * @example true
                     */
                    ping?: boolean;
                    /**
                     * @description ARP-scan the local segment instead of scanning ports.
                     * @example false
                     */
                    arpscan?: boolean;
                    /**
                     * @description Run one built-in vulnerability check.
                     * @example ntp-monlist
                     * @enum {string}
                     */
                    vuln?: "heartbleed" | "ticketbleed" | "poodle" | "sslv3" | "ntp-monlist";
                    /**
                     * @description Check TLS servers for Heartbleed.
                     * @example false
                     */
                    heartbleed?: boolean;
                    /**
                     * @description Check TLS servers for Ticketbleed.
                     * @example false
                     */
                    ticketbleed?: boolean;
                    /**
                     * @description Packets per second; the server's budget is the upper bound.
                     * @example 100
                     */
                    rate?: number;
                    /**
                     * @description Seconds to listen after the last packet; `forever` until the deadline.
                     * @example 0
                     */
                    wait?: number | "forever";
                    /**
                     * @description How often to repeat each probe.
                     * @example 0
                     */
                    retries?: number;
                    /**
                     * @description Seed of the scan order and the SYN cookies; `time` for the clock.
                     * @example 7
                     */
                    seed?: number | "time";
                    /**
                     * @description This scan's part of the whole, as 1/4.
                     * @example 1/2
                     */
                    shard?: string;
                    /**
                     * @description Start at this position of the permuted order.
                     * @example 0
                     */
                    "resume-index"?: number;
                    /**
                     * @description Stop after this many probes.
                     * @example 10
                     */
                    "resume-count"?: number;
                    /**
                     * @description Repeat the scan until the deadline or a cancel.
                     * @example false
                     */
                    infinite?: boolean;
                    /**
                     * @description Rounds of the permutation that orders the scan.
                     * @example 14
                     */
                    "blackrock-rounds"?: number;
                    /**
                     * @description Do everything except transmit.
                     * @example true
                     */
                    offline?: boolean;
                    /**
                     * @description Result format. `ndjson` is streamed as records; any other is kept as an artifact.
                     * @example ndjson
                     * @enum {string}
                     */
                    "output-format"?: "ndjson" | "json" | "xml" | "binary" | "grepable" | "list" | "unicornscan" | "certs" | "hostonly" | "none";
                    /**
                     * @description Port states to report.
                     * @example [
                     *       "open",
                     *       "closed"
                     *     ]
                     */
                    "output-show"?: ("open" | "closed" | "host" | "all")[];
                    /**
                     * @description Port states to leave out.
                     * @example [
                     *       "closed"
                     *     ]
                     */
                    "output-noshow"?: ("open" | "closed" | "host" | "all")[];
                    /**
                     * @description Report open ports only.
                     * @example true
                     */
                    "output-show-open"?: boolean;
                    /**
                     * Format: uri
                     * @description Stylesheet reference written into XML output.
                     * @example https://example.org/style.xsl
                     */
                    stylesheet?: string;
                    /**
                     * @description Write no stylesheet reference into XML output.
                     * @example false
                     */
                    "no-stylesheet"?: boolean;
                    /**
                     * @description Refer to nmap's public stylesheet in XML output.
                     * @example false
                     */
                    webxml?: boolean;
                    /**
                     * @description Start a new result file at this interval; needs a file format.
                     * @example hourly
                     */
                    rotate?: string;
                    /**
                     * @description Offset of the rotation from the hour.
                     * @example 5min
                     */
                    "rotate-offset"?: string;
                    /**
                     * @description Start a new result file at this size.
                     * @example 10m
                     */
                    "rotate-size"?: string;
                    /**
                     * @description Send results to a Redis server, IPv4 with an optional port; it must be inside the allowed scope.
                     * @example 10.0.0.9:6379
                     */
                    redis?: string;
                    /** @description Password of the Redis server; never stored in a record or a log. */
                    "redis-pwd"?: string;
                    /**
                     * @description Complete the connection and read what the service says.
                     * @example true
                     */
                    banners?: boolean;
                    /**
                     * @description Do not grab banners.
                     * @example false
                     */
                    nobanners?: boolean;
                    /**
                     * @description Report unparsed UDP answers as banners.
                     * @example false
                     */
                    rawudp?: boolean;
                    /**
                     * @description Only these banner protocols.
                     * @example [
                     *       "http"
                     *     ]
                     */
                    "banner-types"?: ("ssh1" | "ssh2" | "ssh" | "http" | "ftp" | "dns-ver" | "snmp" | "nbtstat" | "ssl" | "smtp" | "smb" | "pop" | "imap" | "x509" | "zeroaccess" | "title" | "html" | "ntp" | "vuln" | "heartbleed" | "ticketbleed" | "vnc-old" | "safe" | "memcached" | "scripting" | "versioning" | "coap" | "telnet" | "rdp" | "minecraft" | "vnc" | "vnc-info" | "isakmp")[];
                    /**
                     * @description Banner parts to keep.
                     * @example [
                     *       "html"
                     *     ]
                     */
                    capture?: ("cert" | "servername" | "html" | "heartbleed" | "ticketbleed")[];
                    /**
                     * @description Banner parts to drop.
                     * @example [
                     *       "cert"
                     *     ]
                     */
                    nocapture?: ("cert" | "servername" | "html" | "heartbleed" | "ticketbleed")[];
                    /**
                     * @description Seconds a banner connection may last.
                     * @example 30
                     */
                    "connection-timeout"?: number;
                    /**
                     * @description What to say first on every port.
                     * @example http
                     * @enum {string}
                     */
                    hello?: "ssl" | "smbv1" | "http";
                    /**
                     * @description Base64 of what to say first, per TCP port.
                     * @example [
                     *       {
                     *         "port": 80,
                     *         "data": "R0VUIC8gSFRUUC8xLjANCg0K"
                     *       }
                     *     ]
                     */
                    "hello-string"?: {
                        /** @description The TCP port that gets these bytes. */
                        port: number;
                        /** @description The bytes, in base64. */
                        data: string;
                    }[];
                    /**
                     * @description Base64 content of a file to send first, per TCP port.
                     * @example [
                     *       {
                     *         "port": 80,
                     *         "data": "R0VUIC8gSFRUUC8xLjANCg0K"
                     *       }
                     *     ]
                     */
                    "hello-file"?: {
                        /** @description The TCP port that gets these bytes. */
                        port: number;
                        /** @description The bytes, in base64. */
                        data: string;
                    }[];
                    /**
                     * @description Seconds to wait for the server to speak first.
                     * @example 2
                     */
                    "hello-timeout"?: number;
                    /**
                     * @description HTTP method.
                     * @example HEAD
                     */
                    "http-method"?: string;
                    /**
                     * @description HTTP request target.
                     * @example /status
                     */
                    "http-url"?: string;
                    /**
                     * @description HTTP version text.
                     * @example HTTP/1.1
                     */
                    "http-version"?: string;
                    /**
                     * @description HTTP Host header.
                     * @example example.org
                     */
                    "http-host"?: string;
                    /**
                     * @description HTTP User-Agent header.
                     * @example masscan-example
                     */
                    "http-user-agent"?: string;
                    /**
                     * @description Further HTTP headers, each `Name:value`.
                     * @example [
                     *       "Accept:text/html"
                     *     ]
                     */
                    "http-header"?: string[];
                    /**
                     * @description Names of HTTP headers to leave out; each removes the first field with that name.
                     * @example [
                     *       "User-Agent"
                     *     ]
                     */
                    "http-field-remove"?: string[];
                    /**
                     * @description HTTP cookies.
                     * @example [
                     *       "a=b"
                     *     ]
                     */
                    "http-cookie"?: string[];
                    /**
                     * @description HTTP request body.
                     * @example q=1
                     */
                    "http-payload"?: string;
                    /**
                     * @description IP time to live.
                     * @example 64
                     */
                    ttl?: number;
                    /**
                     * @description Send wrong checksums.
                     * @example false
                     */
                    badsum?: boolean;
                    /**
                     * @description TCP MSS option: a value, or true/false to add or remove it.
                     * @example 1460
                     */
                    "tcp-mss"?: number | boolean;
                    /**
                     * @description TCP window scale option: a value, or true/false.
                     * @example 3
                     */
                    "tcp-wscale"?: number | boolean;
                    /**
                     * @description TCP timestamp option: a value, or true/false.
                     * @example true
                     */
                    "tcp-tsecho"?: number | boolean;
                    /**
                     * @description TCP SACK-permitted option.
                     * @example true
                     */
                    "tcp-sackok"?: boolean;
                    /**
                     * @description Do not reset connections after a SYN-ACK.
                     * @example false
                     */
                    noreset?: boolean;
                    /**
                     * @description BPF filter for what is received, as tcpdump takes it; bpf.derive writes the one that fits a scan. Needs libpcap, not PF_RING.
                     * @example tcp
                     */
                    bpf?: string;
                    /**
                     * @description Network interfaces to send from.
                     * @example [
                     *       "eth0"
                     *     ]
                     */
                    adapter?: string[];
                    /**
                     * @description Source addresses, one entry per adapter.
                     * @example [
                     *       "10.0.0.9"
                     *     ]
                     */
                    "adapter-ip"?: string[];
                    /**
                     * @description Source port or a power-of-two range, one entry per adapter.
                     * @example [
                     *       "40000"
                     *     ]
                     */
                    "adapter-port"?: string[];
                    /**
                     * @description Source MAC addresses, one entry per adapter.
                     * @example [
                     *       "00-11-22-33-44-55"
                     *     ]
                     */
                    "adapter-mac"?: string[];
                    /**
                     * @description VLAN tags, one entry per adapter.
                     * @example [
                     *       10
                     *     ]
                     */
                    vlan?: number[];
                    /**
                     * @description Gateway MAC addresses, one entry per adapter.
                     * @example [
                     *       "66-55-44-33-22-11"
                     *     ]
                     */
                    "router-mac"?: string[];
                    /**
                     * @description Gateway MAC addresses for IPv4.
                     * @example [
                     *       "66-55-44-33-22-11"
                     *     ]
                     */
                    "router-mac-ipv4"?: string[];
                    /**
                     * @description Gateway MAC addresses for IPv6.
                     * @example [
                     *       "66-55-44-33-22-11"
                     *     ]
                     */
                    "router-mac-ipv6"?: string[];
                    /**
                     * @description Gateway IPv4 addresses whose MAC is resolved by ARP.
                     * @example [
                     *       "10.0.0.1"
                     *     ]
                     */
                    "router-ip"?: string[];
                    /**
                     * @description Use the PF_RING driver.
                     * @example false
                     */
                    pfring?: boolean;
                    /**
                     * @description Use the Windows send queue.
                     * @example false
                     */
                    sendq?: boolean;
                    /**
                     * @description The content of an nmap-payloads file.
                     * @example udp 9999 "x"
                     */
                    "nmap-payloads"?: string;
                    /**
                     * @description Base64 of a capture whose UDP payloads are used.
                     * @example 1MOyoQIABAAAAAAAAAAAAP//AAABAAAA
                     */
                    "pcap-payloads"?: string;
                    /**
                     * @description Keep the received packets as the artifact capture.pcap.
                     * @example false
                     */
                    "pcap-filename"?: boolean;
                    /**
                     * @description The content of a Lua script; it runs as the server's user, so the operator enables it with --allow-scripts.
                     * @example -- nothing
                     */
                    script?: string;
                    /**
                     * @description Log level; the lines arrive as log events.
                     * @example 1
                     */
                    verbosity?: number;
                    /**
                     * @description Log every packet.
                     * @example false
                     */
                    "packet-trace"?: boolean;
                    /**
                     * @description Log the user-mode TCP stack.
                     * @example false
                     */
                    "debug-tcp"?: boolean;
                };
            };
        };
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Text"];
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "config.parse": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                /**
                 * @example {
                 *       "text": "range = 10.0.0.0/30\nports = 80\nrate = 100\n"
                 *     }
                 */
                "application/json": {
                    /** @description The file's content. */
                    text: string;
                };
            };
        };
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @description Input for any operation that accepts scan options. */
                        options: Record<string, never>;
                        /** @description Lines that name nothing a caller may set. */
                        skipped: {
                            /** @description Line of the text, from 1. */
                            line: number;
                            /** @description The name on it. */
                            name: string;
                            /** @description Why it was left out. */
                            reason: string;
                        }[];
                    };
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "results.convert": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: {
            content: {
                /**
                 * @example {
                 *       "data": "bWFzc2Nhbi8xLjEKczoxNzk3NjA2MzQzCgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABg1rJUvHrB5NCgYfkBJABg1rJUvIrB5NCgYAUBJABg1rJUvIrB5NCwYAUBJACS9rJUvIrB5NCgYfkAAEQEhUVFAvMS4wIDIwMCBPSw0KU2VydmVyOiBsYWItYg0KDQkZayVLyKweTQoGH5AAEUBzZWNvbmQgZG9vcgkTayVLyKweTQoGH5AAH0BsYWItYgkTayVLyKweTQoGAFAAH0BsYWItYQkaayVLyKweTQoGAFAAEUBsYWIgdGFyZ2V0IGEJL2slS8isHk0KBgBQAARASFRUUC8xLjAgMjAwIE9LDQpTZXJ2ZXI6IGxhYi1hDQoNCRNrJUvIrB5NCwYAUAAfQGxhYi1jCRprJUvIrB5NCwYAUAARQGxhYiB0YXJnZXQgYgkvayVLyKweTQsGAFAABEBIVFRQLzEuMCAyMDAgT0sNClNlcnZlcjogbGFiLWMNCg0=",
                 *       "output-format": "list"
                 *     }
                 */
                "application/json": {
                    job?: components["schemas"]["JobId"];
                    /** @description Base64 of a binary scan file. */
                    data?: string;
                    /**
                     * @description Addresses to scan: single, CIDR or first-last, IPv4 or IPv6.
                     * @example [
                     *       "10.0.0.0/30"
                     *     ]
                     */
                    range?: string[];
                    /**
                     * @description Ports to scan; U: and S: prefixes select UDP and SCTP.
                     * @example 80,443,U:53
                     */
                    ports?: string;
                    /**
                     * @description Result format. `ndjson` is streamed as records; any other is kept as an artifact.
                     * @example ndjson
                     * @enum {string}
                     */
                    "output-format"?: "ndjson" | "json" | "xml" | "binary" | "grepable" | "list" | "unicornscan" | "certs" | "hostonly" | "none";
                    /**
                     * @description Port states to report.
                     * @example [
                     *       "open",
                     *       "closed"
                     *     ]
                     */
                    "output-show"?: ("open" | "closed" | "host" | "all")[];
                    /**
                     * @description Port states to leave out.
                     * @example [
                     *       "closed"
                     *     ]
                     */
                    "output-noshow"?: ("open" | "closed" | "host" | "all")[];
                    /**
                     * @description Report open ports only.
                     * @example true
                     */
                    "output-show-open"?: boolean;
                    /**
                     * Format: uri
                     * @description Stylesheet reference written into XML output.
                     * @example https://example.org/style.xsl
                     */
                    stylesheet?: string;
                    /**
                     * @description Write no stylesheet reference into XML output.
                     * @example false
                     */
                    "no-stylesheet"?: boolean;
                    /**
                     * @description Refer to nmap's public stylesheet in XML output.
                     * @example false
                     */
                    webxml?: boolean;
                    /**
                     * @description Only these banner protocols.
                     * @example [
                     *       "http"
                     *     ]
                     */
                    "banner-types"?: ("ssh1" | "ssh2" | "ssh" | "http" | "ftp" | "dns-ver" | "snmp" | "nbtstat" | "ssl" | "smtp" | "smb" | "pop" | "imap" | "x509" | "zeroaccess" | "title" | "html" | "ntp" | "vuln" | "heartbleed" | "ticketbleed" | "vnc-old" | "safe" | "memcached" | "scripting" | "versioning" | "coap" | "telnet" | "rdp" | "minecraft" | "vnc" | "vnc-info" | "isakmp")[];
                };
            };
        };
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Artifact"];
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "jobs.list": {
        parameters: {
            query?: {
                state?: "queued" | "running" | "succeeded" | "failed" | "cancelled" | "interrupted";
                limit?: number;
                after?: components["schemas"]["JobId"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @description Newest first. */
                        jobs: components["schemas"]["Job"][];
                        /** @description Pass as `after` for the next page. */
                        next: string | null;
                    };
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "jobs.get": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @example 20261218120000-0123456789ab */
                job: components["schemas"]["JobId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Job"];
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "jobs.delete": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @example 20261218120000-0123456789ab */
                job: components["schemas"]["JobId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        deleted: components["schemas"]["JobId"];
                    };
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "jobs.results": {
        parameters: {
            query?: {
                offset?: number;
                /** @example 100 */
                limit?: number;
                port?: number;
                ip?: string;
            };
            header?: never;
            path: {
                /** @example 20261218120000-0123456789ab */
                job: components["schemas"]["JobId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @description In the order masscan wrote them. */
                        records: components["schemas"]["Record"][];
                        /** @description Records that match so far. */
                        total: number;
                        /** @description Pass as `offset` for the next page. */
                        next: number | null;
                    };
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "jobs.events": {
        parameters: {
            query?: {
                /** @example 0 */
                after?: number;
                limit?: number;
                /** @example 1000 */
                "wait-ms"?: number;
            };
            header?: never;
            path: {
                /** @example 20261218120000-0123456789ab */
                job: components["schemas"]["JobId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @description Oldest first. */
                        events: components["schemas"]["Event"][];
                        /** @description Pass as `after` next time. */
                        cursor: number;
                        /** @description Events after the cursor that retention already dropped. */
                        missed: number;
                        /** @description No further event will come. */
                        finished: boolean;
                    };
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "jobs.stream": {
        parameters: {
            query?: {
                after?: number;
            };
            header?: never;
            path: {
                /** @example 20261218120000-0123456789ab */
                job: components["schemas"]["JobId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Events named state, progress, record and log, then `done` with this value. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "text/event-stream": components["schemas"]["Finished"];
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "jobs.artifact": {
        parameters: {
            query?: {
                offset?: number;
                limit?: number;
            };
            header?: never;
            path: {
                /** @example 20261218120000-0123456789ab */
                job: components["schemas"]["JobId"];
                /** @example scan.binary */
                name: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Artifact"];
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "jobs.cancel": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @example 20261218120000-0123456789ab */
                job: components["schemas"]["JobId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Job"];
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "system.status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Status"];
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "system.adapters": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @description What libpcap offers. */
                        adapters: {
                            /** @description Its place in masscan's list. */
                            index: number;
                            /** @description What the option adapter takes. */
                            name: string;
                            /** @description What the system calls it. */
                            description: string;
                        }[];
                    };
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "system.adapter_check": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: {
            content: {
                /** @example {} */
                "application/json": {
                    /** @description Adapter to check; the default route's when absent. */
                    adapter?: string;
                };
            };
        };
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Text"];
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "system.version": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @description Version of the driven masscan. */
                        version: string;
                        /** @description What else masscan says of its build. */
                        details: {
                            [key: string]: string;
                        };
                    };
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "system.selftest": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @description Whether every self-test passed. */
                        passed: boolean;
                        /** @description What masscan printed. */
                        text: string;
                    };
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "system.benchmark": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Text"];
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "system.help": {
        parameters: {
            query?: {
                /** @example nmap */
                topic?: "help" | "usage" | "nmap";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Text"];
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "system.capture_parse": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                /**
                 * @example {
                 *       "data": "1MOyoQIABAAAAAAAAAAAAP//AAABAAAA"
                 *     }
                 */
                "application/json": {
                    /** @description Base64 of a pcap file. */
                    data: string;
                };
            };
        };
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @description Whether masscan could read the capture. */
                        parsed: boolean;
                        /** @description What masscan made of it. */
                        text: string;
                    };
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "bpf.compile": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: {
            content: {
                /**
                 * @example {
                 *       "expression": "tcp src port 80 and src net 10.0.0.0/30"
                 *     }
                 */
                "application/json": {
                    expression?: components["schemas"]["Expression"];
                    bytecode?: components["schemas"]["Bytecode"];
                    link?: components["schemas"]["Link"];
                };
            };
        };
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Program"];
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "bpf.run": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                /**
                 * @example {
                 *       "expression": "tcp src port 80",
                 *       "data": "1MOyoQIABAAAAAAAAAAAAP//AAABAAAAx0slawAAAAA2AAAANgAAAAICAgICAgQEBAQEBAgARQAAKAABAABABgAACgAAAQoAAAkAUO5IAAAAAAAAAABQEgQAAAAAAMdLJWsAAAAANgAAADYAAAACAgICAgIEBAQEBAQIAEUAACgAAQAAQAYAAAoAAAIKAAAJAbvuSAAAAAAAAAAAUBQEAAAAAAA=",
                 *       "trace": 0
                 *     }
                 */
                "application/json": {
                    expression?: components["schemas"]["Expression"];
                    bytecode?: components["schemas"]["Bytecode"];
                    /** @description Base64 of a pcap file of Ethernet or raw IP packets. */
                    data: string;
                    /**
                     * @description Most packets to describe; all of them are counted.
                     * @default 100
                     */
                    limit?: number;
                    /** @description Number of the packet to follow, from 0. */
                    trace?: number;
                };
            };
        };
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        link: components["schemas"]["Link"];
                        /** @description The program that ran. */
                        instructions: components["schemas"]["Instruction"][];
                        bytecode: components["schemas"]["Bytecode"];
                        /** @description Packets in the capture. */
                        packets: number;
                        /** @description Packets the filter lets through. */
                        matched: number;
                        /** @description Instructions executed over all packets. */
                        steps: number;
                        /** @description The capture has more packets than results. */
                        truncated: boolean;
                        /** @description The packets in their order. */
                        results: {
                            /** @description Number of the packet, from 0. */
                            index: number;
                            /** @description Whether it passes. */
                            matched: boolean;
                            /** @description Its length on the wire. */
                            length: number;
                            /** @description Instructions it took. */
                            steps: number;
                            /** @description Who sent it to whom. */
                            summary: string;
                        }[];
                        /** @description The way of the packet asked for, step by step. */
                        trace: {
                            /** @description The instruction. */
                            pc: number;
                            /** @description The accumulator after it. */
                            a: number;
                            /** @description The index register after it. */
                            x: number;
                        }[];
                    };
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "bpf.derive": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: {
            content: {
                /**
                 * @example {
                 *       "range": [
                 *         "10.0.0.0/30"
                 *       ],
                 *       "ports": "80,443",
                 *       "adapter-port": [
                 *         "61000"
                 *       ]
                 *     }
                 */
                "application/json": {
                    /**
                     * @description Addresses to scan: single, CIDR or first-last, IPv4 or IPv6.
                     * @example [
                     *       "10.0.0.0/30"
                     *     ]
                     */
                    range?: string[];
                    /**
                     * @description Ports to scan; U: and S: prefixes select UDP and SCTP.
                     * @example 80,443,U:53
                     */
                    ports?: string;
                    /**
                     * @description TCP ports to scan.
                     * @example 22,80
                     */
                    "tcp-ports"?: string;
                    /**
                     * @description UDP ports to scan.
                     * @example 53,161
                     */
                    "udp-ports"?: string;
                    /**
                     * @description Other IP protocol numbers to scan.
                     * @example 47
                     */
                    oprotos?: string;
                    /**
                     * @description The N most common ports; true means 20.
                     * @example 20
                     */
                    "top-ports"?: number | boolean;
                    /**
                     * @description Addresses never to scan, whatever the targets say.
                     * @example [
                     *       "10.0.0.1"
                     *     ]
                     */
                    exclude?: string[];
                    /**
                     * @description Ports never to scan.
                     * @example 25
                     */
                    "exclude-ports"?: string;
                    /**
                     * @description The content of a target file, one range per line.
                     * @example 10.0.0.0/31
                     */
                    includefile?: string;
                    /**
                     * @description The content of an exclusion file, one range per line.
                     * @example 10.0.0.1
                     */
                    excludefile?: string;
                    /**
                     * @description What an unprefixed port means: tcp, udp, sctp or another IP protocol.
                     * @example [
                     *       "udp"
                     *     ]
                     */
                    "scan-types"?: ("tcp" | "udp" | "sctp" | "oproto")[];
                    /**
                     * @description Send ICMP echo requests too.
                     * @example true
                     */
                    ping?: boolean;
                    /**
                     * @description ARP-scan the local segment instead of scanning ports.
                     * @example false
                     */
                    arpscan?: boolean;
                    /**
                     * @description Run one built-in vulnerability check.
                     * @example ntp-monlist
                     * @enum {string}
                     */
                    vuln?: "heartbleed" | "ticketbleed" | "poodle" | "sslv3" | "ntp-monlist";
                    /**
                     * @description Check TLS servers for Heartbleed.
                     * @example false
                     */
                    heartbleed?: boolean;
                    /**
                     * @description Check TLS servers for Ticketbleed.
                     * @example false
                     */
                    ticketbleed?: boolean;
                    /**
                     * @description Packets per second; the server's budget is the upper bound.
                     * @example 100
                     */
                    rate?: number;
                    /**
                     * @description Seconds to listen after the last packet; `forever` until the deadline.
                     * @example 0
                     */
                    wait?: number | "forever";
                    /**
                     * @description How often to repeat each probe.
                     * @example 0
                     */
                    retries?: number;
                    /**
                     * @description Seed of the scan order and the SYN cookies; `time` for the clock.
                     * @example 7
                     */
                    seed?: number | "time";
                    /**
                     * @description This scan's part of the whole, as 1/4.
                     * @example 1/2
                     */
                    shard?: string;
                    /**
                     * @description Start at this position of the permuted order.
                     * @example 0
                     */
                    "resume-index"?: number;
                    /**
                     * @description Stop after this many probes.
                     * @example 10
                     */
                    "resume-count"?: number;
                    /**
                     * @description Repeat the scan until the deadline or a cancel.
                     * @example false
                     */
                    infinite?: boolean;
                    /**
                     * @description Rounds of the permutation that orders the scan.
                     * @example 14
                     */
                    "blackrock-rounds"?: number;
                    /**
                     * @description Do everything except transmit.
                     * @example true
                     */
                    offline?: boolean;
                    /**
                     * @description Result format. `ndjson` is streamed as records; any other is kept as an artifact.
                     * @example ndjson
                     * @enum {string}
                     */
                    "output-format"?: "ndjson" | "json" | "xml" | "binary" | "grepable" | "list" | "unicornscan" | "certs" | "hostonly" | "none";
                    /**
                     * @description Port states to report.
                     * @example [
                     *       "open",
                     *       "closed"
                     *     ]
                     */
                    "output-show"?: ("open" | "closed" | "host" | "all")[];
                    /**
                     * @description Port states to leave out.
                     * @example [
                     *       "closed"
                     *     ]
                     */
                    "output-noshow"?: ("open" | "closed" | "host" | "all")[];
                    /**
                     * @description Report open ports only.
                     * @example true
                     */
                    "output-show-open"?: boolean;
                    /**
                     * Format: uri
                     * @description Stylesheet reference written into XML output.
                     * @example https://example.org/style.xsl
                     */
                    stylesheet?: string;
                    /**
                     * @description Write no stylesheet reference into XML output.
                     * @example false
                     */
                    "no-stylesheet"?: boolean;
                    /**
                     * @description Refer to nmap's public stylesheet in XML output.
                     * @example false
                     */
                    webxml?: boolean;
                    /**
                     * @description Start a new result file at this interval; needs a file format.
                     * @example hourly
                     */
                    rotate?: string;
                    /**
                     * @description Offset of the rotation from the hour.
                     * @example 5min
                     */
                    "rotate-offset"?: string;
                    /**
                     * @description Start a new result file at this size.
                     * @example 10m
                     */
                    "rotate-size"?: string;
                    /**
                     * @description Send results to a Redis server, IPv4 with an optional port; it must be inside the allowed scope.
                     * @example 10.0.0.9:6379
                     */
                    redis?: string;
                    /** @description Password of the Redis server; never stored in a record or a log. */
                    "redis-pwd"?: string;
                    /**
                     * @description Complete the connection and read what the service says.
                     * @example true
                     */
                    banners?: boolean;
                    /**
                     * @description Do not grab banners.
                     * @example false
                     */
                    nobanners?: boolean;
                    /**
                     * @description Report unparsed UDP answers as banners.
                     * @example false
                     */
                    rawudp?: boolean;
                    /**
                     * @description Only these banner protocols.
                     * @example [
                     *       "http"
                     *     ]
                     */
                    "banner-types"?: ("ssh1" | "ssh2" | "ssh" | "http" | "ftp" | "dns-ver" | "snmp" | "nbtstat" | "ssl" | "smtp" | "smb" | "pop" | "imap" | "x509" | "zeroaccess" | "title" | "html" | "ntp" | "vuln" | "heartbleed" | "ticketbleed" | "vnc-old" | "safe" | "memcached" | "scripting" | "versioning" | "coap" | "telnet" | "rdp" | "minecraft" | "vnc" | "vnc-info" | "isakmp")[];
                    /**
                     * @description Banner parts to keep.
                     * @example [
                     *       "html"
                     *     ]
                     */
                    capture?: ("cert" | "servername" | "html" | "heartbleed" | "ticketbleed")[];
                    /**
                     * @description Banner parts to drop.
                     * @example [
                     *       "cert"
                     *     ]
                     */
                    nocapture?: ("cert" | "servername" | "html" | "heartbleed" | "ticketbleed")[];
                    /**
                     * @description Seconds a banner connection may last.
                     * @example 30
                     */
                    "connection-timeout"?: number;
                    /**
                     * @description What to say first on every port.
                     * @example http
                     * @enum {string}
                     */
                    hello?: "ssl" | "smbv1" | "http";
                    /**
                     * @description Base64 of what to say first, per TCP port.
                     * @example [
                     *       {
                     *         "port": 80,
                     *         "data": "R0VUIC8gSFRUUC8xLjANCg0K"
                     *       }
                     *     ]
                     */
                    "hello-string"?: {
                        /** @description The TCP port that gets these bytes. */
                        port: number;
                        /** @description The bytes, in base64. */
                        data: string;
                    }[];
                    /**
                     * @description Base64 content of a file to send first, per TCP port.
                     * @example [
                     *       {
                     *         "port": 80,
                     *         "data": "R0VUIC8gSFRUUC8xLjANCg0K"
                     *       }
                     *     ]
                     */
                    "hello-file"?: {
                        /** @description The TCP port that gets these bytes. */
                        port: number;
                        /** @description The bytes, in base64. */
                        data: string;
                    }[];
                    /**
                     * @description Seconds to wait for the server to speak first.
                     * @example 2
                     */
                    "hello-timeout"?: number;
                    /**
                     * @description HTTP method.
                     * @example HEAD
                     */
                    "http-method"?: string;
                    /**
                     * @description HTTP request target.
                     * @example /status
                     */
                    "http-url"?: string;
                    /**
                     * @description HTTP version text.
                     * @example HTTP/1.1
                     */
                    "http-version"?: string;
                    /**
                     * @description HTTP Host header.
                     * @example example.org
                     */
                    "http-host"?: string;
                    /**
                     * @description HTTP User-Agent header.
                     * @example masscan-example
                     */
                    "http-user-agent"?: string;
                    /**
                     * @description Further HTTP headers, each `Name:value`.
                     * @example [
                     *       "Accept:text/html"
                     *     ]
                     */
                    "http-header"?: string[];
                    /**
                     * @description Names of HTTP headers to leave out; each removes the first field with that name.
                     * @example [
                     *       "User-Agent"
                     *     ]
                     */
                    "http-field-remove"?: string[];
                    /**
                     * @description HTTP cookies.
                     * @example [
                     *       "a=b"
                     *     ]
                     */
                    "http-cookie"?: string[];
                    /**
                     * @description HTTP request body.
                     * @example q=1
                     */
                    "http-payload"?: string;
                    /**
                     * @description IP time to live.
                     * @example 64
                     */
                    ttl?: number;
                    /**
                     * @description Send wrong checksums.
                     * @example false
                     */
                    badsum?: boolean;
                    /**
                     * @description TCP MSS option: a value, or true/false to add or remove it.
                     * @example 1460
                     */
                    "tcp-mss"?: number | boolean;
                    /**
                     * @description TCP window scale option: a value, or true/false.
                     * @example 3
                     */
                    "tcp-wscale"?: number | boolean;
                    /**
                     * @description TCP timestamp option: a value, or true/false.
                     * @example true
                     */
                    "tcp-tsecho"?: number | boolean;
                    /**
                     * @description TCP SACK-permitted option.
                     * @example true
                     */
                    "tcp-sackok"?: boolean;
                    /**
                     * @description Do not reset connections after a SYN-ACK.
                     * @example false
                     */
                    noreset?: boolean;
                    /**
                     * @description BPF filter for what is received, as tcpdump takes it; bpf.derive writes the one that fits a scan. Needs libpcap, not PF_RING.
                     * @example tcp
                     */
                    bpf?: string;
                    /**
                     * @description Network interfaces to send from.
                     * @example [
                     *       "eth0"
                     *     ]
                     */
                    adapter?: string[];
                    /**
                     * @description Source addresses, one entry per adapter.
                     * @example [
                     *       "10.0.0.9"
                     *     ]
                     */
                    "adapter-ip"?: string[];
                    /**
                     * @description Source port or a power-of-two range, one entry per adapter.
                     * @example [
                     *       "40000"
                     *     ]
                     */
                    "adapter-port"?: string[];
                    /**
                     * @description Source MAC addresses, one entry per adapter.
                     * @example [
                     *       "00-11-22-33-44-55"
                     *     ]
                     */
                    "adapter-mac"?: string[];
                    /**
                     * @description VLAN tags, one entry per adapter.
                     * @example [
                     *       10
                     *     ]
                     */
                    vlan?: number[];
                    /**
                     * @description Gateway MAC addresses, one entry per adapter.
                     * @example [
                     *       "66-55-44-33-22-11"
                     *     ]
                     */
                    "router-mac"?: string[];
                    /**
                     * @description Gateway MAC addresses for IPv4.
                     * @example [
                     *       "66-55-44-33-22-11"
                     *     ]
                     */
                    "router-mac-ipv4"?: string[];
                    /**
                     * @description Gateway MAC addresses for IPv6.
                     * @example [
                     *       "66-55-44-33-22-11"
                     *     ]
                     */
                    "router-mac-ipv6"?: string[];
                    /**
                     * @description Gateway IPv4 addresses whose MAC is resolved by ARP.
                     * @example [
                     *       "10.0.0.1"
                     *     ]
                     */
                    "router-ip"?: string[];
                    /**
                     * @description Use the PF_RING driver.
                     * @example false
                     */
                    pfring?: boolean;
                    /**
                     * @description Use the Windows send queue.
                     * @example false
                     */
                    sendq?: boolean;
                    /**
                     * @description The content of an nmap-payloads file.
                     * @example udp 9999 "x"
                     */
                    "nmap-payloads"?: string;
                    /**
                     * @description Base64 of a capture whose UDP payloads are used.
                     * @example 1MOyoQIABAAAAAAAAAAAAP//AAABAAAA
                     */
                    "pcap-payloads"?: string;
                    /**
                     * @description Keep the received packets as the artifact capture.pcap.
                     * @example false
                     */
                    "pcap-filename"?: boolean;
                    /**
                     * @description The content of a Lua script; it runs as the server's user, so the operator enables it with --allow-scripts.
                     * @example -- nothing
                     */
                    script?: string;
                    /**
                     * @description Log level; the lines arrive as log events.
                     * @example 1
                     */
                    verbosity?: number;
                    /**
                     * @description Log every packet.
                     * @example false
                     */
                    "packet-trace"?: boolean;
                    /**
                     * @description Log the user-mode TCP stack.
                     * @example false
                     */
                    "debug-tcp"?: boolean;
                };
            };
        };
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        expression: components["schemas"]["Expression"];
                        /** @description What else passes, and why. */
                        notes: string[];
                        program: components["schemas"]["Program"];
                    };
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "bpf.language": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @description By kind. */
                        words: {
                            /** @description The word. */
                            name: string;
                            /**
                             * @description A left-out word is refused, not ignored.
                             * @enum {string}
                             */
                            kind: "keyword" | "protocol" | "number" | "left-out";
                            /** @description The protocol number, or the number the word stands for. */
                            value: number | null;
                        }[];
                    };
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "script.run": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                /**
                 * @example {
                 *       "source": "let plan = scan_plan(#{ range: params.range, ports: \"80\" });\nprint(`${plan.probes} probes`);\nplan.admitted",
                 *       "params": {
                 *         "range": [
                 *           "10.0.0.0/30"
                 *         ]
                 *       }
                 *     }
                 */
                "application/json": {
                    source: components["schemas"]["Source"];
                    params?: components["schemas"]["Params"];
                    "deadline-seconds"?: components["schemas"]["Deadline"];
                };
            };
        };
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Ran"];
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "script.stream": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                /**
                 * @example {
                 *       "source": "for rate in [100, 1000] {\n  print(scan_plan(#{ range: [\"10.0.0.0/24\"], ports: \"80\", rate: rate }).seconds);\n}"
                 *     }
                 */
                "application/json": {
                    source: components["schemas"]["Source"];
                    params?: components["schemas"]["Params"];
                    "deadline-seconds"?: components["schemas"]["Deadline"];
                };
            };
        };
        responses: {
            /** @description Events named state, progress, record and log, then `done` with this value. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "text/event-stream": components["schemas"]["Ran"];
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "script.check": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                /**
                 * @example {
                 *       "source": "scan_plan(#{ rnage: [\"10.0.0.0/30\"] })"
                 *     }
                 */
                "application/json": {
                    source: components["schemas"]["Source"];
                };
            };
        };
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @description Whether it parses. A warning does not make it invalid. */
                        valid: boolean;
                        /** @description What to look at. */
                        findings: {
                            /**
                             * @description An error keeps the script from running.
                             * @enum {string}
                             */
                            severity: "error" | "warning";
                            /** @description What is wrong. */
                            message: string;
                            /** @description From 1. */
                            line: number;
                            /** @description From 1. */
                            column: number;
                        }[];
                        /** @description The operations it names. */
                        operations: {
                            /** @description The operation. */
                            id: string;
                            /**
                             * @description The most it may do.
                             * @enum {string}
                             */
                            effect: "read" | "process" | "state" | "network";
                        }[];
                    };
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "script.functions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @description The operations first, in the order of the contract. */
                        functions: {
                            /** @description Its name in a script. */
                            name: string;
                            /** @description The operation it carries out; null for one of the language. */
                            operation: string | null;
                            /**
                             * @description The most it may do.
                             * @enum {string}
                             */
                            effect: "read" | "process" | "state" | "network";
                            /** @description How it is called. */
                            signature: string;
                            /** @description What it does. */
                            description: string;
                            /** @description Keys of the map it takes; a dash may be written as an underscore. */
                            inputs: {
                                /** @description The key. */
                                name: string;
                                /** @description JSON type of its value. */
                                type: string;
                                /** @description What it means. */
                                description: string;
                                /** @description Whether a call needs it. */
                                required: boolean;
                            }[];
                        }[];
                    };
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "script.library": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @description From simple to longer. */
                        scripts: {
                            /** @description Its file name without the ending. */
                            name: string;
                            /** @description What it does. */
                            title: string;
                            /** @description How it goes about it. */
                            summary: string;
                            params: components["schemas"]["Params"];
                            source: components["schemas"]["Source"];
                        }[];
                    };
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "capture.plan": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: {
            content: {
                /**
                 * @example {
                 *       "filter": "udp port 53",
                 *       "handler": "dns-observer"
                 *     }
                 */
                "application/json": {
                    filter?: components["schemas"]["Expression"];
                    handler?: components["schemas"]["HandlerName"];
                    config?: components["schemas"]["HandlerConfig"];
                    rules?: components["schemas"]["CaptureRules"];
                    retention?: components["schemas"]["Retention"];
                };
            };
        };
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CapturePlan"];
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "capture.list": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @description Oldest first. */
                        captures: components["schemas"]["CaptureSession"][];
                    };
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "capture.start": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                /**
                 * @example {
                 *       "data": "1MOyoQIABAAAAAAAAAAAAP//AAABAAAAAPFTZQAAAABLAAAASwAAAAIAAAAAAgIAAAAAAQgARQAAPQABQABAEU48wAACCsYzZDXVhAA1ACng3hI0AQAAAQAAAAAAAAN3d3cHZXhhbXBsZQNjb20AAAEAAQHxU2UAAAAAWwAAAFsAAAACAAAAAAICAAAAAAEIAEUAAE0AAUAAQBFOLMYzZDXAAAIKADXVhAA5CbsSNIGAAAEAAQAAAAADd3d3B2V4YW1wbGUDY29tAAABAAHADAABAAEAAAA8AATAAAIHAvFTZQAAAABPAAAATwAAAAIAAAAAAgIAAAAAAQgARQAAQQABQABAEU44wAACCsYzZDXVhQA1AC3uERI1AQAAAQAAAAAAAAdtaXNzaW5nB2V4YW1wbGUDY29tAAAcAAED8VNlAAAAAE8AAABPAAAAAgAAAAACAgAAAAABCABFAABBAAFAAEARTjjGM2Q1wAACCgA11YUALW2OEjWBgwABAAAAAAAAB21pc3NpbmcHZXhhbXBsZQNjb20AABwAAQ==",
                 *       "filter": "udp port 53",
                 *       "rules": [
                 *         {
                 *           "name": "names",
                 *           "handler": "dns-observer"
                 *         }
                 *       ]
                 *     }
                 */
                "application/json": {
                    /** @description Base64 of a pcap file. pcapng is refused; convert it with editcap -F pcap. */
                    data: string;
                    filter?: components["schemas"]["Expression"];
                    handler?: components["schemas"]["HandlerName"];
                    config?: components["schemas"]["HandlerConfig"];
                    rules?: components["schemas"]["CaptureRules"];
                    retention?: components["schemas"]["Retention"];
                };
            };
        };
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CaptureStarted"];
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "capture.status": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @example c1766140000000-0123456789ab */
                session: components["schemas"]["SessionId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CaptureSession"];
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "capture.stop": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @example c1766140000000-0123456789ab */
                session: components["schemas"]["SessionId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CaptureSession"];
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "stream.read": {
        parameters: {
            query?: {
                /** @example 1 */
                cursor?: number;
                limit?: number;
                "max-bytes"?: number;
                /** @example 1000 */
                "wait-ms"?: number;
                held?: number;
            };
            header?: never;
            path: {
                /** @example c1766140000000-0123456789ab */
                session: components["schemas"]["SessionId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StreamPage"];
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "stream.follow": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @example c1766140000000-0123456789ab */
                session: components["schemas"]["SessionId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                /**
                 * @example {
                 *       "session": "c1766140000000-0123456789ab",
                 *       "seconds": 5
                 *     }
                 */
                "application/json": {
                    /**
                     * @description Longest time to follow.
                     * @default 30
                     */
                    seconds?: number;
                    /**
                     * @description The next event not yet read; 1 is the first.
                     * @default 1
                     */
                    cursor?: number;
                };
            };
        };
        responses: {
            /** @description Events named state, progress, record and log, then `done` with this value. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "text/event-stream": {
                        session: components["schemas"]["SessionId"];
                        /** @description Pass as cursor next time. */
                        cursor: number;
                        /** @description Events streamed. */
                        events: number;
                        /** @description Events between the cursor asked for and the first one streamed that the journal no longer held. */
                        gap: number;
                        /** @description The session still reads its source. */
                        running: boolean;
                    };
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "bindings.upsert": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @example c1766140000000-0123456789ab */
                session: components["schemas"]["SessionId"];
                /** @example names */
                rule: components["schemas"]["RuleName"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                /**
                 * @example {
                 *       "session": "c1766140000000-0123456789ab",
                 *       "rule": "names",
                 *       "handler": "dns-observer",
                 *       "expected-generation": 1
                 *     }
                 */
                "application/json": {
                    /** @description The generation the caller saw active. Another one active now is a conflict. */
                    "expected-generation"?: number;
                    config?: components["schemas"]["HandlerConfig"];
                    handler?: components["schemas"]["HandlerName"];
                };
            };
        };
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Binding"];
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "extensions.list": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @description By id. */
                        extensions: components["schemas"]["Extension"][];
                        /** @description Packages in the operator's folder that were not taken, each with its file, line and reason. */
                        refused: string[];
                    };
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "extensions.install": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                /**
                 * @example {
                 *       "package": "dns-observer"
                 *     }
                 */
                "application/json": {
                    package: components["schemas"]["PackageData"];
                };
            };
        };
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Extension"];
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "extensions.validate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                /**
                 * @example {
                 *       "package": "dns-observer"
                 *     }
                 */
                "application/json": {
                    package: components["schemas"]["PackageData"];
                };
            };
        };
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Validation"];
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "extensions.activate": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @example dns-observer */
                id: components["schemas"]["HandlerId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                /**
                 * @example {
                 *       "id": "dns-observer",
                 *       "revision": 1
                 *     }
                 */
                "application/json": {
                    /** @description The revision to activate. */
                    revision?: number;
                };
            };
        };
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Extension"];
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "extensions.rollback": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @example dns-observer */
                id: components["schemas"]["HandlerId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Extension"];
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "contract.options": {
        parameters: {
            query?: {
                use?: "input" | "content" | "artifact" | "operation" | "managed" | "refused" | "inert";
                /** @example rate */
                name?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @description Each with its type, its use and its reason. */
                        options: Record<string, never>[];
                        /** @description How many there are. */
                        total: number;
                    };
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    "contract.operations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The answer. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @description SHA-256 of the contract files. */
                        fingerprint: string;
                        /** @description Each with its name on every surface and whether it works here. */
                        operations: Record<string, never>[];
                    };
                };
            };
            /** @description A refusal or a failure. */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
}
