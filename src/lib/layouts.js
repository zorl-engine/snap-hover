// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Zorath LLC
//
// A layout is a list of slots; each slot is a fraction of the work area.

// Fractions such as 1 / 3 do not add up to exactly 1.
const EPSILON = 0.001;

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
 * The layouts to show, in the order of `ids`. An empty or unusable list means all of them.
 *
 * @param {string[]} ids - layout ids from the settings
 * @returns {object[]}
 */
export function selectLayouts(ids) {
    const chosen = ids
        .map(id => BUILTIN_LAYOUTS.find(layout => layout.id === id))
        .filter(layout => layout !== undefined);
    return chosen.length > 0 ? chosen : BUILTIN_LAYOUTS;
}

/**
 * The rectangle of a slot in pixels: its share of the work area, with `gap` pixels between
 * neighbouring slots and between a slot and the edge of the work area. Two slots that meet
 * share one gap, half from each side, so a side on the edge takes the whole gap.
 *
 * @param {{x: number, y: number, w: number, h: number}} tile - fractions of the work area
 * @param {{x: number, y: number, width: number, height: number}} workArea - pixels
 * @param {number} gap - pixels
 * @returns {{x: number, y: number, width: number, height: number}}
 */
export function tileRect(tile, workArea, gap) {
    const atEdge = fraction => fraction <= EPSILON || fraction >= 1 - EPSILON;
    const nearHalf = Math.ceil(gap / 2);
    const farHalf = Math.floor(gap / 2);
    const left = workArea.x + Math.round(tile.x * workArea.width) + (atEdge(tile.x) ? gap : nearHalf);
    const right = workArea.x + Math.round((tile.x + tile.w) * workArea.width) - (atEdge(tile.x + tile.w) ? gap : farHalf);
    const top = workArea.y + Math.round(tile.y * workArea.height) + (atEdge(tile.y) ? gap : nearHalf);
    const bottom = workArea.y + Math.round((tile.y + tile.h) * workArea.height) - (atEdge(tile.y + tile.h) ? gap : farHalf);
    return {x: left, y: top, width: Math.max(1, right - left), height: Math.max(1, bottom - top)};
}
