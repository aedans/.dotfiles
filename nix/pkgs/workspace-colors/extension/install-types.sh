#!/usr/bin/env bash
# Installs the extension's npm dependencies with the library types its build
# generates (see default.nix) in place of @girs' published ones, so editors
# check it as the build does. host: the NixOS configuration whose libraries to
# take (default: this machine's).
set -e
cd "$(dirname "$0")"
host=${1:-$(hostname)}
types=$(nix build --impure --no-link --print-out-paths \
  "../../../..#nixosConfigurations.$host.config.system.build.workspaceColorsTypes")
nix shell nixpkgs#nodejs --command npm ci --no-audit --no-fund
for package in "$types"/*; do
  rm -rf "node_modules/@girs/$(basename "$package")"
  cp -r --no-preserve=mode "$package" node_modules/@girs/
done
echo "Installed types for $host from $types"
