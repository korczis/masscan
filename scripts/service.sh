#!/bin/sh
# Installs masscan as a service of this machine, or of the user who runs it, and takes it away
# again. Installing starts nothing: enabling is a command of its own, which it names at the end.
#
#   sh scripts/service.sh install system|user [SWITCHES OF THE SERVICE...]
#   sh scripts/service.sh uninstall system|user
#
# BINDIR and LIBEXECDIR say where `make install install-surfaces` put the programs and where the
# copy of masscan goes that only the service may run. docs/surfaces/service.md explains it.
set -eu

BINDIR=${BINDIR:-/usr/bin}
LIBEXECDIR=${LIBEXECDIR:-/usr/libexec}
account=masscand
worker=$LIBEXECDIR/masscan/masscan

die() {
  echo "service.sh: $*" >&2
  exit 1
}

usage() {
  sed -n '2,9s/^# \{0,1\}//p' "$0" >&2
  exit 2
}

needs() {
  for tool in "$@"; do
    command -v "$tool" >/dev/null || die "$tool is missing"
  done
}

# Writes standard input to a file in one step, so that systemd never reads half a unit.
put() {
  new=$(mktemp "$1.XXXXXX")
  cat >"$new"
  chmod 644 "$new"
  mv "$new" "$1"
}

[ $# -ge 2 ] || usage
action=$1 manager=$2
shift 2

case $manager in
system)
  unit=/etc/systemd/system/masscan.service
  ctl() { systemctl "$@"; }
  follow='journalctl -u masscan.service -f'
  enable='systemctl enable --now masscan.service'
  ;;
user)
  unit=${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/masscan.service
  ctl() { systemctl --user "$@"; }
  follow='journalctl --user -u masscan.service -f'
  enable='systemctl --user enable --now masscan.service'
  ;;
*) usage ;;
esac

# Before version 244 systemd does not know the unit's ExecStart=:. Before 250 it also counts what
# is wrong with other units, and knows no %d.
verify() {
  set -- "$work/masscan.service"
  version=$(systemctl --version | awk 'NR == 1 { print int($2) }')
  [ "$version" -ge 244 ] || die "the unit needs systemd 244 or later; this is $version"
  if [ "$version" -ge 250 ]; then
    set -- --recursive-errors=no "$@"
  elif grep -q '^LoadCredential=' "$work/masscan.service"; then
    die "a token needs systemd 250 or later"
  fi
  systemd-analyze "--$manager" verify "$@"
}

# The state directory that systemd does not manage, without the quoting of a unit. Nothing when
# there is none.
other_state() {
  quoted=$(sed -n 's/^ReadWritePaths=//p' "$work/masscan.service")
  case $quoted in
  *\\*) die "the installer takes no state directory with a quote or a backslash: $quoted" ;;
  esac
  printf '%s\n' "$quoted" | sed -e 's/^"\(.*\)"$/\1/' -e 's/%%/%/g'
}

# It has to be there and be the account's. One that belongs to somebody else is never taken over.
own_state() {
  [ -n "$state" ] || return 0
  [ -e "$state" ] || install -d -o "$account" -g "$account" -m 700 "$state"
  [ "$(stat -c %U "$state")" = "$account" ] || die "$state does not belong to the account $account"
}

install_service() {
  needs systemctl systemd-analyze
  [ -x "$BINDIR/masscand" ] || die "no $BINDIR/masscand; run make install install-surfaces first"
  [ $# -gt 0 ] || set -- --api --mcp --webmcp
  if [ "$manager" = system ]; then
    [ "$(id -u)" = 0 ] || die "a service of the machine is installed by root"
    [ -x "$BINDIR/masscan" ] || die "no $BINDIR/masscan; run make install first"
    needs setcap useradd getent
  fi
  # Refused settings, and a unit that systemd does not take, end it here: nothing has changed yet.
  # The service of the machine gets a masscan of its own, which is not there before the first
  # installation, so what is checked is the one it is copied from.
  if [ "$manager" = system ]; then
    "$BINDIR/masscand" "$@" "--masscan=$BINDIR/masscan" --check-server-config >/dev/null
    set -- "$@" "--masscan=$worker"
  else
    "$BINDIR/masscand" "$@" --check-server-config >/dev/null
  fi
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  "$BINDIR/masscand" "$@" "--systemd-unit=$manager" >"$work/masscan.service"
  verify
  state=$(other_state)
  if [ "$manager" = system ]; then
    getent group "$account" >/dev/null || groupadd --system "$account"
    getent passwd "$account" >/dev/null || useradd --system --gid "$account" \
      --home-dir /nonexistent --no-create-home --shell /usr/sbin/nologin "$account"
    own_state
    # A copy, so that the right to send raw packets is this account's and not every user's.
    install -d -m 755 "$LIBEXECDIR/masscan"
    install -o root -g "$account" -m 750 "$BINDIR/masscan" "$worker"
    setcap cap_net_raw,cap_net_admin+ep "$worker"
  else
    mkdir -p "$(dirname "$unit")"
  fi
  put "$unit" <"$work/masscan.service"
  ctl daemon-reload
  echo "installed $unit"
  if ctl --quiet is-active masscan.service; then
    echo "it runs with its old settings until: ${enable%%enable*}restart masscan.service"
  else
    echo "start it:  $enable"
  fi
  echo "follow it: $follow"
}

uninstall_service() {
  needs systemctl
  [ "$manager" = user ] || [ "$(id -u)" = 0 ] || die "a service of the machine is removed by root"
  if [ -e "$unit" ]; then
    ctl disable --now masscan.service
    rm -f "$unit"
    ctl daemon-reload
  fi
  if [ "$manager" = system ]; then
    rm -f "$worker"
    rmdir "$LIBEXECDIR/masscan" 2>/dev/null || true
    echo "removed; the jobs are still in /var/lib/masscand, and the account $account owns them"
  else
    echo "removed; the jobs are still where they were"
  fi
}

case $action in
install) install_service "$@" ;;
uninstall) uninstall_service ;;
*) usage ;;
esac
