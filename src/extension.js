// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Zorath LLC

import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {HoverWatcher} from './lib/hover.js';
import {selectLayouts, tileRect} from './lib/layouts.js';
import {WindowOffer} from './lib/offer.js';
import {LayoutPanel} from './lib/panel.js';
import {Tiler} from './lib/tiler.js';

const HIDE_DELAY_MS = 350;
const OFFER_DELAY_MS = 160;
const PANEL_GAP = 2;

export default class SnapHoverExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._panel = null;
        this._panelSignals = [];
        this._offer = null;
        this._hideId = 0;
        this._offerId = 0;
        this._tiler = new Tiler();
        this._hover = new HoverWatcher({
            settings: this._settings,
            isBlocked: () => this._blocked(),
            onDwell: (window, x) => this._openPanel(window, x),
            onMove: (x, y) => this._pointerMoved(x, y),
            log: msg => this._debug(msg),
        });
    }

    disable() {
        this._hover.destroy();
        this._hover = null;
        this._closePanel();
        if (this._offerId) {
            GLib.Source.remove(this._offerId);
            this._offerId = 0;
        }
        this._offer?.destroy();
        this._offer = null;
        this._tiler.destroy();
        this._tiler = null;
        this._settings = null;
    }

    _debug(msg) {
        if (this._settings.get_boolean('debug'))
            console.log(`[snap-hover] ${msg}`);
    }

    _blocked() {
        return this._panel !== null || this._offer !== null || Main.overview.visible ||
            Main.actionMode !== Shell.ActionMode.NORMAL;
    }

    _openPanel(window, pointerX) {
        const frame = window.get_frame_rect();
        const zone = this._hover.zoneFor(window);
        // A window that spans two monitors has its button on one of them: the panel opens
        // there, and the window is placed there.
        const monitor = Main.layoutManager.currentMonitor;

        this._panel = new LayoutPanel({
            layouts: selectLayouts(this._settings.get_strv('layouts')),
            monitor,
            onPick: (layout, tileIndex) => this._pick(window, monitor, layout, tileIndex),
        });
        this._panel.open(pointerX, frame.y + zone.height + PANEL_GAP, frame.y);
        this._debug(`panel opened for "${window.title}"`);

        const close = () => {
            this._hover.waitForLeave();
            this._closePanel();
        };
        this._panelSignals = [
            [window, window.connect('size-changed', close)],
            [window, window.connect('position-changed', close)],
            [window, window.connect('unmanaged', close)],
            [global.display, global.display.connect('grab-op-begin', close)],
            [global.workspace_manager, global.workspace_manager.connect('active-workspace-changed', close)],
            [Main.overview, Main.overview.connect('showing', close)],
            [Main.layoutManager, Main.layoutManager.connect('monitors-changed', close)],
        ];
    }

    _pointerMoved(x, y) {
        if (!this._panel)
            return;

        if (this._panel.isNear(x, y)) {
            if (this._hideId) {
                GLib.Source.remove(this._hideId);
                this._hideId = 0;
            }
        } else if (!this._hideId) {
            this._hideId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, HIDE_DELAY_MS, () => {
                this._hideId = 0;
                this._closePanel();
                return GLib.SOURCE_REMOVE;
            });
        }
    }

    _closePanel() {
        if (this._hideId) {
            GLib.Source.remove(this._hideId);
            this._hideId = 0;
        }
        for (const [object, id] of this._panelSignals)
            object.disconnect(id);
        this._panelSignals = [];
        this._panel?.destroy();
        this._panel = null;
    }

    _pick(window, monitor, layout, tileIndex) {
        // The panel goes first: its listeners would take the move below for a change under the panel.
        this._closePanel();
        this._hover.waitForLeave();

        const workArea = Main.layoutManager.getWorkAreaForMonitor(monitor.index);
        const gap = this._settings.get_int('gap');
        this._tiler.place(window, tileRect(layout.tiles[tileIndex], workArea, gap));
        window.activate(global.get_current_time());
        this._debug(`placed "${window.title}" in ${layout.id} slot ${tileIndex + 1}`);

        if (!this._settings.get_boolean('offer-windows') || layout.tiles.length < 2)
            return;

        if (this._offerId)
            GLib.Source.remove(this._offerId);
        // The pause lets the placed window be seen moving before the offer covers the screen.
        this._offerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, OFFER_DELAY_MS, () => {
            this._offerId = 0;
            // A window that has just opened is in the list before it has an actor to preview.
            const candidates = global.display
                .get_tab_list(Meta.TabList.NORMAL, global.workspace_manager.get_active_workspace())
                .filter(w => w !== window && w.get_monitor() === monitor.index && !w.skip_taskbar &&
                    w.get_compositor_private() !== null);
            // The overview, a dialog or another panel may have opened during the pause.
            if (candidates.length > 0 && !this._blocked())
                this._openOffer({monitor, workArea, layout, gap, filled: [tileIndex], candidates});
            return GLib.SOURCE_REMOVE;
        });
    }

    _openOffer(params) {
        this._offer = new WindowOffer({
            ...params,
            place: (window, rect) => this._tiler.place(window, rect),
            onClosed: () => {
                this._offer = null;
            },
        });
        this._offer.open();
        this._debug('offering the other windows for the remaining slots');
    }
}
