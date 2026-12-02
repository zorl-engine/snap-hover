// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Zorath LLC

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {BUILTIN_LAYOUTS} from './lib/layouts.js';

function spinRow(settings, key, title, subtitle, lower, upper, step) {
    const row = new Adw.SpinRow({
        title,
        subtitle,
        adjustment: new Gtk.Adjustment({lower, upper, step_increment: step, page_increment: step * 5}),
    });
    settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
    return row;
}

function switchRow(settings, key, title, subtitle) {
    const row = new Adw.SwitchRow({title, subtitle});
    settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
    return row;
}

export default class SnapHoverPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();

        const page = new Adw.PreferencesPage({title: 'Snap Hover', icon_name: 'view-grid-symbolic'});
        window.add(page);

        const behaviour = new Adw.PreferencesGroup({title: 'Behaviour'});
        behaviour.add(spinRow(settings, 'dwell-time', 'Hover time',
            'Milliseconds the pointer must rest on the maximize button', 100, 2000, 50));
        behaviour.add(spinRow(settings, 'gap', 'Gap between windows',
            'Pixels left between placed windows and at the screen edge', 0, 64, 1));
        behaviour.add(switchRow(settings, 'offer-windows', 'Offer other windows',
            'After placing a window, pick other open windows for the remaining slots'));
        page.add(behaviour);

        const layouts = new Adw.PreferencesGroup({
            title: 'Layouts',
            description: 'Layouts shown in the panel',
        });
        const shown = () => {
            const ids = settings.get_strv('layouts');
            return ids.length > 0 ? ids : BUILTIN_LAYOUTS.map(l => l.id);
        };
        for (const layout of BUILTIN_LAYOUTS) {
            const row = new Adw.SwitchRow({title: layout.name, active: shown().includes(layout.id)});
            row.connect('notify::active', () => {
                const ids = new Set(shown());
                if (row.active) ids.add(layout.id);
                else ids.delete(layout.id);
                // Keep the built-in order; an empty list means "all", so never store one.
                const ordered = BUILTIN_LAYOUTS.map(l => l.id).filter(id => ids.has(id));
                if (ordered.length === 0) {
                    row.active = true;
                    return;
                }
                settings.set_strv('layouts', ordered);
            });
            layouts.add(row);
        }
        page.add(layouts);

        const button = new Adw.PreferencesGroup({
            title: 'Maximize button',
            description: 'GNOME cannot tell an extension where an application draws its ' +
                'buttons, so Snap Hover watches an area near the top corner of each window. ' +
                'Adjust it here if the panel does not open on the maximize button.',
        });
        button.add(spinRow(settings, 'button-offset', 'Distance from the window edge',
            'Pixels to the centre of the maximize button; 0 works it out automatically', 0, 400, 1));
        button.add(spinRow(settings, 'zone-width', 'Area width', 'Pixels', 16, 200, 2));
        button.add(spinRow(settings, 'zone-height', 'Area height', 'Pixels from the top of the window', 16, 120, 2));
        button.add(switchRow(settings, 'debug', 'Write decisions to the log',
            'Helps when tuning; read it with journalctl'));
        page.add(button);
    }
}
