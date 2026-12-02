// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Zorath LLC
//
// Tells a callback where the pointer is: at most once per interval, and only
// while the pointer moves.
//
// GNOME Shell had a module for this (ui/pointerWatcher.js), which asked for the
// position on a timer. GNOME 51 removed it. The cursor tracker says when the
// position has changed in every supported version, so that is used in all of
// them, and nothing runs while the pointer is still.

import GLib from 'gi://GLib';
import Meta from 'gi://Meta';

function cursorTracker() {
    // The backend hands out the tracker from GNOME 48; before that the display does.
    return global.backend.get_cursor_tracker?.() ??
        Meta.CursorTracker.get_for_display(global.display);
}

export class PointerWatch {
    /**
     * @param {number} intervalMs - the shortest time between two calls
     * @param {Function} callback - called with (x, y) after the pointer has moved
     */
    constructor(intervalMs, callback) {
        this._tracker = cursorTracker();
        this._timeoutId = 0;
        // A fast mouse reports far more often than the callback needs. The first
        // report starts one timer and the rest are dropped until it has run; the
        // position is read when it runs, so the callback gets the newest one.
        this._signalId = this._tracker.connect('position-invalidated', () => {
            if (this._timeoutId) return;
            this._timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, intervalMs, () => {
                this._timeoutId = 0;
                const [x, y] = global.get_pointer();
                callback(x, y);
                return GLib.SOURCE_REMOVE;
            });
        });
    }

    /** Stop watching. Removes the signal handler and the pending timer. */
    remove() {
        if (this._signalId) this._tracker.disconnect(this._signalId);
        this._signalId = 0;
        if (this._timeoutId) GLib.source_remove(this._timeoutId);
        this._timeoutId = 0;
        this._tracker = null;
    }
}
