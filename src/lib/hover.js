// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Zorath LLC
//
// Finds out when the pointer rests on a window's maximize button.
//
// GNOME Shell cannot see the buttons an application draws in its own title bar, so the
// button is a zone measured from the window's top corner. Where the zone sits comes from
// the title bar button order (org.gnome.desktop.wm.preferences button-layout), and can be
// overridden globally or per application in the settings.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';

import {getPointerWatcher} from 'resource:///org/gnome/shell/ui/pointerWatcher.js';

// Title bar metrics, in pixels from the window edge to a button's centre. Measured values
// for (close, maximize, minimize) on the right: libadwaita 23/60/97, plain GTK4 19/55/91,
// Chrome 14/46/79, VS Code 17/49/81. The defaults sit in the middle, and the zone is wide
// enough to cover the maximize button in all four.
const FIRST_BUTTON_CENTRE = 20;
const BUTTON_PITCH = 33;
const POLL_MS = 80;
const BUTTONS = ['minimize', 'maximize', 'close'];

export class HoverWatcher {
    /**
     * @param {object} params
     * @param {Gio.Settings} params.settings - this extension's settings
     * @param {Function} params.isBlocked - returns true while hovering must be ignored
     * @param {Function} params.onDwell - called with (window, pointerX) when the pointer has rested on the button
     * @param {Function} params.onMove - called with (x, y) on every pointer move
     * @param {Function} params.log - debug logger
     */
    constructor({settings, isBlocked, onDwell, onMove, log}) {
        this._settings = settings;
        this._isBlocked = isBlocked;
        this._onDwell = onDwell;
        this._onMove = onMove;
        this._log = log;
        this._wm = new Gio.Settings({schema_id: 'org.gnome.desktop.wm.preferences'});
        this._dwellId = 0;
        this._armed = null;
        this._waitForLeave = false;
        this._overrides = {};
        this._readOverrides();
        this._overridesId = this._settings.connect('changed::app-overrides', () => this._readOverrides());
        this._watch = getPointerWatcher().addWatch(POLL_MS, (x, y) => {
            try {
                this._moved(x, y);
            } catch (e) {
                console.error(`[snap-hover] pointer handler: ${e.message}`);
            }
        });
    }

    destroy() {
        this._watch?.remove();
        this._watch = null;
        this._clear();
        if (this._overridesId) this._settings.disconnect(this._overridesId);
        this._overridesId = 0;
        this._wm = null;
    }

    /** Ignore the button until the pointer has left it once. */
    waitForLeave() {
        this._waitForLeave = true;
        this._clear();
    }

    _readOverrides() {
        try {
            const parsed = JSON.parse(this._settings.get_string('app-overrides'));
            this._overrides = parsed && typeof parsed === 'object' ? parsed : {};
        } catch (_e) {
            this._overrides = {};
        }
    }

    /**
     * Where the maximize button sits in the title bar.
     *
     * @returns {{side: string, index: number}|null} side and position counted from that edge, or null if there is no maximize button
     */
    buttonSpot() {
        const [left = '', right = ''] = this._wm.get_string('button-layout').split(':');
        const names = s => s.split(',').map(n => n.trim()).filter(n => BUTTONS.includes(n));
        const r = names(right), l = names(left);
        let i = r.indexOf('maximize');
        if (i >= 0) return {side: 'right', index: r.length - 1 - i};
        i = l.indexOf('maximize');
        if (i >= 0) return {side: 'left', index: i};
        return null;
    }

    /**
     * The hover zone for a window.
     *
     * @param {Meta.Window} window
     * @returns {{side: string, centre: number, half: number, height: number}|null} zone, or null if there is none
     */
    zoneFor(window) {
        const spot = this.buttonSpot();
        const over = this._overrides[window.get_wm_class() ?? ''] ?? {};
        const manual = over.offset ?? this._settings.get_int('button-offset');
        if (!spot && !(manual > 0)) return null;
        return {
            side: over.side ?? spot?.side ?? 'right',
            centre: manual > 0 ? manual : FIRST_BUTTON_CENTRE + spot.index * BUTTON_PITCH,
            half: (over.width ?? this._settings.get_int('zone-width')) / 2,
            height: over.height ?? this._settings.get_int('zone-height'),
        };
    }

    /**
     * The topmost ordinary window under a point, or null.
     *
     * @param {number} x
     * @param {number} y
     * @returns {Meta.Window|null} window
     */
    windowAt(x, y) {
        const windows = global.get_window_actors()
            .filter(a => a.visible && a.metaWindow)
            .map(a => a.metaWindow);
        const stacked = global.display.sort_windows_by_stacking(windows);
        for (let i = stacked.length - 1; i >= 0; i--) {
            const w = stacked[i];
            if (w.minimized || !w.showing_on_its_workspace()) continue;
            const r = w.get_frame_rect();
            if (x < r.x || x >= r.x + r.width || y < r.y || y >= r.y + r.height) continue;
            // The topmost window under the pointer decides. Menus, dialogs, fullscreen
            // windows and windows without a maximize function get no panel.
            if (w.get_window_type() !== Meta.WindowType.NORMAL) return null;
            if (w.is_fullscreen() || !w.can_maximize()) return null;
            return w;
        }
        return null;
    }

    inZone(window, x, y) {
        const zone = this.zoneFor(window);
        if (!zone) return false;
        const r = window.get_frame_rect();
        const fromEdge = zone.side === 'left' ? x - r.x : r.x + r.width - x;
        return y >= r.y && y <= r.y + zone.height && Math.abs(fromEdge - zone.centre) <= zone.half;
    }

    buttonsDown() {
        const [, , mods] = global.get_pointer();
        const mask = Clutter.ModifierType.BUTTON1_MASK | Clutter.ModifierType.BUTTON2_MASK |
                     Clutter.ModifierType.BUTTON3_MASK;
        return (mods & mask) !== 0;
    }

    _clear() {
        if (this._dwellId) GLib.source_remove(this._dwellId);
        this._dwellId = 0;
        this._armed = null;
    }

    _moved(x, y) {
        this._onMove(x, y);
        const w = this._isBlocked() || this.buttonsDown() ? null : this.windowAt(x, y);
        if (w === null || !this.inZone(w, x, y)) {
            this._waitForLeave = false;
            this._clear();
            return;
        }
        if (this._waitForLeave) return;
        if (this._dwellId && this._armed === w) return;

        this._clear();
        this._armed = w;
        this._log(`pointer ${x},${y} is on the button zone of "${w.title}" (${w.get_wm_class()})`);
        this._dwellId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, this._settings.get_int('dwell-time'), () => {
            this._dwellId = 0;
            const win = this._armed;
            this._armed = null;
            try {
                if (!win || this._isBlocked() || this.buttonsDown()) return GLib.SOURCE_REMOVE;
                const [px, py] = global.get_pointer();
                if (this.windowAt(px, py) === win && this.inZone(win, px, py))
                    this._onDwell(win, px);
            } catch (e) {
                console.error(`[snap-hover] dwell: ${e.message}`);
            }
            return GLib.SOURCE_REMOVE;
        });
    }
}
