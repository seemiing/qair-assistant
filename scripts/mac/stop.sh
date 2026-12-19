#!/bin/sh
# Stops what scripts/mac/start.sh started (only the pids it recorded).
run=$HOME/.openstar/run
for name in ui brain 9router; do
  if [ -f "$run/$name.pid" ]; then
    kill "$(cat "$run/$name.pid")" 2>/dev/null && echo "stopped $name"
    rm -f "$run/$name.pid"
  fi
done
# 9router runs a child server process; stop whatever still listens on its port.
pid=$(lsof -tiTCP:20128 -sTCP:LISTEN 2>/dev/null) && [ -n "$pid" ] && kill $pid && echo "stopped 9router server"
exit 0
