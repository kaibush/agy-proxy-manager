#!/bin/sh
set -eu
if [ "${1:-}" = "--listen" ] || [ "${1:-}" = "--web" ] || [ "${1:-}" = "serve" ]; then
  agy-proxy configure --core "${AGY_PROXY_CORE:-/usr/local/bin/mihomo}" --proxy-bind "${AGY_PROXY_BIND:-0.0.0.0}"
fi
exec agy-proxy "$@"
