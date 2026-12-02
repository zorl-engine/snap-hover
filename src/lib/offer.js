// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Zorath LLC
//
// After a window is placed: show the remaining slots of the layout and, in the next empty
// one, small previews of the other open windows. Clicking a preview places that window in
// the slot and moves on to the next. Escape or a click anywhere else ends it.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {tileRect} from './layouts.js';

const CELL_WIDTH = 240;
const CELL_HEIGHT = 150;
const TITLE_HEIGHT = 26;
const CELL_SPACING = 14;
const SLOT_PADDING = 18;
const MAX_CANDIDATES = 12;
// The offer holds keyboard and pointer input while it is open. If nothing is picked for
// this long it ends by itself, so it can never be left holding the desktop.
const IDLE_CLOSE_SECONDS = 60;

export class WindowOffer {
    /**
     * @param {object} params
     * @param {object} params.monitor - monitor geometry
     * @param {object} params.workArea - work area of that monitor
     * @param {object} params.layout - the layout that was picked
     * @param {number[]} params.filled - indexes of slots already filled
     * @param {Meta.Window[]} params.candidates - windows that can be offered
     * @param {number} params.gap - gap in pixels
     * @param {Function} params.place - called with (window, rect) to place a window
     * @param {Function} params.onClosed - called once when the offer ends
     */
    constructor({monitor, workArea, layout, filled, candidates, gap, place, onClosed}) {
        this._monitor = monitor;
        this._workArea = workArea;
        this._layout = layout;
        this._filled = new Set(filled);
        this._candidates = candidates.slice(0, MAX_CANDIDATES);
        this._gap = gap;
        this._place = place;
        this._onClosed = onClosed;
        this._watched = [];
        this._lastPlaced = null;
        this.thumbs = [];
        this.targetIndex = -1;
        this.actor = null;
        this._idleId = 0;
    }

