// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Zorath LLC
//
// Moves a window into a rectangle.

import GLib from 'gi://GLib';
import Meta from 'gi://Meta';

function isMaximized(window) {
    return window.maximizedHorizontally || window.maximizedVertically;
}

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

function moveTo(window, rect) {
    window.move_resize_frame(true, rect.x, rect.y, rect.width, rect.height);
}

/**
 * Place a window in a rectangle. A maximized or minimized window is restored first.
 * Applications answer a resize in their own time, so the move is repeated once shortly
 * after if the window did not end up where it was sent.
 *
 * @param {Meta.Window} window
 * @param {{x: number, y: number, width: number, height: number}} rect
 * @param {Function} onSettled - called with the source id when the follow-up check has run
 * @returns {number} id of the pending main loop source; the caller must remove it if it is
 *     still pending when the extension is disabled
 */
export function placeWindow(window, rect, onSettled) {
    if (window.minimized) window.unminimize();
    if (window.is_fullscreen()) window.unmake_fullscreen();
    if (isMaximized(window)) unmaximize(window);
    moveTo(window, rect);
    const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
        try {
            const now = window.get_frame_rect();
            if (now.x !== rect.x || now.y !== rect.y ||
                now.width !== rect.width || now.height !== rect.height)
                moveTo(window, rect);
        } catch (_e) {
            // the window closed in the meantime
        }
        onSettled(id);
        return GLib.SOURCE_REMOVE;
    });
    return id;
}
