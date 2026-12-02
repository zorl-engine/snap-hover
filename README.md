# Snap Hover

A GNOME Shell extension that brings Windows-style snap layouts to the maximize button.

Rest the pointer on a window's maximize button and a small panel of layouts opens under
it. Click a slot and the window moves there. Snap Hover then shows your other open windows
in the next empty slot; click one to place it, and repeat until the layout is full. Press
Escape or click anywhere else to stop.

![The layout panel under the maximize button](docs/panel.png)

![Picking another window for the next slot](docs/windows.png)

## Requirements

- GNOME Shell 46 to 51.
- A maximize button in the title bar. Ubuntu has one by default. On systems that hide it,
  turn it on in GNOME Tweaks (Windows > Titlebar Buttons > Maximize).

## Install

From a checkout:

    tools/install-local.sh

Then sign out, sign back in, and enable it:

    gnome-extensions enable snap-hover@zorl.cloud

To update, pull the repository, run `tools/install-local.sh` again, and sign out and back
in. Your settings are kept.

## Settings

Open the extension's preferences from the Extensions app, or run
`gnome-extensions prefs snap-hover@zorl.cloud`.

- **Hover time**: how long the pointer must rest on the button.
- **Gap between windows**: space left between placed windows and at the screen edge.
- **Offer other windows**: turn the second step on or off.
- **Layouts**: which of the eight built-in layouts appear in the panel.
- **Maximize button**: where Snap Hover looks for the button (see below).

## How it finds the maximize button

Applications draw their own title bars, and GNOME Shell gives extensions no way to ask
where a button is. Snap Hover therefore watches a small area near the top corner of the
window under the pointer. It reads the title bar button order from GNOME's settings to
decide which corner and how far in, using spacing measured on libadwaita, plain GTK 4,
Chrome and VS Code windows.

If the panel does not open on the maximize button of some application, or opens on the
wrong button, adjust "Distance from the window edge" in the preferences. Per-application
values can be set in the `app-overrides` key, a JSON object keyed by window class:

    gsettings --schemadir ~/.local/share/gnome-shell/extensions/snap-hover@zorl.cloud/schemas \
      set org.gnome.shell.extensions.snap-hover app-overrides \
      '{"firefox": {"offset": 52, "width": 40, "height": 36}}'

Turning on "Write decisions to the log" shows what the pointer logic sees:

    journalctl --user -f -o cat | grep snap-hover

## Development

    tests/run.sh

runs the checks in a separate, headless GNOME Shell with its own D-Bus session and its own
config, data, cache and runtime folders, driven by a simulated pointer and keyboard. It
does not touch the desktop you are logged in to. `KEEP=1 INNER=shots.sh tests/run.sh`
saves screenshots of the panel and the window step into the temporary folder it prints.

    tests/x11.sh

does the same for an X11 session, on a virtual X server driven by `xdotool` (it needs
`xvfb`, `xauth` and `xdotool`). GNOME Shell 46 to 48 still have that session, and the
extension watches the pointer differently there. On a GNOME Shell without an X11 session
it says so and stops.

Layout of the source:

- `src/extension.js`: wiring.
- `src/lib/hover.js`: detects the pointer resting on the maximize button.
- `src/lib/pointer.js`: reports where the pointer is after it moves, at most every 80 ms.
- `src/lib/compat.js`: the differences between GNOME Shell versions.
- `src/lib/panel.js`: the panel of layouts.
- `src/lib/offer.js`: the step that offers other windows.
- `src/lib/layouts.js`: the built-in layouts and the slot geometry.
- `src/lib/tiler.js`: moves a window into a rectangle.
- `src/prefs.js`: the preferences window.

Bug reports and pull requests are welcome.

## License

GPL-2.0-or-later. Copyright (C) 2026 Zorath LLC.
