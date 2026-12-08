#!/usr/bin/env bash
# Takes screenshots of the panel and the offer inside the test shell (run with INNER=shots.sh KEEP=1).
T="$1"; REPO="$2"; UUID=snap-hover@zorl.cloud
X="$XDG_DATA_HOME/gnome-shell/extensions/$UUID"
gsettings set org.gnome.shell enabled-extensions "['$UUID']"
gsettings set org.gnome.shell welcome-dialog-last-shown-version '999'
gsettings set org.gnome.desktop.wm.preferences button-layout ':minimize,maximize,close'
gsettings set org.gnome.desktop.interface color-scheme 'prefer-dark'
gnome-shell --headless --virtual-monitor 2560x1080 --unsafe-mode --wayland-display="$WAYLAND_DISPLAY" > "$T/shell.log" 2>&1 &
SHELL_PID=$!
ev() { timeout 10 gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell --method org.gnome.Shell.Eval "$1" 2>&1; }
up=0; for i in $(seq 1 60); do sleep 0.5; ev '1+1' | grep -q true && { up=1; break; }; kill -0 $SHELL_PID 2>/dev/null || break; done
[ $up = 1 ] || { echo "FAIL the test shell did not start"; exit 1; }
ev "
const C = imports.gi.Clutter, G = imports.gi.GLib;
const seat = (global.stage.context ? global.stage.context.get_backend() : C.get_default_backend()).get_default_seat();
const T = global._t = {};
T.ptr = seat.create_virtual_device(C.InputDeviceType.POINTER_DEVICE);
T.mv = (x, y) => T.ptr.notify_absolute_motion(G.get_monotonic_time(), x, y);
T.press = () => T.ptr.notify_button(G.get_monotonic_time(), C.BUTTON_PRIMARY, C.ButtonState.PRESSED);
T.release = () => T.ptr.notify_button(G.get_monotonic_time(), C.BUTTON_PRIMARY, C.ButtonState.RELEASED);
T.ext = () => Main.extensionManager.lookup('$UUID').stateObj;
T.wins = () => global.display.sort_windows_by_stacking(global.get_window_actors().map(a => a.metaWindow).filter(w => w.get_window_type() === 0));
T.centre = a => { const [x, y] = a.get_transformed_position(); const [w, h] = a.get_transformed_size(); return [Math.round(x + w / 2), Math.round(y + h / 2)]; };
T.find = (a, cls) => { const out = []; const walk = n => { if (n.has_style_class_name && n.has_style_class_name(cls)) out.push(n); n.get_children().forEach(walk); }; walk(a); return out; };
T.slots = () => T.find(T.ext()._panel.actor, 'snap-hover-slot');
T.thumbs = () => T.find(T.ext()._offer.actor, 'snap-hover-thumb');
T.slot = name => T.slots().find(b => b.accessible_name === name);
T.shot = path => { const Gio = imports.gi.Gio; const f = Gio.File.new_for_path(path); const st = f.replace(null, false, Gio.FileCreateFlags.NONE, null); new imports.gi.Shell.Screenshot().screenshot(true, st, (o, r) => { try { o.screenshot_finish(r); } catch (e) { global._shotErr = e.message; } st.close(null); }); };
'ok'" >/dev/null
PIDS=""
# Apps that show nothing personal (no file manager, no calendar).
for app in gnome-characters gnome-clocks gnome-calculator gnome-text-editor; do command -v $app >/dev/null && { $app > /dev/null 2>&1 & PIDS="$PIDS $!"; echo "INFO started $app"; sleep 1.2; }; done
sleep 4
ev "global._t.mv(300, 300); 1" >/dev/null; sleep 0.3
for i in $(seq 1 40); do st=$(ev 'JSON.stringify([Main.layoutManager._startingUp, Main.overview.visible, Main.actionMode])'); echo "$st" | grep -q 'false,false,1' && break; ev 'Main.overview.hide(); 1' >/dev/null; sleep 0.5; done; sleep 1
P="const T = global._t;"
# Arrange: Files on the left, Calculator on the right, Text Editor in front.
ev "$P const by = c => T.wins().find(w => (w.get_wm_class() || '').includes(c)); const f = by('Characters'), k = by('clocks') || by('Clocks'), c = by('Calculator'), e = by('TextEditor'); if (f) f.move_resize_frame(true, 140, 190, 900, 640); if (k) k.move_resize_frame(true, 300, 330, 820, 600); if (c) c.move_resize_frame(true, 1960, 230, 420, 640); if (e) { e.move_resize_frame(true, 820, 110, 1080, 720); e.activate(global.get_current_time()); global._w = e; } 1" >/dev/null; sleep 1.5
echo "INFO windows: $(ev "$P JSON.stringify(T.wins().map(w => { const r = w.get_frame_rect(); return [w.get_wm_class(), r.x, r.y, r.width, r.height]; }))" | sed 's/\\\\"/"/g')"
ev "$P const r = global._w.get_frame_rect(); const z = T.ext()._hover.zoneFor(global._w); T.mv(r.x + r.width - z.centre - 3, r.y + 20); 1" >/dev/null; sleep 0.2
ev "$P const r = global._w.get_frame_rect(); const z = T.ext()._hover.zoneFor(global._w); T.mv(r.x + r.width - z.centre, r.y + 22); 1" >/dev/null; sleep 1.2
echo "INFO panel: $(ev "$P JSON.stringify(T.ext()._panel ? T.ext()._panel.rect : null)" | sed 's/\\\\"/"/g')"
ev "$P const [x, y] = T.centre(T.slot('Thirds, slot 2')); T.mv(x, y); 1" >/dev/null; sleep 0.6
ev "$P T.shot('$T/panel-full.png'); 1" >/dev/null; sleep 1.5
ev "$P T.press(); 1" >/dev/null; sleep 0.1; ev "$P T.release(); 1" >/dev/null; sleep 1.6
echo "INFO offer: $(ev "$P const o = T.ext()._offer; JSON.stringify(o ? {target: o._targetIndex, thumbs: T.thumbs().length} : null)" | sed 's/\\\\"/"/g')"
ev "$P const o = T.ext()._offer; if (o && T.thumbs().length) { const [x, y] = T.centre(T.thumbs()[0]); T.mv(x, y); } 1" >/dev/null; sleep 0.6
ev "$P T.shot('$T/windows-full.png'); 1" >/dev/null; sleep 1.5
echo "INFO shot error: $(ev 'String(global._shotErr)')"
ev "$P T.ext()._offer?.close(); 1" >/dev/null; sleep 0.5
# Stop only the processes started above, never by name.
kill $PIDS 2>/dev/null; sleep 1
kill $SHELL_PID 2>/dev/null; sleep 1.5; kill -9 $SHELL_PID 2>/dev/null
exit 0
