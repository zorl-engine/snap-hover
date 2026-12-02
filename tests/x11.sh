#!/usr/bin/env bash
# Checks Snap Hover in an X11 session, which GNOME Shell 46 to 48 still have. There the
# compositor sees no pointer motion over application windows, so the extension asks for
# the position on a timer (src/lib/pointer.js); tests/run.sh, which is headless Wayland,
# never goes that way.
#
# Like run.sh, this starts a separate GNOME Shell with its own D-Bus session and its own
# config, data, cache and runtime folders, on a virtual X server, and drives it with
# xdotool. Nothing here touches the desktop you are logged in to.
#
#   tests/x11.sh            run the checks (needs xvfb, xauth and xdotool)
#   KEEP=1 tests/x11.sh     keep the temporary folder (shell log)
#
# On a GNOME Shell without an X11 session (49 and later) it says so and stops.
set -u
REPO="$(cd "$(dirname "$0")/.." && pwd)"
if ! gnome-shell --help 2>&1 | grep -q -- '--x11'; then
    echo "SKIP $(gnome-shell --version) has no X11 session"
    exit 0
fi
for tool in xvfb-run xdotool; do
    command -v "$tool" >/dev/null || { echo "tests/x11.sh needs $tool" >&2; exit 2; }
done
T="$(mktemp -d "${TMPDIR:-/tmp}/shx.XXXXXX")"
UUID=snap-hover@zorl.cloud
mkdir -p "$T"/{cfg,r,cache,data/gnome-shell/extensions}
chmod 700 "$T/r"
cp -r "$REPO/src" "$T/data/gnome-shell/extensions/$UUID"
glib-compile-schemas --strict "$T/data/gnome-shell/extensions/$UUID/schemas" || exit 2
env -i HOME="$HOME" USER="$(id -un)" LOGNAME="$(id -un)" LANG=en_US.UTF-8 \
    PATH=/usr/local/bin:/usr/bin:/bin XDG_DATA_DIRS=/usr/local/share:/usr/share \
    XDG_CONFIG_HOME="$T/cfg" XDG_RUNTIME_DIR="$T/r" XDG_DATA_HOME="$T/data" XDG_CACHE_HOME="$T/cache" \
    GDK_BACKEND=x11 \
    timeout "${TEST_TIMEOUT:-240}" xvfb-run -a -s "-screen 0 2560x1080x24" \
    dbus-run-session -- "$REPO/tests/x11-inner.sh" "$T" "$REPO" > "$T/out.log" 2>&1
grep -E '^(PASS|FAIL|INFO)' "$T/out.log"
pass=$(grep -c '^PASS' "$T/out.log"); fail=$(grep -c '^FAIL' "$T/out.log")
lines=$(cat "$T/log-lines-before-shutdown" 2>/dev/null || wc -l < "$T/shell.log")
head -n "$lines" "$T/shell.log" > "$T/shell-run.log"
PATTERN='JS ERROR|Gjs-CRITICAL|SyntaxError|TypeError|ReferenceError|CRITICAL.*(\[snap-hover\]|snap-hover@zorl\.cloud)'
errors=$(grep -cE "$PATTERN" "$T/shell-run.log" 2>/dev/null)
echo "---- $pass passed, $fail failed, $errors error line(s) in the shell log"
[ "$errors" != 0 ] && grep -E "$PATTERN" -A6 "$T/shell-run.log" | head -40
if [ "${KEEP:-0}" = 1 ]; then echo "kept: $T"; else rm -rf "$T"; fi
[ "$fail" = 0 ] && [ "$errors" = 0 ] && [ "$pass" -gt 0 ]
