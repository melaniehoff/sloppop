#!/bin/bash
cd "$(dirname "$0")/.."
TUNNEL_HOST=$(grep -E '^TUNNEL_HOST=' .env 2>/dev/null | cut -d= -f2-)
[ -n "$TUNNEL_HOST" ] || { echo "Set TUNNEL_HOST in .env"; exit 1; }
echo $$ > data/tunnel.pid
while true; do
  ssh -N -o BatchMode=yes -o ExitOnForwardFailure=yes -o ServerAliveInterval=15 -o ServerAliveCountMax=3 \
    -R 127.0.0.1:14848:127.0.0.1:4848 "$TUNNEL_HOST"
  sleep 3
done
