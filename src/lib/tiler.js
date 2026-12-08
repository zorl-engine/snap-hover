// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Zorath LLC

import GLib from 'gi://GLib';

const RETRY_DELAY_MS = 250;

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
            window.unmaximize();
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
