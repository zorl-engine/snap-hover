// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Zorath LLC
//
// GNOME Shell cannot see the buttons an application draws in its own title bar, so the
// maximize button is taken to be a zone measured from the window's top corner. Where the
// zone sits follows the title bar button order (org.gnome.desktop.wm.preferences
// button-layout) and can be overridden in the settings, globally or per application.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';

import {PointerWatch} from './pointer.js';

// Pixels from the window edge to a button's centre. Measured for close, maximize and
// minimize on the right: libadwaita 23/60/97, GTK4 19/55/91, Chrome 14/46/79,
// VS Code 17/49/81. The defaults sit in the middle of those.
const FIRST_BUTTON_CENTRE = 20;
const BUTTON_PITCH = 33;
const MOVE_INTERVAL_MS = 80;
const BUTTONS = ['minimize', 'maximize', 'close'];
const BUTTON_MASK = Clutter.ModifierType.BUTTON1_MASK | Clutter.ModifierType.BUTTON2_MASK |
    Clutter.ModifierType.BUTTON3_MASK;

export class HoverWatcher {
    constructor({settings, isBlocked, onDwell, onMove, log}) {
        this._settings = settings;
        this._isBlocked = isBlocked;
        this._onDwell = onDwell;
        this._onMove = onMove;
        this._log = log;
        this._wm = new Gio.Settings({schema_id: 'org.gnome.desktop.wm.preferences'});
        this._dwellId = 0;
        this._armed = null;
        this._ignoreUntilLeave = false;
        this._readOverrides();
        this._overridesId = this._settings.connect('changed::app-overrides', () => this._readOverrides());
        this._watch = new PointerWatch(MOVE_INTERVAL_MS, (x, y) => this._moved(x, y));
    }

    destroy() {
        this._clear();
        this._watch.destroy();
        this._watch = null;
        this._settings.disconnect(this._overridesId);
        this._overridesId = 0;
        this._wm = null;
    }

    // Ignores the button until the pointer has left it once.
    waitForLeave() {
        this._ignoreUntilLeave = true;
        this._clear();
    }

    _readOverrides() {
        this._overrides = {};
        try {
            const parsed = JSON.parse(this._settings.get_string('app-overrides'));
            if (parsed !== null && typeof parsed === 'object')
                this._overrides = parsed;
        } catch {
            // The setting is typed by hand and may not be JSON; it then counts as empty.
        }
    }

    // Returns the side the maximize button is on and its position counted from that edge,
    // or null if the title bar has no maximize button.
    buttonSpot() {
        const [left, right = ''] = this._wm.get_string('button-layout').split(':');
        const names = side => side.split(',').map(name => name.trim()).filter(name => BUTTONS.includes(name));
        const onRight = names(right);
        const onLeft = names(left);
        if (onRight.includes('maximize'))
            return {side: 'right', index: onRight.length - 1 - onRight.indexOf('maximize')};
        if (onLeft.includes('maximize'))
            return {side: 'left', index: onLeft.indexOf('maximize')};
        return null;
    }

    zoneFor(window) {
        const spot = this.buttonSpot();
        // A window without an application id has no class.
        const override = this._overrides[window.get_wm_class() ?? ''] ?? {};
        const manualCentre = override.offset ?? this._settings.get_int('button-offset');
        if (!spot && !(manualCentre > 0))
            return null;
        return {
            side: override.side ?? spot?.side ?? 'right',
            centre: manualCentre > 0 ? manualCentre : FIRST_BUTTON_CENTRE + spot.index * BUTTON_PITCH,
            half: (override.width ?? this._settings.get_int('zone-width')) / 2,
            height: override.height ?? this._settings.get_int('zone-height'),
        };
    }

    // The topmost window under the point decides: a menu, a dialog, a fullscreen window or
    // one that cannot be maximized gets no panel, even with an ordinary window beneath it.
    _windowAt(x, y) {
        const windows = global.get_window_actors()
            .filter(actor => actor.visible)
            .map(actor => actor.meta_window);
        const stacked = global.display.sort_windows_by_stacking(windows);
        for (let i = stacked.length - 1; i >= 0; i--) {
            const window = stacked[i];
            if (window.minimized || !window.showing_on_its_workspace())
                continue;
            const frame = window.get_frame_rect();
            if (x < frame.x || x >= frame.x + frame.width || y < frame.y || y >= frame.y + frame.height)
                continue;
            if (window.get_window_type() !== Meta.WindowType.NORMAL)
                return null;
            if (window.is_fullscreen() || !window.can_maximize())
                return null;
            return window;
        }
        return null;
    }

    _inZone(window, x, y) {
        const zone = this.zoneFor(window);
        if (!zone)
            return false;
        const frame = window.get_frame_rect();
        const fromEdge = zone.side === 'left' ? x - frame.x : frame.x + frame.width - x;
        return y >= frame.y && y <= frame.y + zone.height && Math.abs(fromEdge - zone.centre) <= zone.half;
    }

    _buttonsDown() {
        const [, , modifiers] = global.get_pointer();
        return (modifiers & BUTTON_MASK) !== 0;
    }

    _clear() {
        if (this._dwellId) {
            GLib.Source.remove(this._dwellId);
            this._dwellId = 0;
        }
        this._armed = null;
    }

    _moved(x, y) {
        this._onMove(x, y);
        const window = this._isBlocked() || this._buttonsDown() ? null : this._windowAt(x, y);
        if (window === null || !this._inZone(window, x, y)) {
            this._ignoreUntilLeave = false;
            this._clear();
            return;
        }
        if (this._ignoreUntilLeave || this._armed === window)
            return;

        this._clear();
        this._armed = window;
        this._log(`pointer ${x},${y} is on the button zone of "${window.title}" (${window.get_wm_class()})`);
        this._dwellId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, this._settings.get_int('dwell-time'), () => {
            this._dwellId = 0;
            this._armed = null;
            if (this._isBlocked() || this._buttonsDown())
                return GLib.SOURCE_REMOVE;
            const [pointerX, pointerY] = global.get_pointer();
            if (this._windowAt(pointerX, pointerY) === window && this._inZone(window, pointerX, pointerY))
                this._onDwell(window, pointerX);
            return GLib.SOURCE_REMOVE;
        });
    }
}
