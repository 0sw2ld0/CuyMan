# CuyMan

Cliente HTTP local en español para probar APIs, subir archivos e intercambiar colecciones JSON con Postman. El código tiene [licencia MIT](LICENSE). La aplicación y la extensión de Visual Studio Code funcionan sin cuenta.

![CuyMan con una respuesta de la API de ejemplo](docs/cuyman.png)

## Empezar

Necesitas Node.js 22 o posterior y un navegador moderno. En macOS abre [Abrir CuyMan.command](Abrir%20CuyMan.command) con doble clic. La primera ejecución instala las dependencias de npm si faltan. Mantén abierta la terminal mientras usas la aplicación.

También puedes iniciar CuyMan desde una terminal.

```sh
git clone https://github.com/0sw2ld0/CuyMan.git
cd CuyMan
npm ci --ignore-scripts
npm start
```

Abre [CuyMan en tu navegador](http://127.0.0.1:4177). Detén el servidor con Ctrl+C. Si el puerto está ocupado, puedes elegir otro con `CUYMAN_PORT=4180 node server.js` en macOS o Linux. Cada origen tiene su propio almacenamiento.

Selecciona **API de usuarios → Listar usuarios**, cambia `limite` a `2` y pulsa **Enviar**. El servicio local tiene datos de prueba que se reinician al cerrar el servidor. La primera vista sin datos guardados envía únicamente el GET de demostración local. Para probar tu API, pulsa **+**, introduce la URL, configura la solicitud y pulsa **Guardar**.

## Visual Studio Code para Mac

1. En la barra superior de CuyMan abre **VS Code → Instalar en VS Code**. El instalador usa la aplicación de la carpeta `/Applications`.
2. También puedes [descargar CuyMan.vsix](https://github.com/0sw2ld0/CuyMan/raw/main/dist/CuyMan.vsix) y usar **Extensiones → Instalar desde VSIX** en el editor.
3. En un espacio de confianza abre la paleta con ⌘⇧P y ejecuta **CuyMan: Abrir cliente HTTP**. También puedes seleccionar una URL y abrirla desde el menú contextual. La petición espera a que pulses **Enviar**.

El [plugin](vscode/README.md) incluye su propio servidor en el puerto local 4178. Usa la exportación e importación de Postman para compartir datos entre la app y el editor. Si importas el entorno de ejemplo del navegador en VS Code, ajusta `baseUrl` al puerto 4178.

## Importar y exportar en formato Postman

- **Importar** abre una colección Postman JSON v2 o un entorno. Se añade una copia. Activa el entorno desde el selector superior.
- **Guardar → Exportar** permite elegir una colección guardada o un entorno, revisar el JSON y descargarlo. Para abrirlo en Postman importa el `.postman_collection.json` y, si corresponde, el `.postman_environment.json`. Activa el entorno.
- Para descargar únicamente los bytes de una respuesta, usa el icono de descarga de **Respuesta**.

| Ejemplo | Contenido |
| --- | --- |
| [Usuarios](ejemplos/Usuarios.postman_collection.json) | Consultas y cambios de usuarios ficticios |
| [Pruebas HTTP](ejemplos/Pruebas.postman_collection.json) | Archivos, scripts, pruebas de respuesta y eco HTTP |
| [Entorno Local](ejemplos/Local.postman_environment.json) | `baseUrl` del servicio local de CuyMan |

Los archivos de colección siguen el [esquema Postman v2.1](https://schema.postman.com/collection/json/v2.1.0/draft-07/collection.json). Se conservan rutas de carpetas, eventos de scripts, variables, parámetros, cabeceras, cuerpos raw y form-data, referencias Basic y Bearer. La autorización heredada se aplica a cada solicitud importada. Se omiten ejemplos de respuesta, descripciones, carpetas vacías y otros tipos de autenticación o cuerpo. Conserva el original para esos casos.

## Subir archivos

En **Pruebas HTTP → Subir archivos → Cuerpo** selecciona uno o varios archivos y pulsa **Enviar**. El servicio de eco devuelve los nombres, tamaños y tipos recibidos. Para usar tu API selecciona **POST → Cuerpo → form-data** y agrega campos de texto y de archivo. Se admiten claves repetidas y hasta 25 MiB de archivos por solicitud. CuyMan genera la cabecera multipart con su separador.

El contenido de cada archivo solo se utiliza en la pestaña activa. Se guarda el nombre como referencia. Al reabrir una solicitud o importar la colección debes seleccionar los archivos de nuevo. Para ejecutar el cURL generado, coloca los archivos en el directorio de ejecución o ajusta sus rutas.

## Scripts

Abre **Scripts** para editar JavaScript de la solicitud en dos fases. Los scripts importados requieren activación por pestaña. Revisa ambas fases, incluidos los scripts heredados, antes de activarlos. También puedes omitirlos. Los eventos se ejecutan en orden de colección, carpetas y solicitud en cada fase, como en el [orden de ejecución de Postman](https://learning.postman.com/docs/tests-and-scripts/write-scripts/intro-to-scripts/).

Ejemplo para **Antes de enviar**.

```js
pm.variables.set("hora", Date.now())
pm.request.headers.upsert({ key: "X-Hora", value: "{{hora}}" })
```

Ejemplo para **Después de responder** al listar usuarios.

```js
pm.test("Lista disponible", () => {
  pm.response.to.have.status(200)
  pm.expect(pm.response.json().usuarios).to.be.an("array")
})
console.log(pm.response.responseTime)
```

En **Respuesta → Pruebas** verás aciertos, fallos, pruebas omitidas y mensajes de consola. Un error de ejecución previo detiene el envío. Los fallos de una prueba se muestran junto a la respuesta HTTP.

La compatibilidad es parcial. CuyMan ofrece JavaScript síncrono con `pm.test`, `pm.expect` mediante Chai, `pm.info`, `pm.request.headers`, `pm.request.body.update` para cuerpos raw, `pm.response`, `pm.variables`, `pm.environment`, `pm.collectionVariables` y `pm.globals`. No incluye `pm.sendRequest`, temporizadores, paquetes externos ni el entorno completo de ejecución de Postman. Cada fase corre en QuickJS WebAssembly en un worker con 48 MiB de memoria del intérprete y un límite de tiempo. No se exponen archivos del equipo, el navegador ni las API de Node al intérprete.

## Datos y límites

- El navegador guarda las colecciones, entornos, variables globales y preferencias en texto plano. El historial dura la sesión de la página y conserva hasta 60 solicitudes.
- Las variables con `{{nombre}}` se resuelven por prioridad local, entorno activo, colección y globales. Solo las variables locales duran un envío. Los scripts pueden leer y cambiar variables e incorporarlas a la solicitud. Ejecuta solo código de confianza.
- Las contraseñas y tokens literales del panel **Autorización** se excluyen al guardar y exportar. Las cabeceras, los cuerpos, los scripts y las variables de entorno pueden contener secretos. Revisa los archivos antes de compartirlos. El cURL contiene valores resueltos y credenciales activas, y representa la configuración anterior a los scripts.
- El servidor escucha en `127.0.0.1` y comprueba origen y token de sesión para el envío, los scripts y la instalación. Puede acceder a tu red local. Verifica el destino de las solicitudes importadas.
- Se admiten GET, POST, PUT, PATCH, DELETE, HEAD y OPTIONS por HTTP o HTTPS. Las redirecciones se muestran como respuestas 3xx. Hay cancelación y un tiempo de espera ajustable de 1 a 120 segundos.
- El límite de configuración o envío JSON es 2 MiB, el de respuesta es 8 MiB y el de archivo de importación es 5 MiB, sujeto a la cuota del navegador. El visor formatea JSON de hasta 512 KiB. Para números de alta precisión revisa la vista original.

## Desarrollo

```sh
npm test
npm run vsix
```

Las pruebas usan `node:test` y un puerto temporal local. El empaquetado usa Python 3 y los paquetes instalados según `package-lock.json`. El archivo generado se guarda en `dist/CuyMan.vsix`.

| Código | Función |
| --- | --- |
| `server.js`, `demo.js` | Cliente HTTP y API de prueba |
| `public/model.js`, `public/transport.js` | Solicitudes, archivos, cURL y formatos de Postman |
| `public/app.js` | Editor, datos locales y ejecución por fases |
| `scripts.js`, `script-worker.js` | Intérprete aislado y funciones de compatibilidad |
| `vscode/`, `vscode.js` | Extensión y su instalador |

Cuyturo es la mascota de CuyMan. La licencia MIT cubre el código. Las dependencias mantienen sus respectivas licencias.
