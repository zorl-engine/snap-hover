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
const seat = global.stage.context.get_backend().get_default_seat();
const T = global._t = {};
T.ptr = seat.create_virtual_device(C.InputDeviceType.POINTER_DEVICE);
T.mv = (x, y) => T.ptr.notify_absolute_motion(G.get_monotonic_time(), x, y);
T.press = () => T.ptr.notify_button(G.get_monotonic_time(), C.BUTTON_PRIMARY, C.ButtonState.PRESSED);
T.release = () => T.ptr.notify_button(G.get_monotonic_time(), C.BUTTON_PRIMARY, C.ButtonState.RELEASED);
T.ext = () => Main.extensionManager.lookup('$UUID').stateObj;
T.wins = () => global.display.sort_windows_by_stacking(global.get_window_actors().map(a => a.metaWindow).filter(w => w.get_window_type() === 0));
T.centre = a => { const [x, y] = a.get_transformed_position(); const [w, h] = a.get_transformed_size(); return [Math.round(x + w / 2), Math.round(y + h / 2)]; };
T.slot = (layoutId, i) => T.ext()._panel.slotButtons.find(s => s.layout.id === layoutId && s.tileIndex === i).button;
T.shot = path => { const Gio = imports.gi.Gio; const f = Gio.File.new_for_path(path); const st = f.replace(null, false, Gio.FileCreateFlags.NONE, null); new imports.gi.Shell.Screenshot().screenshot(true, st, (o, r) => { try { o.screenshot_finish(r); } catch (e) { global._shotErr = e.message; } st.close(null); }); };
'ok'" >/dev/null
PIDS=""
python3 "$REPO/tests/windows.py" > "$T/app.log" 2>&1 &
PIDS="$PIDS $!"
for app in gnome-text-editor nautilus gnome-calculator; do command -v $app >/dev/null && { $app > /dev/null 2>&1 & PIDS="$PIDS $!"; echo "INFO started $app"; }; done
sleep 5
ev "global._t.mv(300, 300); 1" >/dev/null; sleep 0.3
for i in $(seq 1 40); do st=$(ev 'JSON.stringify([Main.layoutManager._startingUp, Main.overview.visible, Main.actionMode])'); echo "$st" | grep -q 'false,false,1' && break; ev 'Main.overview.hide(); 1' >/dev/null; sleep 0.5; done; sleep 1
P="const T = global._t;"
echo "INFO windows: $(ev "$P JSON.stringify(T.wins().map(w => { const r = w.get_frame_rect(); return [w.title, w.get_wm_class(), r.x, r.y, r.width, r.height]; }))" | sed 's/\\\\"/"/g')"
# lay the windows out side by side at known places so the title bars can be measured
ev "$P T.wins().forEach((w, i) => w.move_resize_frame(true, 40 + (i % 3) * 840, 60 + Math.floor(i / 3) * 480, 800, 440)); 1" >/dev/null; sleep 1.5
echo "INFO placed: $(ev "$P JSON.stringify(T.wins().map(w => { const r = w.get_frame_rect(); return [w.get_wm_class(), r.x, r.y, r.width, r.height]; }))" | sed 's/\\\\"/"/g')"
ev "$P T.mv(1300, 1000); T.shot('$T/1-titlebars.png'); 1" >/dev/null; sleep 1.5
# panel open on the top window
ev "$P const s = T.wins(); const w = s[s.length - 1]; global._w = w; w.activate(global.get_current_time()); 1" >/dev/null; sleep 0.5
ev "$P const r = global._w.get_frame_rect(); const z = T.ext()._hover.zoneFor(global._w); T.mv(r.x + r.width - z.centre - 3, r.y + 18); 1" >/dev/null; sleep 0.2
ev "$P const r = global._w.get_frame_rect(); const z = T.ext()._hover.zoneFor(global._w); T.mv(r.x + r.width - z.centre, r.y + 16); 1" >/dev/null; sleep 1.2
echo "INFO panel: $(ev "$P JSON.stringify(T.ext()._panel ? T.ext()._panel.rect : null)" | sed 's/\\\\"/"/g')"
ev "$P const [x, y] = T.centre(T.slot('centre-wide', 1)); T.mv(x, y); 1" >/dev/null; sleep 0.6
ev "$P T.shot('$T/2-panel.png'); 1" >/dev/null; sleep 1.5
# pick the middle slot, then shoot the offer
ev "$P T.press(); 1" >/dev/null; sleep 0.1; ev "$P T.release(); 1" >/dev/null; sleep 1.5
echo "INFO offer: $(ev "$P const o = T.ext()._offer; JSON.stringify(o ? {target: o.targetIndex, thumbs: o.thumbs.length} : null)" | sed 's/\\\\"/"/g')"
ev "$P const o = T.ext()._offer; if (o && o.thumbs.length) { const [x, y] = T.centre(o.thumbs[0].button); T.mv(x, y); } 1" >/dev/null; sleep 0.6
ev "$P T.shot('$T/3-offer.png'); 1" >/dev/null; sleep 1.5
echo "INFO shot error: $(ev 'String(global._shotErr)')"
ev "$P T.ext()._offer?.close(); 1" >/dev/null; sleep 0.5
# Stop only the processes started above, never by name.
kill $PIDS 2>/dev/null; sleep 1
kill $SHELL_PID 2>/dev/null; sleep 1.5; kill -9 $SHELL_PID 2>/dev/null
exit 0
