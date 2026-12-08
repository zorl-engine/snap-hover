#!/usr/bin/env bash
# Runs inside the private D-Bus session started by run.sh.
T="$1"; REPO="$2"; UUID=snap-hover@zorl.cloud
X="$XDG_DATA_HOME/gnome-shell/extensions/$UUID"
SET() { gsettings --schemadir "$X/schemas" set org.gnome.shell.extensions.snap-hover "$@"; }
gsettings set org.gnome.shell enabled-extensions "['$UUID']"
gsettings set org.gnome.shell welcome-dialog-last-shown-version '999'
gsettings set org.gnome.desktop.wm.preferences button-layout ':minimize,maximize,close'
SET debug true
gnome-shell --headless --virtual-monitor 2560x1080 --unsafe-mode --wayland-display="$WAYLAND_DISPLAY" > "$T/shell.log" 2>&1 &
SHELL_PID=$!
ev() { timeout 10 gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell --method org.gnome.Shell.Eval "$1" 2>&1; }
# check NAME JS-EXPRESSION : PASS when the expression evaluates to true, otherwise FAIL with what it returned
check() { local out; out=$(ev "$2"); if [ "$out" = "(true, 'true')" ]; then echo "PASS $1"; else echo "FAIL $1 -> $out"; fi; }
info() { echo "INFO $1: $(ev "$2" | sed 's/\\\\"/"/g' | cut -c1-600)"; }
up=0; for i in $(seq 1 60); do sleep 0.5; ev '1+1' | grep -q true && { up=1; break; }; kill -0 $SHELL_PID 2>/dev/null || break; done
if [ $up != 1 ]; then echo "FAIL the test shell did not start (see shell.log)"; kill $SHELL_PID 2>/dev/null; exit 1; fi

# Helpers that live in the test shell for the whole run.
ev "
const C = imports.gi.Clutter, G = imports.gi.GLib;
const seat = global.stage.context.get_backend().get_default_seat();
const T = global._t = {};
T.ptr = seat.create_virtual_device(C.InputDeviceType.POINTER_DEVICE);
T.kbd = seat.create_virtual_device(C.InputDeviceType.KEYBOARD_DEVICE);
T.mv = (x, y) => T.ptr.notify_absolute_motion(G.get_monotonic_time(), x, y);
T.press = () => T.ptr.notify_button(G.get_monotonic_time(), C.BUTTON_PRIMARY, C.ButtonState.PRESSED);
T.release = () => T.ptr.notify_button(G.get_monotonic_time(), C.BUTTON_PRIMARY, C.ButtonState.RELEASED);
T.key = (sym, down) => T.kbd.notify_keyval(G.get_monotonic_time(), sym, down ? C.KeyState.PRESSED : C.KeyState.RELEASED);
T.ext = () => Main.extensionManager.lookup('$UUID').stateObj;
T.wins = () => global.display.sort_windows_by_stacking(global.get_window_actors().map(a => a.metaWindow).filter(w => w.get_window_type() === 0));
T.win = title => T.wins().find(w => w.title === title);
T.top = () => { const s = T.wins(); return s[s.length - 1]; };
T.rect = w => { const r = w.get_frame_rect(); return [r.x, r.y, r.width, r.height]; };
T.wa = () => Main.layoutManager.getWorkAreaForMonitor(0);
T.centre = a => { const [x, y] = a.get_transformed_position(); const [w, h] = a.get_transformed_size(); return [Math.round(x + w / 2), Math.round(y + h / 2)]; };
T.find = (a, cls) => { const out = []; const walk = n => { if (n.has_style_class_name && n.has_style_class_name(cls)) out.push(n); n.get_children().forEach(walk); }; walk(a); return out; };
T.slots = () => T.find(T.ext()._panel.actor, 'snap-hover-slot');
T.thumbs = () => T.find(T.ext()._offer.actor, 'snap-hover-thumb');
T.slot = (layoutId, i) => { const name = T.L.BUILTIN_LAYOUTS.find(l => l.id === layoutId).name + ', slot ' + (i + 1); return T.slots().find(b => b.accessible_name === name); };
T.zonePoint = w => { const r = w.get_frame_rect(); const z = T.ext()._hover.zoneFor(w); return z.side === 'left' ? [r.x + z.centre, r.y + 16] : [r.x + r.width - z.centre, r.y + 16]; };
T.same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
T.tracker = global.backend.get_cursor_tracker();
T.watching = () => imports.gi.GObject.signal_has_handler_pending(T.tracker, imports.gi.GObject.signal_lookup('position-invalidated', T.tracker.constructor.\$gtype), 0, false);
import('file://$X/lib/layouts.js').then(m => { T.L = m; });
'helpers ready'" >/dev/null
sleep 0.5
python3 "$REPO/tests/windows.py" > "$T/app.log" 2>&1 &
APP_PID=$!
sleep 3
ev "global._t.mv(300, 300); 1" >/dev/null; sleep 0.3
for i in $(seq 1 40); do st=$(ev 'JSON.stringify([Main.layoutManager._startingUp, Main.overview.visible, Main.actionMode])'); echo "$st" | grep -q 'false,false,1' && break; ev 'Main.overview.hide(); 1' >/dev/null; sleep 0.5; done; sleep 1
P="const T = global._t;"
hover() { ev "$P const w = T.win('$1'); w.activate(global.get_current_time()); 1" >/dev/null; sleep 0.5; ev "$P T.mv(400, 900); 1" >/dev/null; sleep 0.5; ev "$P const [x, y] = T.zonePoint(T.win('$1')); T.mv(x - 3, y + 2); 1" >/dev/null; sleep 0.2; ev "$P const [x, y] = T.zonePoint(T.win('$1')); T.mv(x, y); 1" >/dev/null; sleep "${2:-1.0}"; }
click_at() { ev "$P const p = $1; global._t.p = p; T.mv(p[0] - 4, p[1] - 3); 1" >/dev/null; sleep 0.25; ev "$P T.mv(T.p[0], T.p[1]); 1" >/dev/null; sleep 0.3; ev "$P T.press(); 1" >/dev/null; sleep 0.1; ev "$P T.release(); 1" >/dev/null; sleep "${2:-1.0}"; }
away() { ev "$P T.mv(400, 900); 1" >/dev/null; sleep "${1:-0.8}"; }

