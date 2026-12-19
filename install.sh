#!/bin/sh
# Builds masscan and masscand from https://github.com/korczis/masscan and puts them into your home
# directory. It asks for no administrator, sends no packet and starts no scan.
#
#   curl -fsSL https://korczis.github.io/masscan/install.sh | sh
#   curl -fsSL https://korczis.github.io/masscan/install.sh | sh -s -- --claude --allow 10.20.0.0/24
#
#   --claude         add masscan to Claude Code as an MCP server (claude mcp add)
#   --allow RANGE    what Claude Code may scan; repeat it for more. Without it only offline work runs
#   --max-rate PPS   packets per second over all scans together (the server's default is 1000)
#   --scope SCOPE    where Claude Code keeps it: local, project or user (default: user)
#   --prefix DIR     install into DIR/bin (default: ~/.local)
#   --ref REF        a branch, tag or commit instead of the one this script was published with
#   --uninstall      remove both programs and the entry in Claude Code
#
# Everything is inside main(), called on the last line, so a download cut short runs nothing.
set -eu

say() { printf 'masscan: %s\n' "$*"; }
die() { printf 'masscan: %s\n' "$*" >&2; exit 1; }
value() { [ "$#" -ge 2 ] && [ -n "$2" ] || die "$1 needs a value"; }

# Whether $1 is at least $2, both as MAJOR.MINOR.
recent() {
  [ "${1%%.*}" -gt "${2%%.*}" ] && return 0
  minor=${1#*.}
  [ "${1%%.*}" -eq "${2%%.*}" ] && [ "${minor%%.*}" -ge "${2#*.}" ]
}

main() {
  repository=${MASSCAN_REPOSITORY:-https://github.com/korczis/masscan}
  ref=${MASSCAN_REF:-7dad5c57c6acb7ae895e7461a46c6ef95cd9edf7}
  prefix=$HOME/.local
  scope=user
  claude=
  remove=
  ranges=
  rate=

  while [ "$#" -gt 0 ]; do
    case $1 in
      --claude) claude=1 ;;
      --uninstall) remove=1 ;;
      --allow) value "$@"; ranges="$ranges $2"; shift ;;
      --max-rate) value "$@"; rate=$2; shift ;;
      --scope) value "$@"; scope=$2; shift ;;
      --prefix) value "$@"; prefix=$2; shift ;;
      --ref) value "$@"; ref=$2; shift ;;
      *) die "unknown option $1; read the first lines of the script" ;;
    esac
    shift
  done
  # These end up on a command line, so they may hold nothing but what an address, a number or a
  # scope is made of.
  case $ranges in *[!0-9A-Fa-f:./\ -]*) die "--allow takes addresses, CIDR or first-last ranges" ;; esac
  case $rate in *[!0-9.]*) die '--max-rate takes a number' ;; esac
  case $scope in local | project | user) ;; *) die '--scope is local, project or user' ;; esac

  if [ -n "$remove" ]; then
    rm -f "$prefix/bin/masscan" "$prefix/bin/masscand"
    if command -v claude > /dev/null; then claude mcp remove --scope "$scope" masscan || say 'Claude Code had no entry'; fi
    say "removed from $prefix/bin"
    return
  fi

  lacks=
  for tool in git make cc cargo; do command -v "$tool" > /dev/null || lacks="$lacks $tool"; done
  if [ -n "$claude" ]; then command -v claude > /dev/null || lacks="$lacks claude"; fi
  [ -z "$lacks" ] || die "missing:$lacks. Rust comes from https://rustup.rs, the others from your system's packages. Nothing was changed."
  rust=$(cargo --version | cut -d' ' -f2)
  recent "$rust" 1.90 || die "cargo is $rust, and 1.90 is needed: rustup update. Nothing was changed."

  # Named, because mktemp on macOS does not look at TMPDIR by itself.
  work=$(mktemp -d "${TMPDIR:-/tmp}/masscan.XXXXXX")
  trap 'rm -rf "$work"' EXIT
  trap 'exit 1' INT TERM
  say "fetching $repository at $ref"
  git init --quiet "$work"
  git -C "$work" fetch --quiet --depth 1 "$repository" "$ref"
  git -C "$work" checkout --quiet FETCH_HEAD
  [ -d "$work/rust/masscand" ] || die "$ref has no server to build. Nothing was changed."

  say 'building; this takes a few minutes'
  if ! { make -C "$work" && make -C "$work" surfaces; } > "$work/build.log" 2>&1; then
    tail -n 20 "$work/build.log" >&2
    die 'the build failed. Nothing was changed.'
  fi
  mkdir -p "$prefix/bin"
  # Claude Code starts the program from any directory, so the path has to be a whole one.
  prefix=$(CDPATH='' cd "$prefix" && pwd)
  # A new file each, so that a program that is running keeps its own.
  for program in masscan masscand; do
    cp "$work/bin/$program" "$prefix/bin/.$program.new"
    chmod 755 "$prefix/bin/.$program.new"
    mv -f "$prefix/bin/.$program.new" "$prefix/bin/$program"
  done
  say "installed masscan and masscand into $prefix/bin"

  if [ -n "$claude" ]; then
    set -- --mcp --mcp-transport=stdio
    for range in $ranges; do set -- "$@" --allow "$range"; done
    if [ -n "$rate" ]; then set -- "$@" --max-rate "$rate"; fi
    claude mcp remove --scope "$scope" masscan > /dev/null 2>&1 || true
    claude mcp add --scope "$scope" masscan -- "$prefix/bin/masscand" "$@" > /dev/null
    if [ -n "$ranges" ]; then
      say "Claude Code may scan:$ranges"
      if [ "$(uname -s)" = Darwin ]; then
        say "before the first real scan give your user access to /dev/bpf*, for example through Wireshark's ChmodBPF"
      else
        say "before the first real scan give masscan the right to send: sudo setcap cap_net_raw,cap_net_admin+ep \"$prefix/bin/masscan\""
      fi
    else
      say 'Claude Code may plan and rehearse, and transmit nothing; name a network with --allow'
    fi
  fi

  # Another masscan, such as a package's, knows none of this. It may come first on the PATH, and a
  # shell that has started it before goes on starting it, wherever this one stands.
  bin=$(CDPATH='' cd "$prefix/bin" && pwd -P)
  found=
  before=
  behind=
  IFS=:
  for dir in $PATH; do
    [ -x "$dir/masscan" ] || continue
    if [ "$(CDPATH='' cd "$dir" && pwd -P)" = "$bin" ]; then found=1
    elif [ -n "$found" ]; then behind=${behind:-$dir/masscan}
    else before=${before:-$dir/masscan}
    fi
  done
  unset IFS
  if [ -n "$before" ]; then say "another masscan comes first on your PATH: $before"; fi
  if [ -z "$found" ] || [ -n "$before" ]; then
    say "add it to your PATH: export PATH=\"$prefix/bin:\$PATH\""
  elif [ -n "$behind" ]; then
    say "there is another masscan, $behind, and this shell may remember it. Make it look again: hash -r"
  fi
  say 'next: https://korczis.github.io/masscan/tutorial/'
}

main "$@"
