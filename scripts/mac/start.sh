#!/bin/sh
# Starts Openstar on macOS (dev machine): 9router, brain, page server. Run from anywhere.
# Logs and pid files: ~/.openstar/run. Stop with scripts/mac/stop.sh. UI: http://127.0.0.1:8791
set -eu
repo=$(cd "$(dirname "$0")/../.." && pwd)
lite=${OPENSTAR_OPENCLAW_DIR:-$repo/../openclaw-lite}
run=$HOME/.openstar/run
mkdir -p "$run"
[ -f "$repo/dist/index.html" ] || (cd "$repo" && npm run build)

start() { # name, command...
  name=$1; shift
  if [ -f "$run/$name.pid" ] && kill -0 "$(cat "$run/$name.pid")" 2>/dev/null; then
    echo "$name already running"; return; fi
  nohup "$@" >"$run/$name.log" 2>&1 &
  echo $! >"$run/$name.pid"; echo "started $name (pid $!)"
}
start 9router 9router --host 127.0.0.1 --no-browser --skip-update
for _ in $(seq 20); do curl -s -o /dev/null http://127.0.0.1:20128/ && break; sleep 1; done
cd "$repo"
# OPENSTAR_LLM=ollama uses ~/.openstar/openclaw-ollama.json (local Ollama); default is 9router.
[ "${OPENSTAR_LLM:-}" = ollama ] && export OPENCLAW_CONFIG_PATH=$HOME/.openstar/openclaw-ollama.json
lite=$(cd "$lite" && pwd)
OPENSTAR_OPENCLAW_DIR=$lite start brain node brain/brain.mjs
# Remote access: if ~/.openstar/ui-password exists, the UI also listens on the LAN IP (router forwards
# 8791 there) and asks for that password. Brain and 9router stay on 127.0.0.1.
pw=$HOME/.openstar/ui-password
if [ -f "$pw" ]; then
  export OPENSTAR_PASSWORD_FILE=$pw OPENSTAR_CHAT=1
  export OPENSTAR_PUBLIC_HOST=${OPENSTAR_PUBLIC_HOST:-$(ipconfig getifaddr en0)}
fi
OPENSTAR_PORT=8791 start ui node server/static-server.mjs
echo "UI: http://127.0.0.1:8791  (voice is on by default; ?voice=debug shows a log, ?voice=off disables it)"
