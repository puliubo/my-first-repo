#!/usr/bin/env bash
cd "$(dirname "$0")" || exit 1
echo "正在启动快递打单工作台本地后端..."
node server.js
