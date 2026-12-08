// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Zorath LLC
//
// After a window is placed: shows the remaining slots of the layout and, in the next empty
// one, previews of the other open windows. Clicking a preview places that window in the
// slot and moves on to the next. Escape or a click anywhere else ends it.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {verticalBox} from './compat.js';
import {tileRect} from './layouts.js';

const CELL_WIDTH = 240;
const CELL_HEIGHT = 150;
const TITLE_HEIGHT = 26;
const CELL_SPACING = 14;
const SLOT_PADDING = 18;
const MIN_GRID_SIZE = 60;
const SHRINK_STEP = 0.85;
const SHRINK_ATTEMPTS = 12;
const MAX_CANDIDATES = 12;
// The offer holds keyboard and pointer input while it is open, so it ends by itself
// when nothing is picked for this long.
const IDLE_CLOSE_SECONDS = 60;

// Sizes a grid of `count` previews for the space given. The previews shrink step by step
// until the whole grid fits, or the last step is reached.
function fitGrid(count, availableWidth, availableHeight) {
    let scale = 1;
    for (let attempt = 1; ; attempt++) {
        const cellWidth = Math.round(CELL_WIDTH * scale);
        const cellHeight = Math.round(CELL_HEIGHT * scale) + TITLE_HEIGHT;
        const columns = Math.max(1, Math.min(count, Math.floor((availableWidth + CELL_SPACING) / (cellWidth + CELL_SPACING))));
        const rows = Math.ceil(count / columns);
        const width = columns * cellWidth + (columns - 1) * CELL_SPACING;
        const height = rows * cellHeight + (rows - 1) * CELL_SPACING;
        if ((width <= availableWidth && height <= availableHeight) || attempt === SHRINK_ATTEMPTS)
            return {cellWidth, cellHeight, columns, width, height};
        scale *= SHRINK_STEP;
    }
}

export class WindowOffer {
    constructor({monitor, workArea, layout, filled, candidates, gap, place, onClosed}) {
        this._monitor = monitor;
        this._workArea = workArea;
        this._layout = layout;
        this._filled = new Set(filled);
        this._candidates = candidates.slice(0, MAX_CANDIDATES);
        this._gap = gap;
        this._place = place;
        this._onClosed = onClosed;
        this._targetIndex = -1;
        this._lastPlaced = null;
        this._idleId = 0;
    }

    open() {
        this.actor = new St.Widget({
            style_class: 'snap-hover-offer',
            layout_manager: new Clutter.FixedLayout(),
            reactive: true,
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
        this.actor.connect('key-press-event', (_actor, event) => {
            if (event.get_key_symbol() === Clutter.KEY_Escape)
                this.close();
            return Clutter.EVENT_STOP;
        });
        this._watched = this._candidates.map(window =>
            [window, window.connect('unmanaged', () => this._windowClosed(window))]);
        this._showNext();
    }

    close() {
        if (this._idleId) {
            GLib.Source.remove(this._idleId);
            this._idleId = 0;
        }
        for (const [window, id] of this._watched)
            window.disconnect(id);
        this._watched = [];
        Main.popModal(this._grab);
        this._grab = null;
        Main.layoutManager.removeChrome(this.actor);
        this.actor.destroy();
        this.actor = null;
        this._lastPlaced?.activate(global.get_current_time());
        this._onClosed();
    }

    _windowClosed(window) {
        if (window === this._lastPlaced)
            this._lastPlaced = null;
        this.close();
    }

    _restartIdleTimer() {
        if (this._idleId)
            GLib.Source.remove(this._idleId);
        this._idleId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, IDLE_CLOSE_SECONDS, () => {
            this._idleId = 0;
            this.close();
            return GLib.SOURCE_REMOVE;
        });
    }

    _showNext() {
        const remaining = this._layout.tiles.map((_tile, index) => index).filter(index => !this._filled.has(index));
        if (remaining.length === 0 || this._candidates.length === 0) {
            this.close();
            return;
        }

        this._restartIdleTimer();
        this.actor.destroy_all_children();
        this._targetIndex = remaining[0];
        for (const index of remaining) {
            const isTarget = index === this._targetIndex;
            const rect = tileRect(this._layout.tiles[index], this._workArea, this._gap);
            const slot = new St.Widget({
                style_class: isTarget ? 'snap-hover-offer-slot snap-hover-offer-target' : 'snap-hover-offer-slot',
                layout_manager: new Clutter.FixedLayout(),
                x: rect.x - this._monitor.x,
                y: rect.y - this._monitor.y,
                width: rect.width,
                height: rect.height,
            });
            this.actor.add_child(slot);
            if (isTarget)
                this._addPreviews(slot, rect);
        }
    }

    _addPreviews(slot, rect) {
        const grid = fitGrid(this._candidates.length,
            Math.max(MIN_GRID_SIZE, rect.width - 2 * SLOT_PADDING),
            Math.max(MIN_GRID_SIZE, rect.height - 2 * SLOT_PADDING));
        const left = Math.round((rect.width - grid.width) / 2);
        const top = Math.max(SLOT_PADDING, Math.round((rect.height - grid.height) / 2));

        this._candidates.forEach((window, index) => {
            const preview = this._buildPreview(window, grid.cellWidth, grid.cellHeight - TITLE_HEIGHT);
            preview.set_position(left + (index % grid.columns) * (grid.cellWidth + CELL_SPACING),
                top + Math.floor(index / grid.columns) * (grid.cellHeight + CELL_SPACING));
            slot.add_child(preview);
        });
    }

    _buildPreview(window, width, height) {
        const box = verticalBox();
        const holder = new St.Widget({layout_manager: new Clutter.BinLayout(), width, height});
        const source = window.get_compositor_private();
        const [sourceWidth, sourceHeight] = source.get_size();
        const fit = Math.min(width / Math.max(1, sourceWidth), height / Math.max(1, sourceHeight), 1);
        holder.add_child(new Clutter.Clone({
            source,
            width: Math.round(sourceWidth * fit),
            height: Math.round(sourceHeight * fit),
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            x_expand: true,
            y_expand: true,
        }));
        box.add_child(holder);
        const title = new St.Label({
            style_class: 'snap-hover-thumb-title',
            text: window.title,
            width,
            x_align: Clutter.ActorAlign.CENTER,
        });
        title.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        box.add_child(title);
        const button = new St.Button({
            style_class: 'snap-hover-thumb',
            child: box,
            track_hover: true,
            accessible_name: window.title,
        });
        button.connect('clicked', () => this._pick(window));
        return button;
    }

    _pick(window) {
        const rect = tileRect(this._layout.tiles[this._targetIndex], this._workArea, this._gap);
        this._place(window, rect);
        this._lastPlaced = window;
        this._filled.add(this._targetIndex);
        this._candidates = this._candidates.filter(candidate => candidate !== window);
        this._showNext();
    }
}
