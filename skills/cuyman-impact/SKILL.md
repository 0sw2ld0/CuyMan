---
name: cuyman-impact
description: Consulta dependencias de CuyMan y estima qué pasos o scripts pueden verse afectados por un cambio del JSON de respuesta.
---

Usa `cuyman_list` y `cuyman_list_flows` para identificar las fuentes. Llama a `cuyman_context` con `collection`, `flow` o ambos. Localiza el ID del servicio en `nodes` por método, nombre y grupo. Comprueba la dirección de las relaciones en `edges`.

Llama a `cuyman_impact` con las mismas fuentes, el ID en `source` y dos muestras JSON serializadas en `before` y `after`. Conserva los tipos y sustituye datos privados por valores ficticios. Para flujos locales sin exportar, usa el ID del flujo guardado si el servidor los admite.

Separa los campos eliminados y cambios de tipo de los consumidores directos y posibles efectos indirectos. Una coincidencia por URL o variable puede ser ambigua. Documenta límites de la muestra, listas vacías y lecturas calculadas. No ejecutes el flujo para calcular el impacto.
