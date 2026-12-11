#!/bin/bash
cd "$(dirname "$0")"
PORT="${PORT:-4848}"
if ! lsof -ti tcp:$PORT >/dev/null; then
  node server.js &
  SERVER=$!
  sleep 1
fi
if ! { [ -f data/tunnel.pid ] && kill -0 "$(cat data/tunnel.pid)" 2>/dev/null; }; then
  nohup tools/tunnel.sh > data/tunnel.log 2>&1 &
fi
NODE_PID="$(lsof -tiTCP:$PORT -sTCP:LISTEN | head -1)"
if [ -n "$NODE_PID" ] && ! pgrep -f "caffeinate -di -w $NODE_PID" >/dev/null; then
  nohup caffeinate -di -w "$NODE_PID" >/dev/null 2>&1 &
fi
open -na "Google Chrome" --args --user-data-dir="$HOME/.slop-pop-chrome" --autoplay-policy=no-user-gesture-required --no-first-run --app="http://localhost:$PORT/screen"
sleep 1
open "http://localhost:$PORT/host"
if [ -n "$SERVER" ]; then
  echo ""
  echo "  Leave this window open. Closing it stops Slop Pop."
  wait $SERVER
fi
