# Registro de cambios

Cambios de cada versión de CuyMan, de la más reciente a la más antigua. Las versiones anteriores a la 0.27.0 se describen en [GitHub Releases](https://github.com/0sw2ld0/CuyMan/releases).

## 0.42.0 · 2026-12-31

### Cambios

- **Duplicar**, en la barra de un flujo, crea una copia para partir de él. La copia se abre como borrador y con el horario desactivado.

## 0.41.0 · 2026-12-31

### Cambios

- En el canvas, el paso que se está ejecutando se ilumina en azul, emite ondas y cuenta los segundos. Al terminar, su borde y su marca quedan en verde, dorado o rojo. También al usar **Probar servicio**.
- El estado de los pasos se actualiza varias veces por segundo durante la ejecución, no cada dos segundos.
- El punto de interrupción es ahora un círculo hueco en el borde izquierdo, que aparece al seleccionar la tarjeta o pasar el ratón, para no confundirlo con el estado.

## 0.40.0 · 2026-12-31

### Cambios

- Exporta a Markdown una respuesta, la ejecución de un flujo, un paso o una colección ejecutada, para que lo revise un agente. Incluye lo enviado, la respuesta, las pruebas, la consola y los problemas que detecta el Doctor, con los tokens y contraseñas reconocidos ocultos.
- Los pasos del canvas avisan si su solicitud cambió en la colección o tiene cambios sin guardar. **Traer cambios** actualiza el flujo sin ejecutarlo.

### Correcciones

- El historial de los flujos ya no guarda en la consola los tokens que escribe un script.

### Al actualizar

- Si usas flujos en segundo plano, ejecuta `cuyman background install` para que su consola también oculte los tokens.

## 0.39.0 · 2026-12-29

### Cambios

- Comparte todo el espacio de trabajo en un archivo: colecciones, entornos, globales y flujos. Las credenciales no viajan salvo que lo elijas, y los scripts llegan desactivados.
- Crea mocks de los servicios que ya ejecutaste: desde una respuesta, desde una llamada del historial o de una ejecución completa del canvas.
- **Usar en un entorno** prepara un entorno **Mock** que apunta al servidor simulado, para que tus solicitudes y flujos funcionen sin el servicio real.

## 0.38.0 · 2026-12-29

### Cambios

- En el canvas de flujos, **Suprimir** o **Retroceso** quita el paso seleccionado. Con una salida elegida, quita su conexión. Los dos cambios se pueden deshacer.
- **Doctor** revisa el flujo antes de ejecutarlo. Avisa de las variables que faltan o están vacías en el entorno y de qué solicitud las guarda con sus scripts.
- Cada llamada del historial se ve como una solicitud normal, con su respuesta, sus pruebas y la consola, y con un diagnóstico de lo que falló. La fila del flujo reúne las respuestas de todos sus pasos.
- En la pestaña **Scripts** de una colección importada, **Activar en toda la colección** evita revisar el permiso solicitud por solicitud. Vale también para la ejecución de la colección y los flujos nuevos.
- En un flujo, **Activar en todos los pasos** activa los scripts de las demás solicitudes.

### Correcciones

- Los scripts ya no fallan con «Se agotó el tiempo del script» cuando el equipo está ocupado o hay muchos pasos en paralelo. El límite cuenta solo su uso de CPU.

### Al actualizar

- Si usas flujos en segundo plano, ejecuta `cuyman background install` para que sus llamadas tengan el diagnóstico completo.

## 0.37.0 · 2026-12-29

### Cambios

- Los flujos usan solicitudes completas de tus colecciones, con su autorización, sus formularios y sus scripts. Añádelas con **Solicitudes** en el canvas o crea un flujo entero desde las opciones de una colección o carpeta.
- Los pasos comparten variables y cookies durante la ejecución. Un script puede guardar un token y los pasos siguientes lo usan.
- Las pruebas fallidas de una solicitud siguen la ruta de **Error**, y el historial muestra las pruebas y la consola.
- **Borrar** elimina el historial de un flujo o de todos. También puedes borrar una sola ejecución.
- Al elegir una solicitud en un paso, si no se puede usar, el motivo queda escrito en el panel.
- En la terminal, `cuyman flow run` pide `--scripts` o `--skip-scripts` si las solicitudes del flujo tienen scripts. En MCP se usa `scripts`.

### Al actualizar

- Si usas flujos en segundo plano, ejecuta `cuyman background install`.
- Un flujo compartido con solicitudes de colección necesita esta versión o una posterior para abrirse.

## 0.36.0 · 2026-12-29

### Cambios

- Al pasar el ratón por una variable, como `{{baseUrl}}`, se ve su valor actual y de dónde sale. Funciona en la URL, los parámetros, las cabeceras, el cuerpo, la autorización y los scripts. Las secretas quedan ocultas hasta pulsar **Mostrar**.
- Las variables se resaltan también en los parámetros, las cabeceras, los formularios y la autorización, y en rojo si no existen.

## 0.35.0 · 2026-12-29

### Cambios

- Los scripts incluyen las librerías habituales de Postman. `_` (lodash), `cheerio`, `tv4`, `xml2Json`, `Buffer`, `atob` y `btoa` están disponibles sin importarlas, y `require` da acceso a `ajv`, `moment`, `uuid`, `xml2js`, `csv-parse/lib/sync` y otras.
- `pm.response.to.have.jsonSchema` valida la respuesta con un esquema JSON.

## 0.34.1 · 2026-12-29

### Cambios

- Los scripts admiten `CryptoJS`, como en Postman.
- **Corrección.** Los scripts con variables sin declarar, como `utils = {…}`, ya no fallan con «is not defined». Lo que asigna el script de la colección se puede usar en los de carpeta y solicitud, antes de enviar y después de responder.

## 0.34.0 · 2026-12-28

### Cambios

- **Autorización** añade OAuth 1.0, NTLM, Hawk, ASAP y Akamai EdgeGrid. Se heredan de la carpeta o colección, y ya no se pierden al importar o exportar en formato Postman.
- **NTLM** usa la versión 2, también a través de un proxy. cURL lo importa y exporta con `--ntlm`.
- Socket.IO y gRPC avisan si la autorización firma la URL, como AWS Signature, porque el protocolo la cambia y el servidor la rechazaría.

### Al actualizar

- Si usas flujos en segundo plano, ejecuta `cuyman background install`.

## 0.33.0 · 2026-12-26

### Cambios

- **Socket.IO:** se conecta a un espacio de nombres con datos de autenticación, muestra todos los eventos y envía los tuyos con varios argumentos, archivos binarios o confirmación del servidor.
- **MQTT** 3.1.1 y 5, por TCP, TLS o WebSocket: suscripciones que puedes cambiar sin desconectar, calidad de servicio 0, 1 y 2 y mensajes retenidos.
- **gRPC:** lee los servicios del servidor por reflexión o de tus archivos `.proto`, escribe un mensaje de ejemplo y hace llamadas simples o con flujos en uno o ambos sentidos.
- Los tres usan las variables, el proxy y los certificados de **Red**, y se guardan en las colecciones.

## 0.32.0 · 2026-12-26

### Cambios

- Las respuestas `text/event-stream` (SSE) muestran cada evento según llega, con su hora, nombre y datos. Se pueden filtrar y detener, y el tiempo de espera solo cuenta hasta que el servidor empieza a responder.
- **WebSocket:** el método **WS**, o una dirección `ws://` o `wss://`, abre una conexión para enviar y recibir texto, JSON y archivos binarios. Usa las cabeceras, la autorización y las cookies de la solicitud, y el proxy y los certificados de **Red**.
- La API de prueba añade `GET /api/eventos` y un WebSocket en `/api/eco`. La colección **Pruebas HTTP** trae un ejemplo de cada uno en las instalaciones nuevas.

## 0.31.0 · 2026-12-26

### Cambios

- **Código**, en la barra de la solicitud, la escribe en cURL, JavaScript (fetch), Python (requests) o Java (HttpClient). Sustituye al botón **cURL**.
- La respuesta se puede ver como página HTML, imagen o PDF. La vista de HTML no ejecuta scripts ni carga nada de internet hasta que lo pidas.
- **Buscar en la respuesta**, también con ⌘ + F, resalta las coincidencias y salta entre ellas.
- Al escribir `{{` en una solicitud o en la autorización de una carpeta o colección se sugieren las variables, con su valor y su origen.
- Más de 80 variables dinámicas con los nombres de Postman, como `{{$randomEmail}}`, `{{$randomFullName}}` o `{{$randomPrice}}`. Valen también en los scripts y en los pasos HTTP de los flujos.
- **Cuerpo → Archivo binario** envía un archivo sin cambios. Se importa y exporta en formato Postman y como `--data-binary` de cURL. La CLI añade `--body-file` y MCP acepta `file`.
- **Explorar esquema**, en un cuerpo GraphQL, muestra las operaciones del servidor y arma la consulta con los campos que marques.
- **Descargar respuesta** usa la extensión del tipo recibido.

### Correcciones

- El cURL generado funciona con corchetes o llaves en la URL, conserva el tipo de cada archivo e incluye el token cuando va en la URL.

### Al actualizar

- Para usar las variables dinámicas en flujos en segundo plano, ejecuta `cuyman background install`.

## 0.30.0 · 2026-12-26

### Cambios

- **Autorización** añade API Key, OAuth 2.0, JWT, AWS Signature v4 y Digest. OAuth 2.0 admite credenciales de cliente, usuario y contraseña, e inicio de sesión en el navegador con PKCE, y renueva los tokens.
- Una carpeta o colección puede tener autorización, y sus solicitudes la usan con **Heredar**. Al importar de Postman se conserva en su nivel en lugar de copiarse a cada solicitud.
- **Ejecutar**, en las opciones de una colección o carpeta, envía sus solicitudes en orden desde la app, con iteraciones, pausa y datos de un CSV o JSON. El resultado se descarga como JUnit o JSON.
- Se pueden crear, renombrar, mover y eliminar carpetas, y ordenar solicitudes arrastrando o desde su menú. El panel lateral muestra las carpetas como árbol.
- **Guardar como ejemplo** conserva una respuesta con su solicitud. Los ejemplos y las carpetas vacías ya no se pierden al importar o exportar en formato Postman.
- `cuyman run` añade `--folder`, `--iterations`, `--iteration-data`, `--delay-ms` y `--junit`. `cuyman_run` de MCP acepta `folder`, `iterations` y `data`.
- Los scripts pueden usar `pm.iterationData`, `pm.info.iteration` y `pm.info.iterationCount`.
- El Llavero de macOS funciona también con API Key en la cabecera, Digest, JWT y AWS Signature.
- cURL importa y exporta `--digest` y `--aws-sigv4`, e importa `--oauth2-bearer`. OpenAPI importa API key, Digest y OAuth 2.0 como autorización.
- La app sigue las redirecciones, hasta 10, y muestra cada salto en **Respuesta → Cabeceras**. Al pasar a otro origen no reenvía `Authorization`, `Cookie` ni otras credenciales. Antes mostraba siempre la respuesta 3xx. Para volver a ese comportamiento desactiva **Preferencias → Seguir redirecciones**.
- Las cookies que envía un servidor se conservan durante la sesión y vuelven solo a ese servidor. **Cookies**, en la barra inferior, las muestra y permite eliminarlas. Viven en memoria y no se guardan en disco.
- Cada solicitud tiene una pestaña **Ajustes** para cambiar las redirecciones y las cookies. Se importan y exportan como `followRedirects` y `disableCookies` de Postman, y `-L` de cURL las activa.
- **Red**, en la barra inferior, configura el proxy (del sistema o manual, con usuario, contraseña y excepciones), una autoridad de certificación propia y los certificados de cliente en PEM, `.p12` o `.pfx`. Vale para las solicitudes, los scripts, los flujos y las pruebas de carga.
- Si un certificado HTTPS falla, la respuesta explica el motivo y permite aceptar solo ese servidor.
- La CLI añade `-L`, `--no-cookies`, `-k`, `--cacert`, `--cert`, `--key` y `--proxy`. Las opciones de red también valen para `flow`, `load` y `mcp`. Las solicitudes de un mismo `run` comparten cookies.
- `cuyman_request` y `cuyman_run` de MCP aceptan `redirects: true`. Con permisos activos, cada salto necesita el suyo y no se envían cookies guardadas.
- Los scripts pueden leer las cookies de la solicitud con `pm.cookies`.

### Correcciones

- Las respuestas comprimidas con gzip, deflate, Brotli o Zstandard se muestran descomprimidas en la app, los flujos, los scripts, la CLI y MCP. Antes se veían como bytes ilegibles.

### Al actualizar

- Si usas flujos en segundo plano, ejecuta `cuyman background install` para que el agente use la configuración de **Red** y abra las respuestas comprimidas.

## 0.29.0 · 2026-12-19

### Cambios

- CuyMan está disponible en inglés. El idioma sigue al del sistema y se puede elegir en **Preferencias → Idioma** (Automático, Español o English). Se traducen la interfaz, los mensajes del servidor, los avisos de los flujos programados, los menús de la app de Mac y los comandos de la extensión de VS Code. Las colecciones y flujos de ejemplo se crean en el idioma elegido.
- Nueva paleta de colores tomada de Cuyturo, la mascota de CuyMan: el negro de su polo para los botones principales y el texto, el crema de su hocico para los fondos y el tostado de su pelaje para los detalles, en lugar del índigo y los lavandas. En el tema oscuro los botones principales son crema con texto negro. Todos los textos, incluidos los marcadores de posición, cumplen un contraste de al menos 4.5:1, y la selección de texto y las casillas usan los mismos colores.
- Nuevo icono de Cuyturo para la app de Mac, la extensión de VS Code y la web: fondo crema y una tecla negra con llaves `{ }` en lugar del fondo índigo y el avión de papel. La web usa la misma paleta que la app.
- El diálogo **Importar** muestra cada origen (Postman, OpenAPI / Swagger, cURL y flujo de CuyMan) como una tarjeta con icono y una línea que explica qué importa.
- Los flujos compartidos guardan las cabeceras y los cuerpos JSON como objetos. La vista previa, Git y los diffs muestran claves y valores en lugar de comillas y saltos de línea escapados. Los cuerpos que `JSON.parse` alteraría, como números enormes o claves repetidas, siguen como texto. CuyMan importa los dos formatos.

### Correcciones

- En **Programar**, las casillas «Activar horario» y «Notificaciones de macOS» vuelven a quedar junto a su texto.

### Documentación

- La web explica todas las funciones agrupadas en Probar, Automatizar y Compartir y conectar, y tiene versión en inglés en `cuyman.cuycoders.dev/en/`.
- El README se amplía con las funciones que faltaban y tiene versión en inglés, `README.en.md`.

## 0.28.0 · 2026-12-19

### Seguridad

- La interfaz escapa siempre los datos que muestra. Los nombres de solicitudes, colecciones, flujos y pasos, las URL, los comandos Bash y las respuestas con HTML se ven como texto y no pueden inyectar marcado ni código en CuyMan. Antes algunos valores, como el método HTTP, se insertaban sin escapar.
- Las comillas simples también se escapan en los atributos.

### Cambios

- Cuando un script agota su tiempo de CPU, el mensaje dice «Se agotó el tiempo del script.» en lugar de «InternalError: interrupted».

### Desarrollo

- `flows.js` y `app.js` se separan en módulos por responsabilidad: panel del paso, historial, edición de pasos, canvas y compartir flujos, y editor, respuesta, acciones, biblioteca y actualizaciones.
- El HTML de la interfaz se escribe con la plantilla `` html`…` `` de `public/html.js`. La regla `cuyman/html-template` de ESLint impide volver a armarlo con texto.
- Nuevas pruebas del entorno aislado de scripts, del agente de segundo plano con un launchd simulado y de la CLI, y una prueba de interfaz con datos maliciosos.

## 0.27.0 · 2026-12-19

### Novedades

- Durante una prueba de **Flujos → Carga**, **Ver en el canvas** muestra encima de cada servicio su p95, sus errores y sus intentos en directo. Cada servicio cambia a verde, ámbar o rojo según su rendimiento, con un símbolo por estado. Los errores que el flujo recupera, como un 401 seguido de **Renovar sesión**, se muestran en ámbar.

### Desarrollo

- ESLint, formato con Prettier y pruebas de interfaz con Playwright, comprobados en el CI.
- Guía de despliegue en `DESPLIEGUE.md`.
