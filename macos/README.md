# Distribución de CuyMan para macOS

El ejecutable Swift abre una ventana AppKit con WebKit. Inicia el servidor de la app en `127.0.0.1:4177` y espera la confirmación por un canal privado antes de navegar. Al salir, el cierre del canal indica al servidor que debe detenerse. El cron instalado con `cuyman background install` se ejecuta en un proceso independiente.

## Compilar

Usa macOS, Xcode con Swift 6 y las herramientas de línea de comandos, Node.js 22 o posterior, npm y Python 3. Ejecuta desde la raíz del proyecto.

```sh
npm ci --ignore-scripts
npm test
bash macos/build.sh
bash macos/smoke.sh
```

Sin `SIGN_IDENTITY` se genera una copia local con firma ad hoc. El script comprueba la suma SHA-256 y el certificado del paquete universal de Node.js antes de extraerlo. Compila Swift para arm64 y x86_64, crea el icono de Cuyturo, incluye el VSIX, las dependencias bloqueadas, las colecciones de ejemplo y la licencia de Node. El permiso de compilación JIT se aplica al proceso de Node. Para cambiar de versión de Node actualiza el nombre y el hash en el script y mueve el paquete anterior de `.build/macos/node.pkg` fuera de la caché.

## Firmar y notarizar

Usa una identidad **Developer ID Application** del llavero y un perfil de `notarytool` del mismo equipo. Si falta el perfil, ejecuta `xcrun notarytool store-credentials "CuyMan"` y sigue las indicaciones en Terminal. Conserva las credenciales en el llavero.

```sh
security find-identity -v -p codesigning
export SIGN_IDENTITY="HUELLA_DE_TU_IDENTIDAD"
export NOTARY_PROFILE="CuyMan"
bash macos/build.sh
bash macos/smoke.sh
bash macos/notarize.sh
```

El script de notarización envía la app a Apple, espera su aceptación, adjunta el ticket y verifica Gatekeeper. Después empaqueta la app con un acceso a Aplicaciones, firma el DMG y repite la notarización y las verificaciones. Si la app tiene el ticket válido, se puede repetir solo el segundo paso con `bash macos/notarize.sh dmg`.

Los archivos finales se guardan en `dist/macos/<versión>/`. Publica `CuyMan.dmg`, `CuyMan.dmg.sha256` y `appcast.xml` como adjuntos de la misma versión en GitHub Releases. Comprueba la descarga con `shasum -a 256 -c CuyMan.dmg.sha256` desde la carpeta que contiene ambos archivos. Las compilaciones temporales y los informes del servicio se guardan en `.build/macos/` y quedan excluidos de Git.

## Publicar actualizaciones firmadas

CuyMan incluye [Sparkle](https://sparkle-project.org/documentation/) y su licencia. `macos/sparkle.sh` descarga la versión fijada, comprueba su SHA-256 y prepara las herramientas. La clave pública de verificación está en `macos/Info.plist`. La clave privada de distribución de CuyMan se conserva en el llavero de la cuenta de publicación con el nombre `com.cuycoders.cuyman`. Conserva una copia segura de esa clave fuera del repositorio. Una bifurcación que se distribuya de forma independiente necesita su propio identificador, clave y URL del catálogo.

1. Incrementa la versión de la app. Compila y notariza con los comandos anteriores. El último paso de `macos/notarize.sh` ejecuta `bash macos/appcast.sh`, que se puede repetir si solo falta firmar el catálogo. Comprueba que la clave del llavero coincida con la de la app, firma el DMG final y firma el XML que contiene su URL de versión y firma EdDSA.
2. Con el puerto 4177 libre, ejecuta `bash macos/update-smoke.sh`. Usa una app temporal con preferencias independientes y una copia local del catálogo para probar la consulta al abrir, la desactivación y el rechazo de cambios sin firmar.
3. Publica juntos `appcast.xml`, `CuyMan.dmg` y `CuyMan.dmg.sha256` en la misma versión estable `vX.Y.Z` de GitHub. Mantén la versión anterior como última hasta que los tres adjuntos estén disponibles. No modifiques el XML ni el DMG una vez firmados.
4. Ejecuta `bash macos/update-smoke.sh github` para verificar el catálogo público desde Sparkle. Los clientes usan `https://github.com/0sw2ld0/CuyMan/releases/latest/download/appcast.xml`.

Tras reiniciar, `desktop.mjs` comprueba en segundo plano la extensión existente del perfil predeterminado de VS Code. El paquete VSIX se genera con el mismo número de versión que la app y queda dentro del paquete firmado. Para evitar repetir la consulta en cada inicio, se guarda la versión comprobada en `~/.cuyman/vscode-checked`. Si la instalación falla se reintenta al volver a abrir la app. El cliente web y la propia extensión no ejecutan la sincronización.

El actualizador funciona en el proceso nativo. La interfaz web local solo puede consultar o modificar la preferencia y solicitar la comprobación. La ubicación de descarga la determina el catálogo firmado.
