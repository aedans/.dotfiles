#!/usr/bin/env bash

set -e

if [[ $# -eq 0 ]] ; then
  echo 'usage: bash bootstrap.sh <config>'
  exit 0
fi

dconf reset -f /

sudo nixos-rebuild switch --flake .#$1 --impure

nix-shell -p stow --command "stow . --no-folding"

for in in /org/gnome/shell/ /org/gnome/desktop/ /org/gnome/mutter/; do
    echo "Loading ${in} from .config/dconf/${in////-}.txt"
    dconf load $in < .config/dconf/${in////-}.txt
done

while read in; do
  echo Installing vscode extension $in
  code --install-extension $in
done < /home/hans/.dotfiles/.config/Code/User/extensions.txt

./load-firefox.sh
