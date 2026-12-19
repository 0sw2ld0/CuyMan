# Despliegue de CuyMan

Guía para publicar una versión estable en [GitHub Releases](https://github.com/0sw2ld0/CuyMan/releases) y ofrecerla desde **CuyMan → Buscar actualizaciones**. La compilación, la firma y la publicación se hacen desde una Mac. [GitHub Actions](.github/workflows/security.yml) ejecuta controles de calidad y seguridad.

**Orden de publicación** — Preparar la versión → probar → firmar y notarizar → verificar el DMG → validar el commit en GitHub → revisar el borrador → publicar → comprobar Sparkle.

| Archivo local | Destino |
| --- | --- |
| `dist/macos/X.Y.Z/CuyMan.app` | Dentro del DMG, con el servidor, la CLI, MCP y el VSIX |
| `dist/macos/X.Y.Z/CuyMan.dmg` | Instalador y descarga de Sparkle |
| `dist/macos/X.Y.Z/CuyMan.dmg.sha256` | Verificación del instalador |
| `dist/macos/X.Y.Z/appcast.xml` | Catálogo de actualizaciones firmado |
| `dist/CuyMan.vsix` | Extensión de VS Code, también versionada en Git |

Publica los cuatro últimos archivos juntos. Puedes añadir ejemplos revisados y sin credenciales. [El sitio web](docs/index.html) enlaza las descargas de la última versión estable. Si conservas los nombres, una nueva versión no requiere cambios en el sitio ni en el DNS.

## 1. Preparar la Mac y el repositorio

Usa macOS con Xcode y Swift 6, Node.js 22 o posterior, npm, Python 3, Git y GitHub CLI (`gh`). El llavero debe contener la identidad **Developer ID Application**, el perfil de `notarytool` del mismo equipo y la clave de Sparkle de `com.cuycoders.cuyman` correspondiente a [Info.plist](macos/Info.plist). Consulta la [configuración de firma](macos/README.md#firmar-y-notarizar). Mantén las claves privadas y credenciales fuera de Git y de las notas públicas.

Ejecuta los bloques en orden desde la raíz de CuyMan, en la misma sesión de Bash. **Detente si un comando falla.** Trabaja con los cambios aprobados en `main` y el árbol limpio. Si hay trabajo ajeno, usa un árbol de trabajo separado. Revisa todos los commits pendientes antes de subirlos.

```bash
repo=0sw2ld0/CuyMan
git status -sb
git remote get-url origin
git fetch origin --tags
git log --oneline origin/main..HEAD
gh auth status
gh release view --repo "$repo" --json tagName,url
security find-identity -v -p codesigning
```

Comprueba que `origin` apunta a `0sw2ld0/CuyMan` y que la rama incluye los cambios remotos. Elige una versión `X.Y.Z` superior a la última publicada y sin etiqueta existente.

## 2. Preparar y probar la versión

Actualiza `version` en `package.json` y `vscode/package.json`, y las dos versiones del proyecto raíz en `package-lock.json`. Ajusta también el texto de versión en `public/app-actions.js` y el identificador de exportación en `public/model.js` y `ejemplos/Local.postman_environment.json`. El script de compilación rellena la versión de la app en `Info.plist`. Añade la versión al principio de [CHANGELOG.md](CHANGELOG.md) con sus cambios para los usuarios.

```bash
version=$(node -p "require('./package.json').version")
tag="v$version"
out="dist/macos/$version"
app="$out/CuyMan.app"
notes=".build/release-$version.md"
mkdir -p .build
node <<'NODE'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const {version} = require('./package.json')
const lock = require('./package-lock.json')
assert.match(version, /^\d+\.\d+\.\d+$/)
for (const v of [lock.version, lock.packages[''].version, require('./vscode/package.json').version]) {
  assert.equal(v, version)
}
for (const path of ['public/app-actions.js', 'public/model.js', 'ejemplos/Local.postman_environment.json']) {
  assert.ok(fs.readFileSync(path, 'utf8').includes(version), path)
}
NODE
test -z "$(git tag --list "$tag")"
npm ci --include=dev --ignore-scripts
npm run lint --if-present
npm run format:check --if-present
npm test
npm audit --include=dev --audit-level=low
npm run audit:node
```

Si añadiste módulos o recursos, revisa las listas de archivos de [la app](macos/build.sh) y [la extensión](tools/package-vsix.py). Si cambió el Node incluido, sigue las [indicaciones sobre la caché y el SHA-256](macos/README.md#compilar).

## 3. Firmar y notarizar

Sustituye la huella y el nombre de perfil por los de la Mac de publicación. Sin `SIGN_IDENTITY`, el script de compilación produce una firma local de desarrollo.

```bash
export SIGN_IDENTITY="HUELLA_DE_DEVELOPER_ID_APPLICATION"
export NOTARY_PROFILE="NOMBRE_DEL_PERFIL_DEL_LLAVERO"
bash macos/build.sh
cmp dist/CuyMan.vsix "$app/Contents/Resources/app/dist/CuyMan.vsix"
bash macos/smoke.sh
bash macos/notarize.sh
```

[build.sh](macos/build.sh) genera la app universal para Intel y Apple Silicon y ejecuta `npm run vsix`. [notarize.sh](macos/notarize.sh) espera dos respuestas `Accepted` de Apple, primero para la app y después para el DMG. Adjunta los tickets, comprueba Gatekeeper, calcula el SHA-256 y ejecuta [appcast.sh](macos/appcast.sh) para firmar el instalador y su catálogo con Sparkle.

Conserva los informes `app.json` y `dmg.json` del directorio `.build/macos/notary-*` que imprime el script. **Si vuelves a compilar, repite la notarización y las comprobaciones del paquete nuevo.**

## 4. Probar lo que recibirá el usuario

Deja libre el puerto local 4177 para [update-smoke.sh](macos/update-smoke.sh). Guarda tu trabajo antes de cerrar una instancia de CuyMan que lo esté usando. El siguiente bloque monta el DMG en modo de solo lectura y lo desmonta al salir.

```bash
(
  set -euo pipefail
  (cd "$out" && shasum -a 256 -c CuyMan.dmg.sha256)
  volume=$(mktemp -d "$PWD/.build/macos/disk-XXXXXX")
  hdiutil attach -readonly -nobrowse -noautoopen -mountpoint "$volume" "$out/CuyMan.dmg"
  trap 'hdiutil detach "$volume"' EXIT
  mounted="$volume/CuyMan.app"
  codesign --verify --deep --strict "$mounted"
  xcrun stapler validate "$mounted"
  spctl --assess --type execute --verbose=2 "$mounted"
  cmp dist/CuyMan.vsix "$mounted/Contents/Resources/app/dist/CuyMan.vsix"
  bash macos/smoke.sh "$mounted"
)
bash macos/update-smoke.sh
```

Espera una app aceptada por Gatekeeper y una prueba de WebKit sin errores. Sparkle debe respetar la búsqueda desactivada, rechazar el catálogo alterado, aceptar el válido y ofrecer la actualización a la versión anterior simulada.

## 5. Fijar el commit y verificar el CI

Revisa el diff. Incluye el VSIX que acaba de generar la compilación. Los archivos de `dist/macos/` y `.build/` quedan fuera de Git. Los siguientes comandos presuponen que los cambios funcionales ya están en commits revisados.

```bash
git diff --stat
git add package.json package-lock.json vscode/package.json public/app-actions.js public/model.js CHANGELOG.md \
  ejemplos/Local.postman_environment.json dist/CuyMan.vsix
git diff --cached --check
git diff --cached --stat
git commit -m "Prepara CuyMan $version para distribución"
commit=$(git rev-parse HEAD)
git status -sb
git log --oneline origin/main..HEAD
```

Confirma que el árbol está limpio y que todos los commits enumerados deben publicarse. Este paso actualiza la rama pública.

```bash
git push origin "$commit:refs/heads/main"
gh run list --repo "$repo" --commit "$commit" --workflow security.yml \
  --json databaseId,headSha,status,conclusion,url
```

Espera a que **Seguridad de CuyMan** termine con `completed` y `success` para ese SHA. Si la lista está vacía, repite la consulta. Si cambias el código tras las pruebas, vuelve al paso 2.

## 6. Crear y verificar el borrador

Redacta las notas en el archivo indicado por `$notes` a partir de la entrada de la versión en `CHANGELOG.md`. Incluye novedades, cambios incompatibles y cualquier acción manual. Mantén la versión anterior como última estable mientras se cargan los adjuntos.

```bash
test -s "$notes"
gh release create "$tag" --repo "$repo" --target "$commit" --draft \
  --title "CuyMan $version para macOS" --notes-file "$notes" \
  "$out/CuyMan.dmg" "$out/CuyMan.dmg.sha256" "$out/appcast.xml" dist/CuyMan.vsix
```

Comprueba el destino del borrador y compara los cuatro archivos obligatorios con sus copias locales. Si agregaste ejemplos, revisa también sus nombres, contenido y sumas antes de publicar.

```bash
gh release view "$tag" --repo "$repo" --json isDraft,targetCommitish,assets \
  > .build/release-assets.json
python3 - "$out" "$commit" <<'PY'
import hashlib, json, pathlib, sys
out = pathlib.Path(sys.argv[1])
release = json.loads(pathlib.Path('.build/release-assets.json').read_text())
if not release['isDraft'] or release['targetCommitish'] != sys.argv[2]:
    raise SystemExit('Revisa el estado y el commit del borrador')
assets = {a['name']: a for a in release['assets']}
for path in [out/'CuyMan.dmg', out/'CuyMan.dmg.sha256', out/'appcast.xml', pathlib.Path('dist/CuyMan.vsix')]:
    asset = assets.get(path.name, {})
    digest = 'sha256:' + hashlib.sha256(path.read_bytes()).hexdigest()
    if asset.get('state') != 'uploaded' or asset.get('digest') != digest:
        raise SystemExit('Falta el archivo o difiere su SHA-256 · ' + path.name)
    print(path.name, 'OK')
PY
```

## 7. Publicar y comprobar el canal público

**Este paso ofrece la actualización a los usuarios.** Continúa únicamente con el CI aprobado y los adjuntos verificados. La etiqueta debe coincidir con la URL `vX.Y.Z/CuyMan.dmg` del catálogo firmado.

```bash
gh release edit "$tag" --repo "$repo" --draft=false --latest
gh release view --repo "$repo" --json tagName,url,isDraft,isPrerelease
test "$(gh release view --repo "$repo" --json tagName --jq .tagName)" = "$tag"
curl -fsSL --retry 3 "https://github.com/$repo/releases/latest/download/appcast.xml" \
  -o ".build/appcast-publico-$version.xml"
cmp ".build/appcast-publico-$version.xml" "$out/appcast.xml"
bash macos/update-smoke.sh github
```

La versión publicada debe reconocer el catálogo y no ofrecerse una actualización a sí misma. Desde una copia anterior instalada en Aplicaciones, abre **CuyMan → Buscar actualizaciones** y confirma que aparece la nueva versión. Revisa también los enlaces de [cuyman.cuycoders.dev](https://cuyman.cuycoders.dev).

Al abrir la nueva app, CuyMan actualiza la extensión si ya estaba instalada en el perfil predeterminado de VS Code. El agente de cron se actualiza por separado con `cuyman background install` tras cerrar CuyMan y el cliente de VS Code. Conserva la URL de publicación, el SHA del commit, la suma del DMG y los identificadores de Apple.

## Recuperar un despliegue interrumpido

| Situación | Cómo continuar |
| --- | --- |
| Se interrumpió el envío a Apple | Consulta `xcrun notarytool history --keychain-profile "$NOTARY_PROFILE"`. Con el ID de envío, usa `xcrun notarytool log ID --keychain-profile "$NOTARY_PROFILE"` para revisar un rechazo. |
| La app tiene ticket válido y falló el DMG | Comprueba `xcrun stapler validate "$app"` y ejecuta `bash macos/notarize.sh dmg`. Repite el paso 4. |
| Solo falta el catálogo firmado | Con el DMG final y su suma intactos, ejecuta `bash macos/appcast.sh` y repite las pruebas de Sparkle. |
| La carga de adjuntos quedó a medias | Revisa el borrador existente, sube los archivos faltantes con `gh release upload` y repite la verificación del paso 6. |
| La versión pública tiene un fallo grave | Si la versión anterior está verificada, vuelve a marcarla como última estable en GitHub y comprueba su catálogo. Esto cambia las descargas futuras. Para quienes ya actualizaron, publica una corrección con un número superior. Conserva las etiquetas y los binarios ya publicados. |
