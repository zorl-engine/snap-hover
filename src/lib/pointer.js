// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Zorath LLC
//
// Tells a callback where the pointer is after it has moved, at most once per
// interval.
//
// GNOME Shell had a module for this (ui/pointerWatcher.js), which asked for the
// position on a timer. GNOME 51 removed it, so the extension does the watching
// itself, in one of two ways:
//
// - On Wayland the cursor tracker signals every move, so nothing runs while the
//   pointer is still.
// - On X11 (GNOME 46 to 48 still have that session) the compositor sees no
//   motion while the pointer is over an application's window, and the signal
//   stays silent there. So the position is asked for on a timer, as the old
//   module did, and the timer stops while the user is idle.

import GLib from 'gi://GLib';
import Meta from 'gi://Meta';

// On X11, stop asking once the user has been idle for this long.
const IDLE_MS = 1000;

export class PointerWatch {
    /**
     * @param {number} intervalMs - the shortest time between two calls
     * @param {Function} callback - called with (x, y) after the pointer has moved
     */
    constructor(intervalMs, callback) {
        this._intervalMs = intervalMs;
        this._callback = callback;
        this._timeoutId = 0;
        this._tracker = null;
        this._signalId = 0;
        this._monitor = null;
        this._idleId = 0;
        this._activeId = 0;
        // GNOME 50 dropped the X11 session and, with it, the function that tells
        // the two apart: where it is gone, the session is Wayland.
        if (Meta.is_wayland_compositor?.() ?? true) this._watchSignal();
        else this._watchByTimer();
    }

    /** Stop watching: takes away the signal handler, the idle watches and the timer. */
    remove() {
        this._stopTimer();
        if (this._signalId) this._tracker.disconnect(this._signalId);
        this._signalId = 0;
        this._tracker = null;
        if (this._idleId) this._monitor.remove_watch(this._idleId);
        if (this._activeId) this._monitor.remove_watch(this._activeId);
        this._idleId = 0;
        this._activeId = 0;
        this._monitor = null;
        this._callback = null;
    }

    _stopTimer() {
        if (this._timeoutId) GLib.source_remove(this._timeoutId);
        this._timeoutId = 0;
    }

    // Wayland.
    _watchSignal() {
        // The backend hands out the tracker from GNOME 48; before that the display does.
        this._tracker = global.backend.get_cursor_tracker?.() ??
            Meta.CursorTracker.get_for_display(global.display);
        // A fast mouse reports far more often than the callback needs. The first
        // report starts one timer and the rest are dropped until it has run; the
        // position is read when it runs, so the callback gets the newest one.
        this._signalId = this._tracker.connect('position-invalidated', () => {
            if (this._timeoutId) return;
            this._timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, this._intervalMs, () => {
                this._timeoutId = 0;
                const [x, y] = global.get_pointer();
                this._callback(x, y);
                return GLib.SOURCE_REMOVE;
            });
        });
    }

    // X11.
    _watchByTimer() {
        // Where the pointer is now is not a move, so it is not reported.
        [this._x, this._y] = global.get_pointer();
        this._monitor = global.backend.get_core_idle_monitor();
        this._idleId = this._monitor.add_idle_watch(IDLE_MS, () => this._becameIdle());
        if (this._monitor.get_idletime() > IDLE_MS) this._becameIdle();
        else this._startTimer();
    }

    _startTimer() {
        if (this._timeoutId) return;
        this._timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, this._intervalMs, () => {
            this._reportIfMoved();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _reportIfMoved() {
        const [x, y] = global.get_pointer();
        if (x === this._x && y === this._y) return;
        this._x = x;
        this._y = y;
        this._callback(x, y);
    }

    _becameIdle() {
        this._stopTimer();
        if (this._activeId) return;
        // This watch runs once, when the user next does something.
        this._activeId = this._monitor.add_user_active_watch(() => {
            this._activeId = 0;
            this._reportIfMoved();
            this._startTimer();
        });
    }
}
