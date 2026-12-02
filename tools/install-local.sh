#!/usr/bin/env bash
# Installs the working copy for the current user. It is loaded at the next sign-in
# (a running GNOME Shell on Wayland does not pick up a newly installed extension).
set -eu
cd "$(dirname "$0")/.."
tools/pack.sh > /dev/null
gnome-extensions install --force dist/snap-hover@zorl.cloud.shell-extension.zip
echo "Installed. Sign out and back in, then run: gnome-extensions enable snap-hover@zorl.cloud"
