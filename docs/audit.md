# Auditoría Central Inmutable (Fase 3)

**Versión:** 1.0 (Fase 3 — Protección y Operación)

---

## 1. Alcance del Registro de Auditoría (`audit_log`)

Cada modificación relevante en el servidor registra:
- `entity_type` y `entity_id` (UUID)
- `action` (`CREATE`, `UPDATE`, `ARCHIVE`, `AUTO_MERGED`, `CONFLICT`, `CONFLICT_RESOLVED`, `PHOTO_UPLOAD`, `IMPORT`, `REVOKE_DEVICE`, `AUTHORIZE_DEVICE`)
- `field_name`, `old_value` (JSONB) y `new_value` (JSONB)
- `user_id` y `device_id`
- `operation_id` (vínculo trazable con `sync_operations`)
- `sync_result` (`ACCEPTED`, `MERGED`, `CONFLICT`, `REJECTED`, `DIRECT`)
- `client_timestamp` (UTC del dispositivo) y `server_timestamp` (UTC autoritativo del servidor)

---

## 2. Protección Append-Only

1. **Sin endpoints de modificación/borrado:** la API únicamente expone consulta de lectura (`GET /api/audit`, exclusivo `ADMIN`).
2. **Protección a nivel de base de datos:** la migración [`0001_initial_schema.py`](../backend/migrations/versions/0001_initial_schema.py) instala el trigger `trg_audit_log_append_only` que aborta cualquier intento de `UPDATE` o `DELETE` sobre `audit_log`.
3. **Verificación automatizada:** probado explícitamente en [`test_api_and_sync.py`](../backend/tests/test_api_and_sync.py) comprobando que tanto `DELETE FROM audit_log` como `UPDATE audit_log` lanzan `IntegrityError`.
