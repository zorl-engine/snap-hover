#!/usr/bin/env bash
# Builds the installable zip in dist/ (the file to upload to extensions.gnome.org).
set -eu
cd "$(dirname "$0")/.."
mkdir -p dist
gnome-extensions pack src --force --extra-source=lib --out-dir=dist
ls -l dist
