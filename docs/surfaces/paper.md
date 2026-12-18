---
# Derived by web/docs.mjs from this text and web/site/features.yaml.
title: "One contract, five surfaces"
description: "A typed and bounded interface to an Internet-scale port scanner for programs and agents. A technical report of the maintainers of korczis/masscan. It has not been peer reviewed. Every measured number in it is written by a script from the results of the test suites and the benchmark of this repository."
operations: [targets.cidr, system.status]
---

# One contract, five surfaces

**A typed and bounded interface to an Internet-scale port scanner for programs and agents.** A technical
report of the maintainers of korczis/masscan. It has not been peer reviewed. Every measured number in it
is written by a script from the results of the test suites and the benchmark of this repository.

## Abstract

Network scanners were written for a person at a terminal. Programs, and now language model agents, use
them by composing command lines and reading text, which loses types, hides errors and gives the caller
all the authority of the process. We describe a layer around masscan that removes these three problems
without changing how the scanner works. A single contract names every option its parser knows. HTTP, MCP, WebMCP,
GraphQL and a command line are derived from it when the server starts. A policy that only the operator
sets judges what the scanner says it understood, not what the caller wrote. We check the closure of the
contract against the C source, compare the answers of all surfaces to the same input, and measure what
each surface costs. The result is a scanner an agent can be given without giving it the network.

## 1. Introduction

masscan [1] sends raw packets from a stateless loop and visits a range in a computed random order, so a
single machine can probe very large networks. ZMap [2] showed the same idea for single-port surveys.
Both are programs for a person: options are text, results are lines, and whoever may start the process
may scan anything.

Agents change who the caller is. A model that writes a command line can be wrong, and text it reads
from a scanned host can try to steer it. This is the confused deputy [3] in a new place: the process has
the right to send raw packets, and the words that direct it come from elsewhere. Three questions follow.

1. How can every function of a large C program be offered over several protocols without writing, and
   then maintaining, each of them by hand?
2. Where must a limit be checked so that no surface and no spelling of an option gets around it?
3. What does such a layer cost, compared with starting the program?

## 2. Design

### 2.1 A closed contract

The contract is three lists: the options of masscan, the operations of the server, and the switches only
its operator sets. An option is a typed input, an operation of its own, a switch of the operator, or
refused with a reason. Nothing may be absent. A program reads the tables of masscan's parser again from
the C source and fails the build for a name the contract does not have.

<!-- begin summary -->
**29 operations**, each on **5 surfaces**; **88** of masscan's **149 options** are typed inputs, 17 became operations, 18 belong to the operator, and 26 are refused or have no effect in masscan itself, each with its reason.
<!-- end summary -->

<!-- begin figure options -->
<!-- end figure options -->

### 2.2 Derived surfaces

Each surface is a function of the contract. An operation that only reads is a GET and a GraphQL query,
one with an effect a POST and a mutation, one that streams server-sent events and a subscription. The
same schema is the input of the MCP [4] tool, of the WebMCP [5] tool and of the form on the web page. A
surface carries a request in and an answer out. It holds no rule, so it cannot hold a different one.

### 2.3 Judging what was understood

A wrapper that checks the caller's words has to parse them exactly as the program does. Any difference is
a way around the check. The server therefore does not check the words. It writes a configuration file
from typed values, lets masscan read it and print it back, and judges that.

```mermaid
flowchart LR
  R["request<br>typed input"] --> C["plan.conf<br>written by the server"]
  C --> E["masscan --echo<br>what it understood"]
  E --> P["policy<br>network, rate, budget"]
  P -->|"inside"| J["job<br>masscan runs the same file"]
  P -.->|"outside"| X["refused<br>scope_denied"]
```

The file that was judged is the file that runs. Limits are arguments of the server process. No operation
reads or writes them, in line with the principles of fail-safe defaults and complete mediation [6]: with
no `--allow`, nothing is transmitted.

### 2.4 Separated rights

The server listens and has no privilege. masscan sends and does not listen. The server starts it without
a shell, in a process group of its own, with paths it chose itself. A fault in the part that faces
callers does not hand over raw sockets.

### 2.5 Jobs

