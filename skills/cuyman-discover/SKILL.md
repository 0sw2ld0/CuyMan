---
name: cuyman-discover
description: Genera una colección local de CuyMan al identificar endpoints en código de Spring Boot, NestJS, Express o FastAPI.
---

Ejecuta `cuyman discover carpeta --base-url http://127.0.0.1:8080` con el directorio del servicio y la URL base de pruebas indicada por el usuario. Si trabajas en el repositorio de CuyMan también puedes usar `node cli.js discover`. La salida estándar es JSON de colección y las advertencias van al canal de errores. Para guardar la colección elige un archivo nuevo con extensión `.postman_collection.json`.

Comprueba en los controladores los prefijos globales, montajes en otros archivos, rutas dinámicas y métodos omitidos. Las descripciones identifican el archivo y la línea. Revisa los valores de ejemplo `ruta_*` y los cuerpos requeridos antes de recomendar el envío. Informa de las rutas que requieren revisión. El descubrimiento es estático y no requiere arrancar el proyecto ni enviar solicitudes.
