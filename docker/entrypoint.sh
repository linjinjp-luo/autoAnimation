#!/usr/bin/env bash
# 服务只监听容器内 127.0.0.1，用 socat 把容器网卡上的端口转给它。
# 宿主机只映射到自己的 127.0.0.1，浏览器访问 localhost:4173 时 Host 头仍符合服务的校验。
set -euo pipefail
socat TCP-LISTEN:14173,fork,reuseaddr TCP:127.0.0.1:4173 &
socat TCP-LISTEN:14174,fork,reuseaddr TCP:127.0.0.1:4174 &
exec node .build/src/web/server.js
