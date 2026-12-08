#!/usr/bin/env bash
# Runs inside the private D-Bus session and virtual X server started by x11.sh.
T="$1"; REPO="$2"; UUID=snap-hover@zorl.cloud
X="$XDG_DATA_HOME/gnome-shell/extensions/$UUID"
gsettings set org.gnome.shell enabled-extensions "['$UUID']"
gsettings set org.gnome.shell welcome-dialog-last-shown-version '999'
gsettings set org.gnome.desktop.wm.preferences button-layout ':minimize,maximize,close'
gnome-shell --x11 --unsafe-mode > "$T/shell.log" 2>&1 &
SHELL_PID=$!
ev() { timeout 10 gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell --method org.gnome.Shell.Eval "$1" 2>&1; }
check() { local out; out=$(ev "$2"); if [ "$out" = "(true, 'true')" ]; then echo "PASS $1"; else echo "FAIL $1 -> $out"; fi; }
info() { echo "INFO $1: $(ev "$2" | sed 's/\\\\"/"/g' | cut -c1-400)"; }
# The numbers of a JS array the shell returns, as "x y".
pair() { ev "$1" | grep -oE '\-?[0-9]+,\-?[0-9]+' | head -1 | tr ',' ' '; }
up=0; for i in $(seq 1 60); do sleep 0.5; ev '1+1' | grep -q true && { up=1; break; }; kill -0 $SHELL_PID 2>/dev/null || break; done
if [ $up != 1 ]; then echo "FAIL the test shell did not start (see shell.log)"; kill $SHELL_PID 2>/dev/null; exit 1; fi

python3 "$REPO/tests/windows.py" > "$T/app.log" 2>&1 &
APP_PID=$!
sleep 4
for i in $(seq 1 40); do st=$(ev 'JSON.stringify([Main.layoutManager._startingUp, Main.overview.visible])'); echo "$st" | grep -q 'false,false' && break; ev 'Main.overview.hide(); 1' >/dev/null; sleep 0.5; done; sleep 1

P="const e = Main.extensionManager.lookup('$UUID').stateObj; const ws = global.display.sort_windows_by_stacking(global.get_window_actors().map(a => a.metaWindow).filter(w => w.get_window_type() === 0)); const w = ws[ws.length - 1];"
ZONE="$P const r = w.get_frame_rect(); const z = e._hover.zoneFor(w); JSON.stringify(z.side === 'left' ? [r.x + z.centre, r.y + 16] : [r.x + r.width - z.centre, r.y + 16])"
hover() { read -r zx zy <<< "$(pair "$ZONE")"; xdotool mousemove 400 1000; sleep 0.5; xdotool mousemove $((zx - 3)) $((zy + 2)); sleep 0.2; xdotool mousemove "$zx" "$zy"; sleep "${1:-1.5}"; }

# 1. the session and the extension
check "the session is X11" "imports.gi.Meta.is_wayland_compositor() === false"
check "extension is active with no error" "Main.extensionManager.lookup('$UUID').state === 1"
check "three test windows are open" "$P ws.length === 3"
info  "button spot of the top window" "$ZONE"

# 2. the pointer is seen over an application's window: the panel opens and closes
hover
check "panel opens after the pointer rests on the button" "$P !!e._panel"
xdotool mousemove 400 1000; sleep 1.2
check "panel closes after the pointer leaves" "$P e._panel === null"

# 3. the timer stops while nothing happens, and a move starts it again
sleep 2.5
check "the timer is stopped while the user is idle" "$P e._hover._watch._timeoutId === 0"
hover
check "panel opens again after the idle pause" "$P !!e._panel"
# Asked straight after a move: a second later the user counts as idle again.
xdotool mousemove $((zx + 1)) "$zy"; sleep 0.2
check "the timer runs while the pointer moves" "$P e._hover._watch._timeoutId !== 0"

# 4. a click on a slot places the window, and the other windows are offered
read -r sx sy <<< "$(pair "$P let b = null; const walk = n => { if (n.accessible_name === 'Thirds, slot 1') b = n; n.get_children().forEach(walk); }; walk(e._panel.actor); const [x, y] = b.get_transformed_position(); const [bw, bh] = b.get_transformed_size(); JSON.stringify([Math.round(x + bw / 2), Math.round(y + bh / 2)])")"
ev "$P global._placed = w; 1" >/dev/null
xdotool mousemove $((sx - 4)) $((sy - 3)); sleep 0.3; xdotool mousemove "$sx" "$sy"; sleep 0.4; xdotool click 1; sleep 1.5
check "panel closes after a slot is picked" "$P e._panel === null"
check "the window is in the first third" "const r = global._placed.get_frame_rect(); const a = Main.layoutManager.getWorkAreaForMonitor(global._placed.get_monitor()); r.x - a.x < 20 && Math.abs(r.width - a.width / 3) < 20"
check "the other windows are offered" "$P !!e._offer"
xdotool key Escape; sleep 1.0
check "Escape ends the offer" "$P e._offer === null"

# 5. switching off leaves nothing behind
ev "$P global._watch = e._hover._watch; 1" >/dev/null
ev "Main.extensionManager.disableExtension('$UUID'); 1" >/dev/null; sleep 0.8
check "disable stops the timer and removes the idle watches" "const w = global._watch; w._timeoutId === 0 && w._idleId === 0 && w._activeId === 0 && w._monitor === null"
xdotool mousemove 900 500; sleep 0.4; xdotool mousemove 400 1000; sleep 0.6
ev "Main.extensionManager.enableExtension('$UUID'); 1" >/dev/null; sleep 1.0
check "it switches back on" "Main.extensionManager.lookup('$UUID').state === 1"

wc -l < "$T/shell.log" > "$T/log-lines-before-shutdown"
kill $APP_PID 2>/dev/null
kill $SHELL_PID 2>/dev/null
sleep 1
