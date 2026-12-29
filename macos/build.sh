#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
export COPYFILE_DISABLE=1
version="$(node -p "require('./package.json').version")"
runtime=v22.24.0
checksum=b6997016a18ab6921f48a2fcc1a9cf3740529208fa822fffbd4c017c02ac60ae
out="dist/macos/$version"
mkdir -p .build/macos "$out"
work="$(mktemp -d "$PWD/.build/macos/build-XXXXXX")"
pkg="$PWD/.build/macos/node.pkg"
app="$work/CuyMan.app"
contents="$app/Contents"
bin="$contents/MacOS"
resources="$contents/Resources"
client="$resources/app"
mkdir -p "$bin" "$client/dist" "$work/CuyMan.iconset"
if [[ ! -f "$pkg" ]]; then
  curl -fsSL --retry 3 "https://nodejs.org/dist/$runtime/node-$runtime.pkg" -o "$work/node.pkg"
  mv "$work/node.pkg" "$pkg"
fi
echo "$checksum  $pkg" | shasum -a 256 -c -
pkgutil --check-signature "$pkg" | grep 'Developer ID Installer: Node.js Foundation (HX7739G8FX)'
pkgutil --expand-full "$pkg" "$work/expanded"
cp "$work/expanded/node-$runtime.pkg/Payload/usr/local/bin/node" "$bin/node"
cp "$work/expanded/Resources/license.rtf" "$resources/Node-LICENSE.rtf"
lipo "$bin/node" -verify_arch arm64 x86_64

sed "s/@VERSION@/$version/g" macos/Info.plist > "$contents/Info.plist"
plutil -lint "$contents/Info.plist"
for size in 16 32 128 256 512; do
  base="$work/CuyMan.iconset/icon_${size}x${size}"
  sips -z "$size" "$size" public/icon.png --out "$base.png" >/dev/null
  sips -z "$((2*size))" "$((2*size))" public/icon.png --out "$base@2x.png" >/dev/null
done
iconutil -c icns "$work/CuyMan.iconset" -o "$resources/CuyMan.icns"
source macos/sparkle.sh
framework="$contents/Frameworks/Sparkle.framework"
mkdir -p "$contents/Frameworks"
# La app no usa App Sandbox. Solo necesita los ayudantes incluidos en el framework.
tar -xf "$sparkle_dir/$sparkle_archive" -C "$contents/Frameworks" --exclude '*/XPCServices' --exclude '*/Headers' --exclude '*/PrivateHeaders' --exclude '*/Modules' Sparkle.framework
cp "$sparkle_dir/LICENSE" "$resources/Sparkle-LICENSE.txt"
for arch in arm64 x86_64; do
  xcrun swiftc -swift-version 6 -O -target "$arch-apple-macos13.0" -module-cache-path "$PWD/.build/modules" \
    -F "$sparkle_dir" -framework Sparkle -Xlinker -rpath -Xlinker '@executable_path/../Frameworks' \
    macos/main.swift macos/Updates.swift macos/Vault.swift macos/Localized.swift -o "$work/CuyMan-$arch"
done
lipo -create "$work/CuyMan-arm64" "$work/CuyMan-x86_64" -output "$bin/CuyMan"
npm run vsix
cp dist/CuyMan.vsix "$client/dist/"
cp -R skills "$client/"
cp testing-cli.js response-contract.js load-runner.js load-session.js flow-load.js agent-tools.js agent-access.js LICENSE package.json package-lock.json macos/desktop.mjs background.js cli.js client.js demo.js http.js network.js cookies.js authorization.js signatures.js ntlm.js preview.js live.js live-ws.js live-io.js live-mqtt.js live-grpc.js mcp.js \
   retry-queue.js scheduler.js script-http.js script-worker.js script-libraries.js scripts.js server.js openapi.js vault.js mock.js debug.js flow-share.js flow-request.js flow-client.js updates.js vscode.js flow-control.js workflows.js "$client/"
mkdir "$client/public" "$client/ejemplos"
cp public/*.js public/*.css public/index.html public/icon.png "$client/public/"
cp ejemplos/*.json "$client/ejemplos/"
npm ci --prefix "$client" --omit=dev --prefer-offline --ignore-scripts --no-fund --no-audit --no-bin-links
xattr -cr "$app"

sign=(--force --options runtime --sign "${SIGN_IDENTITY:--}")
if [[ -n "${SIGN_IDENTITY:-}" ]]; then sign+=(--timestamp); fi
codesign "${sign[@]}" --identifier com.cuycoders.cuyman.node --entitlements macos/node.entitlements "$bin/node"
codesign "${sign[@]}" "$framework/Versions/B/Autoupdate"
codesign "${sign[@]}" "$framework/Versions/B/Updater.app"
codesign "${sign[@]}" "$framework"
codesign "${sign[@]}" "$app"
codesign --verify --deep --strict --verbose=2 "$app"
"$bin/node" "$client/cli.js" --help >/dev/null
if [[ -e "$out/CuyMan.app" ]]; then mv "$out/CuyMan.app" "$work/previous.app"; fi
mv "$app" "$out/"
echo "CuyMan $version · $out/CuyMan.app"
