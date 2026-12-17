# Procedimiento de Recuperación ante Desastres (Fase 3)

**Versión:** 1.0 (Fase 3 — Protección y Operación)  
**Regla de oro:** Ningún respaldo se considera válido hasta comprobar su restauración completa.

---

## 1. Restauración Automatizada y Verificación de Integridad

Ejecutar [`infrastructure/backups/run_verify_restore.py`](../infrastructure/backups/run_verify_restore.py) apuntando a una base de datos temporal limpia (`RESTORE_TEST_DATABASE_URL` en PostgreSQL):

```powershell
cd backend
$env:RESTORE_TEST_DATABASE_URL="postgresql+psycopg://jewelry_user:PASS@localhost:5432/jewelry_restore_test"
.\.venv\Scripts\python.exe ..\infrastructure\backups\run_verify_restore.py
```

El verificador realiza automáticamente:
1. Descifrado AES-256-GCM y comprobación SHA-256 del volcado de base de datos.
2. Restauración en la instancia destino (`pg_restore --clean --if-exists --no-owner`).
3. Descifrado y extracción del respaldo independiente de fotografías y su `manifest.json`.
4. Validación cruzada de conteos (`jewelry_items`, `categories`, `audit_log`, `jewelry_photos`).
5. **Re-cálculo de SHA-256 de cada fotografía restaurada** frente al `file_hash` registrado en la base restaurada (falla inmediatamente si falta un archivo o si un solo bit está corrupto).

---

## 2. Recuperación de Producción Paso a Paso

1. **Detener escrituras del API** temporalmente para evitar divergencias durante la restauración.
2. **Restaurar PostgreSQL** en una instancia nueva o limpia usando el último `.dump.enc` verificado y la llave `BACKUP_ENCRYPTION_KEY` desde el gestor de secretos.
3. **Restaurar Object Storage privado** extrayendo `objects/` desde el último `photos_backup_*.tar.gz.enc` hacia el bucket privado y verificando los hashes con `manifest.json`.
4. **Recuperación ante errores humanos:** dado que el sistema usa eliminación lógica (`ARCHIVED` / `deleted_at`) y auditoría `audit_log` append-only, para revertir un cambio puntual consulte primero `/api/audit` o restaure el respaldo diario en una base temporal para recuperar únicamente los registros afectados sin perder trabajo posterior.
5. **Reconectar dispositivos clientes:**
   - Al reactivar el backend, los dispositivos ejecutan `GET /api/sync/pull` y reenvían cualquier operación pendiente en su `outbox` local.
   - Si alguna prenda fue restaurada a una versión anterior respecto a un dispositivo, el motor de sincronización detectará diferencias sin sobrescrituras silenciosas y permitirá reconciliarlas.
6. **Verificación final:** confirmar `/api/health`, conteos en `/api/reports/summary` y carga de miniaturas en el inventario.
