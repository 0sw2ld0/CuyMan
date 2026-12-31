# CuyMan

[English](README.en.md) · Español

Cliente HTTP local de código abierto para probar APIs, encadenar servicios en flujos e intercambiar colecciones JSON con Postman. Funciona como app de Mac, en el navegador y como extensión de Visual Studio Code, en español o en inglés. El código tiene [licencia MIT](LICENSE). La aplicación y la extensión de Visual Studio Code funcionan sin cuenta.

![CuyMan con una respuesta de la API de ejemplo](docs/cuyman.png)

[![Seguridad de CuyMan](https://github.com/0sw2ld0/CuyMan/actions/workflows/security.yml/badge.svg)](https://github.com/0sw2ld0/CuyMan/actions/workflows/security.yml)

## Qué puedes hacer con CuyMan

- Enviar solicitudes HTTP con parámetros, cabeceras, JSON, formularios, GraphQL y archivos, y organizarlas en [colecciones y entornos](#solicitudes-y-colecciones).
- [Autorizar](#autorización) con API key, OAuth 2.0 y 1.0, JWT, AWS Signature, Digest, NTLM, Hawk, ASAP, Akamai EdgeGrid, Bearer o Basic, y heredar la autorización de la carpeta o la colección.
- [Ejecutar una colección](#ejecutar-una-colección) entera desde la app, con datos de un CSV o JSON e informe JUnit.
- Seguir [redirecciones y conservar cookies](#redirecciones-y-cookies) entre solicitudes, abrir respuestas comprimidas y trabajar con el [proxy y los certificados](#proxy-y-certificados) de tu empresa.
- Importar [colecciones de Postman](#importar-y-exportar-en-formato-postman), [contratos OpenAPI o Swagger](#openapi-y-swagger) y [comandos cURL](#importar-curl), y exportar en formato Postman v2.1.
- [Ver la respuesta](#ver-la-respuesta) como JSON, HTML, imagen o PDF, y buscar dentro de ella.
- [Exportar los resultados](#exportar-resultados-para-un-agente) en Markdown para que los revise un agente.
- [Generar el código](#generar-código) de una solicitud en cURL, JavaScript, Python o Java, y [explorar el esquema](#explorar-un-esquema-de-graphql) de una API GraphQL.
- Recibir [eventos SSE](#eventos-sse) según llegan y conversar por [WebSocket](#websocket), [Socket.IO](#socketio), [MQTT](#mqtt) y [gRPC](#grpc).
- Escribir [scripts compatibles con Postman](#scripts) con `pm.test`, `pm.expect` y `pm.sendRequest`.
- [Generar pruebas](#generar-pruebas) a partir de una respuesta o de un contrato.
- Medir la carga de [una solicitud](#pruebas-de-carga) o de [un flujo completo](#pruebas-de-carga-de-flujos), con el p95 y los errores de cada servicio en directo sobre el canvas.
- [Comparar una solicitud](#comparar-entornos) en varios entornos y simular una API local con el [servidor simulado](#servidor-simulado).
- Encadenar servicios HTTP y tareas Bash en [flujos visuales](#flujos-cron-y-alertas-de-lentitud) con [condiciones y ramas paralelas](#condiciones-recuperación-y-ramas-paralelas), [listas](#ejecutar-un-servicio-por-cada-elemento-de-una-lista) y [reintentos](#reintentos-y-recuperación-de-fallidos).
- [Programar flujos con cron](#crear-y-programar-un-flujo) y recibir avisos de lentitud, también [con la app cerrada](#segundo-plano-en-macos).
- [Compartir flujos](#ejecución-manual-y-flujos-compartidos) como archivos JSON legibles y [depurarlos](#depurar-un-flujo) paso a paso.
- Ver el [mapa de dependencias y el impacto](#mapa-e-impacto) de un cambio de respuesta, y [crear colecciones desde el código](#crear-una-colección-desde-código).
- Automatizar desde la [terminal](#terminal) o con agentes de IA por [MCP](#mcp-para-codex-y-otros-clientes), con [permisos por agente](#permisos-mcp).
- Guardar credenciales en el [Llavero de macOS](#llavero-de-macos) y trabajar desde [Visual Studio Code](#visual-studio-code-para-mac).

## Índice

- [Descargar para Mac](#descargar-para-mac) · [Actualizaciones desde la app](#actualizaciones-desde-la-app)
- [Ejecutar desde el código fuente](#ejecutar-desde-el-código-fuente)
- [Primeros pasos](#primeros-pasos) · [Primera solicitud](#primera-solicitud) · [Primer flujo](#primer-flujo)
- [Idioma](#idioma)
- [Solicitudes y colecciones](#solicitudes-y-colecciones) · [Atajos de teclado](#atajos-de-teclado) · [Preferencias](#preferencias) · [Variables](#variables-y-datos-de-prueba) · [Autorización](#autorización) · [Carpetas y ejemplos](#carpetas-y-ejemplos-de-respuesta) · [Ejecutar una colección](#ejecutar-una-colección) · [Redirecciones y cookies](#redirecciones-y-cookies) · [Proxy y certificados](#proxy-y-certificados)
- [Ver la respuesta](#ver-la-respuesta) · [Exportar para un agente](#exportar-resultados-para-un-agente) · [Generar código](#generar-código) · [Explorar un esquema de GraphQL](#explorar-un-esquema-de-graphql) · [Eventos SSE](#eventos-sse) · [WebSocket](#websocket) · [Socket.IO](#socketio) · [MQTT](#mqtt) · [gRPC](#grpc)
- [Importar y exportar en formato Postman](#importar-y-exportar-en-formato-postman)
- [Importar cURL](#importar-curl)
- [Subir archivos](#subir-archivos)
- [Scripts](#scripts) · [Librerías disponibles](#librerías-disponibles) · [Control de la colección](#control-de-la-colección) · [Solicitudes asíncronas](#solicitudes-asíncronas)
- [Borradores locales](#borradores-locales)
- [Herramientas de prueba](#herramientas-de-prueba)
  - [Generar pruebas](#generar-pruebas) · [Pruebas de carga](#pruebas-de-carga) · [Pruebas de carga de flujos](#pruebas-de-carga-de-flujos)
  - [Llavero de macOS](#llavero-de-macos) · [Comparar entornos](#comparar-entornos) · [OpenAPI y Swagger](#openapi-y-swagger) · [Servidor simulado](#servidor-simulado)
- [Flujos, cron y alertas de lentitud](#flujos-cron-y-alertas-de-lentitud)
  - [Crear y programar un flujo](#crear-y-programar-un-flujo) · [Ejecución manual y flujos compartidos](#ejecución-manual-y-flujos-compartidos) · [Canvas](#ampliar-y-navegar-por-el-canvas)
  - [Conectar servicios](#conectar-servicios) · [Elegir campos de una respuesta](#elegir-campos-de-una-respuesta)
  - [Condiciones](#condiciones-recuperación-y-ramas-paralelas) · [Ramas paralelas](#ramas-paralelas-y-uniones-anidadas) · [Reintentos por rama](#reintentos-automáticos-por-rama) · [Reejecutar ramas](#limitar-y-reejecutar-ramas-fallidas)
  - [Por cada elemento](#ejecutar-un-servicio-por-cada-elemento-de-una-lista) · [Reintentos y fallidos](#reintentos-y-recuperación-de-fallidos)
  - [Depurar un flujo](#depurar-un-flujo) · [Ejecutar desde un paso](#ejecutar-desde-un-paso) · [Segundo plano en macOS](#segundo-plano-en-macos) · [Ver un flujo en marcha](#ver-un-flujo-en-marcha) · [Historial](#historial-y-datos-de-cada-paso) · [Usar solicitudes de tus colecciones](#usar-solicitudes-de-tus-colecciones)
- [Agentes y servicios](#agentes-y-servicios) · [Mapa e impacto](#mapa-e-impacto) · [Desde código](#crear-una-colección-desde-código) · [Skills](#instalar-habilidades) · [Permisos MCP](#permisos-mcp)
- [Terminal](#terminal) · [Repetir una colección](#repetir-una-colección-en-la-terminal) · [Redirecciones y red](#redirecciones-y-red-en-la-terminal) · [Ejecutar flujos desde la terminal](#ejecutar-flujos-desde-la-terminal)
- [MCP para Codex y otros clientes](#mcp-para-codex-y-otros-clientes)
- [Visual Studio Code para Mac](#visual-studio-code-para-mac)
- [Datos y límites](#datos-y-límites)
- [Auditorías de seguridad](#auditorías-de-seguridad)
- [Desarrollo](#desarrollo)
- [Licencia](#licencia)

## Descargar para Mac

[**Descargar CuyMan.dmg**](https://github.com/0sw2ld0/CuyMan/releases/latest/download/CuyMan.dmg) · [SHA-256](https://github.com/0sw2ld0/CuyMan/releases/latest/download/CuyMan.dmg.sha256) · [Versiones](https://github.com/0sw2ld0/CuyMan/releases) · [Cambios](CHANGELOG.md)

La app universal para macOS 13 o posterior incluye Node.js y la extensión de VS Code. Está firmada con Developer ID y notarizada por Apple. Abre el DMG, arrastra **CuyMan** a **Aplicaciones** y abre la copia instalada. Si vienes de la versión 0.13.0 o anterior, guarda tu trabajo y sal de CuyMan antes de copiar esta versión por primera vez.

### Actualizaciones desde la app

A partir de la versión 0.14.0, la app de Mac busca actualizaciones al abrirse y periódicamente mientras esté en uso. Si hay una versión nueva, puedes instalarla o posponerla. CuyMan descarga la actualización, comprueba la firma, instala y vuelve a abrir la aplicación. Antes de reiniciar, termina las tareas locales y guarda tu trabajo. Las colecciones se conservan, pero los archivos adjuntos se tienen que volver a seleccionar.

Para cambiar la búsqueda automática, abre **Preferencias**, ajusta **Buscar actualizaciones al abrir CuyMan** y pulsa **Guardar**. Puedes consultar manualmente desde **CuyMan → Buscar actualizaciones…** o **Preferencias → Buscar actualizaciones**. Ejecuta la copia instalada en Aplicaciones, fuera del DMG.

Las comprobaciones usan el catálogo firmado de GitHub y se realizan sin enviar colecciones ni solicitudes. En el navegador y en VS Code se mantiene la consulta manual con enlace al DMG. A partir de CuyMan 0.17.0, al abrir una versión nueva en Mac también se actualiza la extensión de VS Code si ya está instalada en el perfil predeterminado. El agente de cron se sigue actualizando por separado con `cuyman background install`.

La ventana de la app usa el puerto local 4177. Cierra cualquier servidor que esté usando ese puerto antes de abrirla. Las colecciones y los entornos se guardan en el almacenamiento de la app, separado del navegador. Usa **Exportar** e **Importar** para trasladarlos. Los flujos del puerto 4177 se comparten con la versión web local.

La app incluye la CLI. Para usarla en una sesión de Terminal puedes definir esta función.

```sh
cuyman() {
  local contents="/Applications/CuyMan.app/Contents"
  "$contents/MacOS/node" "$contents/Resources/app/cli.js" "$@"
}
cuyman --help
```

Para activar cron en segundo plano desde la copia instalada, sal de la app y cierra el cliente de VS Code antes de ejecutar `cuyman background install`. La instalación del DMG por sí sola no activa el agente. Consulta también la [guía de compilación, firma y notarización](macos/README.md).

## Ejecutar desde el código fuente

Necesitas Node.js 22 o posterior y un navegador moderno. En macOS abre [Abrir CuyMan.command](Abrir%20CuyMan.command) con doble clic. La primera ejecución instala las dependencias de npm si faltan. Mantén abierta la terminal mientras usas la aplicación.

También puedes iniciar CuyMan desde una terminal.

```sh
git clone https://github.com/0sw2ld0/CuyMan.git
cd CuyMan
npm ci --ignore-scripts
npm start
```

Abre [CuyMan en tu navegador](http://127.0.0.1:4177). Detén el servidor con Ctrl+C. Si el puerto está ocupado, puedes elegir otro con `CUYMAN_PORT=4180 node server.js` en macOS o Linux. Cada origen tiene su propio almacenamiento.

También puedes usar `node cli.js serve --open`, que abre el navegador en macOS. Sigue con la [primera solicitud](#primera-solicitud).

## Primeros pasos

Elige dónde usar CuyMan. Las colecciones y los entornos de cada opción se guardan por separado.

| Opción | Cómo empezar | Puerto local |
| --- | --- | --- |
| App de Mac | [Descarga el DMG](#descargar-para-mac) y abre CuyMan desde Aplicaciones | 4177 |
| Navegador | [Inicia el código fuente](#ejecutar-desde-el-código-fuente) y abre `http://127.0.0.1:4177` | 4177 |
| Visual Studio Code | [Instala la extensión](#visual-studio-code-para-mac) y ejecuta **CuyMan: Abrir cliente HTTP** | 4178 |

### Primera solicitud

La primera vez se crean las colecciones de ejemplo **API de usuarios** y **Pruebas HTTP** y el entorno **Local**, cuya variable `baseUrl` apunta a la API de prueba integrada.

1. Selecciona **API de usuarios → Listar usuarios**.
2. En **Parámetros**, cambia `limite` a `2` y pulsa **Enviar** o ⌘ + Enter.
3. En **Respuesta** revisa el estado, el tiempo, el tamaño, el cuerpo y las cabeceras.
4. Para probar tu API, pulsa **+**, introduce la URL, configura la solicitud y pulsa **Guardar**.

La primera vista sin datos guardados envía únicamente el GET de demostración local. La API de prueba responde en `/api` del mismo puerto. Sus datos son ficticios y se reinician al cerrar el servidor.

| Ruta | Qué hace |
| --- | --- |
| `GET /api/usuarios?pagina=1&limite=3` | Lista usuarios por páginas |
| `POST /api/usuarios` | Crea un usuario a partir de un objeto JSON y responde 201 |
| `GET`, `PUT`, `PATCH` o `DELETE` en `/api/usuarios/:id` | Consulta, reemplaza, actualiza o elimina un usuario |
| `GET /api/uuid` | Devuelve un UUID nuevo |
| `GET /api/eventos?cantidad=5&cada=600` | Envía eventos SSE, con los milisegundos entre uno y otro |
| `ws://127.0.0.1:4177/api/eco` | WebSocket que devuelve cada mensaje. Rechaza las conexiones de otras páginas web |
| Cualquier método en `/api/eco` | Devuelve el método, los parámetros, las cabeceras y el cuerpo recibidos. En multipart, los campos y los archivos |

### Primer flujo

1. Guarda el [flujo de ejemplo UUID y eco local](docs/UUID.cuyman.flow.json) en tu equipo.
2. Abre **Importar → Flujo de CuyMan**. Elige el archivo o pega el JSON y pulsa **Revisar flujo**.
3. Comprueba las URL y pulsa **Abrir como borrador**.
4. Pulsa **Ejecutar**. El primer paso obtiene un UUID y el segundo lo envía como parámetro `referencia` al servicio de eco. Selecciona una fila del **Historial de ejecución** para ver el detalle.

Los dos pasos llaman al puerto 4177, así que usa la app de Mac o el navegador. También puedes abrir **Flujos → Ejemplos**: cada guía crea una copia editable que usa la API local. Para empezar de cero pulsa **Nuevo** y sigue con [Crear y programar un flujo](#crear-y-programar-un-flujo).

## Idioma

La interfaz está en español y en inglés. Abre **Preferencias** en la barra inferior, elige **Idioma** y pulsa **Guardar**. La ventana se recarga con el idioma nuevo.

- **Automático (idioma del sistema)** es la opción inicial. Usa español si el primer idioma preferido es una variante de español y, en otro caso, inglés. En la app de Mac sigue el idioma del sistema.
- **Español** y **English** fijan el idioma. La preferencia se guarda en cada cliente, así que la app de Mac, el navegador y VS Code se configuran por separado.
- También se traducen los mensajes del servidor local, como los errores, la importación, el servidor simulado, el depurador y los agentes, y los avisos de los flujos programados, incluidas las notificaciones de macOS.
- Los menús de la app de Mac siguen el idioma del sistema. Los comandos y mensajes de la extensión de VS Code siguen el idioma del editor: en inglés verás **CuyMan: Open HTTP client**.
- Las colecciones de ejemplo y los ejemplos de **Flujos** se crean en el idioma activo. Los datos que ya guardaste no cambian.
- Siguen en español los datos de la API de prueba, como `/api/usuarios` o los campos `nombre` y `ciudad`, la CLI y el servidor MCP.

## Solicitudes y colecciones

La barra superior cambia entre **Solicitudes** y **Flujos** y da acceso a **Agentes**, **Mock**, **VS Code**, **Importar** y **Exportar**. A la derecha eliges el entorno activo, abres **Gestionar entornos** y cambias entre el tema claro y el oscuro con el icono de luna o sol.

- **Panel lateral.** **Colecciones** muestra las solicitudes guardadas por colección y carpeta. **Historial** reúne las solicitudes enviadas en la sesión y **Limpiar historial** lo vacía. Usa el buscador para filtrar, **+** para abrir una solicitud nueva y **Nueva colección** para crear otra. El icono de panel oculta o muestra esta columna.
- **Opciones de colección.** Cambia el nombre, elige su [autorización](#autorización), edita las **Variables de colección**, añade una **Nueva solicitud** o **Nueva carpeta**, pulsa **Ejecutar**, **Exportar a Postman** o **Eliminar**. Las opciones de una solicitud permiten **Duplicar**, **Subir**, **Bajar**, **Mover a** otra carpeta o **Eliminar solicitud**.
- **Pestañas.** Cada solicitud abierta tiene su pestaña. Un punto indica cambios sin guardar.
- **Editor.** Elige el método, escribe la URL y completa **Parámetros**, **Cabeceras**, **Cuerpo**, **Autorización**, **Scripts** y **Ajustes**. Las variables `{{nombre}}` se resaltan y se marcan aparte si no existen en el entorno, la colección ni las globales. Pasa el ratón por encima para [ver su valor](#variables-y-datos-de-prueba). Al escribir `{{` se [sugieren las variables](#variables-y-datos-de-prueba). El cuerpo admite **Ninguno**, JSON, **Texto**, form-data, x-www-form-urlencoded, **Archivo binario** y GraphQL. **Formatear JSON** ordena el cuerpo. **Autorización** reúne los [tipos admitidos](#autorización).
- **Barra de la solicitud.** **Pruebas** abre [Generar pruebas](#generar-pruebas) y la [prueba de carga](#pruebas-de-carga). **Comparar** abre el [comparador de entornos](#comparar-entornos). **Importar cURL** convierte un comando y **Código** muestra la solicitud en [varios lenguajes](#generar-código). **Guardar** pide el nombre y la colección, o crea una con **+ Nueva colección**.
- **Respuesta.** Muestra el estado, el tiempo y el tamaño, con las pestañas **Cuerpo**, **Cabeceras** y, si se ejecutaron scripts, **Pruebas**. Puedes elegir [cómo verla](#ver-la-respuesta), **Buscar en la respuesta** y **Ajustar líneas**. Los botones permiten **Guardar como ejemplo**, **Copiar respuesta**, **Descargar respuesta** y **Ampliar respuesta**. Arrastra la barra entre el editor y la respuesta para cambiar su tamaño.

Para crear o editar entornos pulsa **Gestionar entornos**. Puedes añadir un **Nuevo entorno**, cambiar sus variables o eliminarlo y pulsar **Guardar y activar**. El entorno activo tiene prioridad sobre las variables de la colección.

### Atajos de teclado

Usa ⌘ en Mac o Ctrl en Windows y Linux. Pulsa **Atajos** en la barra inferior para recordarlos.

| Atajo | Acción |
| --- | --- |
| ⌘ + Enter | Enviar o cancelar |
| ⌘ + S | Guardar solicitud |
| ⌘ + K | Buscar solicitudes |
| ⌘ + F | Buscar en la respuesta |
| ⌘ + O | Nueva solicitud |

Los atajos del canvas de flujos están en [Ampliar y navegar por el canvas](#ampliar-y-navegar-por-el-canvas) y [Deshacer y rehacer](#deshacer-y-rehacer).

### Preferencias

Abre **Preferencias** en la barra inferior. Puedes elegir el [idioma](#idioma) y el **Tiempo de espera en segundos** de cada solicitud, de 1 a 120. El valor inicial es 30. **Seguir redirecciones** y **Guardar y enviar cookies durante la sesión** están activadas y valen para todas las solicitudes, salvo que una indique otra cosa en **Ajustes**. En la app de Mac también puedes activar **Buscar actualizaciones al abrir CuyMan**. **Buscar actualizaciones** consulta la última versión. Pulsa **Guardar** para aplicar los cambios.

### Variables y datos de prueba

Escribe `{{` en la URL, los parámetros, las cabeceras, el cuerpo, la autorización o un script para ver las variables disponibles con su valor y su origen. Elige una con las flechas y **Enter** o **Tab**, o con el ratón. **Esc** cierra la lista. Los valores de las variables secretas no se muestran.

Pasa el ratón por una variable ya escrita para ver el valor que se enviará y si sale del entorno, la colección o las globales. En los campos de una línea también aparece al mover el cursor dentro de ella con las flechas. Las secretas se muestran al pulsar **Mostrar**. Las que no existen salen en rojo, salvo en el cuerpo y los scripts, que no se colorean. Un script previo puede cambiar el valor antes de enviar.

Las variables que empiezan por `$` generan un dato de prueba distinto en cada uso y tienen los mismos nombres que en Postman. Hay más de 80, y la lista muestra un ejemplo de cada una.

| Tipo | Ejemplos |
| --- | --- |
| Identificadores y números | `{{$guid}}`, `{{$timestamp}}`, `{{$isoTimestamp}}`, `{{$randomInt}}`, `{{$randomBoolean}}` |
| Personas y empresas | `{{$randomFullName}}`, `{{$randomEmail}}`, `{{$randomPhoneNumber}}`, `{{$randomCompanyName}}`, `{{$randomJobTitle}}` |
| Lugares y fechas | `{{$randomCity}}`, `{{$randomCountryCode}}`, `{{$randomLatitude}}`, `{{$randomDateFuture}}`, `{{$randomDatePast}}` |
| Compras y pagos | `{{$randomProductName}}`, `{{$randomPrice}}`, `{{$randomCurrencyCode}}`, `{{$randomBankAccountIban}}` |
| Red y archivos | `{{$randomUrl}}`, `{{$randomIP}}`, `{{$randomUserAgent}}`, `{{$randomFileName}}`, `{{$randomImageUrl}}` |
| Texto | `{{$randomWord}}`, `{{$randomPhrase}}`, `{{$randomLoremSentence}}`, `{{$randomLoremParagraph}}` |

Los correos y las URL usan dominios `example`, reservados para pruebas. Las fechas salen en formato ISO 8601. No los uses como contraseñas o claves. También valen en los scripts y en los pasos HTTP de los flujos.

### Autorización

Abre **Autorización** en la solicitud, en las opciones de una carpeta o en las de la colección. **Heredar** usa la de la carpeta más cercana que tenga una y, si no hay ninguna, la de la colección. Es el valor inicial de las solicitudes nuevas. **Sin autorización** no envía nada, aunque la colección tenga credenciales. Al dar autorización a una colección puedes aplicarla también a las solicitudes que no tenían.

| Tipo | Qué hace |
| --- | --- |
| **API Key** | Envía una clave en la cabecera o en el parámetro de la URL que indiques |
| **Bearer Token**, **Basic Auth** | Envía el token, o el usuario y la contraseña |
| **Digest Auth** | Responde al reto del servidor con SHA-512/256, SHA-256 o MD5. Cada envío hace dos peticiones |
| **OAuth 2.0** | Pide el token, lo reutiliza mientras vale y lo renueva |
| **JWT Bearer** | Firma el contenido con un secreto (HS) o una clave privada PEM (RS, PS, ES y EdDSA) |
| **AWS Signature** | Firma la solicitud con Signature v4 para la región y el servicio indicados |
| **OAuth 1.0** | Firma con HMAC, RSA o PLAINTEXT, en la cabecera o en la URL. El token se obtiene fuera de CuyMan |
| **NTLM** | Responde al reto de un servidor Windows con NTLM v2. Cada envío hace tres peticiones |
| **Hawk** | Firma con SHA-256 o SHA-1. **Más opciones** permite firmar también el cuerpo |
| **ASAP** | Crea un JWT de corta duración con tu clave privada para llamadas entre servicios |
| **Akamai EdgeGrid** | Firma con el client token, el access token y el client secret de tu `.edgerc` |

- **OAuth 2.0.** Con **Credenciales de cliente** o **Usuario y contraseña**, el token se pide solo al enviar. Con **Inicio de sesión en el navegador**, pulsa **Obtener token**, entra en la página del proveedor y vuelve a CuyMan. Se usa PKCE. Antes registra en tu proveedor la dirección de retorno que muestra el formulario, como `http://127.0.0.1:4177/oauth/callback`. En VS Code el puerto es 4178. **Más opciones** permite usar `localhost`, indicar una audience o enviar el Client ID en el cuerpo. **Olvidar token** borra el guardado.
- **JWT.** El contenido admite variables, por ejemplo `{"sub": "ana", "iat": {{$timestamp}}}`. Una clave PEM guardada en una variable puede ir en una sola línea.
- **Qué se guarda.** Lo que escribas en un campo secreto dura solo esta sesión. Para conservarlo usa una variable como `{{token}}`. Los tokens de OAuth 2.0 viven en la memoria del servidor local, no llegan a la interfaz y se pierden al cerrar CuyMan.
- **Redirecciones.** Las credenciales se calculan de nuevo en cada salto del mismo servidor y no se envían a otro origen.
- **NTLM.** Escribe el dominio en su campo o como `EMPRESA\usuario`. No funciona con servidores que exigen protección ampliada (EPA) ni con los que solo aceptan Kerberos. Digest y NTLM no valen para las pruebas de carga ni las conexiones en vivo.

### Carpetas y ejemplos de respuesta

Pulsa **Nueva carpeta** en las opciones de una colección o de otra carpeta. Arrastra solicitudes y carpetas para ordenarlas, o usa **Subir**, **Bajar** y **Mover a** en sus opciones. El orden del panel es el de la ejecución. Al pulsar **Guardar** también puedes elegir la carpeta. **Eliminar** borra la carpeta con lo que contiene.

Con una respuesta de texto a la vista, **Guardar como ejemplo** la añade a la solicitud guardada, hasta 200 KB. **Ejemplos** los muestra en el panel de respuesta y permite eliminarlos. Se conservan al importar y exportar en formato Postman. Se guardan en texto plano y sin la cabecera `Set-Cookie`. Revisa que no tengan datos sensibles.

### Ejecutar una colección

Pulsa **Ejecutar** en las opciones de una colección o carpeta y elige las solicitudes, las iteraciones y la pausa entre envíos.

- **Datos.** Con **Datos en CSV o JSON** cada fila es una iteración. Las columnas se usan como `{{variables}}` y tienen prioridad sobre el entorno y la colección. El CSV necesita una cabecera y puede separar con coma, punto y coma o tabulador. El JSON debe ser una lista de objetos. El máximo es de 1000 filas y 5 MiB.
- **Scripts.** En una colección importada están desactivados hasta que los marques. Con **Conservar las variables que cambien**, el entorno y la colección guardan los cambios, como al enviar a mano. `pm.execution.setNextRequest` cambia el orden, y `pm.iterationData` y `pm.info.iteration` dan los datos de la vuelta.
- **Resultado.** Cada fila se abre para ver sus pruebas, la consola y la respuesta. **Solo fallos** filtra la lista. Un estado 400 o superior cuenta como fallo aunque sus pruebas pasen. **Descargar JUnit** genera un XML para tu CI, **Descargar JSON**, el informe completo, que puede tener datos sensibles, y **Descargar Markdown**, un [informe para un agente](#exportar-resultados-para-un-agente).

Se ejecuta la versión guardada de cada solicitud, con el entorno activo y las cookies de la sesión. **Detener** o cerrar la ventana cancela lo pendiente.

### Redirecciones y cookies

CuyMan sigue hasta 10 redirecciones y muestra cuántas hubo junto al tiempo. En **Respuesta → Cabeceras** aparece cada salto con su estado, método y URL. Los estados 301 y 302 convierten un POST en GET, el 303 convierte cualquier método salvo HEAD, y el 307 y el 308 conservan el método y el cuerpo. Si el destino está en otro origen, CuyMan no le reenvía `Authorization`, `Cookie` ni otras cabeceras con credenciales. Un destino que no es web, como `miapp://sesion`, se muestra como respuesta 3xx.

Las cookies que envía un servidor vuelven solo a ese servidor y a las rutas que indique. Viven en memoria y se borran al cerrar CuyMan. **Cookies**, en la barra inferior, las muestra y permite eliminar una o todas. Una cabecera `Cookie` escrita a mano tiene prioridad sobre la guardada con el mismo nombre. **Comparar** envía las cookies de la sesión, pero no las cambia.

Para cambiar el comportamiento de una sola solicitud abre **Ajustes** en su editor. Al importar o exportar en formato Postman se conservan como `followRedirects` y `disableCookies`, también cuando vienen de la carpeta o de la colección. Los pasos de un [flujo](#flujos-cron-y-alertas-de-lentitud) y las pruebas de carga hacen una sola petición, sin seguir redirecciones ni usar cookies.

Las respuestas comprimidas con gzip, deflate, Brotli o Zstandard se abren solas, también en los flujos, los scripts, la CLI y MCP. **Respuesta → Cabeceras** indica el tamaño recibido. El límite de 8 MiB se aplica al contenido abierto.

### Proxy y certificados

Abre **Red** en la barra inferior. La configuración vale para las solicitudes, los scripts, los flujos y las pruebas de carga.

- **Proxy.** Elige **Sin proxy**, **El del sistema** o **Manual**. El del sistema usa las variables `HTTPS_PROXY`, `HTTP_PROXY`, `ALL_PROXY` y `NO_PROXY` o, si no existen, la configuración de macOS. El manual admite un proxy HTTP o HTTPS con usuario y contraseña, y una lista de servidores que no pasan por él. Los servidores de este equipo nunca usan el proxy. No se admiten SOCKS ni los proxys automáticos (PAC).
- **Autoridad de certificación propia.** Indica la ruta de un archivo PEM, o marca **Confiar también en los certificados instalados en este equipo** para usar los del Llavero.
- **Certificados de cliente (mTLS).** Indica el servidor y el archivo, en PEM con su clave o en `.p12` o `.pfx` con su frase de paso. Solo se presenta a ese servidor. `*.empresa.com` vale para todos sus subdominios.
- **Servidores sin verificar.** Si un certificado falla, la respuesta explica el motivo y ofrece **Permitir este certificado** para ese servidor y puerto. CuyMan no vuelve a enviar la solicitud por su cuenta. Para retirar el permiso borra la línea en **Red**. No hay una opción para desactivar la comprobación en todos los servidores.

La configuración se guarda en `~/.cuyman/network.json` y la comparten la app, el navegador, VS Code y el agente de segundo plano. Las contraseñas y frases de paso se guardan sin cifrar en ese archivo, que solo tu usuario puede leer, y la interfaz no las muestra. Si el archivo se daña, CuyMan detiene los envíos hasta que guardes **Red** de nuevo. La CLI y MCP no leen este archivo: usan [sus propias opciones](#redirecciones-y-red-en-la-terminal).

## Ver la respuesta

El selector de **Cuerpo** cambia la forma de ver cada tipo de respuesta y recuerda la última elegida.

| Respuesta | Vistas |
| --- | --- |
| JSON | **JSON** formateado y **Original** |
| HTML | **HTML** y **Vista previa** de la página |
| PNG, JPEG, GIF, WebP, AVIF, BMP, ICO y SVG | **Vista previa** con su tamaño en píxeles y **Original** |
| PDF | **Vista previa** y **Original**. En VS Code solo se puede descargar |

La vista previa de HTML no ejecuta scripts, no sigue enlaces y no carga nada de internet. **Cargar imágenes y estilos externos** los pide directamente a sus servidores, sin el proxy ni las cookies de CuyMan. Si el servidor no indica el tipo, CuyMan reconoce los PDF y las imágenes más comunes por su contenido.

**Buscar en la respuesta** o ⌘ + F resalta las coincidencias sin distinguir mayúsculas. **Enter** pasa a la siguiente, **Shift + Enter** vuelve a la anterior y **Esc** cierra la búsqueda.

## Exportar resultados para un agente

CuyMan escribe en Markdown lo que se ejecutó, para que Claude, Codex u otro agente revise qué pasó. El informe lleva la solicitud enviada, la respuesta, los tiempos, las pruebas, la consola y los problemas que detecta el **Doctor**.

| Qué exportar | Dónde |
| --- | --- |
| Una solicitud, también si falló o no llegó a enviarse | **Exportar a Markdown para un agente**, en la barra de **Respuesta** |
| La última ejecución de un flujo | **Exportar .md**, en **Historial de ejecución** |
| Otra ejecución o un solo paso | Abre su fila y pulsa **Exportar la ejecución a Markdown** o **Exportar este paso a Markdown** |
| Una colección ejecutada | **Descargar Markdown**, junto a JUnit y JSON |

En los tres primeros casos ves una vista previa y eliges **Copiar Markdown** o **Descargar .md**.

- **Credenciales.** Los tokens y contraseñas se sustituyen por `***`. CuyMan los reconoce por el nombre del campo, cabecera, parámetro o variable, y también oculta sus apariciones sueltas, por ejemplo en la consola. No puede reconocer un secreto con otro nombre ni los datos personales: revisa el archivo antes de compartirlo.
- **Tamaño.** Cada cuerpo se recorta a 20 000 caracteres, y a menos si hay muchos pasos. El informe indica cuánto se recortó.
- **Qué no incluye.** Las cookies que CuyMan añade al enviar, los scripts, el contenido de los archivos adjuntos ni las conexiones WebSocket, Socket.IO, MQTT y gRPC.

## Generar código

Pulsa **Código** en la barra de la solicitud y elige el lenguaje. CuyMan recuerda el último.

| Lenguaje | Necesita |
| --- | --- |
| cURL | cURL 7.75 o posterior si usas AWS Signature |
| JavaScript · fetch | Node.js 20 o posterior, en un módulo ES |
| Python · requests | El paquete `requests` |
| Java · HttpClient | Java 17 o posterior |

El código incluye las variables resueltas y las credenciales, y representa la solicitud antes de los scripts. Revísalo antes de compartirlo. OAuth 2.0 y JWT se calculan al enviar, así que el código lee el token de la variable de entorno `TOKEN`. ASAP también usa `TOKEN`. AWS Signature y NTLM solo se exportan a cURL, y Digest a cURL y Python. OAuth 1.0, Hawk y EdgeGrid no se exportan. Un comentario avisa de lo que falta. Coloca los archivos adjuntos en la carpeta donde lo ejecutes.

## Explorar un esquema de GraphQL

En **Cuerpo → GraphQL** pulsa **Explorar esquema**. CuyMan consulta el esquema con la URL, las cabeceras y la autorización de la solicitud, sin ejecutar sus scripts.

1. Busca una operación por su nombre o descripción y elígela.
2. Marca los argumentos opcionales y los campos que quieras recibir. Abre un campo con flecha para ver los que contiene. Los argumentos obligatorios se incluyen siempre.
3. Revisa el **Resultado** y pulsa **Usar en la solicitud**. Se completan la consulta, las variables con valores de ejemplo y el nombre de la operación.

El esquema se conserva mientras la app está abierta. El botón de recargar lo consulta de nuevo. Algunos servidores desactivan la introspección en producción y no lo entregan.

## Eventos SSE

Cuando un servidor responde `text/event-stream`, como las API de modelos de lenguaje con `"stream": true`, cada evento aparece al llegar, con su hora, su nombre y sus datos. No hay que configurar nada: pulsa **Enviar**. Pruébalo con **Pruebas HTTP → Eventos en vivo**.

- Pulsa un evento para ver sus datos completos, con el JSON formateado. **Filtrar** busca en nombres y datos, y **Original** muestra el texto recibido.
- **Detener** cierra la conexión y conserva lo recibido. Los scripts posteriores se ejecutan al terminar, con todo el texto en `pm.response.text()`.
- El tiempo de espera de **Preferencias** solo cuenta hasta que el servidor empieza a responder.
- La respuesta se cierra al llegar a 8 MiB. La lista conserva los últimos 2000 eventos.

Los eventos en vivo son de la app. La terminal, MCP, los flujos, la ejecución de colecciones y las solicitudes con una clave del Llavero esperan la respuesta completa, dentro de su tiempo de espera. CuyMan no se vuelve a conectar solo.

## WebSocket

Elige el método **WS**, o escribe una dirección `ws://` o `wss://`, y pulsa **Conectar**. Con una variable como `{{baseUrl}}`, `http` pasa a `ws` y `https` a `wss`. Pruébalo con **Pruebas HTTP → Eco por WebSocket**.

1. En **Mensaje** escribe texto o JSON, o elige un archivo binario de hasta 8 MiB. Las `{{variables}}` se resuelven en cada envío.
2. Pulsa **Enviar mensaje** o ⌘ + Enter.
3. Pulsa un mensaje de la lista para verlo completo, copiarlo o, si lo enviaste tú, **Editar y reenviar**.

La conexión lleva los **Parámetros**, las **Cabeceras**, la **Autorización** y las cookies de la solicitud, y usa el proxy y los certificados de **Red**. Para pedir un subprotocolo añade la cabecera `Sec-WebSocket-Protocol`. Digest, NTLM y las claves del Llavero no funcionan con WebSocket.

Los mensajes viven en memoria: se conservan al volver a conectar y se pierden al cerrar la pestaña. **Descargar mensajes** los guarda en un JSON. La lista conserva los últimos 2000, hasta 8 MiB. Puede haber cuatro conexiones en vivo a la vez, contando todos los protocolos.

Las conexiones WebSocket solo se abren en la app. Al ejecutar una colección se omiten, y no tienen scripts, comparador, pruebas ni código generado. En formato Postman se exportan con el método `WS`, que CuyMan reconoce al importar.

Lo mismo vale para Socket.IO, MQTT y gRPC: comparten la lista de mensajes, sus límites, **Red** y las variables, y se exportan con los métodos `IO`, `MQTT` y `GRPC`. Lo que Postman no tiene, como las suscripciones o los archivos `.proto`, va en un campo `_cuyman` de la solicitud.

## Socket.IO

Elige el método **Socket.IO** y escribe la dirección del servidor, versión 3 o posterior. La ruta de la URL es el espacio de nombres: `https://api.example.com/chat` entra en `/chat`.

1. En **Ajustes** puedes cambiar la ruta de Socket.IO (`/socket.io`) y escribir los datos de conexión, los que el servidor lee en `socket.handshake.auth`.
2. Pulsa **Conectar**. La lista muestra todos los eventos que llegan, con su nombre.
3. En **Mensaje** escribe el nombre del evento y su contenido: JSON, texto o un archivo binario.
   - **Lista de argumentos** envía cada elemento de un arreglo JSON como un argumento distinto.
   - **Pedir confirmación** espera la respuesta del servidor y la marca como `confirmación`.

CuyMan se conecta directamente por WebSocket. Un servidor que solo admita *long polling* no funciona.

## MQTT

Elige el método **MQTT**, o escribe una dirección `mqtt://` o `mqtts://`. También admite MQTT sobre WebSocket: con el método MQTT elegido, usa `ws://` o `wss://`. Sin puerto se usan 1883 y 8883.

1. En **Suscripciones** escribe los temas que quieres recibir, con `+` y `#` como comodines, y su calidad de servicio. Se piden al conectar. Con la conexión abierta, **Aplicar suscripciones** añade y quita las que hayan cambiado.
2. En **Autorización** elige Basic Auth para enviar usuario y contraseña. Los demás tipos no existen en MQTT.
3. En **Ajustes** elige la versión, 3.1.1 o 5, el identificador de cliente y la señal de actividad.
4. Pulsa **Conectar**. En **Mensaje** indica el tema, la calidad de servicio y si el servidor debe **Retener** el mensaje. Un mensaje vacío con **Retener** borra el que estaba guardado.

Para probar sin servidor propio puedes usar `mqtt://test.mosquitto.org`. Es público: cualquiera lee lo que envíes.

## gRPC

Elige el método **gRPC**, o escribe una dirección `grpc://` o `grpcs://` (cifrada, puerto 443 si no indicas otro).

1. En **Servicio** pulsa **Cargar servicios**. CuyMan se los pregunta al servidor por reflexión. Si el servidor no la ofrece, elige **Archivos .proto** y selecciona el archivo y los que importa. Se guardan con la solicitud, hasta 1 MB.
2. Elige el método. **Mensaje** se rellena con un ejemplo de sus campos.
3. En **Metadatos** añade los que necesites. **Autorización** los completa, por ejemplo con un token Bearer.
4. Pulsa **Llamar**. Las respuestas aparecen según llegan y el estado de gRPC queda arriba, como `0 OK` o `5 NOT_FOUND`. **Cabeceras** muestra los metadatos de la respuesta.

Si el método recibe varios mensajes, la llamada queda abierta: usa **Enviar mensaje** para cada uno y **Terminar envío** al acabar. Una llamada simple respeta el tiempo de espera de **Preferencias**; un flujo dura lo que haga falta.

## Importar y exportar en formato Postman

- **Importar** muestra una tarjeta por origen: **Postman**, **OpenAPI / Swagger**, **Pegar cURL** y **Flujo de CuyMan**. **Postman** abre una colección Postman JSON v2 o un entorno. Se añade una copia. Activa el entorno desde el selector superior.
- **Exportar** en la barra superior, o **Exportar a Postman** en las opciones de una colección, permite elegir una colección guardada o un entorno, revisar la **Vista previa del JSON** y pulsar **Descargar JSON**. Para abrirlo en Postman importa el `.postman_collection.json` y, si corresponde, el `.postman_environment.json`. Activa el entorno. En la vista **Flujos**, **Exportar** abre [Compartir](#ejecución-manual-y-flujos-compartidos).
- Para descargar únicamente los bytes de una respuesta, usa el icono de descarga de **Respuesta**.

| Ejemplo | Contenido |
| --- | --- |
| [Usuarios](ejemplos/Usuarios.postman_collection.json) | Consultas y cambios de usuarios ficticios |
| [Compatibilidad local](ejemplos/Compatibilidad.postman_collection.json) | Variables de ruta, formularios, GraphQL, saltos y omisiones |
| [Pruebas HTTP](ejemplos/Pruebas.postman_collection.json) | Archivos, scripts, pruebas de respuesta y eco HTTP |
| [UUID y eco local](ejemplos/UUID.cuyman.flow.json) | Flujo HTTP de dos pasos para la app, la CLI y MCP |
| [Entorno Local](ejemplos/Local.postman_environment.json) | `baseUrl` del servicio local de CuyMan |

Los archivos de colección siguen el [esquema Postman v2.1](https://schema.postman.com/collection/json/v2.1.0/draft-07/collection.json). El importador y el exportador usan código propio, sin paquetes de Postman. Conservan las carpetas y su orden aunque estén vacías o compartan nombre, eventos de scripts, descripciones de colección, carpeta y solicitud, identificadores de solicitud, variables, parámetros, cabeceras, ejemplos de respuesta y la [autorización](#autorización) de cada nivel, con sus credenciales como referencias. Conserva el original para los cuerpos desactivados y los tipos de autenticación o cuerpo no admitidos.

En **Parámetros** puedes completar `:id` en `/usuarios/:id` con una clave `id` y un valor como `{{usuario}}`. El valor se codifica como un solo segmento. En **Cuerpo** puedes editar texto, JSON, form-data, x-www-form-urlencoded, un archivo binario y GraphQL. Para GraphQL escribe la consulta, las variables como objeto JSON y, si corresponde, el nombre de la operación. El canvas admite la copia de solicitudes simples con texto o JSON y sin variables de ruta.

### Compartir todo el espacio de trabajo

Un solo archivo lleva las colecciones, los entornos, las variables globales y los flujos, para que otra persona tenga lo mismo que tú.

1. Pulsa **Exportar → Compartir todo el espacio de trabajo**. También está en **Compartir**, dentro de un flujo.
2. Marca lo que quieras incluir y pulsa **Descargar archivo**. Obtienes un `.cuyman.json`.
3. La otra persona pulsa **Importar → Espacio de trabajo**, elige el archivo y revisa qué trae antes de aceptar.

- **Credenciales.** No viajan salvo que marques **Incluir tokens y contraseñas de variables y solicitudes**. El diálogo indica dónde había un valor. Se detectan por el nombre de la variable, cabecera, parámetro o campo JSON y por las variables secretas de Postman. CuyMan no puede reconocer un secreto con otro nombre ni uno escrito en un script: revísalos. Los de **Autorización** escritos tal cual nunca se guardan ni se exportan.
- **Qué recibe la otra persona.** Se añade a lo que ya tenía, sin sustituir nada. Si un nombre se repite, se añade un número. De las globales solo entran las que faltan.
- **Flujos.** Siguen unidos a sus solicitudes y a su entorno. Llegan guardados y sin horario. Los valores fijos de sus variables no viajan.
- **Scripts.** Llegan desactivados. Se revisan y se activan en la pestaña **Scripts** o en cada paso.
- **Qué no incluye.** El historial, las respuestas de los flujos, las cookies, los archivos adjuntos, los certificados y los mocks.

El archivo admite hasta 20 MiB. Los datos se guardan en el navegador, así que un espacio muy grande puede no caber.

## Importar cURL

Pega un comando en la barra de URL, pulsa **Importar cURL** en la barra de la solicitud o elige **Importar → Pegar cURL**. Revisa el resumen y pulsa **Abrir solicitud**. Se crea una pestaña editable. Para enviar la solicitud pulsa **Enviar**.

```sh
curl 'https://api.ejemplo.com/usuarios' \
  -H 'Authorization: Bearer {{token}}' \
  --json '{"nombre":"Ada"}'
```

El importador interpreta un solo comando localmente, sin invocar la shell ni leer archivos. Admite métodos, cabeceras, autenticación Basic, Bearer, Digest (`--digest`), NTLM (`--ntlm`) y AWS (`--aws-sigv4`), datos de texto, JSON y formularios. Para `-F archivo=@foto.png` y `--data-binary @foto.png` tendrás que elegir el archivo en **Solicitudes**. `-L` activa las redirecciones en los **Ajustes** de la solicitud. `-k` se omite: si el certificado falla, podrás permitir ese servidor. Revisa los avisos por opciones omitidas o no compatibles.

En un paso HTTP del canvas pulsa **cURL** o pega el comando en el campo URL. **Aplicar al paso** sustituye método, URL, cabeceras y cuerpo. Usa variables como `{{token}}` para credenciales y configura su origen en el paso. Los formularios con archivos se importan desde **Solicitudes**.

## Subir archivos

En **Pruebas HTTP → Subir archivos → Cuerpo** selecciona uno o varios archivos y pulsa **Enviar**. El servicio de eco devuelve los nombres, tamaños y tipos recibidos. Para usar tu API selecciona **POST → Cuerpo → form-data** y agrega campos de texto y de archivo. Se admiten claves repetidas y hasta 25 MiB de archivos por solicitud. CuyMan genera la cabecera multipart con su separador.

Para enviar un solo archivo sin formulario, como en las subidas a S3, elige **Cuerpo → Archivo binario**. Se envía sin cambios con su tipo, hasta 25 MiB. Para indicar otro tipo añade la cabecera `Content-Type`.

El contenido de cada archivo solo se utiliza en la pestaña activa. Se guarda el nombre como referencia. Al reabrir una solicitud o importar la colección debes seleccionar los archivos de nuevo. Para ejecutar el [código generado](#generar-código), coloca los archivos en el directorio de ejecución o ajusta sus rutas.

## Scripts

Abre **Scripts** para editar JavaScript de la solicitud en dos fases. Los scripts importados requieren activación por pestaña. Si confías en la colección, pulsa **Activar en toda la colección** y no se volverá a pedir en sus solicitudes ni al ejecutarla o crear flujos con ella. **Volver a pedir revisión** lo deshace. Revisa ambas fases, incluidos los scripts heredados, antes de activarlos. También puedes omitirlos. Los eventos se ejecutan en orden de colección, carpetas y solicitud en cada fase, como en el [orden de ejecución de Postman](https://learning.postman.com/docs/tests-and-scripts/write-scripts/intro-to-scripts/).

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

`pm.cookies.get`, `pm.cookies.has` y `pm.cookies.toObject` leen las cookies guardadas para la URL de la solicitud. `pm.sendRequest` envía y guarda cookies como cualquier otra solicitud.

Lo que asignes sin `var`, `let` ni `const`, como `utils = {…}` en la colección, se puede usar en los scripts siguientes de la misma solicitud. De **Antes de enviar** a **Después de responder** pasan los datos y las funciones, pero no las variables locales que usen esas funciones.

En **Respuesta → Pruebas** verás aciertos, fallos, pruebas omitidas y mensajes de consola. Un error de ejecución previo detiene el envío. Los fallos de una prueba se muestran junto a la respuesta HTTP.

### Librerías disponibles

Los scripts pueden usar las librerías habituales de Postman. Vienen con CuyMan y se ejecutan en el mismo intérprete aislado, sin acceso a tus archivos ni a la red.

- **Sin importar nada.** `CryptoJS`, `_` (lodash), `cheerio`, `tv4`, `xml2Json`, `Buffer`, `atob` y `btoa`.
- **Con `require`.** `ajv`, `atob`, `btoa`, `buffer`, `chai`, `cheerio`, `crypto-js`, `csv-parse/lib/sync`, `events`, `lodash`, `moment`, `tv4`, `uuid` y `xml2js`.

```js
const moment = require("moment")
pm.environment.set("vence", moment().add(1, "day").format("YYYY-MM-DD"))
```

`pm.response.to.have.jsonSchema(esquema)` valida la respuesta con ajv. `_` es lodash 4 y conserva nombres de la versión 3 como `_.pluck` y `_.contains`. No están disponibles `pm.require`, `postman-collection` ni los módulos de Node como `fs`, `path` o `url`.

### Control de la colección

Con la API local de CuyMan abierta, prueba la [colección de ejemplo](ejemplos/Compatibilidad.postman_collection.json) desde la raíz del proyecto.

```sh
cuyman run ejemplos/Compatibilidad.postman_collection.json --scripts
cuyman run ejemplos/Compatibilidad.postman_collection.json -r "Omitir antes de enviar" --scripts
```

El primer comando hace tres envíos. El formulario salta directamente a la consulta GraphQL. El segundo marca la solicitud como omitida sin hacer ninguna llamada HTTP.

- Al [ejecutar una colección](#ejecutar-una-colección) en la app, la CLI o MCP, `pm.execution.setNextRequest("Nombre o ID")` elige el siguiente paso y `pm.execution.setNextRequest(null)` termina la ejecución. El último destino indicado prevalece. Usa un ID si hay nombres repetidos. La ejecución se detiene ante destinos ambiguos o inexistentes, más de 10 visitas por solicitud o más de 100 pasos adicionales en cada iteración.
- En **Enviar** o al elegir una sola solicitud, los saltos se ignoran. En cualquier modo, `pm.execution.skipRequest()` en el script previo omite el envío y la fase posterior.
- Antes de enviar puedes editar `pm.request.url.query`, `pm.request.url.variables`, `pm.request.body.urlencoded` y `pm.request.body.graphql`. Por ejemplo, `pm.request.url.query.upsert({key:"modo",value:"demo"})`.
- Los [datos de prueba](#variables-y-datos-de-prueba), como `{{$guid}}` o `{{$randomEmail}}`, también valen en `pm.variables.replaceIn`. Para reutilizar el mismo valor, guárdalo una vez con `pm.variables.set("traza", pm.variables.replaceIn("{{$guid}}"))`. Evita usarlos para contraseñas o claves.
- En scripts antiguos puedes usar `tests["OK"] = responseCode.code === 200`, `responseTime`, `postman.setNextRequest` y los métodos de entorno y globales como `postman.setEnvironmentVariable`.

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

Se admite [pm.sendRequest](https://learning.postman.com/docs/tests-and-scripts/write-scripts/postman-sandbox-reference/pm-send-request/) con URL o configuración, callbacks, `await`, `Promise.all`, pruebas asíncronas, `done` y `setTimeout` con `clearTimeout`. Las solicitudes secundarias aceptan cabeceras explícitas, texto, raw, urlencoded y GraphQL. Para autenticar una llamada secundaria agrega `Authorization` en `header`. Los estados 4xx y 5xx llegan como respuestas. Los errores de transporte rechazan la promesa o pasan al primer argumento del callback.

Las aserciones de `pm.expect` y `pm.response` usan Chai 6.3.0 dentro de QuickJS. También puedes usar `chai.assert` directamente. Cada fase se inicia con una instancia nueva de Chai, así que las extensiones registradas durante la preparación de la solicitud quedan limitadas a esa fase.

El intérprete QuickJS usa 48 MiB, con 1,2 segundos de ejecución activa y el tiempo de espera configurado por fase. Cada fase permite 16 solicitudes secundarias, 64 temporizadores y respuestas de hasta 2 MiB cada una, con 8 MiB en total. La compatibilidad con Postman es parcial. No se admiten paquetes externos, `setInterval` ni adjuntos en `pm.sendRequest`. Los formularios con archivos se envían desde la petición principal.

## Borradores locales

Los cambios de solicitudes y flujos se recuperan al volver a abrir el mismo cliente y origen. En **Flujos**, el punto del selector identifica borradores. La **×** junto a **Borrador** permite descartarlo. **Guardar** aplica los cambios al flujo y a su programación. El cron sigue usando la última versión guardada mientras editas.

Los borradores se guardan sin cifrar en el almacenamiento local del cliente. Evita secretos en URL, comandos, cuerpos y valores fijos. En solicitudes se omiten archivos, secretos de autenticación directos y valores literales de cabeceras sensibles conocidas. Revisa estos campos y habilita los scripts de confianza al recuperar una pestaña. Si aparece un aviso de espacio insuficiente, guarda tus cambios antes de cerrar.

## Herramientas de prueba

En la barra de cada solicitud, **Pruebas** reúne **Generar pruebas** y **Prueba de carga**, y **Comparar** contrasta la solicitud en varios entornos. El Llavero está en **Autorización**, la importación de contratos en **Importar** y el servidor simulado en **Mock**, en la barra superior.

### Generar pruebas

En una solicitud, pulsa **Pruebas → Generar pruebas**. Puedes usar la última respuesta, pegar un ejemplo JSON o elegir un código de respuesta del contrato OpenAPI o Swagger importado con esta versión. Revisa el estado, el tipo de contenido y el tiempo máximo opcional. **Añadir al script** agrega pruebas `pm.test` después de las actuales. **Crear caso aparte** abre un borrador con las mismas entradas y sus propias pruebas posteriores. Se mantienen los scripts previos y los heredados de la colección. Guarda cada pestaña para conservar los cambios.

1. Con CuyMan en el puerto 4177, importa el [contrato local de usuarios](ejemplos/Usuarios.openapi.json) y elige **Consultar usuario**.
2. Selecciona **Contrato · HTTP 200**, añade las pruebas, revisa el código en **Scripts** y activa **Ejecutar scripts**. Envía la petición a `/usuarios/1`. Abre **Respuesta → Pruebas**.
3. Vuelve a **Pruebas**, selecciona **Contrato · HTTP 404**, crea un caso aparte y cambia el final de la URL a `/usuarios/999`. Comprueba que las pruebas detecten el error esperado. Generar un caso no provoca el error ni envía la solicitud. La CLI de ejecución mantiene su criterio de fallo HTTP para respuestas 4xx y 5xx aunque las aserciones sean correctas.

La inferencia se basa en nombres, tipos y presencia de campos. Para arrays se analizan todos los elementos de la muestra y se valida cada elemento recibido. Un campo presente en todos los objetos se considera obligatorio. Revisa los nombres de campos antes de exportar. Los valores de la muestra no se incrustan en el script. En los contratos se reconocen códigos concretos, referencias internas, objetos, listas, campos obligatorios, tipos, nulos, rangos, longitudes y `allOf`. No se cubre todo JSON Schema, incluidas las alternativas `oneOf` y `anyOf`. Se conserva la información del contrato en la colección local. Para exportar las validaciones a Postman, añade y guarda los scripts primero.

Desde la terminal puedes convertir un contrato en una colección con pruebas. El comando elige la primera respuesta 2xx explícita de cada operación o el estado indicado por `--status`. Se omiten las operaciones sin una respuesta coincidente. No se contacta a los servicios.

```sh
cuyman generate-tests ejemplos/Usuarios.openapi.json > usuarios.postman_collection.json
cuyman generate-tests ejemplos/Usuarios.openapi.json --status 404 > errores.postman_collection.json
```

### Pruebas de carga

En **Pruebas → Prueba de carga**, verifica el destino, los usuarios simultáneos, las peticiones por usuario, la pausa y el objetivo de p95. Confirma que tienes permiso para realizar la prueba antes de iniciarla. Cada envío es real y puede modificar datos. **Detener** permite exportar las métricas parciales. Cerrar la ventana de pruebas cancela la carga.

```sh
cuyman load usuarios.postman_collection.json -r "Consultar usuario" --users 3 --iterations 5
cuyman load usuarios.postman_collection.json -r "Consultar usuario" --users 3 --iterations 5 --pause-ms 250 --p95-ms 1000 --confirm
```

El primer comando muestra una vista previa sin enviar datos y termina con código 2. El segundo realiza 15 envíos y escribe el informe JSON en la salida estándar. Acepta `-e entorno.json`, `--var clave=valor` y `--timeout segundos`. El código 0 indica que se completó el plan sin errores y con p95 dentro del objetivo. Un fallo o un objetivo incumplido devuelve 1. Ctrl+C devuelve 130.

- Cada usuario virtual espera la respuesta antes de la siguiente pausa. Se repite una petición ya resuelta, con las mismas variables y credenciales. No se ejecutan scripts, no se siguen redirecciones y no se admiten multipart ni referencias del Llavero.
- Se permiten de 1 a 20 usuarios, de 1 a 100 envíos por usuario, pausas de 100 a 10000 ms y hasta 500 envíos o dos minutos por ejecución. La app admite una prueba a la vez. El límite es 256 KiB para la petición preparada y 2 MiB por respuesta.
- Se miden la media, p50, p90, p95, p99, máximo y peticiones completadas por segundo. El p95 es el valor que alcanza o supera al 95 % de las mediciones ordenadas, por rango más próximo. Se cuentan como errores los estados fuera de 200 a 399, los fallos de transporte, los tiempos agotados y las respuestas demasiado grandes. Los intentos fallidos completados también cuentan en los tiempos. Los abortados no se incluyen.
- **Exportar JSON** incluye configuración, estadísticas y mediciones por usuario e iteración. Omite URL, cabeceras y cuerpos. Las pruebas de carga se inician desde la interfaz o la CLI. No hay una herramienta de carga por MCP.

### Pruebas de carga de flujos

En **Flujos → Carga**, CuyMan toma una copia del canvas actual, incluidos los cambios sin guardar. Cada usuario virtual empieza por el nodo inicial, sigue las rutas del flujo y espera a que termine su vuelta antes de la pausa. Cada vuelta tiene sus propias respuestas y variables. La prueba deja intactos el borrador, el cron y el historial de ejecuciones normales.

1. Para probarlo localmente, abre **Flujos → Ejemplos → Combinar paralelo, 401 y condición**. Pulsa **Carga**, elige dos usuarios y una vuelta por usuario.
2. Revisa los destinos y confirma que tienes permiso para repetir las operaciones. Cada petición es real y puede modificar datos. Los flujos con Bash muestran los comandos y requieren una autorización adicional.
3. Pulsa **Iniciar carga**. En este ejemplo verás dos flujos correctos. **Servicio privado** muestra cuatro intentos, dos HTTP 401 y dos HTTP 200. **Renovar sesión** tiene dos llamadas. La rama **Revisar** queda sin mediciones.
4. Al terminar, pulsa el nombre de un servicio para ver los errores primero, con usuario, vuelta, posición en la lista, número de intento y tiempo. **Detener** conserva las muestras completas y permite **Exportar JSON**. El informe contiene los nombres de los pasos. Evita incluir secretos en esos nombres.

#### Ver la carga en el canvas

Durante la carga, pulsa **Ver en el canvas**. La prueba sigue en marcha y cada servicio HTTP, renovación y tarea Bash muestra encima de su nodo el p95, los errores y el número de intentos. Los datos se actualizan varias veces por segundo. El borde y la etiqueta cambian de color según el rendimiento, y cada estado tiene su propio símbolo para que se distinga también sin color.

- **✓ Verde · Dentro del objetivo.** No hay errores ni respuestas lentas y el p95 está por debajo del 70 % del umbral.
- **! Ámbar · Cerca del límite.** El p95 supera el 70 % del umbral, hay respuestas lentas, algún error aislado o errores que el flujo recupera, como un HTTP 401 seguido de **Renovar sesión**.
- **✕ Rojo · Crítico.** El p95 supera el umbral o al menos el 5 % de los intentos fallan sin recuperarse.

Se usa el umbral de lentitud del servicio y, si no tiene, el p95 objetivo del plan. Pasa el puntero por la etiqueta para ver la media, p50, p95, p99, máximo, lentos y errores recuperados, o por la leyenda para recordar las reglas. El panel flotante del canvas muestra el progreso y la leyenda, y tiene **Detener** y **Ver detalle** para volver a la tabla completa. Al cerrar el detalle se detiene una carga en curso, pero sus resultados se quedan en el canvas hasta que pulses **×**, empieces otra carga o cambies de flujo. Mientras tanto puedes mover el canvas y los nodos. Los colores no se guardan en el flujo ni crean un borrador.

El p95 objetivo se aplica a la duración de cada flujo completo, incluidas esperas y reintentos. Las ramas simultáneas se miden por el tiempo transcurrido. Cada servicio HTTP, renovación y tarea Bash tiene sus propios tiempos y errores. Si el servicio tiene un umbral configurado, la columna **Lentos** lo utiliza. En los demás casos usa el objetivo del plan como referencia. Los errores recuperados se mantienen en los intentos del servicio. Las condiciones, uniones y listas vacías no generan latencias ficticias.

El límite compartido es de 20 intentos simultáneos, 500 intentos totales y dos minutos por prueba, incluidos los reintentos y elementos de listas. Al superar el presupuesto, el informe queda parcial. Cada respuesta HTTP admite hasta 2 MiB.

Desde la CLI, con la API de ejemplo de CuyMan abierta en el puerto 4177, puedes ejecutar la [misma guía](ejemplos/Renovar-401.cuyman.flow.json).

```sh
cuyman flow load ejemplos/Renovar-401.cuyman.flow.json \
  --var baseUrl=http://127.0.0.1:4177/api --users 2 --iterations 1 \
  --pause-ms 250 --p95-ms 2000 --confirm > carga-flujo.json
```

También acepta el nombre o ID de un flujo guardado, `--port`, `-e entorno.json` y `--timeout`. Omite `--confirm` para revisar el plan sin ejecutar el flujo. Bash requiere además `--allow-bash`. El JSON incluye `stats` y `samples` del flujo, y `services` con estadísticas y muestras de cada paso, sin URL, cabeceras, comandos ni cuerpos.

### Llavero de macOS

En la app de Mac abre **Autorización** en la solicitud, elige un tipo y pulsa **Llavero**. Funciona con todos salvo OAuth 2.0 y las claves en la URL. Indica un nombre, el origen permitido y el token o contraseña. En Basic escribe también el usuario en la solicitud. La bóveda acepta orígenes HTTPS y servidores HTTP locales. El esquema, el host y el puerto deben coincidir.

- **Guardar y usar** vincula el secreto a la solicitud. Para renovar el valor, usa el mismo nombre y origen y confirma el reemplazo. Para eliminarlo, pulsa **Eliminar** y confirma.
- La colección conserva una referencia como `{{vault:token-qa}}`, que también puedes escribir en la autorización de una carpeta o colección. El Llavero entrega el valor al servidor de la app con un permiso de un solo uso. Los scripts previos y el cURL generado no reciben la credencial. El servidor de destino sí la recibe. Revisa siempre la URL, las respuestas y los scripts de servicios ajenos.
- Las referencias se resuelven al enviar solicitudes en la app de Mac, también desde el comparador. El navegador, VS Code, los flujos, la CLI y MCP no tienen acceso a esta bóveda. Una credencial escrita directamente en un campo diferente puede quedar en texto plano.

### Comparar entornos

Configura al menos dos entornos en **Gestionar entornos**. Por ejemplo, usa `{{baseUrl}}/usuarios/1` con un servidor diferente en cada entorno. Pulsa **Comparar** y marca de dos a ocho entornos. El primero marcado en la lista sirve de referencia. Confirma los envíos y pulsa **Comparar respuestas**. Verás el estado HTTP, el tiempo, el tamaño y los campos añadidos, eliminados o modificados en cada respuesta. Los arrays se comparan por posición y el orden de las claves de un objeto se ignora.

Cada envío es real. Si la solicitud puede modificar datos o usa scripts activos, confirma antes de ejecutarla. Las variables de los scripts se aíslan por entorno y sus cambios no se guardan. **Cancelar** interrumpe los envíos pendientes. La tabla muestra hasta 250 diferencias por comparación y acorta los valores extensos.

### OpenAPI y Swagger

Abre **Importar → OpenAPI / Swagger**, selecciona un archivo local JSON o YAML de hasta 5 MiB y revisa los servidores y las operaciones. Antes de importar puedes corregir la dirección de cada servidor. Para probarlo, descarga [este ejemplo YAML](ejemplos/Tienda.openapi.yaml). El ejemplo necesita el servidor simulado del apartado siguiente.

CuyMan convierte Swagger 2.0 y OpenAPI 3.x en colecciones de hasta 1000 solicitudes. Incluye métodos compatibles, rutas, etiquetas, parámetros, cabeceras y ejemplos de cuerpos o formularios. Resuelve referencias internas y omite las remotas. La conversión es parcial. Una API key, Digest u OAuth 2.0 se convierten en la autorización de cada solicitud, con las credenciales como variables por completar. Revisa las variantes de esquema, la autorización, los campos opcionales y los archivos antes de enviar. Las variables `openapiBaseUrl` y siguientes almacenan los servidores de la colección.

### Servidor simulado

En **Mock → Guía rápida · Tu primer mock** puedes crear y probar un servicio sin usar una API externa.

1. Elige **Consultar usuario**. La ruta `GET /usuarios/:id` acepta un identificador como `/usuarios/1`. Edita el nombre en **Respuesta normal**. El JSON es fijo, independientemente del identificador.
2. Deja el puerto en 0 y pulsa **Iniciar servidor**. **Probar ruta** hace una llamada real al servidor local y muestra el código, la duración y el cuerpo. **Crear solicitud** abre una pestaña editable para cambiar el identificador y pulsar **Enviar**.
3. Vuelve a **Mock** y despliega la guía. Añade **Crear pedido** para probar un POST con 201 o **Servicio lento** para esperar 1500 ms. Pulsa **Aplicar cambios**. Los ejemplos respetan las rutas que ya editaste.
4. Para crear una ruta propia, pulsa **+ Añadir ruta**, escribe su método y ruta, elige el código, la demora y el cuerpo. Desmarca **JSON** para devolver texto. Aplica los cambios y prueba la nueva ruta.

**Practicar reintentos.** Elige **Fallo temporal** e inicia el servidor o aplica los cambios. Pulsa **Probar ruta** tres veces para ver 503, 503 y 200. La secuencia se cuenta por ruta, incluso si varía el identificador. Puedes configurar de 0 a 1000 fallos iniciales y códigos de 400 a 599. **Aplicar cambios reinicia los contadores y el historial de todas las rutas.**

Para ver el mismo ejemplo en el canvas, pulsa **Aplicar cambios → Crear flujo paralelo → Ejecutar**. La rama A consulta un identificador local. B llama al mock y espera 500 ms entre reintentos. Solo B se repite. Cada prueba consume un intento, incluido el envío desde otro cliente. El flujo usa el puerto actual, se crea sin cron y admite hasta 20 reintentos. Mantén el mock activo mientras lo ejecutas.

Para probar la colección de OpenAPI del apartado anterior usa el puerto 49180 y crea estas dos rutas.

| Método | Ruta | Estado | Demora en ms | Cuerpo JSON |
| --- | --- | --- | --- | --- |
| GET | `/productos/:id` | 200 | 120 | `{"id":1,"nombre":"Alfalfa","stock":12}` |
| POST | `/pedidos` | 503 | 800 | `{"error":"Servicio en mantenimiento"}` |

Pulsa **Iniciar servidor**. Si el puerto está ocupado, elige 0 y copia la dirección asignada al importar la colección. **Crear solicitud** abre una pestaña sin enviar nada. **Actualizar** muestra las últimas 20 llamadas por ruta y estado. Para cambiar una respuesta, edítala y pulsa **Aplicar cambios**.

El servidor escucha en `127.0.0.1` y acepta solicitudes de procesos locales. No uses datos sensibles en las respuestas. La configuración es temporal y admite hasta 100 rutas, con estados de 200 a 599, demoras de hasta 60000 ms y 1 MiB por respuesta. **Detener** cierra el puerto. Al salir de CuyMan se descartan los datos del simulador.

#### Mocks de servicios ejecutados

Simula un servicio a partir de lo que ya respondió, sin escribir la respuesta:

1. Tras enviar una solicitud, pulsa **Crear mock de esta respuesta** en el panel de respuesta. En un flujo, abre una fila del historial y pulsa **Crear mock de esta llamada**, o **Crear mocks de esta ejecución** en la fila del flujo para añadir todos sus servicios.
2. En **Mock**, **De lo ejecutado** añade además la última respuesta de cada servicio que enviaste en esta sesión.
3. Revisa las rutas y pulsa **Iniciar servidor**.
4. Pulsa **Usar en un entorno**. CuyMan copia tu entorno como **Mock · nombre**, cambia en él las direcciones simuladas y lo elige. El flujo abierto también pasa a usarlo. Para volver al servicio real, elige tu entorno de siempre.

Cada ruta conserva el método, el estado, el tipo de contenido y el cuerpo. No se copian las demás cabeceras. El mock no distingue los parámetros de consulta: si llamaste varias veces a la misma ruta, usa la última respuesta correcta. Se omiten las respuestas que no son texto, las que superan 1 MiB y los pasos que no guardan cuerpos. En las llamadas de un flujo los tokens ya están ocultos, así que el mock responde `***`. En las solicitudes normales la respuesta se copia tal como llegó.

La dirección del servicio debe estar en una variable, como `{{baseUrl}}`. Si está escrita en la solicitud, CuyMan te avisa. Si el servidor simulado cambia de puerto, pulsa otra vez **Usar en un entorno**.

## Flujos, cron y alertas de lentitud

Abre **Flujos** para ver el ejemplo **Monitor de API**. Consulta el servicio local de UUID y conecta el resultado con dos tareas Bash. El ejemplo se abre sin programación activa. Usa **Nuevo** para empezar con un solo comando Bash.

**Duplicar** crea una copia del flujo abierto, con sus pasos, conexiones, variables y entorno, y con los cambios que aún no hayas guardado. Se abre como borrador, con el horario desactivado y sin historial. Cámbiale el nombre y pulsa **Guardar**. El original no cambia.

La barra superior de la vista tiene el selector de flujos, **Nuevo**, **Duplicar**, el nombre, **Deshacer** y **Rehacer**, la papelera para eliminar el flujo, **Compartir**, **Programar**, **Guardar** y **Ejecutar**. Sobre el canvas están **Solicitudes**, **+ HTTP**, **+ Bash**, **+ Condición**, **+ Paralelo**, **Ejemplos**, **Depurar**, **Carga** y **Ordenar**. Debajo, el **Historial de ejecución** muestra cada ejecución y sus pasos.

**Bash ejecuta comandos reales con los permisos de tu usuario.** Revisa todas las ramas, incluidas las anidadas. La ejecución local usa `/bin/bash` sin perfiles y con un entorno reducido. El directorio predeterminado es la carpeta personal. Las exportaciones Postman excluyen los comandos. La CLI y MCP requieren autorización explícita para ejecutar flujos que contengan Bash. Solo se permiten grafos sin ciclos y con todos los pasos conectados.

### Crear y programar un flujo

1. Añade pasos con **+ HTTP** o **+ Bash**. Arrastra las tarjetas para organizarlas. Arrastra desde el punto de salida o pulsa **Éxito** o **Error** y luego el destino. También puedes seleccionar los destinos en el panel de la derecha.
2. En cada paso HTTP ajusta **Umbral de respuesta lenta (ms)**. Por ejemplo, con `800` recibirás un aviso cuando el servicio tarde más de 800 ms, incluida la descarga del cuerpo. Usa `0` para desactivarlo. Activa **Usar la ruta de error si supera el umbral** para que la lentitud cuente como fallo incluso con HTTP 200.
3. Revisa los comandos y pulsa **Ejecutar** para probar. Los códigos de salida Bash distintos de cero, los estados HTTP desde 400, los errores de red y los tiempos agotados siguen la rama de error. Si se registra un fallo, el flujo queda marcado con error aunque su rama de recuperación termine bien.
4. En **Programar** selecciona la zona horaria, el tiempo máximo por paso y los avisos de macOS. Escribe la **Expresión cron** o elige **Cada 5 min**, **Cada hora** o **Lun–vie 9:00**. Marca **Activar horario**, pulsa **Aplicar** y luego **Guardar**. El encabezado mostrará el próximo inicio. Para pausar el horario, desmarca la opción y vuelve a aplicar y guardar.

| Expresión cron | Frecuencia en la zona seleccionada |
| --- | --- |
| `*/5 * * * *` | Cada cinco minutos |
| `0 9 * * 1-5` | De lunes a viernes a las 9 a. m. |
| `30 22 * * *` | Cada día a las 10:30 p. m. |

### Ejecución manual y flujos compartidos

Puedes ejecutar un flujo bajo demanda sin definir horarios ni instalar el agente de cron. En **Flujos** pulsa **Ejecutar** para guardar y ejecutar una vez desde el inicio. Si contiene Bash, CuyMan pide revisar los comandos. **Ejecutar desde aquí** permite iniciar una rama del borrador. **Programar** es opcional.

1. Abre el flujo o borrador y pulsa **Compartir**. En la vista de flujos también puedes usar **Exportar**.
2. Revisa los pasos y la vista previa. Pulsa **Descargar JSON** para obtener un archivo `.cuyman.flow.json` o **Copiar JSON** para compartir el texto por el medio que elijas.
3. En el otro equipo abre **Importar → Flujo de CuyMan**. Elige el archivo o pega el JSON y pulsa **Revisar flujo**.
4. Comprueba las URL, los comandos Bash y las variables que falten. Pulsa **Abrir como borrador** para crear una copia independiente. Completa los valores locales, revisa las rutas de archivos y ejecuta cuando corresponda.

Para practicar, importa el [flujo de ejemplo UUID y eco local](docs/UUID.cuyman.flow.json) como se explica en [Primer flujo](#primer-flujo).

La copia incluye las posiciones, conexiones, asignaciones entre pasos, listas, concurrencia, reintentos y umbrales. Por defecto se comparte para ejecución manual. Si el original tiene cron activo, puedes incluir su horario como referencia. Al importar, la programación siempre queda desactivada.

El formato es propio de CuyMan. Las cabeceras y los cuerpos JSON se guardan como objetos para que la vista previa, Git y los diffs muestren claves y valores legibles. Los cuerpos que cambiarían al convertirlos, como números enormes o claves repetidas, se mantienen como texto. CuyMan importa también los archivos anteriores, con esos campos como texto. No incluye colecciones, historial, respuestas, lotes pendientes ni valores fijos de variables. La aplicación sustituye credenciales reconocidas en cabeceras, parámetros y campos JSON por variables para completar. **Revisa el JSON antes de enviarlo.** Los comandos, directorios, URL y cuerpos pueden contener otros datos privados. Importar una copia no ejecuta los pasos ni sobrescribe otro flujo.

### Ampliar y navegar por el canvas

El canvas admite coordenadas positivas y negativas en ambos ejes. Puedes arrastrar una tarjeta en cualquier dirección y mantener el puntero cerca del borde para desplazar la vista sin soltarla. Si pierdes de vista los pasos, pulsa **1** fuera de los campos de texto para encuadrar todo el flujo.

Pulsa **Ampliar** para ocupar la ventana y **Restaurar** o **Esc** para volver. Puedes mantener el canvas ampliado y abrir el editor con el icono de panel o con doble clic en un servicio.

| Acción | Control |
| --- | --- |
| Acercar o alejar | **+** y **−**, gesto de pinza o **⌘/Ctrl** con la rueda sobre el canvas |
| Recuperar el 100 % | Pulsa el porcentaje o la tecla **0** |
| Ver todo el flujo | Pulsa el icono de encuadre o la tecla **1** |
| Desplazar la vista | Arrastra el fondo o desliza dos dedos sobre el trackpad |
| Quitar el paso seleccionado | **Suprimir** o **Retroceso** |
| Quitar una conexión | Pulsa su punto de salida y después **Suprimir** |

El encuadre y el zoom conservan las posiciones de los servicios. **Ordenar** sí reorganiza los pasos del flujo.

![Canvas ampliado al 150 % con sus rutas de éxito y error](docs/canvas-ampliado.png)

### Conectar servicios al arrastrar

Arrastra el punto verde de **Éxito** o el rojo de **Error** hasta cualquier parte de la tarjeta de destino. La línea punteada sigue el puntero y el borde del destino se ilumina con el color de la ruta. Al soltar, solo cambia esa salida. Pulsa **Guardar** para conservar el flujo.

Suelta en el fondo para crear un **Servicio HTTP** o una **Tarea Bash** ya conectada. Pulsa **Esc** mientras arrastras o cierra el selector para conservar la conexión anterior. CuyMan rechaza conexiones a la misma tarjeta y rutas que formen un ciclo. Para desconectar una salida elige **Finalizar** en el editor del paso.

![La ruta de error se arrastra hasta otro servicio con el canvas al 150 %](docs/conectar-arrastrando.png)

### Deshacer y rehacer

Usa los botones de flecha del canvas o **⌘Z** y **⇧⌘Z** en Mac. También funcionan **Ctrl+Z** y **Ctrl+Y**. Dentro de los campos de texto se conserva la edición nativa. Cada arrastre cuenta como un cambio. El historial de edición mantiene hasta 60 estados en memoria y se reinicia al cambiar de flujo o recargar. Deshacer una edición no revierte solicitudes o comandos ya ejecutados.

### Usar solicitudes de tus colecciones

Una solicitud de Postman puede ser un paso del flujo sin copiar sus campos. El paso envía la solicitud completa: parámetros, variables de ruta, cabeceras, cuerpo o formulario, autorización heredada y los scripts de la colección, la carpeta y la solicitud.

1. En **Flujos** pulsa **Solicitudes**, o abre las opciones de una colección o carpeta y pulsa **Crear flujo**.
2. Marca las solicitudes en el orden en que aparecen en la colección. En **Dónde** elige añadirlas después del paso seleccionado o en un flujo nuevo. Cada una queda conectada por **Éxito** con la siguiente. Si el paso seleccionado es un paralelo, cada solicitud será una rama.
3. Decide si quieres **Ejecutar sus scripts y pruebas**. En una colección importada la opción empieza desactivada: revisa antes el código en **Ver scripts**. Empieza activada si antes pulsaste **Activar en toda la colección** en la pestaña **Scripts**. En los pasos que ya existen, activa uno y pulsa **Activar en todos los pasos**.
4. Elige el **Entorno del flujo** en el panel y pulsa **Ejecutar**.

- **Variables.** Salen del entorno del flujo, la colección y las globales. Lo que un script guarda con `pm.environment.set` lo usan los pasos siguientes, por ejemplo un token. El cambio dura esa ejecución y no modifica tu entorno. También se comparten las cookies.
- **Campos de respuestas.** Puedes vincular una variable de la solicitud a un campo JSON de un paso anterior. Ese valor tiene prioridad sobre el entorno.
- **Pruebas.** Si falla un `pm.test`, el paso sigue la ruta de **Error**. El historial muestra las pruebas y la consola. `pm.execution.setNextRequest` no cambia el recorrido: lo deciden las conexiones.
- **Cambios en la colección.** El paso y las variables se actualizan con lo que tengas guardado al pulsar **Guardar**, **Ejecutar** o **Probar servicio**. Si una solicitud cambió, su tarjeta lo indica y **Traer cambios** actualiza los pasos sin ejecutar nada. Si tiene cambios sin guardar en **Solicitudes**, la tarjeta también avisa: guárdala allí primero. Si un flujo programado usa una solicitud o un entorno que cambiaste, guarda el flujo de nuevo.
- **Límites.** No se admiten archivos adjuntos, credenciales del Llavero, WebSocket, Socket.IO, MQTT ni gRPC. Con OAuth 2.0 usa credenciales de cliente si el flujo se ejecuta en segundo plano.

Para editar los campos en el propio flujo, **Separar de la colección** copia una solicitud simple, sin scripts ni autorización. **Los valores del entorno y las variables se guardan con el flujo en texto plano en esta Mac.** Al compartirlo no se incluyen, y los scripts llegan desactivados.

### Conectar servicios

Cada tarjeta muestra las variables que necesita o las que faltan. Selecciona el paso para ver dónde se usa cada nombre y qué otros pasos consumen sus resultados. En un paso HTTP, **Usar una solicitud de** trae una [solicitud completa de tus colecciones](#usar-solicitudes-de-tus-colecciones).

1. Escribe `{{baseUrl}}/usuarios/{{id}}` en el destino HTTP. Para Bash, usa por ejemplo `"$CUYMAN_VAR_id"`. La detección de Bash reconoce referencias escritas literalmente con el prefijo `CUYMAN_VAR_`.
2. En **Variables del paso** asigna a `baseUrl` un valor fijo o una copia del entorno, la colección o las variables globales. Los cambios posteriores en el entorno no modifican la copia.
3. En `id` elige un paso anterior y **Campo JSON → Elegir en JSON**. Despliega los objetos o listas y marca los campos. También puedes escribir una ruta como `cliente.id`, usar el código de estado o elegir la salida de texto.

### Elegir campos de una respuesta

1. Conecta **Listar usuarios** con **Consultar usuario**. En el segundo servicio puedes usar una URL como `{{baseUrl}}/usuarios/{{id}}`.
2. Selecciona el primer paso y pulsa **Probar servicio**. Se envía una solicitud HTTP real sin guardar el flujo, ejecutar las demás tareas ni activar cron. Para probar varios servicios encadenados, pruébalos en orden. Las muestras de prueba se mantienen temporalmente en memoria y se descartan al cambiar de flujo o recargar la página.
3. Abre `usuarios`, despliega `[0]` y marca `id`. Puedes seleccionar varios campos, elegir el destino y asignar cada uno a una variable existente. También puedes crear parámetros de URL y cabeceras HTTP. Evita poner credenciales en la URL.
4. Pulsa **Vincular campos** y **Guardar**. En cada ejecución, el destino recibe los valores de la respuesta nueva. Los índices se refieren a posiciones en la lista.

![Selección de id y ciudad en la primera fila de una lista JSON](docs/campos-json.png)

Usa **Ver JSON** en el paso o **Ver JSON y vincular campos** en el historial para reutilizar una respuesta guardada sin repetir la petición. Si desactivaste **Guardar cuerpos en el historial**, usa una prueba individual. Los valores de claves sensibles habituales se ocultan en el selector. El flujo usa la respuesta real al ejecutarse.

Solo se ofrecen pasos presentes en todas las rutas que llegan al destino. Puedes guardar un flujo incompleto sin horario. Antes de ejecutar o programar, completa las asignaciones. Si en ejecución falta un campo JSON se toma la rama de error sin enviar la solicitud de destino.

Para el paso inmediatamente anterior puedes usar `{{previousStatus}}` y `{{previousOutput}}` en HTTP, o `"$CUYMAN_PREVIOUS_STATUS"` y `"$CUYMAN_PREVIOUS_OUTPUT"` en Bash. El texto transferido se limita a 8192 caracteres. La extracción JSON de HTTP admite respuestas completas hasta 24 MiB acumulados por ejecución.

![Variables vinculadas a un entorno y a un campo JSON del paso anterior](docs/variables.png)

### Condiciones, recuperación y ramas paralelas

Abre **Flujos → Ejemplos**. Cada guía crea una copia editable, sin cron ni notificaciones de macOS. Pulsa **Ejecutar** para probarla con la API local de la app. Elige **Depurar** para avanzar paso a paso.

| Guía | Qué observar |
| --- | --- |
| Decidir con un campo JSON | Cambia la comparación de `activo` de `true` a `false` para probar la otra salida. |
| Recuperar una petición con 401 | El historial muestra el 401, la renovación y la petición original como **Recuperado**. |
| Consultar dos servicios a la vez | Abre el JSON de Eco para ver los campos de las dos respuestas. |
| Reintentos automáticos | B responde 503 una vez. Vuelve a intentarlo tras 500 ms y termina con éxito. |
| Limitar y reintentar ramas | Con dos plazas para tres ramas, B falla una vez con 503. Reejecuta solo B y comprueba que A y C no se repiten. |
| Tres ramas y un paralelo anidado | La rama C reúne dos consultas antes de que se evalúe el resultado de A, B y C. |
| Combinar paralelo, 401 y condición | La rama A renueva su sesión. La unión espera a B y después una condición evalúa `A.ok`. |

Para añadir una decisión, selecciona un paso y pulsa **+ Condición**. Elige **Decidir por código o JSON** para insertar la condición en la salida verde. También puedes arrastrar una salida a un espacio libre y elegir **Condición**. Puedes comparar un código HTTP, un intervalo inclusivo como `500-599`, un tiempo de espera agotado o el valor de una ruta JSON como `datos.0.activo`. Si falta el campo se sigue **No**. Una decisión por sí sola conserva los fallos que ya ocurrieron.

Para recuperar una sesión, selecciona el servicio protegido y pulsa **+ Condición → Renovar token en 401**. Configura el servicio de renovación, sus cabeceras y cuerpo, por ejemplo `{"refresh_token":"{{refreshToken}}"}`. Vincula la variable y escribe el campo que devuelve el token, como `access_token` o `data.access_token`. Usa HTTPS para credenciales reales y revisa los destinos de ambos servicios.

- Solo el 401 activa esa renovación. Tras una respuesta 2xx con token, se repite la solicitud original una vez con `Authorization: Bearer …`. El token recibido se usa en memoria para ese intento. La renovación no guarda su cuerpo en el historial ni modifica el entorno.
- Si el reintento funciona, los siguientes pasos reciben el resultado actualizado de la solicitud original. Si falla, la renovación no devuelve un token válido o el error era otro, se sigue **Otro / fallo**. La recuperación no borra errores de otros pasos.
- **Reintentar tras un error** permite de uno a cinco reintentos cuando se cumple la regla. La espera se duplica hasta un minuto. Antes de habilitar reintentos, asegúrate de que repetir la operación no duplique pagos u otros cambios.

### Ramas paralelas y uniones anidadas

Prueba **Flujos → Ejemplos → Tres ramas y un paralelo anidado**. Pulsa **Ejecutar** y abre el JSON de **Unión de C** y el de **Unión de A, B y C**. El primer resultado describe las consultas internas. El segundo muestra el resultado de C junto con A y B.

1. Selecciona un paso y pulsa **+ Paralelo** para insertar dos servicios y su **Unión**. Los flujos de 0.19 conservan sus ramas A y B.
2. Selecciona la tarjeta **Paralelo** y pulsa **Añadir rama** para crear otra consulta HTTP conectada a la misma unión. Con esa tarjeta seleccionada también puedes usar **+ Bash**. Cada rama tiene un puerto azul y un selector de destino.
3. Pulsa **Anidar** junto a cualquier rama. El nuevo bloque conserva los pasos actuales en su primera rama y añade un servicio en la segunda. Puedes añadir más ramas o volver a anidar dentro del bloque. Cada paralelo tiene su propia unión. Conecta los pasos a la unión de su nivel, sin cruzar ramas.
4. Selecciona cada **Unión** para elegir entre **Funcionan todas las ramas** y **Funciona al menos una**. En ambos casos espera a que terminen todas y continúa una sola vez. La unión interna aporta un resultado a la rama exterior. Un fallo individual queda en el historial incluso si la unión acepta el resultado.
5. En una condición posterior puedes consultar `A.ok`, `C.status` o el resultado global `ok`. Las letras pertenecen a la unión que estás consultando. Para acceder a datos internos, vincula una variable al JSON de la unión interna o a la respuesta del servicio inicial de una de sus ramas.

Cada paralelo conserva al menos dos ramas. Puedes quitar una adicional con la papelera de la rama y revisar los pasos afectados antes de confirmar. Las demás conservan sus letras. El límite del flujo es de 60 pasos, incluidos los paralelos y las uniones. **Ordenar** distribuye las ramas y **Encuadrar** ajusta la vista.

### Reintentos automáticos por rama

En **Flujos → Ejemplos → Reintentos automáticos**, pulsa **Ejecutar** y revisa los intentos de B en el historial. Puedes usar estas opciones también en paralelos anidados.

- En **Paralelo → Reintentos automáticos**, configura de 0 a 20 reintentos adicionales y una espera fija de 0 a 3 600 000 ms. El valor inicial es 0 reintentos y 1000 ms de espera.
- En **Personalizar reintentos** puedes cambiar uno o ambos valores por rama. Un campo vacío hereda el valor común. Con 2 reintentos hay hasta 3 intentos. Con 0 la rama se ejecuta una sola vez.
- **Se repite la rama completa**, incluidos comandos Bash, escrituras y listas. Comprueba que sea seguro repetirlos. La rama mantiene su plaza mientras espera. Los paralelos internos conservan sus aciertos y el reintento del padre no reinicia el presupuesto de los hijos.
- La unión espera el resultado final y aplica su criterio. Si se agotan los intentos, la rama queda disponible para reejecución manual. Los ajustes se incluyen al exportar y se aplican también en cron, CLI y MCP.

### Limitar y reejecutar ramas fallidas

En **Flujos → Ejemplos → Limitar y reintentar ramas**, pulsa **Ejecutar**. La primera petición de B devuelve 503 a propósito. Selecciona **Paralelo → Reejecutar ramas fallidas**. Comprueba que solo aparece B y pulsa **Reejecutar selección**. Al abrir otra copia de la guía podrás repetir la demostración.

- En **Ramas simultáneas**, elige **Todas** (valor inicial), **1 · Secuencial** o un máximo entre 2 y el número de ramas. Cuando termina una rama, la siguiente ocupa la plaza libre. El límite es por nodo y se conserva al compartir el flujo. Se aplica también a cron, la CLI y MCP.
- Cada paralelo anidado usa su propio límite y ocupa una plaza en el padre hasta que termina su rama. Si un paso recorre una lista, la concurrencia de sus elementos se configura por separado. El límite de ramas no es un límite global de peticiones HTTP.
- Abre **Ramas fallidas** en el historial o **Reejecutar ramas fallidas** en el nodo. Elige el paralelo y la ejecución. Puedes repetir todas las pendientes o solo las que marques, incluso si la unión aceptó el resultado con una sola rama correcta.
- **Se repite la rama seleccionada desde su primer paso hasta su unión** con las entradas de esa ejecución. Comprueba que se puedan repetir los envíos, comandos y otros cambios de la rama. Se reutilizan las ramas correctas de paralelos internos. La unión vuelve a calcular su resultado y el reintento termina ahí. No se disparan los servicios posteriores.
- Guarda los cambios antes de reintentar. Puedes variar el límite simultáneo y la política de reintentos. Si cambiaste solicitudes, comandos, conexiones o variables, restaura la configuración original o ejecuta el flujo nuevo. Al detener un reintento, se conservan las ramas pendientes que no terminaron.

Los pendientes de la app y del agente de cron se guardan localmente cifrados, hasta 50 ejecuciones o 24 MiB. Si un paso tiene el registro del cuerpo desactivado, los datos de reintento se mantienen solo en memoria. No se incluyen al exportar el flujo. Las ejecuciones independientes de CLI, MCP y depuración no crean pendientes en la app.

Para la CLI y MCP usa [el ejemplo anidado](ejemplos/Paralelo-anidado.cuyman.flow.json) o [la guía de recuperación de 401](ejemplos/Renovar-401.cuyman.flow.json) con el entorno Local y la API de CuyMan abierta. Si usas un agente de cron anterior a 0.22.0, actualízalo con `cuyman background install` antes de guardar los bloques nuevos.

```sh
cuyman flow run ejemplos/Paralelo-anidado.cuyman.flow.json --env ejemplos/Local.postman_environment.json --outputs
cuyman flow run ejemplos/Renovar-401.cuyman.flow.json --env ejemplos/Local.postman_environment.json --outputs
```

### Ejecutar un servicio por cada elemento de una lista

1. Desde el paso de origen abre **Probar servicio** o **Ver JSON** y elige el destino.
2. Pulsa **Por cada elemento** junto a una lista del JSON. Si la respuesta completa es un array, usa el botón de **Lista raíz**.
3. Selecciona campos de un elemento de ejemplo, asígnalos y pulsa **Vincular campos**. La ruta `usuarios[*].id` usa el ID actual en cada vuelta. Un campo externo como `pagina` se mantiene fijo. Si la lista contiene valores simples, selecciona un elemento directamente.
4. En **Ejecución** elige **Secuencial** para procesar un elemento a la vez o **En paralelo** para abrir varios a la vez. En **Simultáneas** elige un máximo entre 2 y 64 por paso. El modo paralelo propone 4. Los flujos anteriores mantienen el modo secuencial.
5. Puedes ajustar estos controles en el paso de destino. **Probar primero** envía una sola petición con el primer elemento de la muestra. **Ejecutar** procesa la lista completa. Guarda el flujo para usarlo con cron. **Quitar repetición** recupera los índices fijos.

![Consulta de usuarios con dos solicitudes simultáneas](docs/paralelo.png)

Si el array tiene 20 elementos y eliges 3 simultáneas, CuyMan comienza con los tres primeros. Cada vez que termina uno, inicia otro hasta agotar la lista. El máximo de elementos limita el tamaño total de la lista. Elige el modo secuencial cuando importe el orden de las operaciones.

Cada destino admite una lista. Si la lista está vacía, se omite el paso y termina la rama. Si falta, tiene otro tipo o supera el máximo configurable de 1.000 elementos por defecto, se sigue la ruta de error antes de ejecutar el destino. Se puede detener el recorrido en cualquier momento.

Solo se repite el paso seleccionado. Un elemento fallido no interrumpe los demás. Al terminar se toma una única ruta. Si todos funcionaron se usa la última respuesta y se sigue **Éxito**. En caso de fallo se usa el primer error y se sigue **Error**. El historial muestra la posición, duración, resultado y recuentos acumulados. Se mantienen los límites habituales de 200 eventos y 24 MiB. Los avisos de cada recorrido se agrupan por el primer fallo y la primera respuesta lenta.

En paralelo, CuyMan espera a que termine el recorrido antes de avanzar. El último resultado o el primer fallo se seleccionan según la posición original en la lista, aunque las respuestas lleguen en otro orden. La tarjeta muestra cuántos elementos han terminado. El historial distingue la posición del elemento, las ejecuciones en curso y las terminadas.

### Reintentos y recuperación de fallidos

En **Por cada elemento** configura **Reintentos** (0 a 20) y **Espera (ms)** (0 a 3.600.000). Con 2 reintentos y 1.500 ms, CuyMan hará como máximo tres intentos por elemento, esperando 1,5 segundos entre ellos. Al tener éxito, deja de reintentar. El valor inicial es 0. Activa los reintentos solo si repetir la operación es seguro. Un servicio podría haber aplicado un cambio aunque no haya llegado su respuesta.

Cada intento tiene su propio tiempo máximo. Si el servicio falla o supera un umbral marcado como error, el elemento conserva su turno mientras espera. Se respeta el límite de simultáneas. **Detener** cancela también las esperas. Solo los fallos definitivos determinan la ruta de error.

1. Abre **Flujos → Historial de ejecución → Reejecutar fallidos** y elige la ejecución del servicio.
2. Pulsa una fila para ver su posición original, el último error, la duración y el intento. **Solicitud** y **Respuesta** muestran los datos guardados de ese intento. Cada vista se limita a 8192 caracteres y puede omitirse por falta de espacio.
3. En **JSON del elemento**, corrige los datos o completa campos que faltaban. **Formatear** ordena la presentación y **Restaurar** deshace la edición de esa fila. Deja los valores ocultos como `***`. El servicio recibe los campos vinculados y conserva las demás variables de la ejecución original.
4. Marca las casillas que quieras o usa **Seleccionar todos**. Comprueba que sea seguro repetir la operación y pulsa **Reejecutar selección**. CuyMan valida lo seleccionado antes de enviar la primera solicitud. Solo ejecuta ese servicio y respeta la concurrencia, las esperas y los reintentos configurados.

![Una fila corregida y seleccionada entre dos fallos del servicio](docs/editar-fallidos.png)

Las filas que dejes sin marcar siguen pendientes con sus datos anteriores. Sus cambios de edición se descartan al cerrar la ventana. Si una fila enviada vuelve a fallar, conserva el JSON corregido y el último error. El flujo y el array de origen permanecen intactos. Si cambiaste el destino, el comando o los vínculos, CuyMan bloquea el reenvío. Los lotes creados en la versión 0.9 permiten elegir filas y reenviar sus entradas originales, aunque carecen del JSON editable y del detalle por fila.

Por puerto se conservan hasta 50 lotes de fallidos y 24 MiB de entradas. Los lotes se cifran en disco con una clave local en `~/.cuyman/retry-<puerto>.key`. Quien tenga acceso a los dos archivos puede recuperar los valores. La configuración y el historial mantienen su almacenamiento habitual. Si el flujo tiene algún paso con **Guardar cuerpos en el historial** desactivado, los fallidos se conservan solo en memoria mientras siga activo el programador.

#### Editar un campo en lote

1. Marca dos o más fallidos del mismo servicio y ejecución. Pulsa **Editar en lote**.
2. Elige el **Campo JSON** de la lista, por ejemplo `direccion.ciudad`, y comprueba el tipo. Puedes usar texto, número, booleano, nulo o JSON. Para dejar una cadena vacía elige JSON y escribe `""`.
3. Escribe el nuevo valor y compara **Antes** y **Después** por posición. La vista previa parte de tus borradores actuales. **Volver sin aplicar** conserva las ediciones individuales.
4. Pulsa **Aplicar cambios** para actualizar los borradores. Puedes revisar cada JSON, modificar otro campo o desmarcar filas. Solo **Reejecutar selección** envía los elementos que sigan marcados, incluidos los que ya tenían el valor indicado.

![Vista previa del cambio de ciudad para dos de los tres elementos fallidos](docs/editar-en-lote.png)

Si falta un campo en algunas filas, activa **Crear el campo donde falte** para añadirlo a objetos existentes. Si falta el objeto superior o un índice de array, vuelve a la lista para corregir esas filas o desmarcarlas. El selector omite los campos protegidos y los objetos que los contienen. Solo los datos vinculados al servicio afectan a la solicitud.

Para usar la edición en lote en segundo plano actualiza el agente de macOS a la versión 0.11.0 o posterior mediante `cuyman background install`.

### Depurar un flujo

En **Flujos**, selecciona un paso o pasa el ratón por su tarjeta y pulsa el círculo hueco de su borde izquierdo para detenerte ahí. Se vuelve rojo. Abre **Depurar** y revisa las ramas y los comandos antes de iniciar. Los puntos también se pueden cambiar desde el depurador y se conservan durante la sesión de edición.

- La ejecución se pausa antes del primer paso. **Paso a paso** ejecuta el paso actual y pausa antes del siguiente. **Continuar** avanza hasta otro punto de interrupción o el final. **Detener** y cerrar el diálogo cancelan la sesión.
- Inspecciona las variables de entrada, el estado, la salida y la duración de los últimos pasos. Las claves sensibles conocidas aparecen ocultas. La vista recorta las salidas a 4096 caracteres y conserva los últimos 80 resultados en memoria.
- Una lista se procesa como un paso con su concurrencia y reintentos habituales. Se muestran las entradas de los diez primeros elementos. Las pausas no consumen el tiempo de espera del paso.
- El depurador ejecuta una copia temporal sin modificar el horario ni el historial del cron. Las peticiones y comandos son reales. Si hay un cron activo, seguirá funcionando de manera independiente.

### Ejecutar desde un paso

Selecciona la tarjeta de partida y pulsa **Ejecutar desde aquí**. Revisa las respuestas previas, los destinos posibles y los comandos Bash antes de confirmar. Se ejecuta el borrador desde ese nodo siguiendo las rutas de éxito o error, con sus listas y reintentos. Esta acción queda en el historial como **Desde nodo** y conserva el flujo guardado y su horario.

Las entradas que vienen de pasos omitidos se toman de **Probar servicio** o del historial compatible generado desde la versión 0.13.0. Si varios pasos llegan al nodo inicial, `previousStatus` y `previousOutput` usan la respuesta disponible más reciente de sus predecesores directos. Si faltan datos, el cuerpo estaba desactivado o se ocultó un valor necesario, vuelve a probar el servicio de origen antes de continuar. Para usar esta función con cron en segundo plano actualiza el agente con `cuyman background install`.

### Segundo plano en macOS

El agente de tu usuario inicia el cron al entrar en la sesión de macOS después de encender o reiniciar la Mac. Funciona con el navegador, la Terminal y VS Code cerrados. Para la primera instalación, cierra los servidores de CuyMan y la extensión. Si el agente ya está activo puedes actualizarlo con las ventanas abiertas cuando no haya ejecuciones en curso ni fallidos pendientes que solo estén en memoria. Desde la carpeta del proyecto ejecuta lo siguiente.

```sh
node cli.js background install
node cli.js background status
```

Al volver a abrir **Flujos** verás **Segundo plano activo**. El agente usa un socket local privado y mantiene separados los flujos del navegador (4177) y de la extensión (4178). Instala la extensión 0.5.0 o posterior antes de utilizar el agente. Usar versiones anteriores a la vez podría duplicar ejecuciones. Vuelve a ejecutar `install` al actualizar CuyMan o cambiar la ubicación de Node. Para desactivar el inicio automático usa `node cli.js background uninstall`. Se conservan tus datos.

La Mac debe estar despierta y tu sesión iniciada. Los servicios que invoques también deben estar disponibles, incluidas las API de ejemplo que dependen de `cuyman serve`. Se omiten los turnos perdidos y las ejecuciones simultáneas del mismo flujo. Sin el agente o en puertos personalizados, mantén abierto el servidor local.

Los avisos aparecen en CuyMan al iniciar, finalizar, fallar o superar el umbral. Para los avisos del sistema, permite las notificaciones de Editor de Scripts en macOS. CuyMan usa `osascript` y envía solo los nombres y el estado o el tiempo, según el evento.

### Doctor del flujo

Pulsa **Doctor** en el canvas para revisar la configuración sin enviar nada. Por cada variable que falta o está vacía indica en qué entorno la busca y cómo resolverlo:

- Si la guarda un script de otra solicitud, dice cuál es y si está desactivado, si va después o si aún no está en el flujo.
- Si está desactivada en el entorno, o si solo tiene valor en otro.

Tras ejecutar, abre una fila del historial para ver el diagnóstico de lo que se envió: autorización ausente o rechazada, URL que no existe, pruebas fallidas, scripts desactivados, fallos de red o certificados y respuestas lentas. El doctor reconoce los nombres escritos en el script, como `pm.environment.set('token', …)`. No puede reconocer un nombre que el script construye al ejecutarse.

### Ver un flujo en marcha

El borde y la marca de cada tarjeta dicen qué hace el paso o cómo terminó en la última ejecución:

| Color | Significado |
| --- | --- |
| Azul, emitiendo ondas | Se está ejecutando. La tarjeta se ilumina y cuenta los segundos |
| Dorado, emitiendo ondas | Falló y se está reintentando |
| Verde, con ✓ | Terminó bien |
| Dorado | Terminó, pero superó el umbral de respuesta lenta |
| Rojo, con ✕ | Terminó con error |
| Sin color | No se ejecutó la última vez |

**Probar servicio** también ilumina su tarjeta. Si tu sistema tiene activado **Reducir movimiento**, los colores se mantienen sin ondas.

### Historial y datos de cada paso

**Borrar** elimina las ejecuciones del flujo abierto o las de todos los flujos, con sus cuerpos y respuestas. Los fallidos pendientes de reejecutar se conservan salvo que marques la opción. Para quitar una sola, abre una de sus filas y pulsa **Borrar esta ejecución**. No se puede deshacer.

Selecciona una fila del **Historial de ejecución** para ver la llamada como una solicitud normal: dirección, estado, tiempo y tamaño, con pestañas para el cuerpo, los parámetros, las cabeceras, las pruebas y la consola. **Abrir solicitud** la abre en el editor si viene de una colección. En la fila del flujo, **Respuestas de los pasos** las reúne todas. El detalle incluye también el origen manual o cron, zona horaria, inicio, fin, duración, umbral, rama tomada y resultado. Las filas del flujo agrupan los pasos de la ejecución. Las filas HTTP incluyen URL, método, cabeceras, cuerpos, estado y bytes. Para Bash se muestran directorio, comando, salida estándar, errores y código de salida. Puedes descargar el registro como JSON o [exportarlo a Markdown](#exportar-resultados-para-un-agente).

Los flujos y las últimas 200 entradas se almacenan por puerto en `~/.cuyman/flows-<puerto>.json` con permisos de lectura y escritura para tu usuario. Los detalles conservan hasta 24 MiB en total. La salida Bash se limita a 8192 caracteres por canal. En el historial se enmascaran claves sensibles habituales, pero puede haber otros secretos. Puedes desactivar **Guardar cuerpos en el historial**. Los datos necesarios para ejecutar los pasos se guardan en texto plano.

## Agentes y servicios

Abre **Agentes** en la barra superior. Las cinco herramientas, **Mapa**, **Impacto**, **Desde código**, **Skills** y **Permisos MCP**, funcionan localmente con código propio y sin paquetes de Postman. No es necesario tener un modelo de IA para usar el mapa, el análisis ni el generador.

### Mapa e impacto

1. En **Mapa**, selecciona una colección, una variable o un paso. Las tarjetas de la izquierda muestran entradas y las de la derecha, consumidores y salidas. Pulsa una tarjeta para recorrer el mapa. Se incluyen solicitudes guardadas y flujos locales con los borradores del canvas.
2. Selecciona una solicitud HTTP y pulsa **Ver impacto**. Pega una muestra anterior, por ejemplo `{"usuario":{"id":1}}`, y una nueva como `{"usuario":{"id":"1"}}`. Pulsa **Analizar impacto**. Si tienes la respuesta abierta en la pestaña de la solicitud guardada, puedes aprovecharla como muestra.
3. **Guardar estructura** conserva las rutas y los tipos solo durante la sesión. Vuelve a enviar la petición y compara la nueva respuesta con la estructura guardada. **Olvidar estructura** la elimina.

El análisis estima efectos posibles. Usa conexiones, condiciones JSON, recorridos de listas, referencias a variables y lecturas sencillas en scripts como `pm.response.json().usuario.id`. Informa de ausencias y cambios de tipo y separa las referencias directas de los pasos posteriores. Agrupa las claves de todas las filas de un array. Una lista vacía puede sugerir ausencias y una clave ausente en una sola fila puede pasar inadvertida. Las coincidencias por nombre de variable o método y URL sin parámetros son aproximadas. El análisis estático no puede seguir todas las expresiones JavaScript ni verificar un contrato completo.

### Crear una colección desde código

En **Desde código** elige una carpeta o archivos. Revisa la lista con archivo y línea, desmarca lo que quieras excluir y configura la URL base. **Crear colección** guarda las solicitudes sin enviarlas. También puedes generar un JSON importable desde la terminal.

```sh
cuyman discover ./src --base-url http://127.0.0.1:8080 > servicios.postman_collection.json
```

Se buscan rutas literales de controladores Spring Boot (Java y Kotlin), NestJS, Express y FastAPI. Por ejemplo, `@GetMapping("/usuarios/{id}")` genera `GET {{servicioUrl}}/usuarios/:id` y un parámetro de ruta con valor de ejemplo `{{ruta_id}}`. Comprueba prefijos globales, montajes entre archivos, rutas calculadas, cuerpos y autenticación. Las variables de entorno tienen prioridad sobre las de la colección. El analizador no ejecuta el proyecto. El límite es de 1000 archivos, 512 KB por archivo y 10 MB en total.

### Instalar habilidades

**Skills** instala [cuyman-discover](skills/cuyman-discover/SKILL.md), [cuyman-impact](skills/cuyman-impact/SKILL.md) y [cuyman-verify](skills/cuyman-verify/SKILL.md) en `~/.codex/skills`, `~/.claude/skills` o `~/.agents/skills` según tu elección. Se conservan los archivos existentes que difieran. Abre una sesión nueva del agente. La instalación no modifica su configuración de MCP ni instala la CLI.

### Permisos MCP

Conecta cada cliente a su propio proceso y elige su nombre al iniciarlo. El argumento `--require-policy` bloquea los envíos incluso si todavía no existe un archivo de permisos.

```sh
cuyman mcp --agent qa --require-policy --dir ./ejemplos
```

1. Abre **Permisos MCP**. Para probar la API local, indica el agente `qa`, método `GET`, URL `http://127.0.0.1:4177/api/usuarios/1`, entorno vacío y 15 minutos. Pulsa **Activar y conceder**.
2. En ese cliente usa `cuyman_request` con `{"url":"http://127.0.0.1:4177/api/usuarios/1"}`. Comprueba la auditoría y pulsa **Revocar**. La próxima petición quedará bloqueada. Si usas un archivo de entorno, indica su nombre exacto en el permiso y en la llamada.
3. **Bloquear todo** revoca todos los permisos tras la confirmación. Los cambios se aplican a nuevos envíos, incluidos pasos y reintentos. No cancelan operaciones ya enviadas.

Los servidores sin `--require-policy` conservan el comportamiento anterior hasta que concedas el primer permiso o bloquees todo. Desde ese momento el modo protegido se aplica a los servidores MCP de esta versión del mismo usuario. Reinicia los procesos de versiones anteriores. El modo protegido bloquea scripts y Bash, exige una coincidencia de agente, archivo de entorno, método y URL exacta sin parámetros de consulta ni fragmentos, y permite de 1 a 1440 minutos. Solo acepta HTTPS o HTTP de bucle local y cabeceras de entrada `Accept`, `Accept-Language` y `Content-Type`. Las operaciones de lectura del catálogo siguen disponibles.

Para usar una credencial Bearer, configura por separado la variable de proceso `CUYMAN_AGENT_TOKEN_LECTURA` en el servidor MCP y escribe solo el alias `LECTURA` al conceder acceso a un servicio de confianza. El servidor inyecta el token al enviar. Por precaución, en ese modo descarta el cuerpo y las cabeceras de respuesta, incluso para los pasos posteriores. Usa credenciales de alcance mínimo y evita compartir el entorno del servidor con otros procesos.

La política y la auditoría residen en `~/.cuyman/agents`. El registro contiene fechas, identificadores, decisiones, origen, método, estado y tiempos, sin cuerpos ni tokens. La interfaz muestra hasta 60 eventos recientes. El nombre del agente identifica la configuración del proceso. No autentica a usuarios del sistema operativo. La política se limita al transporte MCP y no restringe la app interactiva, el cron, la CLI directa ni otras herramientas con acceso a la máquina.

## Terminal

Usa el parche de seguridad más reciente de una rama LTS compatible de Node.js. En macOS, si instalaste la app en Aplicaciones, puedes usar su versión de Node en esta terminal con `export PATH="/Applications/CuyMan.app/Contents/MacOS:$PATH"`. Ejecuta `node -v` para comprobarlo. El agente de cron y el servidor MCP conservan la ruta del ejecutable con el que se registraron. Para cambiarla, vuelve a instalar el agente con `cuyman background install` y registra de nuevo el MCP con el ejecutable elegido.

Después de instalar las dependencias, ejecuta `node cli.js --help`. Para tener `cuyman` en tu PATH puedes usar `npm link --ignore-scripts` en esta carpeta. Las peticiones a otras APIs funcionan sin abrir CuyMan. Para los ejemplos locales inicia `cuyman serve` y abre otra terminal en el proyecto. `serve` acepta `--port` y, en macOS, `--open` para abrir el navegador. La CLI muestra sus mensajes en español.

```sh
cuyman GET http://127.0.0.1:4177/api/uuid
cuyman POST http://127.0.0.1:4177/api/eco -H 'X-Prueba: hola' -d '{"id":1}'
cuyman POST http://127.0.0.1:4177/api/eco -F titulo=demo -F archivo=@README.md
cuyman PUT http://127.0.0.1:4177/api/eco --body-file README.md -H 'Content-Type: text/markdown'
cuyman list ejemplos/Pruebas.postman_collection.json
cuyman run ejemplos/Pruebas.postman_collection.json \
  -r 'Peticiones asíncronas' -e ejemplos/Local.postman_environment.json --scripts --json
cuyman export GET '{{baseUrl}}/uuid' > mi-api.postman_collection.json
```

`run` ejecuta la colección en orden. Selecciona una solicitud con `-r` o una carpeta con `--folder`. Usa `--scripts` para código revisado o `--skip-scripts` para omitirlo. En una petición individual puedes pasar archivos JavaScript con `--pre` y `--test`. Las variables de `--var clave=valor` prevalecen sobre el entorno. Los cambios de variables duran esa ejecución.

`--json` produce un informe apto para automatización. Sin esa opción, redirige la salida de una petición individual para guardar los bytes de respuesta. Un estado HTTP de 400 o superior, una prueba fallida o un error de ejecución producen el código de salida 1. Los errores de argumentos o configuración devuelven 2 y la cancelación devuelve 130. Usa `--fail-fast` para detener la colección al primer fallo.

### Repetir una colección en la terminal

```sh
cuyman run mi-api.postman_collection.json --folder Pedidos --iteration-data pedidos.csv --scripts --junit informe.xml
cuyman run mi-api.postman_collection.json --iterations 5 --delay-ms 200 --skip-scripts
```

| Opción | Función |
| --- | --- |
| `--folder carpeta` | Ejecuta solo esa carpeta, por nombre o con su ruta, como `"Pedidos / Envíos"` |
| `--iterations N` | Repite la colección, de 1 a 1000 veces |
| `--iteration-data archivo` | Usa un CSV o JSON. Cada fila es una iteración y sus columnas son variables |
| `--delay-ms N` | Espera entre solicitudes, hasta 60000 ms |
| `--junit archivo.xml` | Guarda un informe JUnit para GitHub Actions, GitLab, Jenkins u otro CI |

La CLI usa la [autorización](#autorización) de la colección. En OAuth 2.0 admite credenciales de cliente y contraseña. El inicio de sesión en el navegador solo funciona en la app. Las credenciales literales del archivo se omiten: usa variables y pásalas con `--var` o con el entorno.

### Redirecciones y red en la terminal

La CLI devuelve las respuestas 3xx tal como llegan. Añade `-L` para seguirlas. Los **Ajustes** de cada solicitud de una colección tienen prioridad. Las cookies se comparten entre las solicitudes de una misma ejecución de `run`, y `--no-cookies` lo desactiva.

```sh
cuyman -L https://api.ejemplo.com/entrar
cuyman run mi-api.postman_collection.json --cacert ca.pem --cert cliente.pem --key cliente.key
cuyman --proxy http://proxy.empresa.com:8080 https://api.ejemplo.com
```

| Opción | Función |
| --- | --- |
| `--proxy URL` | Envía por ese proxy, salvo los servidores de `NO_PROXY` |
| `--proxy system` | Usa las variables de proxy o la configuración de macOS |
| `--cacert archivo.pem` | Confía también en esa autoridad de certificación |
| `--cert archivo` y `--key archivo` | Certificado de cliente en PEM, `.p12` o `.pfx`. La frase de paso se lee de `CUYMAN_CERT_PASSPHRASE` |
| `-k`, `--insecure` | Acepta cualquier certificado. Úsalo solo en pruebas |

Las opciones de la tabla también valen para `cuyman flow`, `cuyman load` y `cuyman mcp`.

### Ejecutar flujos desde la terminal

Con la app abierta en el puerto 4177 o `cuyman serve` en otra terminal, prueba el flujo que genera un UUID y se lo pasa al siguiente servicio.

```sh
cuyman flow list --dir ejemplos
cuyman flow describe ejemplos/UUID.cuyman.flow.json
cuyman flow run ejemplos/UUID.cuyman.flow.json --json --outputs
```

Para un flujo guardado, usa su ID o su nombre exacto si es único. Por ejemplo, `cuyman flow run "Monitor de API" --var region=lima`. El puerto predeterminado de los flujos guardados es 4177. Agrega `--port 4178` para los de VS Code. Los archivos compartidos también admiten la forma corta `cuyman run archivo.cuyman.flow.json`.

- `describe` muestra los pasos, las rutas de éxito y error y las variables pendientes. Para completar valores usa `-e entorno.postman_environment.json` o repite `--var clave=valor`. Las variables explícitas tienen prioridad sobre el entorno y los valores fijos. Los enlaces a pasos anteriores y las variables automáticas se conservan.
- `run` realiza una sola ejecución con las ramas, iteraciones, límites de concurrencia y reintentos del flujo. Puede modificar datos en los servicios de destino. Deja intactos el horario, el historial y la cola de fallidos de la app.
- `--json` incluye estado, tiempos y resultados por paso. Si hay más de 500 registros conserva los 250 primeros y los 250 últimos. `--outputs` agrega cuerpos HTTP y salida estándar de Bash cuando el paso permite registrarlos. Puede incluir datos sensibles y se limita a 131 072 caracteres en total.
- Si el flujo usa solicitudes de colección con scripts, elige `--scripts` para ejecutarlos o `--skip-scripts` para omitirlos.
- Si alguna rama contiene Bash, revisa los comandos en el archivo o en el editor antes de añadir `--allow-bash`.

## MCP para Codex y otros clientes

`cuyman mcp` inicia un servidor local por entrada y salida estándar. Lee los JSON de `ejemplos` por defecto. Para registrar solo el catálogo de ejemplos en Codex, desde la raíz del proyecto y tras revisar sus scripts, ejecuta lo siguiente.

```sh
codex mcp add cuyman -- "$(command -v node)" "$PWD/cli.js" mcp --dir "$PWD/ejemplos" --allow-scripts
codex mcp get cuyman
```

Para otros clientes usa el ejecutable `node` y los argumentos `["/ruta/CuyMan/cli.js","mcp","--dir","/ruta/colecciones"]`. Mantén `cuyman serve` abierto si las solicitudes usan la API de ejemplo del puerto 4177.

| Herramienta | Función |
| --- | --- |
| `cuyman_list` | Lista colecciones, entornos y archivos de flujo disponibles |
| `cuyman_context` | Devuelve nodos y relaciones de una colección, un flujo o ambos sin ejecutarlos |
| `cuyman_impact` | Recibe las mismas fuentes, un ID `source` del mapa y muestras de texto JSON `before` y `after` |
| `cuyman_describe` | Muestra nombres, métodos y número de scripts |
| `cuyman_request` | Envía una petición con cabeceras, variables y cuerpo, formulario (`form`) o un archivo en base64 (`file`) |
| `cuyman_run` | Ejecuta una solicitud, una carpeta (`folder`) o la colección en orden, con `iterations` o una fila de `data` por vuelta |
| `cuyman_export_postman` | Devuelve JSON v2.1 sin enviar la solicitud |
| `cuyman_list_flows` | Lista los archivos compartidos y, con permiso, los flujos guardados |
| `cuyman_describe_flow` | Muestra pasos, conexiones y variables pendientes sin ejecutar |
| `cuyman_run_flow` | Ejecuta el flujo una vez y devuelve el informe por paso |

Por defecto, MCP solo admite flujos del directorio configurado. Para probarlo, llama a `cuyman_run_flow` con `{"flow":"UUID.cuyman.flow.json","includeOutput":true}`. Puedes indicar `variables`, `environment` y `timeout` en segundos. La salida de los servicios se omite por defecto. Si las solicitudes del flujo tienen scripts, envía `scripts:false` para omitirlos, o `scripts:true` en un servidor iniciado con `--allow-scripts`.

Para dar acceso a los flujos guardados, agrega `--saved-flows` al comando del servidor. Usa `--saved-flows --port 4178` para los de VS Code. Esto permite ejecutar flujos con sus valores locales. Bash requiere tanto `--allow-bash` al iniciar el servidor como `"bash":true` en cada llamada. Habilítalo únicamente con catálogos y clientes de confianza. Reinicia la conexión MCP tras actualizar el servidor o cambiar los permisos.

El catálogo admite archivos regulares `.postman_collection.json`, `.postman_environment.json` y `.cuyman.flow.json` del directorio configurado. Los adjuntos MCP llegan en `form` con `key`, `filename` y `base64`. Los scripts de una colección requieren `--allow-scripts` en el servidor y `scripts: true` en la llamada. Usa `scripts: false` para omitirlos. Tanto los scripts como las solicitudes pueden contactar servicios de tu red. Las respuestas y registros pueden contener secretos. `redirects: true` en `cuyman_request` y `cuyman_run` sigue las redirecciones, y con permisos activos cada salto necesita el suyo. El límite combinado de los cuerpos devueltos a MCP es de 131 072 caracteres por ejecución.

## Visual Studio Code para Mac

1. En la barra superior de CuyMan abre **VS Code → Instalar en VS Code**. El instalador usa la aplicación de la carpeta `/Applications`.
2. También puedes [descargar CuyMan.vsix](https://github.com/0sw2ld0/CuyMan/raw/main/dist/CuyMan.vsix) y usar **Extensiones → Instalar desde VSIX** en el editor.
3. En un espacio de confianza abre la paleta con ⌘⇧P y ejecuta **CuyMan: Abrir cliente HTTP**. También puedes seleccionar una URL y abrirla desde el menú contextual. La petición espera a que pulses **Enviar**. Si VS Code no está en español, los comandos se llaman **CuyMan: Open HTTP client** y **CuyMan: Open selected URL in CuyMan**.

Al abrir una versión nueva de la app instalada en Mac, CuyMan consulta en segundo plano la versión de `cuycoders.cuyman` en el perfil predeterminado de Visual Studio Code. Esto funciona tanto al reiniciar después de una actualización como al reemplazar la app desde el DMG. Si la extensión está instalada y es anterior, CuyMan aplica el VSIX incluido en la app y verifica el resultado. Si la desinstalaste o ya tienes una versión igual o posterior, la deja como está.

Si VS Code estaba abierto, recarga su ventana para usar la nueva versión. Si falla la actualización, CuyMan lo indica y vuelve a intentarlo en el siguiente inicio. También puedes reintentar desde **VS Code → Instalar en VS Code**. En otros perfiles y editores usa la instalación manual del VSIX.

El [plugin](vscode/README.md) incluye su propio servidor en el puerto local 4178. Usa la exportación e importación de Postman para compartir datos entre la app y el editor. Si importas el entorno de ejemplo del navegador en VS Code, ajusta `baseUrl` al puerto 4178.

## Datos y límites

- El navegador guarda las colecciones, entornos, variables globales y preferencias en texto plano. El historial dura la sesión de la página y conserva hasta 60 solicitudes.
- Las variables con `{{nombre}}` se resuelven por prioridad local, datos de la iteración, entorno activo, colección y globales. Las variables locales duran un envío individual o una ejecución de colección. Los scripts pueden leer y cambiar variables e incorporarlas a la solicitud. Ejecuta solo código de confianza.
- Las contraseñas y tokens literales de **Autorización** se excluyen al guardar y exportar, también en carpetas y colecciones. Las cabeceras, los cuerpos, los scripts y las variables de entorno pueden contener secretos. Revisa los archivos antes de compartirlos. El código generado contiene valores resueltos y credenciales activas, y representa la configuración anterior a los scripts.
- El servidor escucha en `127.0.0.1` y comprueba origen y token de sesión para el envío, los scripts y la instalación. Puede acceder a tu red local. Verifica el destino de las solicitudes importadas.
- Se admiten GET, POST, PUT, PATCH, DELETE, HEAD y OPTIONS por HTTP o HTTPS. Las redirecciones se siguen en la app, hasta 10, y se pueden desactivar. Hay cancelación y un tiempo de espera ajustable de 1 a 120 segundos en **Preferencias**.
- El límite de configuración o envío JSON es 2 MiB, el de respuesta es 8 MiB ya descomprimida y el de archivo de importación es 5 MiB, sujeto a la cuota del navegador. El visor formatea JSON de hasta 512 KiB. Para números de alta precisión revisa la vista original.

## Auditorías de seguridad

[GitHub Actions](https://github.com/0sw2ld0/CuyMan/actions/workflows/security.yml) ejecuta los controles a diario a las 07:17 de Lima, con cada envío a `main`, en las propuestas de cambio y bajo demanda con **Run workflow**.

- **Paquetes npm.** El análisis incluye el árbol de producción y desarrollo del archivo de bloqueo. Una vulnerabilidad desde gravedad baja hace fallar el control. También se ejecuta la suite de pruebas.
- **Node.js para macOS.** El control lee la versión de [macos/build.sh](macos/build.sh) y comprueba los [avisos de Node.js](https://github.com/nodejs/security-wg/blob/main/vuln/core/index.json), los [parches de seguridad de la rama](https://nodejs.org/dist/index.json) y el [fin de soporte](https://github.com/nodejs/Release/blob/main/schedule.json). No inspecciona el Node instalado por cada usuario ni el de VS Code. Los resultados de `main` se publican en [Code scanning](https://github.com/0sw2ld0/CuyMan/security/code-scanning). Si falla una fuente, el control falla y las alertas anteriores se conservan.
- **Dependabot.** Consulta [las alertas del repositorio](https://github.com/0sw2ld0/CuyMan/security/dependabot). Las correcciones de seguridad y las actualizaciones semanales de npm y GitHub Actions se proponen para revisión. No hay fusión automática.

Para reproducir las comprobaciones desde la raíz usa una versión actualizada de Node.js y ejecuta lo siguiente.

```sh
npm ci --ignore-scripts
npm audit --include=dev --audit-level=low
npm run audit:node
npm test
```

Si aparece una alerta de Node.js, sigue la [guía de compilación para macOS](macos/README.md#compilar) para actualizar la versión y la suma SHA-256. Repite la auditoría antes de distribuir una nueva compilación.

## Desarrollo

Para publicar una versión estable de la app, el DMG y la extensión de VS Code, sigue la [guía de despliegue](DESPLIEGUE.md). Los cambios de cada versión están en el [registro de cambios](CHANGELOG.md).

```sh
npm run lint
npm test
npm run test:e2e
npm run vsix
```

`npm run lint` revisa el código con ESLint y el CI lo ejecuta antes de las pruebas. Las reglas de [eslint.config.js](eslint.config.js) solo buscan errores, no imponen estilo. El formato se define en [.prettierrc.json](.prettierrc.json). El CI también ejecuta `npm run format:check`, que lista los archivos que no lo cumplen. Ejecuta `npm run format` antes de hacer un commit para reescribirlos. Las pruebas usan `node:test` y un puerto temporal local.

La interfaz escribe todo el HTML con la plantilla `` html`…` `` de [public/html.js](public/html.js), que escapa cada valor interpolado. Para unir listas usa `joinHtml`, y `raw` solo para marcado fijo escrito en el código, nunca para datos. La regla `cuyman/html-template` de [tools/eslint-html.js](tools/eslint-html.js) rechaza el HTML armado con texto y las asignaciones a `innerHTML` que no usen la plantilla. Las pruebas de interfaz activan un detector que falla si se escapa marcado propio por error o si un texto se escapa dos veces, y [e2e/security.spec.js](e2e/security.spec.js) comprueba que nombres, comandos y respuestas con HTML se muestran como texto.

`npm run test:e2e` abre la interfaz en un navegador con [Playwright](playwright.config.js) y recorre lo que hace una persona: enviar solicitudes, guardar, ejecutar scripts, crear, ejecutar e importar flujos, y lanzar una prueba de carga con sus colores en el canvas. Las pruebas están en [e2e/](e2e). Arrancan su propio servidor en el puerto 4191 con [e2e/server.js](e2e/server.js), que guarda los datos en una carpeta temporal y la borra al terminar, sin avisos de macOS ni cambios en VS Code. En tu Mac usan Google Chrome. Si no lo tienes, ejecuta `npx playwright install chromium` y lanza las pruebas con `CI=1 npm run test:e2e`. El CI las ejecuta con Chromium en un trabajo aparte. Si una falla, `npx playwright show-trace` abre la traza guardada en `test-results/`. El empaquetado usa Python 3 y los paquetes instalados según `package-lock.json`. El archivo generado se guarda en `dist/CuyMan.vsix`.

| Código | Función |
| --- | --- |
| `server.js`, `http.js`, `demo.js` | Cliente HTTP y API de prueba |
| `preview.js`, `public/response-view.js` | Vista previa aislada, tipos de respuesta y búsqueda |
| `live.js`, `live-ws.js`, `live-io.js`, `live-mqtt.js`, `live-grpc.js` | Conexiones en vivo: control común y un archivo por protocolo |
| `public/live.js`, `public/live-view.js`, `public/socket.js` | Eventos SSE y conexiones en vivo: lectura y lista de mensajes |
| `public/session.js`, `public/live-editor.js` | Datos de cada protocolo, cómo se preparan y sus pestañas del editor |
| `public/codegen.js` | Código en JavaScript, Python y Java |
| `public/dynamic.js`, `public/autocomplete.js` | Datos de prueba y sugerencias de variables |
| `public/graphql.js`, `public/graphql-explorer.js` | Esquema de GraphQL y su explorador |
| `cookies.js`, `network.js`, `public/network.js` | Cookies, proxy y certificados, y sus diálogos |
| `authorization.js`, `public/auth.js`, `public/auth-editor.js` | Firmas y tokens, tipos y herencia de la autorización, y su formulario |
| `public/tree.js`, `public/app-tree.js` | Carpetas de una colección y panel lateral |
| `public/run-steps.js`, `public/run-data.js`, `public/run-report.js` | Orden de una ejecución, datos CSV o JSON e informe JUnit |
| `public/collection-runner.js` | Ventana para ejecutar una colección |
| `cli.js`, `mcp.js`, `client.js`, `flow-client.js` | Terminal, servidor MCP y ejecución compartida |
| `workflows.js` | Programador, historial y avisos |
| `public/flows.js` | Vista de flujos: estado, borradores, guardar y ejecutar |
| `public/flow-canvas.js`, `public/flow-steps.js` | Dibujo del canvas y edición de pasos y ramas |
| `public/flow-inspector.js` | Panel del paso, variables y prueba del servicio |
| `public/workspace.js`, `public/workspace-dialog.js`, `public/redact-request.js` | Compartir e importar el espacio de trabajo y ocultar datos privados |
| `public/flow-doctor.js`, `public/flow-call.js` | Doctor del flujo y vista de cada llamada del historial |
| `flow-request.js`, `public/flow-requests.js` | Solicitudes de colección como pasos de un flujo |
| `public/flow-history.js`, `public/flow-sharing.js` | Historial, reintentos, cron, compartir e importar flujos |
| `public/flow-labels.js` | Textos y etiquetas del canvas |
| `public/html.js` | Plantillas HTML que escapan los valores |
| `scheduler.js`, `background.js`, `public/flow-vars.js` | Agente de macOS y dependencias de variables |
| `public/flow-json.js` | Pruebas individuales, explorador JSON y selección de campos |
| `public/model.js`, `public/transport.js` | Solicitudes, archivos, cURL y formatos de Postman |
| `public/app.js` | Arranque, pestañas, datos locales y envío |
| `public/app-editor.js`, `public/app-response.js` | Editor de la solicitud y panel de respuesta |
| `public/app-actions.js`, `public/app-library.js` | Acciones de los botones, colecciones, entornos y exportación |
| `public/app-updates.js` | Actualizaciones y extensión de VS Code |
| `scripts.js`, `script-worker.js` | Intérprete aislado y funciones de compatibilidad |
| `vscode/`, `vscode.js` | Extensión y su instalador |
| `public/i18n.js`, `public/en-*.js` | Idioma de la interfaz y diccionarios en inglés |
| `public/testing.js`, `public/generate-tests.js`, `public/load-plan.js` | Generar pruebas y formulario de carga |
| `load-runner.js`, `load-session.js`, `flow-load.js` | Pruebas de carga de solicitudes y flujos |
| `public/tools.js`, `public/mock-capture.js`, `mock.js`, `debug.js`, `vault.js` | Llavero, comparador, servidor simulado y depurador |
| `public/agents.js`, `public/context.js`, `public/discovery.js` | Agentes, mapa de contexto y rutas desde código |
| `agent-tools.js`, `agent-access.js` | Skills, análisis de proyectos y permisos MCP |
| `openapi.js`, `response-contract.js` | Importación OpenAPI y Swagger y respuestas del contrato |
| `flow-share.js`, `public/flow-format.js` | Archivos `.cuyman.flow.json` |

Los textos de la interfaz se escriben en español con `t('…')` de [public/i18n.js](public/i18n.js). El texto en español es la clave y su traducción va en el diccionario que corresponda: [en-app.js](public/en-app.js), [en-flows.js](public/en-flows.js), [en-tools.js](public/en-tools.js) o [en-server.js](public/en-server.js). Un texto sin traducción se muestra en español. `npm test` comprueba que cada texto tenga su traducción y conserve las mismas variables entre llaves.

## Licencia

El código se distribuye con la [licencia MIT](LICENSE). Cuyturo es la mascota de CuyMan. Las dependencias mantienen sus respectivas licencias.