check "extension is active with no error" "$P const e = Main.extensionManager.lookup('$UUID'); e.state === 1 && !e.error"
check "three test windows are open" "$P T.wins().length === 3"
info  "button spot and zone" "$P JSON.stringify([T.ext()._hover.buttonSpot(), T.ext()._hover.zoneFor(T.top())])"

# 1. hover opens the panel
hover Beta
check "panel opens after the pointer rests on the button" "$P !!T.ext()._panel"
check "panel shows all 8 built-in layouts (23 slots)" "$P T.slots().length === 23"
check "panel sits on the screen" "$P const r = T.ext()._panel.rect; r.x >= 0 && r.y >= 0 && r.x + r.width <= 2560 && r.y + r.height <= 1080"
ev "$P const [x, y] = T.centre(T.slot('thirds', 0)); T.mv(x, y); 1" >/dev/null; sleep 0.7
check "panel stays open while the pointer is on it" "$P !!T.ext()._panel"

# 2. picking a slot places the window and starts the offer
click_at "T.centre(T.slot('thirds', 0))" 1.2
check "panel closes after a slot is picked" "$P T.ext()._panel === null"
check "window is exactly in the first third" "$P const e = T.L.tileRect(T.L.BUILTIN_LAYOUTS.find(l => l.id === 'thirds').tiles[0], T.wa(), 6); T.same(T.rect(T.win('Beta')), [e.x, e.y, e.width, e.height])"
check "offer is open for the next slot with the 2 other windows" "$P const o = T.ext()._offer; !!o && o._targetIndex === 1 && T.thumbs().length === 2"
check "desktop is in modal mode during the offer" "$P Main.actionMode !== 1"

