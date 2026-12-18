# CuyMan para Visual Studio Code

Instala el paquete desde **VS Code** en CuyMan para Mac o usa **Extensiones → Instalar desde VSIX**. En un espacio de trabajo de confianza abre la paleta con ⌘⇧P y busca **CuyMan: Abrir cliente HTTP**. También puedes seleccionar una URL HTTP o HTTPS y abrirla desde el menú contextual. La solicitud espera a que pulses Enviar.

Desde CuyMan 0.17.0, la app de Mac actualiza automáticamente esta extensión al abrir una versión nueva si ya está instalada en el perfil predeterminado de Visual Studio Code. Si estabas usando VS Code, guarda tu trabajo y recarga la ventana. En perfiles personalizados instala el VSIX desde el perfil correspondiente.

En **Importar → OpenAPI / Swagger** puedes crear colecciones desde JSON o YAML. Usa **Mock** para probar una API local y **Comparar** para contrastar una solicitud en varios entornos. En **Flujos → Depurar**, pulsa el punto de interrupción del paso y avanza con **Paso a paso** o **Continuar**. Las credenciales de la bóveda de macOS se usan desde la app de Mac.

La extensión incluye el servidor y las dependencias. Usa el puerto local 4178. Mantiene sus datos separados de la versión de navegador. Usa archivos JSON de Postman para intercambiar colecciones y entornos. Revisa los scripts importados y vuelve a seleccionar los archivos antes de enviar.

En **Flujos**, selecciona un paso para ver sus variables y elegir de dónde se obtienen. Si instalaste el agente de CuyMan para macOS con `cuyman background install`, el cron del puerto 4178 sigue activo al cerrar VS Code. Compruébalo en la barra de estado de Flujos.

Para reutilizar datos, conecta dos servicios y pulsa **Probar servicio** en el primero. Marca los campos de la respuesta JSON, elige las variables del destino y pulsa **Vincular campos**. Guarda el flujo para conservar los vínculos. Actualiza el agente con `cuyman background install` si usas cron en segundo plano.

Si el JSON contiene una lista, activa **Por cada elemento** y marca los campos de un ejemplo. En **Ejecución** elige **Secuencial** o **En paralelo** y configura de 2 a 64 ejecuciones simultáneas. **Probar primero** usa solo el primer elemento. **Ejecutar** procesa la lista completa. Consulta el avance de cada solicitud en el historial.

En **Por cada elemento** ajusta **Reintentos** y **Espera (ms)**. Desde **Historial de ejecución → Reejecutar fallidos** puedes revisar el último error de cada elemento, corregir su JSON y marcar las filas que quieres enviar. **Reejecutar selección** mantiene las demás filas pendientes y omite el resto del flujo. Revisa que sea seguro repetir la operación.

Para corregir un mismo campo en varios fallidos, marca al menos dos filas y pulsa **Editar en lote**. Compara los valores en la vista previa y pulsa **Aplicar cambios**. Puedes revisar los borradores antes de pulsar **Reejecutar selección**.

[Manual y código fuente](https://github.com/0sw2ld0/CuyMan) · MIT
