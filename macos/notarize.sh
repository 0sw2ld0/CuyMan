#!/bin/bash
# Se puede retomar el segundo paso con «bash macos/notarize.sh dmg».
set -euo pipefail
cd "$(dirname "$0")/.."
: "${NOTARY_PROFILE:?Indica el nombre de tu perfil de notarytool}"
: "${SIGN_IDENTITY:?Indica tu identidad Developer ID Application}"
version="$(node -p "require('./package.json').version")"
out="$PWD/dist/macos/$version"
app="$out/CuyMan.app"
dmg="$out/CuyMan.dmg"
work="$(mktemp -d "$PWD/.build/macos/notary-XXXXXX")"
echo "Informes de Apple en $work"
codesign --verify --deep --strict "$app"
codesign -dv --verbose=4 "$app" 2>&1 | grep 'Authority=Developer ID Application:'
notarize() {
  local report="$work/$2.json"
  echo "Enviando $2 al servicio de Apple"
  xcrun notarytool submit "$1" --keychain-profile "$NOTARY_PROFILE" --wait --output-format json > "$report" || {
    cat "$report"
    return 1
  }
  cat "$report"
  if [[ "$(plutil -extract status raw -o - "$report")" != Accepted ]]; then
    xcrun notarytool log "$(plutil -extract id raw -o - "$report")" --keychain-profile "$NOTARY_PROFILE"
    return 1
  fi
}
if [[ "${1:-all}" != dmg ]]; then
  ditto -c -k --keepParent "$app" "$work/CuyMan.zip"
  notarize "$work/CuyMan.zip" app
  xcrun stapler staple "$app"
fi
xcrun stapler validate "$app"
spctl --assess --type execute -vv "$app"
if [[ "${1:-all}" == app ]]; then exit 0; fi
mkdir "$work/volume"
ditto "$app" "$work/volume/CuyMan.app"
ln -s /Applications "$work/volume/Aplicaciones"
hdiutil create -fs HFS+ -format UDZO -volname "CuyMan" -srcfolder "$work/volume" "$work/CuyMan.dmg"
codesign --timestamp --sign "$SIGN_IDENTITY" --identifier com.cuycoders.cuyman.dmg "$work/CuyMan.dmg"
notarize "$work/CuyMan.dmg" dmg
xcrun stapler staple "$work/CuyMan.dmg"
xcrun stapler validate "$work/CuyMan.dmg"
codesign --verify --strict "$work/CuyMan.dmg"
spctl --assess --type open --context context:primary-signature -vv "$work/CuyMan.dmg"
hdiutil verify "$work/CuyMan.dmg"
mv "$work/CuyMan.dmg" "$dmg"
(cd "$out" && shasum -a 256 CuyMan.dmg | tee CuyMan.dmg.sha256)
bash macos/appcast.sh