# 3. picking an offered window places it and moves on
ev "$P global._picked = T.thumbs()[0].accessible_name; 1" >/dev/null
click_at "T.centre(T.thumbs()[0])" 1.2
check "picked window is exactly in the second third" "$P const e = T.L.tileRect(T.L.BUILTIN_LAYOUTS.find(l => l.id === 'thirds').tiles[1], T.wa(), 6); T.same(T.rect(T.win(global._picked)), [e.x, e.y, e.width, e.height])"
check "offer moves to the last slot with 1 window left" "$P const o = T.ext()._offer; !!o && o._targetIndex === 2 && T.thumbs().length === 1"
ev "$P global._picked2 = T.thumbs()[0].accessible_name; 1" >/dev/null
click_at "T.centre(T.thumbs()[0])" 1.2
check "last window is exactly in the third third" "$P const e = T.L.tileRect(T.L.BUILTIN_LAYOUTS.find(l => l.id === 'thirds').tiles[2], T.wa(), 6); T.same(T.rect(T.win(global._picked2)), [e.x, e.y, e.width, e.height])"
check "offer ends when every slot is filled" "$P T.ext()._offer === null"
check "desktop is back to normal mode" "$P Main.actionMode === 1 && Main.modalCount === 0"
info  "windows after filling thirds" "$P JSON.stringify(T.wins().map(w => [w.title, ...T.rect(w)]))"
away

# 4. Escape ends the offer and leaves the other windows alone
ev "$P global._before = JSON.stringify(['Alpha', 'Gamma'].map(n => T.rect(T.win(n)))); 1" >/dev/null
hover Beta
click_at "T.centre(T.slot('halves', 1))" 1.2
check "window is exactly in the right half" "$P const e = T.L.tileRect(T.L.BUILTIN_LAYOUTS[0].tiles[1], T.wa(), 6); T.same(T.rect(T.win('Beta')), [e.x, e.y, e.width, e.height])"
check "offer is open again" "$P !!T.ext()._offer"
ev "$P T.key(imports.gi.Clutter.KEY_Escape, true); 1" >/dev/null; sleep 0.1; ev "$P T.key(imports.gi.Clutter.KEY_Escape, false); 1" >/dev/null; sleep 0.6
check "Escape closes the offer" "$P T.ext()._offer === null && Main.actionMode === 1"
check "windows that were not picked did not move" "$P JSON.stringify(['Alpha', 'Gamma'].map(n => T.rect(T.win(n)))) === global._before"
away

# 5. a click outside the previews ends the offer
hover Beta
click_at "T.centre(T.slot('quarters', 0))" 1.2
check "offer is open after picking a quarter" "$P !!T.ext()._offer && T.thumbs().length === 2"
click_at "[2400, 1000]" 0.8
check "a click on empty space closes the offer" "$P T.ext()._offer === null && Main.actionMode === 1"
away

# 6. a maximized window
ev "$P const w = T.win('Alpha'); w.activate(global.get_current_time()); w.maximize(); 1" >/dev/null; sleep 1
hover Alpha
check "panel opens on a maximized window" "$P !!T.ext()._panel && T.win('Alpha').maximizedHorizontally"
click_at "T.centre(T.slot('wide-left', 0))" 1.4
check "maximized window is restored into the two-thirds slot" "$P const e = T.L.tileRect(T.L.BUILTIN_LAYOUTS.find(l => l.id === 'wide-left').tiles[0], T.wa(), 6); !T.win('Alpha').maximizedHorizontally && T.same(T.rect(T.win('Alpha')), [e.x, e.y, e.width, e.height])"
ev "$P T.ext()._offer?.close(); 1" >/dev/null; sleep 0.5; away

