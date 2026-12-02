// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Zorath LLC
//
// The panel of layouts that opens under the maximize button.

import Clutter from 'gi://Clutter';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const THUMB_HEIGHT = 58;
const THUMB_MIN_WIDTH = 86;
const THUMB_MAX_WIDTH = 138;
const SLOT_INSET = 2;
const PER_ROW = 4;
const EDGE_MARGIN = 8;
const KEEP_OPEN_MARGIN = 12;

export class LayoutPanel {
    /**
     * @param {object} params
     * @param {object[]} params.layouts - layouts to show
     * @param {object} params.monitor - the monitor the window is on
     * @param {Function} params.onPick - called with (layout, tileIndex)
     */
    constructor({layouts, monitor, onPick}) {
        this._monitor = monitor;
        this.actor = new St.BoxLayout({
            style_class: 'snap-hover-panel',
            orientation: Clutter.Orientation.VERTICAL,
            reactive: true,
        });
        // On the stage first: the children read the theme while they are built.
        Main.layoutManager.addTopChrome(this.actor);

        const width = Math.round(Math.max(THUMB_MIN_WIDTH,
            Math.min(THUMB_MAX_WIDTH, THUMB_HEIGHT * monitor.width / monitor.height)));
        this.slotButtons = [];
        let row = null;
        layouts.forEach((layout, index) => {
            if (index % PER_ROW === 0) {
                row = new St.BoxLayout({style_class: 'snap-hover-row'});
                this.actor.add_child(row);
            }
            const thumb = new St.Widget({
                style_class: 'snap-hover-layout',
                layout_manager: new Clutter.FixedLayout(),
                width,
                height: THUMB_HEIGHT,
            });
            layout.tiles.forEach((tile, tileIndex) => {
                const x0 = Math.round(tile.x * width), x1 = Math.round((tile.x + tile.w) * width);
                const y0 = Math.round(tile.y * THUMB_HEIGHT), y1 = Math.round((tile.y + tile.h) * THUMB_HEIGHT);
                const button = new St.Button({
                    style_class: 'snap-hover-slot',
                    track_hover: true,
                    can_focus: false,
                    accessible_name: `${layout.name}, slot ${tileIndex + 1}`,
                });
                button.set_position(x0 + SLOT_INSET, y0 + SLOT_INSET);
                button.set_size(Math.max(4, x1 - x0 - 2 * SLOT_INSET), Math.max(4, y1 - y0 - 2 * SLOT_INSET));
                button.connect('clicked', () => onPick(layout, tileIndex));
                thumb.add_child(button);
                this.slotButtons.push({layout, tileIndex, button});
            });
            row.add_child(thumb);
        });
    }

    /**
     * Show the panel centred on `pointerX`, with its top at `top`, kept on the monitor.
     *
     * @param {number} pointerX
     * @param {number} top
     * @param {number} zoneTop - top of the button zone; the strip between it and the panel keeps the panel open
     */
    open(pointerX, top, zoneTop) {
        const mon = this._monitor;
        const [, width] = this.actor.get_preferred_width(-1);
        const [, height] = this.actor.get_preferred_height(width);
        const x = Math.max(mon.x + EDGE_MARGIN,
            Math.min(Math.round(pointerX - width / 2), mon.x + mon.width - width - EDGE_MARGIN));
        const y = Math.max(mon.y + EDGE_MARGIN, Math.min(top, mon.y + mon.height - height - EDGE_MARGIN));
        this.actor.set_position(x, y);
        this.rect = {x, y, width, height, zoneTop};
        this.actor.opacity = 0;
        this.actor.ease({opacity: 255, duration: 120, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
    }

    /** True while the pointer is on the panel or between the button and the panel. */
    isNear(x, y) {
        const r = this.rect;
        if (!r) return false;
        return x >= r.x - KEEP_OPEN_MARGIN && x <= r.x + r.width + KEEP_OPEN_MARGIN &&
               y >= r.zoneTop - 2 && y <= r.y + r.height + KEEP_OPEN_MARGIN;
    }

    destroy() {
        Main.layoutManager.removeChrome(this.actor);
        this.actor.destroy();
        this.actor = null;
        this.slotButtons = [];
        this.rect = null;
    }
}
