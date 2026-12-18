#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
version="$(node -p "require('./package.json').version")"
contents="${1:-$PWD/dist/macos/$version/CuyMan.app}/Contents"
tmp="$(mktemp -d "$PWD/.build/macos/test-XXXXXX")"
xcrun swiftc -swift-version 6 -module-cache-path "$PWD/.build/modules" macos/Smoke.swift -o "$tmp/test"
cd "$contents/Resources/app"
"$contents/MacOS/node" --input-type=module -e '
import {createServer} from "./server.js"
const server=createServer({agentHome:process.argv[1],workflowOptions:{dir:process.argv[1]}})
server.listen(0,"127.0.0.1",()=>console.log("http://127.0.0.1:"+server.address().port))
' "$tmp" > "$tmp/origin" &
child=$!
trap 'kill "$child" 2>/dev/null || true' EXIT
for ((i=0;i<100;i++)); do
  if [[ -s "$tmp/origin" ]]; then break; fi
  sleep 0.1
done
[[ -s "$tmp/origin" ]]
"$tmp/test" "$(cat "$tmp/origin")"
