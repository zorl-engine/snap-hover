// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Zorath LLC
//
// Built-in layouts. A layout is a list of slots; each slot is a fraction of the work area.

const t = (x, y, w, h) => ({x, y, w, h});

export const BUILTIN_LAYOUTS = [
    {id: 'halves', name: 'Halves', tiles: [t(0, 0, 1 / 2, 1), t(1 / 2, 0, 1 / 2, 1)]},
    {id: 'thirds', name: 'Thirds', tiles: [t(0, 0, 1 / 3, 1), t(1 / 3, 0, 1 / 3, 1), t(2 / 3, 0, 1 / 3, 1)]},
    {id: 'wide-left', name: 'Two thirds and one third', tiles: [t(0, 0, 2 / 3, 1), t(2 / 3, 0, 1 / 3, 1)]},
    {id: 'wide-right', name: 'One third and two thirds', tiles: [t(0, 0, 1 / 3, 1), t(1 / 3, 0, 2 / 3, 1)]},
    {id: 'centre-wide', name: 'Wide centre', tiles: [t(0, 0, 1 / 4, 1), t(1 / 4, 0, 1 / 2, 1), t(3 / 4, 0, 1 / 4, 1)]},
    {id: 'main-stack', name: 'Half and two quarters', tiles: [t(0, 0, 1 / 2, 1), t(1 / 2, 0, 1 / 2, 1 / 2), t(1 / 2, 1 / 2, 1 / 2, 1 / 2)]},
    {id: 'quarters', name: 'Quarters', tiles: [t(0, 0, 1 / 2, 1 / 2), t(1 / 2, 0, 1 / 2, 1 / 2), t(0, 1 / 2, 1 / 2, 1 / 2), t(1 / 2, 1 / 2, 1 / 2, 1 / 2)]},
    {id: 'four-columns', name: 'Four columns', tiles: [t(0, 0, 1 / 4, 1), t(1 / 4, 0, 1 / 4, 1), t(1 / 2, 0, 1 / 4, 1), t(3 / 4, 0, 1 / 4, 1)]},
];

/**
 * The layouts to show, in the user's order. An empty or unusable setting means all of them.
 *
 * @param {string[]} ids - layout identifiers from the settings
 * @returns {object[]} layouts
 */
export function selectLayouts(ids) {
    const chosen = (ids ?? [])
        .map(id => BUILTIN_LAYOUTS.find(l => l.id === id))
        .filter(l => l !== undefined);
    return chosen.length > 0 ? chosen : BUILTIN_LAYOUTS;
}

/**
 * The on-screen rectangle of a slot: its share of the work area, with `gap` pixels between
 * neighbouring slots and between a slot and the edge of the work area.
 *
 * @param {object} tile - {x, y, w, h} as fractions
 * @param {object} workArea - {x, y, width, height} in pixels
 * @param {number} gap - pixels
 * @returns {{x: number, y: number, width: number, height: number}} rectangle in pixels
 */
export function tileRect(tile, workArea, gap) {
    const EPS = 0.001;
    const x0 = workArea.x + Math.round(tile.x * workArea.width);
    const x1 = workArea.x + Math.round((tile.x + tile.w) * workArea.width);
    const y0 = workArea.y + Math.round(tile.y * workArea.height);
    const y1 = workArea.y + Math.round((tile.y + tile.h) * workArea.height);
    const near = Math.ceil(gap / 2), far = Math.floor(gap / 2);
    const left = x0 + (tile.x <= EPS ? gap : near);
    const right = x1 - (tile.x + tile.w >= 1 - EPS ? gap : far);
    const top = y0 + (tile.y <= EPS ? gap : near);
    const bottom = y1 - (tile.y + tile.h >= 1 - EPS ? gap : far);
    return {x: left, y: top, width: Math.max(1, right - left), height: Math.max(1, bottom - top)};
}
