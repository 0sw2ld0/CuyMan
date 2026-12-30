// Traducciones al inglés: clave en español, valor en inglés. Ver public/i18n.js.
// Mensajes del servidor: errores, historial de flujos, avisos de macOS, importación, mock, depurador y agentes.
export const en = {
  // server.js
  'Acción desconocida.': 'Unknown action.',
  'Origen inválido': 'Invalid origin',
  'Sesión inválida. Recarga CuyMan.': 'Invalid session. Reload CuyMan.',
  'Abre la prueba desde CuyMan.': 'Open the test from CuyMan.',
  'Abre Agentes desde CuyMan.': 'Open Agents from CuyMan.',
  'El documento supera 5 MiB.': 'The document exceeds 5 MiB.',
  'Abre CuyMan para usar esta herramienta.': 'Open CuyMan to use this tool.',
  'Abre Flujos desde CuyMan.': 'Open Flows from CuyMan.',
  'Ya estás en VS Code.': "You're already in VS Code.",
  'Formulario incompleto.': 'Incomplete form.',
  'Ruta desconocida': 'Unknown route',

  // workflows.js: estados, historial y avisos de macOS
  Recuperado: 'Recovered',
  Inicio: 'Start',
  Finalizado: 'Finished',
  'Finalizado con error': 'Finished with errors',
  Cancelado: 'Canceled',
  Omitido: 'Skipped',
  'Servicio lento': 'Slow service',
  'URL inválida': 'Invalid URL',
  'macOS no pudo enviar el aviso. Revisa los permisos de notificaciones.':
    "macOS couldn't send the notification. Check your notification permissions.",
  'Cron requiere cinco campos, por ejemplo 0 9 * * 1-5.': 'Cron needs five fields, for example 0 9 * * 1-5.',
  'Revisa la expresión cron y la zona horaria.': 'Check the cron expression and the time zone.',
  'Indica el nombre del flujo.': 'Enter the flow name.',
  'Cada flujo admite entre 1 y 60 pasos.': 'Each flow allows 1 to 60 steps.',
  'Programación inválida.': 'Invalid schedule.',
  'El tiempo por paso debe ser de 1 a 3600 segundos.': 'The time per step must be 1 to 3600 seconds.',
  'Paso inválido o duplicado.': 'Invalid or duplicate step.',
  'Revisa el comando de {name}': 'Check the command in {name}',
  'El directorio de trabajo debe ser una ruta absoluta.': 'The working directory must be an absolute path.',
  'El umbral debe ser un número entero de milisegundos. Usa 0 para desactivarlo.':
    'The threshold must be a whole number of milliseconds. Use 0 to turn it off.',
  'Revisa la solicitud de {name}': 'Check the request in {name}',
  'Usa un objeto JSON de cabeceras con valores de texto.': 'Use a JSON object of headers with text values.',
  'Tipo de paso desconocido.': 'Unknown step type.',
  'Conecta dos o más ramas independientes con claves A, B, C…':
    'Connect two or more independent branches with keys A, B, C…',
  'El flujo contiene un ciclo. Usa cron para repetirlo.': 'The flow contains a loop. Use cron to repeat it.',
  'Falta el paso inicial o el destino de una conexión.': 'The start step or a connection target is missing.',
  'Conecta todos los pasos con el inicio o elimina los que no uses.':
    "Connect every step to the start or delete the ones you don't use.",
  'Revisa la lista de origen y el máximo de elementos.': 'Check the source list and the maximum number of items.',
  'Faltan variables: {keys}': 'Missing variables: {keys}',
  'Tiempo de espera agotado.': 'Timed out.',
  'No se pudo renovar la sesión. Revisa el servicio y la ruta JSON del token.':
    "Couldn't renew the session. Check the service and the token's JSON path.",
  'Token renovado para el reintento': 'Token renewed for the retry',
  'Espera completada': 'Wait completed',
  'Ejecuta la recuperación desde el servicio original.': 'Run the recovery from the original service.',
  Sí: 'Yes',
  No: 'No',
  'Lista vacía': 'Empty list',
  'Se superaron 24 MiB de respuestas enlazadas.': 'Linked responses exceeded 24 MiB.',
  'El flujo ya está en ejecución.': 'The flow is already running.',
  'No se pudo conservar el reintento. {error}': "Couldn't keep the retry. {error}",
  'No se pudo cargar el archivo de flujos. {error}': "Couldn't load the flows file. {error}",
  'Registro no disponible.': 'Record not available.',
  'Detén el flujo antes de editarlo.': 'Stop the flow before editing it.',
  'Elige un paso del flujo.': 'Choose a step in the flow.',
  'Han cambiado las respuestas anteriores. Revisa de nuevo la ejecución.':
    'The previous responses have changed. Review the run again.',
  'Elige un paralelo y una ejecución pendiente.': 'Choose a parallel block and a pending run.',
  'Elige un lote de fallidos.': 'Choose a batch of failed items.',
  'Guarda el flujo primero.': 'Save the flow first.',
  'Acción inválida.': 'Invalid action.',
  'Ejecuta desde el servicio anterior o desde el inicio del bloque paralelo.':
    'Run from the previous service or from the start of the parallel block.',
  'Falta la respuesta de «{name}». Prueba ese paso antes de continuar.':
    'The response from “{name}” is missing. Test that step before continuing.',
  'Las respuestas anteriores superan 24 MiB.': 'The previous responses exceed 24 MiB.',
  'Falta la respuesta del paso anterior.': 'The response from the previous step is missing.',
  'El historial contiene valores ocultos. Prueba el servicio de origen para obtener una respuesta nueva.':
    'The history contains hidden values. Test the source service to get a new response.',

  // flow-control.js
  'Cada bloque necesita su propia unión.': 'Each block needs its own join.',
  'Elige entre 1 y {count} ramas simultáneas.': 'Choose between 1 and {count} concurrent branches.',
  'Revisa los reintentos de {name}': 'Check the retries for {name}',
  'Revisa los reintentos de la rama {key}': 'Check the retries for branch {key}',
  'Recorre listas en los servicios de la rama.': 'Loop over lists in the branch services.',
  'Conecta un paso antes de la condición.': 'Connect a step before the condition.',
  'Acción de condición inválida.': 'Invalid condition action.',
  'Conecta la recuperación únicamente a la salida de error de un servicio HTTP.':
    'Connect the recovery only to the error output of an HTTP service.',
  'Indica la ruta JSON del token.': "Enter the token's JSON path.",
  'Usa un código HTTP o un intervalo como 500-599.': 'Use an HTTP code or a range like 500-599.',
  'Revisa el campo JSON y su valor.': 'Check the JSON field and its value.',
  'Regla de condición desconocida.': 'Unknown condition rule.',
  'Usa 1 a 5 reintentos y 0 a 60000 ms de espera.': 'Use 1 to 5 retries and a 0 to 60000 ms wait.',
  'Mantén las ramas separadas hasta su propia unión.': 'Keep the branches separate until their own join.',
  'Cada rama debe tener un paso y conectarse a la unión.': 'Each branch needs a step and must connect to the join.',
  'Entra al bloque por el nodo Paralelo.': 'Enter the block through the Parallel node.',
  'Vincula la unión a un bloque paralelo y elige su criterio.':
    'Link the join to a parallel block and choose its criterion.',

  // flow-load.js y flow-share.js
  'El flujo supera 2 MiB.': 'The flow exceeds 2 MiB.',
  'Añade un servicio al flujo antes de medirlo.': 'Add a service to the flow before measuring it.',
  'Revisa y autoriza explícitamente los comandos Bash de todas las ramas.':
    'Review and explicitly allow the Bash commands in every branch.',
  'Directorio de trabajo inválido.': 'Invalid working directory.',
  'Revisa el origen de {variable}.': 'Check the source of {variable}.',
  'Ruta JSON inválida.': 'Invalid JSON path.',
  'Revisa la profundidad del JSON.': 'Check the JSON nesting depth.',
  'Selecciona un flujo CuyMan JSON de versión 1 o 2.': 'Select a version 1 or 2 CuyMan JSON flow.',
  'Configuración de flujo no válida.': 'Invalid flow configuration.',
  'Horario no válido.': 'Invalid schedule.',

  // flow-client.js
  'Puerto de flujos inválido.': 'Invalid flows port.',
  'No se pudieron leer los flujos guardados del puerto {port}.': "Couldn't read the saved flows for port {port}.",
  'Usa un archivo .cuyman.flow.json del catálogo o inicia el servidor con --saved-flows.':
    'Use a .cuyman.flow.json file from the catalog or start the server with --saved-flows.',
  'Nombre ambiguo. Usa el ID del flujo.': 'Ambiguous name. Use the flow ID.',
  'No se encontró el flujo guardado en el puerto {port}.': 'The saved flow was not found on port {port}.',
  'No se cumplió el criterio de unión': 'The join criterion was not met',
  'Umbral de tiempo superado': 'Time threshold exceeded',
  'No se pudo leer': 'Could not read',
  'Error de conexión o de ejecución': 'Connection or execution error',
  'Código de salida {code}': 'Exit code {code}',
  'El flujo contiene Bash. Revisa todas las ramas y habilita --allow-bash para ejecutarlo.':
    'The flow contains Bash. Review every branch and enable --allow-bash to run it.',

  // retry-queue.js
  'Conserva los campos ocultos con ***.': 'Keep the hidden fields as ***.',
  'Se superó el umbral de {ms} ms': 'Exceeded the {ms} ms threshold',
  'El paso devolvió un error.': 'The step returned an error.',
  '(vista parcial)': '(partial view)',
  'Selecciona al menos un elemento.': 'Select at least one item.',
  'Falta el JSON original de este elemento.': "This item's original JSON is missing.",
  'Elemento {position}': 'Item {position}',
  'Corrige el JSON del elemento {position} antes de enviarlo.': 'Fix the JSON for item {position} before sending it.',
  'La selección contiene posiciones duplicadas o no disponibles.':
    'The selection contains duplicate or unavailable positions.',
  'La selección supera el máximo de elementos del paso.': "The selection exceeds the step's maximum number of items.",
  'Se omitieron detalles del fallo para conservar las entradas del lote.':
    'Some failure details were left out to keep the batch inputs.',
  'El lote de fallidos supera 24 MiB y no se puede guardar.':
    "The batch of failed items exceeds 24 MiB and can't be saved.",
  'No se pudo guardar el lote de fallidos. Disponible solo en memoria.':
    "Couldn't save the batch of failed items. It's only available in memory.",
  'Las entradas del paralelo superan 24 MiB. No se guardó el reintento.':
    "The parallel block's inputs exceed 24 MiB. The retry wasn't saved.",
  'Las ramas fallidas están disponibles solo en memoria.': 'The failed branches are only available in memory.',
  'Estas ramas ya no están pendientes.': 'These branches are no longer pending.',
  'El flujo cambió. Restaura los pasos y las variables originales antes de reintentar.':
    'The flow changed. Restore the original steps and variables before retrying.',
  'Selecciona solo ramas fallidas de esta ejecución, sin repetirlas.':
    'Select only failed branches from this run, without repeats.',
  'No se pudo recuperar un paralelo pendiente. Revisa la clave local de CuyMan.':
    "Couldn't restore a pending parallel block. Check CuyMan's local key.",
  'No se pudo recuperar un lote de fallidos. Revisa la clave local de CuyMan.':
    "Couldn't restore a batch of failed items. Check CuyMan's local key.",
  'Este lote de fallidos ya no está disponible.': 'This batch of failed items is no longer available.',
  'Selecciona elementos pendientes.': 'Select pending items.',
  'Este lote anterior no conserva los JSON para editarlos.': "This older batch doesn't keep the JSON for editing.",
  'El elemento ya no está pendiente.': 'The item is no longer pending.',
  'El destino o sus variables cambiaron. Restaura la configuración original antes de repetir.':
    'The target or its variables changed. Restore the original settings before repeating.',
  'Los elementos editados superan el límite de 24 MiB.': 'The edited items exceed the 24 MiB limit.',
  'No se pudo conservar el lote de fallidos completo. Supera 24 MiB.':
    "Couldn't keep the whole batch of failed items. It exceeds 24 MiB.",

  // scheduler.js
  'Se excedió el límite de {size} MiB.': 'Exceeded the {size} MiB limit.',
  'Actualiza el agente de cron con cuyman background install para limitar y reintentar ramas.':
    'Update the cron agent with cuyman background install to limit and retry branches.',
  'Actualiza el agente de cron con cuyman background install para usar las ramas nuevas.':
    'Update the cron agent with cuyman background install to use the new branches.',
  'Actualiza el agente de cron con cuyman background install para ejecutar estos nodos.':
    'Update the cron agent with cuyman background install to run these nodes.',
  'Sin respuesta del agente.': 'No response from the agent.',
  'Agente sin conexión. Revisa cuyman background status.': 'The agent is offline. Check cuyman background status.',
  'Canal desconocido.': 'Unknown channel.',

  // http.js
  'La respuesta redirige más de {n} veces. Revisa si hay un bucle.':
    'The response redirects more than {n} times. Check for a loop.',
  'Usa el Llavero desde la app de CuyMan para Mac.': 'Use the Keychain from the CuyMan app for Mac.',
  'Usa HTTP o HTTPS y coloca las credenciales en Autorización.':
    'Use HTTP or HTTPS and put the credentials in Authorization.',
  'Solicitud inválida.': 'Invalid request.',
  'Cabecera inválida.': 'Invalid header.',
  'CuyMan gestiona automáticamente la cabecera {header}': 'CuyMan manages the {header} header automatically',
  'Este método no admite cuerpo.': "This method doesn't allow a body.",
  'Tiempo de espera agotado ({seconds} s).': 'Timed out ({seconds} s).',

  // network.js
  'Servidor no válido: {host}. Usa un nombre como api.empresa.com o api.local:8443.':
    'Invalid server: {host}. Use a name such as api.company.com or api.local:8443.',
  'Escribe el proxy como http://proxy.empresa.com:8080.': 'Enter the proxy as http://proxy.company.com:8080.',
  'macOS usa un proxy automático (PAC), que CuyMan no interpreta. Escribe el proxy en Red.':
    'macOS uses an automatic proxy (PAC), which CuyMan does not interpret. Enter the proxy in Network.',
  'No se puede leer {file}. Escribe la ruta completa del archivo.':
    'Cannot read {file}. Enter the full path of the file.',
  '{file} no contiene un certificado PEM.': '{file} does not contain a PEM certificate.',
  'No se pudo abrir el certificado de cliente de {host}. Revisa los archivos y la frase de paso.':
    'Could not open the client certificate for {host}. Check the files and the passphrase.',
  'El certificado de {host} ha caducado.': 'The certificate of {host} has expired.',
  'El certificado de {host} pertenece a otro servidor.': 'The certificate of {host} belongs to another server.',
  'El certificado de {host} es autofirmado y no es de confianza.':
    'The certificate of {host} is self-signed and not trusted.',
  'El certificado de {host} no viene de una autoridad de confianza.':
    'The certificate of {host} does not come from a trusted authority.',
  'No se pudo conectar con el proxy {proxy}. {error}': 'Could not connect to the proxy {proxy}. {error}',
  'Configuración de Red no válida.': 'Invalid Network settings.',
  'Indica el archivo del certificado de {host}.': 'Enter the certificate file for {host}.',
  'No se puede leer la configuración de Red en {file}.': 'Cannot read the Network settings in {file}.',

  // scripts.js y script-http.js
  'Script cancelado.': 'Script canceled.',
  'Se agotó el tiempo de la fase de scripts.': 'The scripts phase timed out.',
  'Se interrumpió el script.': 'The script was interrupted.',
  'require("{name}") no está disponible en los scripts. Puedes usar {list}.':
    'require("{name}") is not available in scripts. You can use {list}.',
  'Falta la URL de pm.sendRequest.': 'The pm.sendRequest URL is missing.',
  'pm.sendRequest admite cuerpos de texto, raw, GraphQL o urlencoded.':
    'pm.sendRequest supports text, raw, GraphQL, or urlencoded bodies.',
  'Usa una URL HTTP o HTTPS con variables resueltas.': 'Use an HTTP or HTTPS URL with resolved variables.',
  'Usa la cabecera Authorization en pm.sendRequest.': 'Use the Authorization header in pm.sendRequest.',
  'El cuerpo de pm.sendRequest supera 2 MiB.': 'The pm.sendRequest body exceeds 2 MiB.',

  // openapi.js y response-contract.js
  'Elige un archivo Swagger 2.0 u OpenAPI 3.x con paths.': 'Choose a Swagger 2.0 or OpenAPI 3.x file with paths.',
  'Esquema demasiado complejo.': 'Schema too complex.',
  'Se omitieron referencias externas o cíclicas.': 'External or circular references were skipped.',
  'Hay referencias sin resolver.': 'There are unresolved references.',
  'Nombre de parámetro no válido.': 'Invalid parameter name.',
  'TRACE no está disponible.': 'TRACE is not available.',
  'Completa la URL base en las variables de la colección.': 'Fill in the base URL in the collection variables.',
  'Configura las cookies manualmente.': 'Set up the cookies manually.',
  'Revisa la autorización antes de enviar.': 'Check the authorization before sending.',
  'La colección generada supera 5 MiB o 1000 operaciones.':
    'The generated collection exceeds 5 MiB or 1000 operations.',
  'No se encontraron operaciones HTTP compatibles.': 'No compatible HTTP operations were found.',
  'API importada': 'Imported API',
  'Se omitieron partes recursivas o extensas de los contratos de respuesta.':
    'Recursive or very large parts of the response contracts were skipped.',
  'Se omitieron las alternativas oneOf y anyOf de las respuestas.':
    'The oneOf and anyOf alternatives in the responses were skipped.',

  // mock.js
  'Configura entre 1 y 100 rutas.': 'Set up between 1 and 100 routes.',
  'Usa una ruta que empiece por / y sin parámetros de consulta.':
    'Use a route that starts with / and has no query parameters.',
  'Tipo de contenido inválido.': 'Invalid content type.',
  'Usa un estado 200–599 y una demora de 0 a 60000 ms.': 'Use a status of 200–599 and a delay of 0 to 60000 ms.',
  'Límite de respuesta por ruta de 1 MiB.': 'Response limit per route is 1 MiB.',
  'Indica de 0 a 1000 fallos iniciales y un código de error entre 400 y 599.':
    'Enter 0 to 1000 initial failures and an error code between 400 and 599.',
  'Ruta duplicada': 'Duplicate route',
  'JSON inválido en {route}': 'Invalid JSON in {route}',
  'Fallo simulado': 'Simulated failure',
  'Ruta simulada no definida': 'Mock route not defined',
  'Sin ruta': 'No route',
  'El servidor está iniciando.': 'The server is starting.',
  'Elige un puerto de 1024 a 65535 o 0 para uno libre.': 'Choose a port from 1024 to 65535, or 0 for any free port.',
  'No se pudo abrir el puerto. Prueba con otro.': "Couldn't open the port. Try another one.",
  'Acción de simulación inválida.': 'Invalid mock action.',

  // debug.js
  'Ya hay una depuración activa.': 'A debugging session is already active.',
  'Confirma la ejecución local de Bash.': 'Confirm running Bash locally.',
  'Registro de cuerpo desactivado': 'Body logging turned off',
  'La sesión de depuración ya finalizó.': 'The debugging session has already ended.',
  'Pausa ya procesada.': 'Pause already handled.',
  'Acción de depuración inválida.': 'Invalid debugging action.',

  // vault.js
  'Referencia del Llavero no válida.': 'Invalid Keychain reference.',
  'El permiso del Llavero no corresponde al destino o ha caducado.':
    "The Keychain permission doesn't match the target or has expired.",
  'Authorization ya existe.': 'Authorization already exists.',
  'Falló la solicitud con Llavero. Revisa el destino y la credencial.':
    'The Keychain request failed. Check the target and the credential.',

  // updates.js y vscode.js
  'Versión publicada no válida.': 'Invalid published version.',
  'GitHub respondió HTTP {status}. Inténtalo más tarde.': 'GitHub responded with HTTP {status}. Try again later.',
  'No se encontró Visual Studio Code en Aplicaciones. Descarga el VSIX y usa «Instalar desde VSIX» en VS Code.':
    'Visual Studio Code was not found in Applications. Download the VSIX and use “Install from VSIX” in VS Code.',
  'VS Code no confirmó la instalación. Descarga el paquete y usa «Extensiones → Instalar desde VSIX».':
    "VS Code didn't confirm the installation. Download the package and use “Extensions → Install from VSIX”.",
  'Falta dist/CuyMan.vsix. Genera el paquete con npm run vsix.':
    'dist/CuyMan.vsix is missing. Build the package with npm run vsix.',

  // agent-tools.js y agent-access.js
  'Elige una carpeta local sin enlaces.': 'Choose a local folder without links.',
  'Selecciona una carpeta de código más pequeña.': 'Select a smaller code folder.',
  'La instalación requiere una carpeta real sin enlaces.': 'The installation requires a real folder without links.',
  'Agente desconocido.': 'Unknown agent.',
  'Archivo de permisos inválido.': 'Invalid permissions file.',
  'Usa HTTPS o HTTP local con una ruta exacta sin credenciales, parámetros ni fragmento.':
    'Use HTTPS or local HTTP with an exact path and no credentials, parameters, or fragment.',
  'Revisa el agente, entorno, método y alias del token.': 'Check the agent, environment, method, and token alias.',
  'Política MCP ilegible. Acceso bloqueado.': 'Unreadable MCP policy. Access blocked.',
  'Usa entre 1 y 1440 minutos.': 'Use between 1 and 1440 minutes.',
  'Revoca el permiso anterior para cambiarlo.': 'Revoke the previous permission to change it.',
  'Límite de 200 permisos activos.': 'Limit of 200 active permissions.',
  'Acción de permisos inválida.': 'Invalid permissions action.',
  'Nombre de agente inválido.': 'Invalid agent name.',
  'MCP protegido bloquea scripts y Bash. Usa scripts=false o un flujo HTTP.':
    'Protected MCP blocks scripts and Bash. Use scripts=false or an HTTP flow.',
  'MCP bloqueado. Revisa el permiso, el entorno, la URL exacta y la vigencia.':
    'MCP blocked. Check the permission, the environment, the exact URL, and the expiration.',
  'Falló el envío MCP protegido.': 'The protected MCP request failed.',

  // load-runner.js
  'La petición de carga supera 256 KiB.': 'The load request exceeds 256 KiB.',
  'Ya hay una prueba de carga en ejecución.': 'A load test is already running.',
  'Confirma la prueba de carga antes de empezar.': 'Confirm the load test before starting.',
  'Elige un solo destino de carga.': 'Choose a single load target.',
  'No se pudo terminar la prueba de carga.': "Couldn't finish the load test.",

  // authorization.js y server.js
  'JWT · {name} debe ser un objeto JSON.': 'JWT · {name} must be a JSON object.',
  'la cabecera': 'the header',
  'el contenido': 'the payload',
  'No se pudo firmar el JWT. Revisa que la clave privada PEM corresponda a {algorithm}.':
    "Couldn't sign the JWT. Check that the PEM private key matches {algorithm}.",
  'OAuth 2.0 · escribe la URL del token con http:// o https://.':
    'OAuth 2.0 · enter the token URL with http:// or https://.',
  'OAuth 2.0 · escribe la URL de autorización con http:// o https://.':
    'OAuth 2.0 · enter the authorization URL with http:// or https://.',
  'OAuth 2.0 · el servidor respondió {status} sin entregar un token. {detail}':
    'OAuth 2.0 · the server replied {status} without a token. {detail}',
  'OAuth 2.0 · el servidor no dio permiso. {detail}': "OAuth 2.0 · the server didn't grant access. {detail}",
  'OAuth 2.0 necesita que inicies sesión. En la app pulsa «Obtener token» en Autorización. La terminal y MCP solo admiten credenciales de cliente o contraseña.':
    'OAuth 2.0 needs you to sign in. In the app, click “Get token” in Authorization. The terminal and MCP only support client credentials or password.',
  'Inicio de sesión cancelado.': 'Sign-in canceled.',
  'Este inicio de sesión ya terminó o caducó. Vuelve a pulsar «Obtener token» en CuyMan.':
    'This sign-in already finished or expired. Click “Get token” in CuyMan again.',
  'Sesión iniciada': 'Signed in',
  'Ya puedes cerrar esta pestaña y volver a CuyMan.': 'You can close this tab and go back to CuyMan.',
  'No se pudo iniciar sesión': "Couldn't sign in",
  'La carga no admite {name}, que repite cada petición.':
    "Load tests don't support {name}, which repeats every request.",
  'OAuth 1.0 · la firma {method} necesita una clave privada RSA en PEM.':
    'OAuth 1.0 · the {method} signature needs an RSA private key in PEM format.',
  'EdgeGrid · el máximo del cuerpo que se firma debe ser un número de bytes.':
    'EdgeGrid · the maximum signed body size must be a number of bytes.',
  'ASAP · la duración debe ser un número de segundos.': 'ASAP · the duration must be a number of seconds.',
  'los datos adicionales': 'the additional claims',
  'El servidor envió un reto NTLM que no se puede leer.': "The server sent an NTLM challenge that can't be read.",
  'El servidor cerró la conexión antes de terminar la autorización.':
    'The server closed the connection before authorization finished.',
  'Esta respuesta no tiene vista previa.': 'This response has no preview.',
  'El mensaje supera {n} MiB.': 'The message exceeds {n} MiB.',
  'El servidor respondió {status} en lugar de abrir el WebSocket.':
    'The server answered {status} instead of opening the WebSocket.',
  'La conexión está cerrada. Vuelve a conectar.': 'The connection is closed. Connect again.',
  'Ya hay {n} conexiones en vivo. Cierra una antes de abrir otra.':
    'There are already {n} live connections. Close one before opening another.',
  'El servidor la cerró a medias.': 'The server closed it midway.',
  '{name} no admite claves del Llavero. Usa una variable del entorno.':
    "{name} doesn't support Keychain secrets. Use an environment variable.",
  '{name} no admite autorización {type}.': "{name} doesn't support {type} authorization.",
  'El servidor no ofrece HTTP/2, que gRPC necesita.': "The server doesn't offer HTTP/2, which gRPC needs.",
  'El servidor respondió HTTP {status}.': 'The server responded with HTTP {status}.',
  'El servidor cerró la llamada sin dar un estado.': 'The server closed the call without a status.',
  'La llamada ya no admite más mensajes.': 'The call no longer accepts messages.',
  'No se pudieron leer los servicios. {status} {message}': "Couldn't read the services. {status} {message}",
  'Este servidor no ofrece reflexión. Carga sus archivos .proto.':
    "This server doesn't offer reflection. Load its .proto files.",
  '{file}: {error}': '{file}: {error}',
  'Añade también {files}.': 'Also add {files}.',
  'No hay servicios en esas definiciones.': 'There are no services in those definitions.',
  'Elige el método que quieres llamar.': 'Choose the method to call.',
  'El servicio no tiene el método {path}.': "The service doesn't have the method {path}.",
  'El mensaje no encaja con {type}. {error}': "The message doesn't match {type}. {error}",
  'Llamada cancelada': 'Call canceled',
  'gRPC envía los mensajes en JSON.': 'gRPC messages are sent as JSON.',
  'El servidor dejó de responder.': 'The server stopped responding.',
  confirmación: 'acknowledgement',
  'pide confirmación': 'requests acknowledgement',
  'El servidor cerró la conexión antes de aceptarla.': 'The server closed the connection before accepting it.',
  'El servidor cerró este espacio de nombres.': 'The server closed this namespace.',
  'El servidor no habla Socket.IO.': "The server doesn't speak Socket.IO.",
  '«{event}» es un nombre reservado de Socket.IO.': '“{event}” is a reserved Socket.IO name.',
  'Escribe los argumentos como una lista JSON.': 'Write the arguments as a JSON list.',
  'error sin especificar': 'unspecified error',
  'versión no admitida': 'unsupported version',
  'identificador de cliente no válido': 'invalid client identifier',
  'usuario o contraseña incorrectos': 'wrong username or password',
  'sin autorización': 'not authorized',
  'servidor no disponible': 'server unavailable',
  'cliente bloqueado': 'client banned',
  'el servidor se apaga': 'server shutting down',
  'sin actividad': 'keep alive timeout',
  'otra conexión usa el mismo identificador': 'another connection uses the same identifier',
  'filtro de tema no válido': 'invalid topic filter',
  'tema no válido': 'invalid topic',
  'cuota superada': 'quota exceeded',
  'calidad de servicio no admitida': 'unsupported quality of service',
  'código {code}': 'code {code}',
  'Un texto de MQTT supera 65 535 bytes.': 'An MQTT string exceeds 65,535 bytes.',
  'El servidor no habla MQTT.': "The server doesn't speak MQTT.",
  'Escribe el tema del mensaje.': 'Type the message topic.',
  'El tema de un mensaje no puede llevar + ni #.': "A message topic can't contain + or #.",
  'El servidor no confirmó en 10 s.': "The server didn't acknowledge within 10 s.",
  'Suscripción cancelada · {topics}': 'Unsubscribed · {topics}',
  'No se pudo suscribir a {topic}. {reason}': "Couldn't subscribe to {topic}. {reason}",
  'Suscrito a {topic} · QoS {qos}': 'Subscribed to {topic} · QoS {qos}',
  retenido: 'retained',
  'El servidor rechazó la conexión: {reason}.': 'The server refused the connection: {reason}.',
  'MQTT 3.1.1 no admite contraseña sin usuario.': "MQTT 3.1.1 doesn't allow a password without a username.",
  'MQTT {version} · cliente {id}': 'MQTT {version} · client {id}',
  'Revisa las variables del flujo.': "Check the flow's variables.",
  'Actualiza el agente de cron con cuyman background install para usar solicitudes de tus colecciones.':
    'Update the cron agent with cuyman background install to use requests from your collections.',
  'Actualiza el agente de cron con cuyman background install para borrar el historial.':
    'Update the cron agent with cuyman background install to delete the history.',
  'Elige un flujo.': 'Choose a flow.',
  'Espera a que termine la ejecución o detenla.': 'Wait for the run to finish or stop it.'
}
