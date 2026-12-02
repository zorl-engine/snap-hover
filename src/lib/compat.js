// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Zorath LLC
//
// The differences between the GNOME Shell versions the extension supports that
// are not about windows (those are in tiler.js).

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';

// St.BoxLayout has `orientation` from GNOME 48, where `vertical` became deprecated.
// Before 48 only `vertical` exists, and creating a widget with a property it does
// not have throws, so the property is looked up once instead of assumed.
const HAS_ORIENTATION =
    GObject.Object.find_property.call(St.BoxLayout, 'orientation') !== null;

/**
 * A box that stacks its children top to bottom, on every supported version.
 *
 * @param {object} [params] - other St.BoxLayout properties
 * @returns {St.BoxLayout}
 */
export function verticalBox(params = {}) {
    return new St.BoxLayout({
        ...params,
        ...HAS_ORIENTATION ? {orientation: Clutter.Orientation.VERTICAL} : {vertical: true},
    });
}
