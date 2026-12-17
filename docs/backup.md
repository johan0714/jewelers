# Política y Operación de Respaldos (Fase 3)

**Versión:** 1.0 (Fase 3 — Protección y Operación)

---

## 1. Respaldo Diario de PostgreSQL

Implementado en [`backend/app/backups/backup_manager.py`](../backend/app/backups/backup_manager.py) y [`infrastructure/backups/run_daily_backup.py`](../infrastructure/backups/run_daily_backup.py):

- **Frecuencia:** diaria automática (`02:00 UTC`) mediante [`cron_daily_backup.sh`](../infrastructure/backups/cron_daily_backup.sh) (Linux) o [`schedule_windows_task.ps1`](../infrastructure/backups/schedule_windows_task.ps1) (Windows).
- **Formato:** `pg_dump --format=custom --no-owner` (permite restauración selectiva y verificación de integridad).
- **Cifrado autenticado:** **AES-256-GCM** con nonce único por respaldo y llave de 32 bytes suministrada exclusivamente por variable de entorno `BACKUP_ENCRYPTION_KEY` (jamás almacenada en el repositorio).
- **Destino externo:** los respaldos cifrados (`.dump.enc` + `.meta.json` con SHA-256) deben sincronizarse/almacenarse en un bucket o servidor externo independiente del entorno principal.
- **Configuración desde la interfaz (`ADMIN`):** en la sección **Respaldos** (`/respaldos`) el administrador puede elegir o cambiar la carpeta destino (con detección rápida de OneDrive, Google Drive, Dropbox o disco local/USB), ajustar los días de retención, ejecutar un respaldo inmediato y comprobar la restauración sin editar archivos manualmente. La configuración se persiste en `backend/backup_config.json` (excluido de Git) y es leída automáticamente tanto por la API como por `infrastructure/backups/run_daily_backup.py`.
- **Retención:** **30 días** rotativos aplicados automáticamente por `enforce_retention()`.
- **Registro y alertas:** cada ejecución añade una entrada estructurada a `backup_results.jsonl`; ante cualquier error se dispara alerta automática hacia `BACKUP_ALERT_WEBHOOK_URL`.

---

## 2. Respaldo Independiente de Fotografías

- Ejecutado por `create_independent_photos_backup()`, separado del respaldo de PostgreSQL.
- Conserva en un archivo comprimido y cifrado AES-256-GCM (`.tar.gz.enc` + `.meta.json`):
  - Todos los binarios activos (`storage_key` 1600 px y `thumbnail_key` 300 px).
  - Un `manifest.json` con `photo_id`, `jewelry_item_id`, `storage_key`, `thumbnail_key`, `file_hash` (SHA-256), `file_size`, `display_order` y `created_at`.
- Mantiene exactamente la misma política de retención de **30 días**.

---

## 3. RPO, RTO y Cambios Locales No Sincronizados

- **RPO:** 24 horas para datos ya sincronizados en PostgreSQL y Object Storage.
- **RTO:** objetivo operativo propuesto `<= 4 horas` (medido en prueba controlada local en milisegundos sobre conjunto de prueba; validar con volumen completo de 3.000 prendas y 9.000 fotos en infraestructura definitiva antes de comprometerlo).
- **Advertencia crítica:** cualquier operación en estado `Pendiente` que aún resida únicamente en el dispositivo cliente **no está cubierta por los respaldos centrales** hasta sincronizar.
