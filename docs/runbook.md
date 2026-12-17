# Runbook Operativo — Inventario de Joyería (Fase 4)

**Versión:** 1.0 (Fase 4 — Endurecimiento)

---

## 1. Rutinas Operativas Periódicas

| Frecuencia | Tarea | Responsable / Herramienta |
|---|---|---|
| **Cada 15 min** | Verificar `/api/health` y frescura de respaldos (< 26 h). | `infrastructure/monitoring/healthcheck.py` |
| **Diario (02:00 UTC)** | Ejecutar respaldo cifrado de PostgreSQL + respaldo independiente de fotos + purga > 30 días. | `infrastructure/backups/run_daily_backup.py` |
| **Mensual** | Ejecutar prueba real de restauración y verificación de hashes SHA-256 en base temporal. | `infrastructure/backups/run_verify_restore.py` |
| **Mensual** | Revisar dispositivos activos en la pantalla *Sincronización* y revocar equipos perdidos o fuera de uso. | Usuario `ADMIN` |

---

## 2. Respuesta ante Incidentes Comunes

### 2.1 Pérdida o robo de celular de un empleado
1. Un `ADMIN` entra a **Sincronización → Dispositivos Registrados** y pulsa **Revocar** sobre el dispositivo comprometido.
2. El backend bloquea inmediatamente cualquier solicitud futura con `403 DEVICE_REVOKED` y registra `REVOKE_DEVICE` en `audit_log`.
3. Si el usuario también cambió de contraseña o salió de la empresa, desactivarlo desde **Usuarios y Auditoría**.

### 2.2 Conflicto de sincronización en una prenda
1. Abrir **Sincronización → Conflictos detectados**.
2. Comparar los valores **Local** vs **Servidor** campo por campo (nunca hay sobrescritura silenciosa).
3. Elegir el valor definitivo, pulsar **Confirmar resolución y reenviar** y verificar el asiento `CONFLICT_RESOLVED` en auditoría.

### 2.3 Alerta de fallo en respaldo diario
1. Inspeccionar `backup_results.jsonl` para ver el campo `error` exacto (espacio en disco, credenciales S3 expiradas, `pg_dump` inaccesible o `BACKUP_ENCRYPTION_KEY` faltante).
2. Corregir la causa raíz y ejecutar manualmente `run_daily_backup.py`.
3. Confirmar `status: "SUCCESS"` para `database_backup` y `photos_backup`, y validar con `run_verify_restore.py`.

### 2.4 Celular Android reporta poco espacio local
1. Confirmar primero que las operaciones pendientes y fotografías estén en estado **Sincronizado** (0 pendientes).
2. En **Sincronización → Fotografías y espacio local**, pulsar **Liberar caché de fotos sincronizadas**.
3. Las miniaturas se conservan y ninguna fotografía pendiente se toca.

### 2.5 Restauración tras desastre o error humano
Seguir paso a paso el procedimiento probado en [`docs/recovery.md`](./recovery.md).