A scan is a job with numbered events and records on disk. A reader names the last event it saw and gets
the rest, so a lost connection costs nothing. masscan ends with status 0 after some errors, so success
is claimed only if it also reported none.

## 3. Method

**Closure.** The names in the parser's source are compared with the contract as sets.

**Equivalence.** One input of each operation, and one value of each option a caller can set, goes through
HTTP, the official MCP client, native WebMCP in Chrome, GraphQL and the command line. After removing
identifiers and times, the answers must be equal. This is differential testing [7] of five
implementations that should be one.

**Ground truth.** A real scan is compared with ordinary TCP connections to the same ports.

**Cost.** Each operation is called repeatedly over loopback on each surface. Medians and 95th
percentiles are reported, and the time masscan itself needs is measured without the server.

## 4. Results

### 4.1 Coverage and equivalence

<!-- begin coverage -->
<!-- end coverage -->

<!-- begin verified -->
<!-- end verified -->

### 4.2 Cost

<!-- begin machine -->
<!-- end machine -->

<!-- begin figure latency -->
<!-- end figure latency -->

<!-- begin latency -->
<!-- end latency -->

Most of the time of an operation that asks masscan is the start of its process. The layer adds what the
figure shows beside it.

<!-- begin scans -->
<!-- end scans -->

## 5. Limits of this work

- The equivalence test uses one value for each option. It shows that surfaces agree, not that masscan is
  right about every value.
- Coverage of lines is not coverage of behaviour.
- The benchmark runs over loopback on one shared machine. It says what the layer costs there, not how
  fast a scan is on a network. We did not measure transmission rates.
- The real scan covers a small network with a known answer. It is a check and not a survey.
- The policy bounds where packets go. It does not decide whether the operator was authorised to allow a
  network, and it does not stop an agent from sending results to the model behind it.
- A banner is text a remote host chose. The server marks it as data, and an agent can still be misled.

## 6. Related work

ZMap [2] and masscan [1] define the stateless scanner. masscan's order comes from a small cipher over the
range, after the construction of Black and Rogaway for arbitrary domains [8]. MCP [4] gives agents typed tools, WebMCP [5] proposes the
same inside a web page, and OpenAPI [9] and GraphQL [10] describe interfaces for programs. These define
how a tool is described. This work is about deriving all of them from one description and checking that
the description is complete.

## 7. Conclusion

Deriving the surfaces made their agreement a property that a test can check. Judging what the program
understood made the limit independent of how a request was written. Both are small, and neither needed a
change of the scanner. The tests did find defects in its C code, which are repaired in the fork and listed
in [fork.md](fork.md).

## Reproduce it

```sh
git clone https://github.com/korczis/masscan && cd masscan
make -j4 && make surfaces && yarn --cwd web install --frozen-lockfile
export EVIDENCE="$(mktemp -d)"
sh tests/suites.sh functions types waits examples parity guide page
node tests/bench/bench.mjs
```

[What is tested](verification.md) has the remaining steps, and
[the workflow](../../.github/workflows/surfaces.yml) runs all of them for every change.

## References

1. R. D. Graham. *MASSCAN: Mass IP port scanner.* <https://github.com/robertdavidgraham/masscan>, 2013.
2. Z. Durumeric, E. Wustrow, J. A. Halderman. *ZMap: Fast Internet-wide scanning and its security
   applications.* USENIX Security Symposium, 2013.
3. N. Hardy. *The confused deputy.* ACM SIGOPS Operating Systems Review 22(4), 1988.
4. *Model Context Protocol specification.* <https://modelcontextprotocol.io>.
5. *WebMCP.* W3C Web Machine Learning Community Group. <https://github.com/webmachinelearning/webmcp>.
6. J. H. Saltzer, M. D. Schroeder. *The protection of information in computer systems.* Proceedings of the
   IEEE 63(9), 1975.
7. W. M. McKeeman. *Differential testing for software.* Digital Technical Journal 10(1), 1998.
8. J. Black, P. Rogaway. *Ciphers with arbitrary finite domains.* CT-RSA, 2002.
9. *OpenAPI Specification 3.1.* <https://spec.openapis.org/oas/v3.1.0>.
10. *GraphQL specification.* <https://spec.graphql.org>.
