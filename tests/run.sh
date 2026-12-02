#!/usr/bin/env bash
# Runs Snap Hover in a separate, headless GNOME Shell with its own D-Bus session and its own
# config, data, cache and runtime folders, and drives it with a simulated pointer.
# Nothing here touches the desktop you are logged in to.
#
#   tests/run.sh            run the checks
#   KEEP=1 tests/run.sh     keep the temporary folder (shell log, screenshots)
set -u
REPO="$(cd "$(dirname "$0")/.." && pwd)"
T="$(mktemp -d "${TMPDIR:-/tmp}/sht.XXXXXX")"
UUID=snap-hover@zorl.cloud
mkdir -p "$T"/{cfg,r,cache,data/gnome-shell/extensions}
chmod 700 "$T/r"
# A Unix socket path may be at most 107 characters. GNOME Shell aborts (and the system
# shows a crash report) if its Wayland socket path is longer, so stop here instead.
SOCKET="$T/r/wl-sh.lock"
if [ "${#SOCKET}" -gt 100 ]; then
    echo "The temporary folder path is too long for a socket (${#SOCKET} characters): $T" >&2
    echo "Set TMPDIR to a shorter path and run again." >&2
    rm -rf "$T"
    exit 2
fi
cp -r "$REPO/src" "$T/data/gnome-shell/extensions/$UUID"
glib-compile-schemas --strict "$T/data/gnome-shell/extensions/$UUID/schemas" || exit 2
# A clean environment: a shell started from inside a snap or another sandbox would
# otherwise pick up that sandbox's settings schemas.
env -i HOME="$HOME" USER="$(id -un)" LOGNAME="$(id -un)" LANG=en_US.UTF-8 \
    PATH=/usr/local/bin:/usr/bin:/bin XDG_DATA_DIRS=/usr/local/share:/usr/share \
    XDG_CONFIG_HOME="$T/cfg" XDG_RUNTIME_DIR="$T/r" XDG_DATA_HOME="$T/data" XDG_CACHE_HOME="$T/cache" \
    WAYLAND_DISPLAY=wl-sh GDK_BACKEND=wayland \
    timeout "${TEST_TIMEOUT:-240}" dbus-run-session -- "$REPO/tests/${INNER:-inner.sh}" "$T" "$REPO" > "$T/out.log" 2>&1
grep -E '^(PASS|FAIL|INFO)' "$T/out.log"
pass=$(grep -c '^PASS' "$T/out.log"); fail=$(grep -c '^FAIL' "$T/out.log")
# Only the log written while the checks ran counts: GNOME Shell prints warnings of its own
# while it is being shut down at the end.
lines=$(cat "$T/log-lines-before-shutdown" 2>/dev/null || wc -l < "$T/shell.log")
head -n "$lines" "$T/shell.log" > "$T/shell-run.log"
# The extension reports its own failures with console.error, which the shell logs as
# "GNOME Shell-CRITICAL: [snap-hover] ...", and the shell reports an extension it could
# not load as "GNOME Shell-CRITICAL: Extension snap-hover@zorl.cloud: ...". Both count:
# a panel that fails to open is caught inside the extension and would otherwise pass as
# a quiet log.
PATTERN='JS ERROR|Gjs-CRITICAL|SyntaxError|TypeError|ReferenceError|CRITICAL.*(\[snap-hover\]|snap-hover@zorl\.cloud)'
errors=$(grep -cE "$PATTERN" "$T/shell-run.log" 2>/dev/null)
echo "---- $pass passed, $fail failed, $errors error line(s) in the shell log"
[ "$errors" != 0 ] && grep -E "$PATTERN" -A6 "$T/shell-run.log" | head -40
if [ "${KEEP:-0}" = 1 ]; then echo "kept: $T"; else rm -rf "$T"; fi
[ "$fail" = 0 ] && [ "$errors" = 0 ] && [ "$pass" -gt 0 ]
