# Protocolo de Sincronización Multidispositivo (Fase 2)

**Versión:** 1.0 (Fase 2 — Backend y Sincronización)

---

## 1. Orden de Ejecución del Motor (`frontend/src/sync/syncEngine.ts`)

Cada ciclo de sincronización (automático al recuperar internet mediante el evento `online`, tras iniciar sesión o bajo demanda) ejecuta cuatro etapas en orden estricto:

1. **Revalidación de sesión y dispositivo (`GET /api/auth/me`):**
   - Confirma que el usuario sigue activo y que el `device_id` no fue revocado.
   - Si el servidor responde `403 DEVICE_REVOKED`, la sincronización se detiene, se muestra una advertencia persistente y **todas las operaciones locales pendientes se conservan intactas en IndexedDB**.
2. **Envío de Outbox (`POST /api/sync/push`):**
   - Selecciona operaciones en estado `PENDING` o `ERROR` en estricto orden cronológico (`created_at`).
   - Si una entidad tiene una operación en estado `CONFLICT`, las operaciones posteriores sobre esa misma entidad esperan para preservar la causalidad.
   - Una operación **solo se elimina del Outbox** cuando el servidor responde `ACCEPTED` o `MERGED`.
3. **Descarga incremental (`GET /api/sync/pull?since=<cursor>&limit=100`):**
   - Descarga prendas modificadas en otros dispositivos y catálogos actualizados en páginas de hasta 100 registros.
   - **Protección contra sobrescritura local:** si una entidad tiene operaciones locales pendientes o en conflicto en `outbox`, el `pull` omite sobrescribirla hasta que dichas operaciones sean confirmadas o resueltas.
4. **Pipeline independiente de fotografías (`frontend/src/sync/photoSync.ts`):**
   - Solo procesa fotos cuya prenda padre ya esté en estado `SYNCED`.
   - Sube primero la miniatura `300 px` (`THUMB_UPLOADED`) y luego la foto principal `1600 px` (`SYNCED`).
   - El servidor valida magic bytes (WebP/JPEG/PNG) y comprueba `SHA-256` contra `file_hash`.
   - Si la conexión se interrumpe, el `Blob` local permanece intacto en `photo_blobs` y la carga se reanuda en el siguiente ciclo sin duplicar archivos.

---

## 2. Garantía de Idempotencia

- Cada operación cliente genera un `operation_id` (UUID v4) persistido en `outbox` antes de enviarse.
- En el servidor, `sync_operations.operation_id` es llave primaria (`UNIQUE`).
- Si un paquete se reenvía múltiples veces por inestabilidad de red, el backend detecta el `operation_id` ya procesado y devuelve el resultado previo con `idempotent_replay: true` sin duplicar registros ni incrementar `version` nuevamente.
- En fotografías (`POST /api/photos/upload`), si la variante (`thumb` o `full`) ya fue cargada para ese `photo_id`, el backend responde `idempotent_replay: true` sin duplicar el objeto en Object Storage.
