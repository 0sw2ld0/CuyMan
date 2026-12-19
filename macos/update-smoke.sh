#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
version="$(node -p "require('./package.json').version")"
out="$PWD/dist/macos/$version"
contents="$out/CuyMan.app/Contents"
tmp="$(mktemp -d "$PWD/.build/macos/update-test-XXXXXX")"
probe="$tmp/Prueba.app/Contents"
mkdir -p "$probe/MacOS"
cp "$contents/Info.plist" "$probe/Info.plist"
plutil -replace CFBundleIdentifier -string "com.cuycoders.cuyman.test.$(uuidgen)" "$probe/Info.plist"
ditto "$contents/Frameworks" "$probe/Frameworks"
xcrun swiftc -swift-version 6 -module-cache-path "$PWD/.build/modules" -F .build/macos/sparkle \
  -framework Sparkle -Xlinker -rpath -Xlinker '@executable_path/../Frameworks' \
  macos/UpdateSmoke.swift macos/Updates.swift macos/Localized.swift -o "$probe/MacOS/CuyMan"
cd "$contents/Resources/app"
"$contents/MacOS/node" --input-type=module -e '
import {createServer} from "./server.js"
import http from "node:http"
import fs from "node:fs"
const dir=process.argv[1]
const client=createServer({workflowOptions:{dir}})
const feed=http.createServer((req,res)=>{
  fs.appendFileSync(dir+"/requests","check\n")
  res.writeHead(200,{"Content-Type":"application/xml","Cache-Control":"no-store"})
  res.end(fs.readFileSync(dir+"/appcast.xml"))
})
client.listen(4177,"127.0.0.1",()=>feed.listen(0,"127.0.0.1",()=>console.log("http://127.0.0.1:"+feed.address().port+"/appcast.xml")))
' "$tmp" > "$tmp/url" &
child=$!
trap 'kill "$child" 2>/dev/null || true' EXIT
for ((i=0;i<100;i++)); do
  if [[ -s "$tmp/url" ]]; then break; fi
  kill -0 "$child" || exit 1
  sleep 0.1
done
[[ -s "$tmp/url" ]]
if [[ "${1:-}" == "github" ]]; then
  "$probe/MacOS/CuyMan" valid
  exit
fi
plutil -replace SUFeedURL -string "$(cat "$tmp/url")" "$probe/Info.plist"
for mode in disabled tampered valid older; do
  : > "$tmp/requests"
  if [[ "$mode" == older ]]; then
    plutil -replace CFBundleVersion -string '0.0.1' "$probe/Info.plist"
    plutil -replace CFBundleShortVersionString -string '0.0.1' "$probe/Info.plist"
  fi
  if [[ "$mode" == valid || "$mode" == older ]]; then
    cp "$out/appcast.xml" "$tmp/appcast.xml"
  else
    sed 's/CuyMan para macOS/CuyMan modificado/' "$out/appcast.xml" > "$tmp/appcast.xml"
  fi
  "$probe/MacOS/CuyMan" "$mode"
  if [[ "$mode" == disabled ]]; then
    [[ ! -s "$tmp/requests" ]]
  else
    [[ -s "$tmp/requests" ]]
  fi
done
