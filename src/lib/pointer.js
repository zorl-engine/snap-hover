// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Zorath LLC
//
// GNOME Shell 51 removed ui/pointerWatcher.js, so the cursor tracker is watched here.

import GLib from 'gi://GLib';

export class PointerWatch {
    // Calls callback(x, y) after the pointer has moved, at most once per intervalMs.
    constructor(intervalMs, callback) {
        this._timeoutId = 0;
        this._tracker = global.backend.get_cursor_tracker();
        // The position is read when the timer runs, so the callback gets the newest one.
        this._signalId = this._tracker.connect('position-invalidated', () => {
            if (this._timeoutId)
                return;
            this._timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, intervalMs, () => {
                this._timeoutId = 0;
                const [x, y] = global.get_pointer();
                callback(x, y);
                return GLib.SOURCE_REMOVE;
            });
        });
    }

    destroy() {
        if (this._timeoutId) {
            GLib.Source.remove(this._timeoutId);
            this._timeoutId = 0;
        }
        this._tracker.disconnect(this._signalId);
        this._tracker = null;
    }
}
