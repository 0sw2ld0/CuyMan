#!/bin/bash
# Firmar únicamente la imagen final con el ticket de Apple ya incorporado.
set -euo pipefail
cd "$(dirname "$0")/.."
source macos/sparkle.sh
account=com.cuycoders.cuyman
version="$(node -p "require('./package.json').version")"
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
out="$PWD/dist/macos/$version"
info="$out/CuyMan.app/Contents/Info.plist"
dmg="$out/CuyMan.dmg"
[[ "$(plutil -extract CFBundleVersion raw -o - "$info")" == "$version" ]]
if [[ "$("$sparkle_dir/bin/generate_keys" --account "$account" -p)" != "$(plutil -extract SUPublicEDKey raw -o - "$info")" ]]; then
  echo "La clave de actualización del llavero no coincide con la app." >&2
  exit 1
fi
(cd "$out" && shasum -a 256 -c CuyMan.dmg.sha256)
codesign --verify --strict "$dmg"
xcrun stapler validate "$dmg"
signer="$sparkle_dir/bin/sign_update"
signature="$("$signer" --account "$account" -p "$dmg")"
"$signer" --account "$account" --verify "$dmg" "$signature"
work="$(mktemp -d "$PWD/.build/macos/feed-XXXXXX")"
cat > "$work/appcast.xml" <<XML
<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle">
  <channel>
    <title>CuyMan para macOS</title>
    <language>es</language>
    <item>
      <title>CuyMan $version</title>
      <pubDate>$(LC_ALL=C date -u '+%a, %d %b %Y %H:%M:%S +0000')</pubDate>
      <sparkle:version>$version</sparkle:version>
      <sparkle:shortVersionString>$version</sparkle:shortVersionString>
      <sparkle:minimumSystemVersion>13.0</sparkle:minimumSystemVersion>
      <enclosure url="https://github.com/0sw2ld0/CuyMan/releases/download/v$version/CuyMan.dmg" length="$(stat -f %z "$dmg")" type="application/octet-stream" sparkle:edSignature="$signature" />
    </item>
  </channel>
</rss>
XML
"$signer" --account "$account" "$work/appcast.xml"
"$signer" --account "$account" --verify "$work/appcast.xml"
mv "$work/appcast.xml" "$out/appcast.xml"
echo "Publica appcast.xml junto al DMG de CuyMan $version"