# 7. things that must NOT open the panel
ev "$P T.win('Alpha').activate(global.get_current_time()); 1" >/dev/null; sleep 0.4
ev "$P const [x, y] = T.zonePoint(T.win('Alpha')); T.mv(x, y); 1" >/dev/null; sleep 0.12; ev "$P T.mv(400, 900); 1" >/dev/null; sleep 0.9
check "a quick pass over the button does not open the panel" "$P T.ext()._panel === null"
ev "$P const r = T.win('Alpha').get_frame_rect(); T.mv(r.x + 300, r.y + 300); 1" >/dev/null; sleep 1.0
check "the middle of a window does not open the panel" "$P T.ext()._panel === null"
# A held button must block the panel. The middle button is used so the press neither clicks
# the application's own maximize button nor starts dragging the window.
ev "$P const [x, y] = T.zonePoint(T.win('Alpha')); T.mv(x - 2, y); 1" >/dev/null; sleep 0.1
ev "$P T.ptr.notify_button(imports.gi.GLib.get_monotonic_time(), imports.gi.Clutter.BUTTON_MIDDLE, imports.gi.Clutter.ButtonState.PRESSED); 1" >/dev/null; sleep 0.9
check "holding a mouse button down does not open the panel" "$P T.ext()._panel === null"
ev "$P T.ptr.notify_button(imports.gi.GLib.get_monotonic_time(), imports.gi.Clutter.BUTTON_MIDDLE, imports.gi.Clutter.ButtonState.RELEASED); 1" >/dev/null; sleep 0.3
away
ev "$P T.ext()._offer?.close(); 1" >/dev/null

# 8. the panel closes when the pointer leaves, and when the window changes under it
hover Alpha
check "panel is open before leaving" "$P !!T.ext()._panel"
away 1.0
check "panel closes after the pointer leaves" "$P T.ext()._panel === null"
info  "after leaving" "$P const e = T.ext(); const w = e._hover._watch; JSON.stringify({pointer: global.get_pointer().slice(0, 2), panel: e._panel ? e._panel.rect : null, hideTimer: e._hideId, moveTimer: w._timeoutId, mode: Main.actionMode})"
hover Alpha
check "panel is open before the window changes" "$P !!T.ext()._panel && !T.win('Alpha').maximizedHorizontally"
ev "$P const w = T.win('Alpha'); w.move_resize_frame(true, 100, 100, 900, 600); 1" >/dev/null; sleep 0.6
check "panel closes when the window changes under it" "$P T.ext()._panel === null"
away
hover Alpha
check "panel closes when the monitors change" "$P const open = !!T.ext()._panel; Main.layoutManager.emit('monitors-changed'); open && T.ext()._panel === null"
away

# 9. settings take effect
SET gap 0; SET layouts "['halves']"; sleep 0.4
hover Alpha
check "layouts setting limits the panel to one layout (2 slots)" "$P T.slots().length === 2"
click_at "T.centre(T.slot('halves', 0))" 1.2
check "gap 0 places the window flush in the left half" "$P const wa = T.wa(); T.same(T.rect(T.win('Alpha')), [wa.x, wa.y, wa.width / 2, wa.height])"
ev "$P T.ext()._offer?.close(); 1" >/dev/null; sleep 0.4
SET offer-windows false; sleep 0.3; away
hover Alpha
click_at "T.centre(T.slot('halves', 1))" 1.0
check "offer can be switched off" "$P T.ext()._offer === null && Main.actionMode === 1"
SET offer-windows true; SET gap 6; SET layouts "[]"; away

# 10. buttons on the left, and no maximize button at all
gsettings set org.gnome.desktop.wm.preferences button-layout 'close,minimize,maximize:'; sleep 0.5
info  "zone with buttons on the left" "$P JSON.stringify(T.ext()._hover.zoneFor(T.win('Alpha')))"
hover Alpha
check "panel opens with the buttons on the left" "$P !!T.ext()._panel && T.ext()._hover.zoneFor(T.win('Alpha')).side === 'left'"
away 1.0
ev "$P const r = T.win('Alpha').get_frame_rect(); T.mv(r.x + r.width - 60, r.y + 16); 1" >/dev/null; sleep 0.2; ev "$P const r = T.win('Alpha').get_frame_rect(); T.mv(r.x + r.width - 52, r.y + 16); 1" >/dev/null; sleep 1.0
check "the right corner no longer opens it" "$P T.ext()._panel === null"
gsettings set org.gnome.desktop.wm.preferences button-layout 'appmenu:close'; sleep 0.5
check "no maximize button means no zone" "$P T.ext()._hover.zoneFor(T.win('Alpha')) === null"
SET button-offset 52; sleep 0.3
check "a manual button position still works without one" "$P const z = T.ext()._hover.zoneFor(T.win('Alpha')); !!z && z.centre === 52"
SET button-offset 0
gsettings set org.gnome.desktop.wm.preferences button-layout ':minimize,maximize,close'; sleep 0.4; away

