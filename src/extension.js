// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Zorath LLC
//
// Snap Hover: rest the pointer on a window's maximize button, pick a slot from the panel
// that opens, then pick other open windows for the remaining slots.

import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {HoverWatcher} from './lib/hover.js';
import {selectLayouts, tileRect} from './lib/layouts.js';
import {WindowOffer} from './lib/offer.js';
import {LayoutPanel} from './lib/panel.js';
import {placeWindow} from './lib/tiler.js';

const HIDE_DELAY_MS = 350;
const OFFER_DELAY_MS = 160;

export default class SnapHoverExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._panel = null;
        this._panelWindow = null;
        this._panelSignals = [];
        this._offer = null;
        this._hideId = 0;
        this._offerId = 0;
        this._placeIds = new Set();
        this._hover = new HoverWatcher({
            settings: this._settings,
            isBlocked: () => this._blocked(),
            onDwell: (window, x) => this._openPanel(window, x),
            onMove: (x, y) => this._pointerMoved(x, y),
            log: msg => this._debug(msg),
        });
    }

    disable() {
        this._hover?.destroy();
        this._hover = null;
        this._closePanel();
        this._offer?.close();
        this._offer = null;
        if (this._offerId) GLib.source_remove(this._offerId);
        this._offerId = 0;
        for (const id of this._placeIds) GLib.source_remove(id);
        this._placeIds.clear();
        this._placeIds = null;
        this._settings = null;
    }

    _debug(msg) {
        if (this._settings?.get_boolean('debug')) console.log(`[snap-hover] ${msg}`);
    }

    _blocked() {
        return this._panel !== null || this._offer !== null || Main.overview.visible ||
               Main.actionMode !== Shell.ActionMode.NORMAL;
    }

    // ---- the panel -----------------------------------------------------------------

    _openPanel(window, pointerX) {
        if (this._panel) return;
        const monitor = Main.layoutManager.monitors[window.get_monitor()];
        const zone = this._hover.zoneFor(window);
        if (!monitor || !zone) return;

        this._panelWindow = window;
        this._panel = new LayoutPanel({
            layouts: selectLayouts(this._settings.get_strv('layouts')),
            monitor,
            onPick: (layout, tileIndex) => this._pick(window, layout, tileIndex),
        });
        const frame = window.get_frame_rect();
        this._panel.open(pointerX, frame.y + zone.height + 2, frame.y);
        this._debug(`panel opened for "${window.title}"`);

        // Close when the window changes under the panel or the desktop moves on.
        const gone = () => {
            this._hover?.waitForLeave();
            this._closePanel();
        };
        this._panelSignals = [
            [window, window.connect('size-changed', gone)],
            [window, window.connect('position-changed', gone)],
            [window, window.connect('unmanaged', gone)],
            [global.display, global.display.connect('grab-op-begin', gone)],
            [global.workspace_manager, global.workspace_manager.connect('active-workspace-changed', gone)],
            [Main.overview, Main.overview.connect('showing', gone)],
        ];
    }

    _pointerMoved(x, y) {
        if (!this._panel) return;
        if (this._panel.isNear(x, y)) {
            if (this._hideId) GLib.source_remove(this._hideId);
            this._hideId = 0;
        } else if (!this._hideId) {
            this._hideId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, HIDE_DELAY_MS, () => {
                this._hideId = 0;
                this._closePanel();
                return GLib.SOURCE_REMOVE;
            });
        }
    }

    _closePanel() {
        if (this._hideId) GLib.source_remove(this._hideId);
        this._hideId = 0;
        for (const [obj, id] of this._panelSignals ?? []) {
            try {
                obj.disconnect(id);
            } catch (_e) {
                // the object is already gone
            }
        }
        this._panelSignals = [];
        this._panel?.destroy();
        this._panel = null;
        this._panelWindow = null;
    }

    // ---- placing -------------------------------------------------------------------

    _place(window, rect) {
        // Every pending follow-up check is tracked so disable() can remove it.
        this._placeIds.add(placeWindow(window, rect, id => this._placeIds?.delete(id)));
    }

    _pick(window, layout, tileIndex) {
        // Drop the panel's listeners first: placing moves the window, which would
        // otherwise count as "the window changed under the panel".
        this._closePanel();
        this._hover.waitForLeave();

        const monitorIndex = window.get_monitor();
        const monitor = Main.layoutManager.monitors[monitorIndex];
        const workArea = Main.layoutManager.getWorkAreaForMonitor(monitorIndex);
        const gap = this._settings.get_int('gap');
        this._place(window, tileRect(layout.tiles[tileIndex], workArea, gap));
        window.activate(global.get_current_time());
        this._debug(`placed "${window.title}" in ${layout.id} slot ${tileIndex + 1}`);

        if (!this._settings.get_boolean('offer-windows') || layout.tiles.length < 2) return;
        const candidates = global.display
            .get_tab_list(Meta.TabList.NORMAL, global.workspace_manager.get_active_workspace())
            .filter(w => w !== window && w.get_monitor() === monitorIndex && !w.skip_taskbar);
        if (candidates.length === 0) return;

        // A short pause so the placed window is seen moving before the offer covers it.
        this._offerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, OFFER_DELAY_MS, () => {
            this._offerId = 0;
            if (this._offer || !this._settings) return GLib.SOURCE_REMOVE;
            try {
                this._offer = new WindowOffer({
                    monitor,
                    workArea,
                    layout,
                    filled: [tileIndex],
                    candidates,
                    gap,
                    place: (w, rect) => this._place(w, rect),
                    onClosed: () => {
                        this._offer = null;
                    },
                });
                this._offer.open();
                this._debug(`offering ${candidates.length} window(s) for the remaining slots`);
            } catch (e) {
                console.error(`[snap-hover] offer: ${e.message}`);
                // Opening can fail after the offer has taken the keyboard and pointer,
                // so it is closed and not only forgotten.
                const offer = this._offer;
                this._offer = null;
                try {
                    offer?.close();
                } catch (_e) {
                    // there was nothing left to release
                }
            }
            return GLib.SOURCE_REMOVE;
        });
    }
}
