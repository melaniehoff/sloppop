#!/bin/bash
cd "$(dirname "$0")/.."
TUNNEL_HOST=$(grep -E '^TUNNEL_HOST=' .env 2>/dev/null | cut -d= -f2-)
[ -n "$TUNNEL_HOST" ] || { echo "Set TUNNEL_HOST in .env"; exit 1; }
echo $$ > data/tunnel.pid
CLEAR='for p in $(ss -ltnpH "sport = :14848" | grep -o "pid=[0-9]*" | cut -d= -f2 | sort -u); do [ "$(ps -o comm= -p $p)" = sshd ] && kill $p && echo "cleared stale tunnel $p"; done; true'
while true; do
  ssh -o BatchMode=yes -o ConnectTimeout=10 "$TUNNEL_HOST" "$CLEAR"
  ssh -N -o BatchMode=yes -o ExitOnForwardFailure=yes -o ServerAliveInterval=15 -o ServerAliveCountMax=3 \
    -R 127.0.0.1:14848:127.0.0.1:4848 "$TUNNEL_HOST"
  sleep 3
done
