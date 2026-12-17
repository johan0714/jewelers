# Contratos de API REST — Inventario de Joyería (Fase 2)

**Versión:** 1.0 (Fase 2 — Backend y Sincronización)  
**Formato:** JSON UTF-8 · UUID v4 · Fechas ISO-8601 UTC (`Z`) · Autenticación `Bearer JWT` + cabecera `X-Device-Id`.

---

## 1. Formato Estándar de Errores

Todas las respuestas de error (`4xx`/`5xx`) devuelven:

```json
{
  "error": {
    "code": "VERSION_CONFLICT",
    "message": "Descripción legible del problema",
    "details": {}
  }
}
```

Códigos clave:
- `401 UNAUTHORIZED` / `TOKEN_EXPIRED` / `INVALID_CREDENTIALS`
- `403 FORBIDDEN` (rol insuficiente) / `DEVICE_REVOKED` (dispositivo revocado)
- `404 ITEM_NOT_FOUND` / `PHOTO_NOT_FOUND` / `DEVICE_NOT_FOUND`
- `409 VERSION_CONFLICT` / `CODE_DUPLICATE` / `USERNAME_EXISTS`
- `422 HASH_MISMATCH` / `INVALID_PURITY` / `INVALID_FINISH` / `MAX_PHOTOS_EXCEEDED`

---

## 2. Endpoints Implementados

| Método | Endpoint | Roles permitidos | Función |
|---|---|---|---|
| `GET` | `/api/health` | Público | Verificación de estado del servicio. |
| `POST` | `/api/auth/login` | Público | Inicio de sesión, registro/actualización de dispositivo, emisión JWT y expiración de sesión offline. |
| `GET` | `/api/auth/me` | Todos autenticados | Revalidación de sesión, rol y autorización vigente del dispositivo. |
| `POST` | `/api/auth/change-password` | Todos autenticados | Cambio de contraseña propia verificando clave actual (Argon2id + auditoría `CHANGE_PASSWORD`). |
| `GET` | `/api/devices` | `ADMIN` | Lista de dispositivos registrados, última sincronización y estado (`AUTHORIZED`/`REVOKED`). |
| `POST` | `/api/devices/{id}/revoke` | `ADMIN` | Revocar dispositivo (bloquea futuros envíos conservando pendientes locales) con auditoría. |
| `POST` | `/api/devices/{id}/authorize` | `ADMIN` | Reautorizar un dispositivo previamente revocado. |
| `GET` / `POST` / `PATCH` | `/api/users` | `ADMIN` | Consultar, crear y editar usuarios con contraseña Argon2id y rol asignado. |
| `POST` | `/api/users/{id}/reset-password` | `ADMIN` | Restablecer contraseña de un usuario (Argon2id + auditoría `RESET_PASSWORD`). |
| `GET` | `/api/catalogs` | Todos autenticados | Descargar catálogos completos (categorías, materiales, purezas, acabados, tipos de piedras). |
| `GET` | `/api/inventory` | Todos autenticados | Consultar inventario paginado (`page`, `page_size`, `search`, `category_id`, `status`). |
| `GET` | `/api/inventory/{id}` | Todos autenticados | Consultar ficha completa con metales, piedras, fotos y pesos calculados. |
| `POST` | `/api/inventory` | `ADMIN`, `EMPLOYEE` | Crear joya con validación de referencias y unicidad de código. |
| `PATCH` | `/api/inventory/{id}` | `ADMIN`, `EMPLOYEE` | Editar joya exigiendo `base_version` (`409 VERSION_CONFLICT` si desactualizada). |
| `POST` | `/api/inventory/{id}/archive` | `ADMIN` | Archivar prenda (eliminación lógica + movimiento + auditoría). |
| `POST` | `/api/sync/push` | Todos autenticados (validación RBAC por operación) | Procesar lote de operaciones Outbox idempotentes por `operation_id`. |
| `GET` | `/api/sync/pull` | Todos autenticados | Descargar cambios incrementales paginados (`since`, `limit`) + catálogos. |
| `POST` | `/api/photos/upload` | `ADMIN`, `EMPLOYEE` | Subir `variant=thumb` o `variant=full` en multipart con verificación de magic bytes y SHA-256. |
| `GET` | `/api/photos/{id}/file` | Todos autenticados | Descarga autenticada de fotografía privada (`?variant=thumb` o `?variant=full`). |
| `GET` | `/api/audit` | `ADMIN` | Consultar historial central append-only filtrado por `entity_id` o `entity_type`. |
| `GET` | `/api/backups/status` | `ADMIN` | Consultar carpeta configurada de respaldos, estado de permisos, espacio libre, carpetas sugeridas e historial. |
| `POST` | `/api/backups/pick-folder` | `ADMIN` | Abrir el selector nativo de carpetas del sistema operativo (iniciando en Documentos) cuando se accede localmente desde el equipo servidor. |
| `GET` | `/api/backups/browse` | `ADMIN` | Explorar carpetas y discos disponibles en el equipo servidor (usado como explorador integrado o respaldo en acceso remoto). |
| `PUT` | `/api/backups/config` | `ADMIN` | Validar permisos de escritura y guardar nueva carpeta destino y días de retención (auditoría `UPDATE_BACKUP_CONFIG`). |
| `POST` | `/api/backups/run` | `ADMIN` | Ejecutar respaldo cifrado inmediato (BD + fotografías independientes) en la carpeta configurada (auditoría `RUN_BACKUP`). |
| `POST` | `/api/backups/verify-latest` | `ADMIN` | Descifrar y comprobar restauración íntegra (SHA-256) del último par de respaldos (auditoría `VERIFY_BACKUP_RESTORE`). |

---

## 3. Ejemplos de Contratos Críticos

### 3.1 `POST /api/sync/push` — Respuesta con Conflicto (`CONFLICT`)

```json
{
  "results": [
    {
      "operation_id": "e4d12f2a-4b23-4b88-9b7a-87a4dc31a210",
      "entity_id": "8e110c09-64c4-40f1-82b1-d4945e521001",
      "entity_type": "jewelry_item",
      "sync_status": "CONFLICT",
      "resulting_version": 4,
      "server_item": { "...": "estado actual confirmado en PostgreSQL" },
      "conflict_details": {
        "conflict_type": "FIELD_CONFLICT",
        "conflicting_fields": ["status"],
        "message": "Dos dispositivos modificaron campos incompatibles sobre una versión anterior.",
        "base_version": 3,
        "server_version": 4,
        "server_values": { "status": "RESERVED" },
        "client_values": { "status": "SOLD" }
      },
      "error_message": null,
      "idempotent_replay": false
    }
  ],
  "server_time": "2026-12-17T21:50:00Z"
}
```
