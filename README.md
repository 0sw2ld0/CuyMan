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

## Flujos, cron y alertas de lentitud

Abre **Flujos** para ver el ejemplo **Monitor de API**. Consulta el servicio local de UUID y conecta el resultado con dos tareas Bash. El ejemplo se abre sin programación activa. Usa **Nuevo** para empezar con un solo comando Bash.

![Canvas de CuyMan con ramas de éxito y error](docs/flujos.png)

1. Añade pasos con **+ HTTP** o **+ Bash**. Arrastra las tarjetas para organizarlas. Pulsa **Éxito** o **Error** y luego el destino. También puedes seleccionar los destinos en el panel de la derecha.
2. En cada paso HTTP ajusta **Umbral de respuesta lenta (ms)**. Por ejemplo, con `800` recibirás un aviso cuando el servicio tarde más de 800 ms, incluida la descarga del cuerpo. Usa `0` para desactivarlo. Activa **Usar la ruta de error si supera el umbral** para que la lentitud cuente como fallo incluso con HTTP 200.
3. Revisa los comandos y pulsa **Ejecutar** para probar. Los códigos de salida Bash distintos de cero, los estados HTTP desde 400, los errores de red y los tiempos agotados siguen la rama de error. Si se registra un fallo, el flujo queda marcado con error aunque su rama de recuperación termine bien.
4. En **Programar** selecciona la zona horaria, el tiempo máximo por paso y los avisos de macOS. Marca **Activar horario**, pulsa **Aplicar** y luego **Guardar**. El encabezado mostrará el próximo inicio. Para pausar el horario, desmarca la opción y vuelve a aplicar y guardar.

| Expresión cron | Frecuencia en la zona seleccionada |
| --- | --- |
| `*/5 * * * *` | Cada cinco minutos |
| `0 9 * * 1-5` | De lunes a viernes a las 9 a. m. |
| `30 22 * * *` | Cada día a las 10:30 p. m. |

**Mantén en ejecución `cuyman serve` o el lanzador de macOS y la Mac despierta.** Cron se ejecuta en el servidor local, incluso al cerrar la pestaña del navegador. Los horarios se recuperan al volver a iniciar el mismo puerto. Se omiten los turnos perdidos y las ejecuciones solapadas del mismo flujo. La extensión de VS Code mantiene su propio servidor mientras está activa.

Los avisos aparecen en CuyMan al iniciar, finalizar, fallar o superar el umbral. Para los avisos del sistema, permite las notificaciones de Editor de Scripts en macOS. CuyMan usa `osascript` y envía solo los nombres y el estado o el tiempo, según el evento.

### Historial y datos de cada paso

Selecciona una fila del **Historial de ejecución** para consultar el origen manual o cron, zona horaria, inicio, fin, duración, umbral, rama tomada y resultado. Las filas del flujo agrupan los pasos de la ejecución. Las filas HTTP incluyen URL, método, cabeceras, cuerpos, estado y bytes. Para Bash se muestran directorio, comando, salida estándar, errores y código de salida. Puedes descargar el registro como JSON.

Los flujos y las últimas 200 entradas se almacenan por puerto en `~/.cuyman/flows-<puerto>.json` con permisos de lectura y escritura para tu usuario. Los detalles conservan hasta 24 MiB en total. La salida Bash se limita a 8192 caracteres por canal. En el historial se enmascaran claves sensibles habituales, pero puede haber otros secretos. Puedes desactivar **Guardar cuerpos en el historial**. Los datos necesarios para ejecutar los pasos se guardan en texto plano.

### Conectar servicios

Puedes copiar solicitudes simples desde **Mis colecciones**. Se copian URL, método, cabeceras y cuerpo con los valores del entorno ya resueltos. Esta copia es independiente de cambios posteriores. No incluye scripts, archivos ni autorización automática. Usa `{{previousStatus}}` y `{{previousOutput}}` en el siguiente paso HTTP. En Bash usa `"$CUYMAN_PREVIOUS_STATUS"` y `"$CUYMAN_PREVIOUS_OUTPUT"`. La salida transferida está limitada a 8192 caracteres.

**Bash ejecuta comandos reales con los permisos de tu usuario.** Revisa las dos ramas. La ejecución local usa `/bin/bash` sin perfiles y con un entorno reducido. El directorio predeterminado es la carpeta personal. Los comandos no forman parte de MCP ni de las exportaciones Postman. Solo se permiten grafos sin ciclos y con todos los pasos conectados.

## Terminal

Después de instalar las dependencias, ejecuta `node cli.js --help`. Para tener `cuyman` en tu PATH puedes usar `npm link --ignore-scripts` en esta carpeta. Las peticiones a otras APIs funcionan sin abrir CuyMan. Para los ejemplos locales inicia `cuyman serve` y abre otra terminal en el proyecto.

```sh
cuyman GET http://127.0.0.1:4177/api/uuid
cuyman POST http://127.0.0.1:4177/api/eco -H 'X-Prueba: hola' -d '{"id":1}'
cuyman POST http://127.0.0.1:4177/api/eco -F titulo=demo -F archivo=@README.md
cuyman list ejemplos/Pruebas.postman_collection.json
cuyman run ejemplos/Pruebas.postman_collection.json \
  -r 'Peticiones asíncronas' -e ejemplos/Local.postman_environment.json --scripts --json
cuyman export GET '{{baseUrl}}/uuid' > mi-api.postman_collection.json
```