# 11. a window that closes while it is offered
hover Alpha
click_at "T.centre(T.slot('halves', 0))" 1.2
check "offer is open before a window closes" "$P !!T.ext()._offer"
ev "$P T.win('Gamma').delete(global.get_current_time()); 1" >/dev/null; sleep 1.0
check "offer ends cleanly when an offered window closes" "$P T.ext()._offer === null && Main.actionMode === 1 && T.wins().length === 2"
away

# 12. the preferences window opens
gnome-extensions prefs "$UUID" > "$T/prefs.log" 2>&1; sleep 3
check "preferences window opens" "$P global.get_window_actors().some(a => (a.metaWindow.title || '').includes('Snap Hover'))"
info  "window titles" "$P JSON.stringify(global.get_window_actors().map(a => a.metaWindow.title))"

# 13. switching off leaves nothing behind
hover Alpha
check "the panel is open and the pointer watch is connected" "$P !!T.ext()._panel && T.watching()"
ev "Main.extensionManager.disableExtension('$UUID'); 1" >/dev/null; sleep 0.8
check "disable removes the panel and everything else" "$P const e = Main.extensionManager.lookup('$UUID'); e.state === 2 && !Main.layoutManager.uiGroup.get_children().some(c => (c.style_class || '').startsWith('snap-hover'))"
check "disable disconnects the pointer watch" "$P !T.watching()"
# A handler or timer left behind would run on the next move and log an error.
away 0.4; ev "$P const r = T.win('Alpha').get_frame_rect(); T.mv(r.x + r.width - 60, r.y + 16); 1" >/dev/null; sleep 0.6; away 0.4
ev "Main.extensionManager.enableExtension('$UUID'); 1" >/dev/null; sleep 1.0
check "it switches back on" "$P Main.extensionManager.lookup('$UUID').state === 1"
check "the pointer watch is connected again" "$P T.watching()"

# 14. switching off while the other windows are offered
hover Alpha
click_at "T.centre(T.slot('halves', 0))" 1.2
check "offer is open before switching off" "$P !!T.ext()._offer && Main.modalCount === 1"
ev "Main.extensionManager.disableExtension('$UUID'); 1" >/dev/null; sleep 0.6
check "disable ends the offer and gives the desktop back" "$P Main.actionMode === 1 && Main.modalCount === 0 && !Main.layoutManager.uiGroup.get_children().some(c => (c.style_class || '').startsWith('snap-hover'))"
ev "Main.extensionManager.enableExtension('$UUID'); 1" >/dev/null; sleep 1.0; away

# 15. switching off straight after a pick, while the offer and the follow-up move are still pending
# GNOME Shell 51 calls disable() a moment after it is asked to, so the result is read later.
check "a pick leaves two timers pending" "$P const e = T.e = T.ext(); e._pick(T.win('Alpha'), Main.layoutManager.primaryMonitor, T.L.BUILTIN_LAYOUTS[0], 1); const pending = e._offerId !== 0 && e._tiler._retryIds.size === 1; Main.extensionManager.disableExtension('$UUID'); pending"
sleep 0.8
check "disable removes the pending timers" "$P T.e._offerId === 0 && T.e._tiler === null"
check "nothing opens after it is switched off" "$P Main.modalCount === 0 && !Main.layoutManager.uiGroup.get_children().some(c => (c.style_class || '').startsWith('snap-hover'))"
ev "Main.extensionManager.enableExtension('$UUID'); 1" >/dev/null; sleep 1.0
check "it switches back on after that" "$P Main.extensionManager.lookup('$UUID').state === 1"

wc -l < "$T/shell.log" > "$T/log-lines-before-shutdown"
# Stop only what this script started. The preferences window belongs to the private
# D-Bus session and goes away with it.
kill $APP_PID 2>/dev/null; sleep 0.8
kill $SHELL_PID 2>/dev/null; sleep 1.5; kill -9 $SHELL_PID 2>/dev/null
exit 0
