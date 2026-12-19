#!/bin/sh
# Removes everything Openstar put on this Mac outside the repo. Preview by default.
#   scripts/mac/uninstall.sh            show what would be removed
#   scripts/mac/uninstall.sh --apply    stop services and remove it (API keys included)
# Not touched: the repo folder (openstar-app), openclaw-lite and their node_modules/dist/data;
# delete those folders by hand if you want them gone too.
here=$(dirname "$0")
items="$HOME/.openstar $HOME/.9router"
if [ "${1:-}" != --apply ]; then
  echo "Would stop services, remove: $items and the global npm package 9router. Re-run with --apply."
  exit 0
fi
sh "$here/stop.sh"
pkill -f 'ssh -f -N .*20128' 2>/dev/null
rm -rf $items
npm uninstall -g 9router
echo "done"