`run` ejecuta la colección en orden. Selecciona una solicitud con `-r`. Usa `--scripts` para código revisado o `--skip-scripts` para omitirlo. En una petición individual puedes pasar archivos JavaScript con `--pre` y `--test`. Las variables de `--var clave=valor` prevalecen sobre el entorno. Los cambios de variables duran esa ejecución.

`--json` produce un informe apto para automatización. Sin esa opción, redirige la salida de una petición individual para guardar los bytes de respuesta. Un estado HTTP de 400 o superior, una prueba fallida o un error de ejecución producen el código de salida 1. Los errores de argumentos o configuración devuelven 2 y la cancelación devuelve 130. Usa `--fail-fast` para detener la colección al primer fallo.

## MCP para Codex y otros clientes

`cuyman mcp` inicia un servidor local por entrada y salida estándar. Lee los JSON de `ejemplos` por defecto. Para registrar únicamente las colecciones de ejemplo en Codex, desde la raíz del proyecto y tras revisar sus scripts, ejecuta lo siguiente.

```sh
codex mcp add cuyman -- "$(command -v node)" "$PWD/cli.js" mcp --dir "$PWD/ejemplos" --allow-scripts
codex mcp get cuyman
```

Para otros clientes usa el ejecutable `node` y los argumentos `["/ruta/CuyMan/cli.js","mcp","--dir","/ruta/colecciones"]`. Mantén `cuyman serve` abierto si las solicitudes usan la API de ejemplo del puerto 4177.

| Herramienta | Función |
| --- | --- |
| `cuyman_list` | Lista colecciones y entornos disponibles |
| `cuyman_describe` | Muestra nombres, métodos y número de scripts |
| `cuyman_request` | Envía una petición con cabeceras, variables y cuerpo o formulario |
| `cuyman_run` | Ejecuta una solicitud por nombre o la colección en orden |
| `cuyman_export_postman` | Devuelve JSON v2.1 sin enviar la solicitud |

El servidor lee solo archivos regulares `.postman_collection.json` y `.postman_environment.json` del directorio configurado. Los adjuntos MCP llegan en `form` con `key`, `filename` y `base64`. Los scripts de una colección requieren `--allow-scripts` en el servidor y `scripts: true` en la llamada. Usa `scripts: false` para omitirlos. Tanto los scripts como las solicitudes pueden contactar servicios de tu red. Las respuestas y registros pueden contener secretos. El límite combinado de los cuerpos devueltos a MCP es de 131 072 caracteres por ejecución.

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

### Solicitudes asíncronas

En **Pruebas HTTP → Peticiones asíncronas** pulsa **Enviar**. Si ya tienes colecciones guardadas, importa [el ejemplo actualizado](ejemplos/Pruebas.postman_collection.json). El script previo obtiene un UUID, el servicio de eco recibe el identificador y una prueba posterior consulta otra ruta.

![Pruebas asíncronas en CuyMan](docs/async.png)

```js
const respuesta = await pm.sendRequest("{{baseUrl}}/uuid")
pm.request.headers.upsert({ key: "X-Id", value: respuesta.json().uuid })

pm.test("Consulta secundaria", function (done) {
  pm.sendRequest("{{baseUrl}}/usuarios/1", (error, res) => {
    if (error) return done(error)
    pm.expect(res.code).to.equal(200)
    done()
  })
})
```

Se admite [pm.sendRequest](https://learning.postman.com/docs/tests-and-scripts/write-scripts/postman-sandbox-reference/pm-send-request/) con URL o configuración, callbacks, `await`, `Promise.all`, pruebas asíncronas, `done` y `setTimeout` con `clearTimeout`. Las solicitudes secundarias aceptan cabeceras explícitas, texto, raw y urlencoded. Para autenticar una llamada secundaria agrega `Authorization` en `header`. Los estados 4xx y 5xx llegan como respuestas. Los errores de transporte rechazan la promesa o pasan al primer argumento del callback.

El intérprete QuickJS usa 48 MiB, con 1,2 segundos de ejecución activa y el tiempo de espera configurado por fase. Cada fase permite 16 solicitudes secundarias, 64 temporizadores y respuestas de hasta 2 MiB cada una, con 8 MiB en total. La compatibilidad con Postman es parcial. No se admiten paquetes externos, `setInterval` ni adjuntos en `pm.sendRequest`. Los formularios con archivos se envían desde la petición principal.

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
| `server.js`, `http.js`, `demo.js` | Cliente HTTP y API de prueba |
| `cli.js`, `mcp.js`, `client.js` | Terminal, servidor MCP y ejecución compartida |
| `workflows.js`, `public/flows.js` | Programador, historial, avisos y canvas |
| `public/model.js`, `public/transport.js` | Solicitudes, archivos, cURL y formatos de Postman |
| `public/app.js` | Editor, datos locales y ejecución por fases |
| `scripts.js`, `script-worker.js` | Intérprete aislado y funciones de compatibilidad |
| `vscode/`, `vscode.js` | Extensión y su instalador |

Cuyturo es la mascota de CuyMan. La licencia MIT cubre el código. Las dependencias mantienen sus respectivas licencias.