    _restartIdleTimer() {
        if (this._idleId) GLib.source_remove(this._idleId);
        this._idleId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, IDLE_CLOSE_SECONDS, () => {
            this._idleId = 0;
            this.close();
            return GLib.SOURCE_REMOVE;
        });
    }

    open() {
        this.actor = new St.Widget({
            style_class: 'snap-hover-offer',
            layout_manager: new Clutter.FixedLayout(),
            reactive: true,
            can_focus: true,
            x: this._monitor.x,
            y: this._monitor.y,
            width: this._monitor.width,
            height: this._monitor.height,
        });
        Main.layoutManager.addTopChrome(this.actor);
        this._grab = Main.pushModal(this.actor, {actionMode: Shell.ActionMode.POPUP});
        this.actor.connect('button-release-event', () => {
            this.close();
            return Clutter.EVENT_STOP;
        });
        this.actor.connect('key-press-event', (_a, event) => {
            if (event.get_key_symbol() === Clutter.KEY_Escape) this.close();
            return Clutter.EVENT_STOP;
        });
        // A window that closes while it is offered ends the offer.
        this._watched = this._candidates.map(w => [w, w.connect('unmanaged', () => this.close())]);
        this._showNext();
    }

    _remaining() {
        return this._layout.tiles.map((_t, i) => i).filter(i => !this._filled.has(i));
    }

    _showNext() {
        this._restartIdleTimer();
        this.actor.destroy_all_children();
        this.thumbs = [];
        const remaining = this._remaining();
        if (remaining.length === 0 || this._candidates.length === 0) {
            this.close();
            return;
        }
        this.targetIndex = remaining[0];
        for (const index of remaining) {
            const r = tileRect(this._layout.tiles[index], this._workArea, this._gap);
            const slot = new St.Widget({
                style_class: index === this.targetIndex
                    ? 'snap-hover-offer-slot snap-hover-offer-target' : 'snap-hover-offer-slot',
                layout_manager: new Clutter.FixedLayout(),
                x: r.x - this._monitor.x,
                y: r.y - this._monitor.y,
                width: r.width,
                height: r.height,
            });
            this.actor.add_child(slot);
            if (index === this.targetIndex) this._fillTarget(slot, r);
        }
    }

    _fillTarget(slot, rect) {
        // A grid of previews, centred in the slot and shrunk if it would not fit.
        const n = this._candidates.length;
        const availW = Math.max(60, rect.width - 2 * SLOT_PADDING);
        const availH = Math.max(60, rect.height - 2 * SLOT_PADDING);
        let scale = 1, cols = 1, rows = n, cellW = CELL_WIDTH, cellH = CELL_HEIGHT + TITLE_HEIGHT;
        for (let attempt = 0; attempt < 12; attempt++) {
            cellW = Math.round(CELL_WIDTH * scale);
            cellH = Math.round(CELL_HEIGHT * scale) + TITLE_HEIGHT;
            cols = Math.max(1, Math.min(n, Math.floor((availW + CELL_SPACING) / (cellW + CELL_SPACING))));
            rows = Math.ceil(n / cols);
            if (cols * cellW + (cols - 1) * CELL_SPACING <= availW &&
                rows * cellH + (rows - 1) * CELL_SPACING <= availH)
                break;
            scale *= 0.85;
        }
        const gridW = cols * cellW + (cols - 1) * CELL_SPACING;
        const gridH = rows * cellH + (rows - 1) * CELL_SPACING;
        const left = Math.round((rect.width - gridW) / 2);
        const top = Math.max(SLOT_PADDING, Math.round((rect.height - gridH) / 2));

        this._candidates.forEach((window, i) => {
            const thumb = this._buildThumb(window, cellW, cellH - TITLE_HEIGHT);
            thumb.set_position(left + (i % cols) * (cellW + CELL_SPACING),
                top + Math.floor(i / cols) * (cellH + CELL_SPACING));
            slot.add_child(thumb);
            this.thumbs.push({window, button: thumb});
        });
    }

    _buildThumb(window, width, height) {
        const box = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL});
        const holder = new St.Widget({layout_manager: new Clutter.BinLayout(), width, height});
        const source = window.get_compositor_private();
        if (source) {
            const [sw, sh] = source.get_size();
            const fit = Math.min(width / Math.max(1, sw), height / Math.max(1, sh), 1);
            holder.add_child(new Clutter.Clone({
                source,
                width: Math.round(sw * fit),
                height: Math.round(sh * fit),
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
                x_expand: true,
                y_expand: true,
            }));
        }
        box.add_child(holder);
        const title = new St.Label({
            style_class: 'snap-hover-thumb-title',
            text: window.title ?? '',
            width,
            x_align: Clutter.ActorAlign.CENTER,
        });
        title.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        box.add_child(title);
        const button = new St.Button({
            style_class: 'snap-hover-thumb',
            child: box,
            track_hover: true,
            can_focus: true,
            accessible_name: window.title ?? '',
        });
        button.connect('clicked', () => this._pick(window));
        return button;
    }

    _pick(window) {
        const rect = tileRect(this._layout.tiles[this.targetIndex], this._workArea, this._gap);
        this._place(window, rect);
        this._lastPlaced = window;
        this._filled.add(this.targetIndex);
        this._candidates = this._candidates.filter(w => w !== window);
        this._showNext();
    }

    close() {
        if (!this.actor) return;
        if (this._idleId) GLib.source_remove(this._idleId);
        this._idleId = 0;
        for (const [w, id] of this._watched) {
            try {
                w.disconnect(id);
            } catch (_e) {
                // the window is already gone
            }
        }
        this._watched = [];
        try {
            Main.popModal(this._grab);
        } catch (_e) {
            // the grab was already released
        }
        this._grab = null;
        Main.layoutManager.removeChrome(this.actor);
        this.actor.destroy();
        this.actor = null;
        this.thumbs = [];
        if (this._lastPlaced) {
            try {
                this._lastPlaced.activate(global.get_current_time());
            } catch (_e) {
                // the window closed
            }
        }
        const done = this._onClosed;
        this._onClosed = null;
        done?.();
    }
}
