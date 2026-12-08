// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Zorath LLC

import Clutter from 'gi://Clutter';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const THUMB_HEIGHT = 58;
const THUMB_MIN_WIDTH = 86;
const THUMB_MAX_WIDTH = 138;
const SLOT_INSET = 2;
const SLOT_MIN_SIZE = 4;
const PER_ROW = 4;
const EDGE_MARGIN = 8;
const KEEP_OPEN_MARGIN = 12;
const ZONE_TOP_SLACK = 2;
const FADE_IN_MS = 120;

export class LayoutPanel {
    constructor({layouts, monitor, onPick}) {
        this._monitor = monitor;
        this.actor = new St.BoxLayout({
            style_class: 'snap-hover-panel',
            orientation: Clutter.Orientation.VERTICAL,
            reactive: true,
        });

        // Thumbnails have the shape of the monitor, within limits.
        const width = Math.round(Math.max(THUMB_MIN_WIDTH,
            Math.min(THUMB_MAX_WIDTH, THUMB_HEIGHT * monitor.width / monitor.height)));
        let row;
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
                const left = Math.round(tile.x * width);
                const right = Math.round((tile.x + tile.w) * width);
                const top = Math.round(tile.y * THUMB_HEIGHT);
                const bottom = Math.round((tile.y + tile.h) * THUMB_HEIGHT);
                const button = new St.Button({
                    style_class: 'snap-hover-slot',
                    track_hover: true,
                    can_focus: false,
                    accessible_name: `${layout.name}, slot ${tileIndex + 1}`,
                });
                button.set_position(left + SLOT_INSET, top + SLOT_INSET);
                button.set_size(Math.max(SLOT_MIN_SIZE, right - left - 2 * SLOT_INSET),
                    Math.max(SLOT_MIN_SIZE, bottom - top - 2 * SLOT_INSET));
                button.connect('clicked', () => onPick(layout, tileIndex));
                thumb.add_child(button);
            });
            row.add_child(thumb);
        });
    }

    destroy() {
        Main.layoutManager.removeChrome(this.actor);
        this.actor.destroy();
        this.actor = null;
    }

    // Shows the panel centred on pointerX with its top at `top`, kept on the monitor.
    // The strip between zoneTop (the top of the button zone) and the panel keeps it open.
    open(pointerX, top, zoneTop) {
        const monitor = this._monitor;
        // The actor has no size to ask for until it is on the stage.
        Main.layoutManager.addTopChrome(this.actor);
        const [, width] = this.actor.get_preferred_width(-1);
        const [, height] = this.actor.get_preferred_height(width);
        const x = Math.max(monitor.x + EDGE_MARGIN,
            Math.min(Math.round(pointerX - width / 2), monitor.x + monitor.width - width - EDGE_MARGIN));
        const y = Math.max(monitor.y + EDGE_MARGIN,
            Math.min(top, monitor.y + monitor.height - height - EDGE_MARGIN));
        this.actor.set_position(x, y);
        this.rect = {x, y, width, height, zoneTop};
        this.actor.opacity = 0;
        this.actor.ease({opacity: 255, duration: FADE_IN_MS, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
    }

    isNear(x, y) {
        const rect = this.rect;
        return x >= rect.x - KEEP_OPEN_MARGIN && x <= rect.x + rect.width + KEEP_OPEN_MARGIN &&
            y >= rect.zoneTop - ZONE_TOP_SLACK && y <= rect.y + rect.height + KEEP_OPEN_MARGIN;
    }
}
