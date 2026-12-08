// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Zorath LLC

import GLib from 'gi://GLib';
import Meta from 'gi://Meta';

const RETRY_DELAY_MS = 250;

function unmaximize(window) {
    // GNOME 49 took the directions out of unmaximize() and removed get_maximized(),
    // so that method being there means an older shell, which still has to be told
    // to restore both directions. This branch never runs on 49 or later.
    if (window.get_maximized) {
        const both = Meta.MaximizeFlags.BOTH;
        window.unmaximize(both);
    } else {
        window.unmaximize();
    }
}

function sameRect(a, b) {
    return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

export class Tiler {
    constructor() {
        this._retryIds = new Set();
    }

    destroy() {
        for (const id of this._retryIds)
            GLib.Source.remove(id);
        this._retryIds.clear();
    }

    place(window, rect) {
        if (window.minimized)
            window.unminimize();
        if (window.is_fullscreen())
            window.unmake_fullscreen();
        if (window.maximized_horizontally || window.maximized_vertically)
            unmaximize(window);
        window.move_resize_frame(true, rect.x, rect.y, rect.width, rect.height);

        // Applications answer a resize in their own time, so the move is sent once more
        // if the window did not end up in the rectangle. A closed window has no actor.
        const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, RETRY_DELAY_MS, () => {
            this._retryIds.delete(id);
            if (window.get_compositor_private() && !sameRect(window.get_frame_rect(), rect))
                window.move_resize_frame(true, rect.x, rect.y, rect.width, rect.height);
            return GLib.SOURCE_REMOVE;
        });
        this._retryIds.add(id);
    }
}
