# Guía de Despliegue a Producción (Fase 4)

**Versión:** 1.0 (Fase 4 — Endurecimiento)

> **Regla arquitectónica:** Producción **nunca** debe alojarse en un computador personal. Desplegar en un servidor Linux gestionado o VPS con PostgreSQL 16 y Object Storage privado S3-compatible.

---

## 1. Requisitos de Infraestructura

1. **Servidor de aplicación Linux** (2 vCPU, 2–4 GB RAM mínimo) con Docker o systemd + Nginx con certificado TLS/HTTPS (Let's Encrypt).
2. **PostgreSQL 16** (gestionado o contenedor persistente con volumen dedicado).
3. **Object Storage Privado S3-compatible** (ej. Cloudflare R2, AWS S3 o Backblaze B2) configurado con [`infrastructure/storage/private-bucket-policy.json`](../infrastructure/storage/private-bucket-policy.json) (acceso público bloqueado).
4. **Destino externo independiente para respaldos** (bucket o servidor en cuenta/región separada) con ciclo de vida de 30 días.

---

## 2. Variables de Entorno Obligatorias (`backend/.env`)

Partiendo de [`backend/.env.example`](../backend/.env.example):

- `APP_ENV=production`
- `DATABASE_URL=postgresql+psycopg://<usuario>:<password>@<host>:5432/jewelry_inventory`
- `JWT_SECRET_KEY=<secreto aleatorio 48+ bytes>`
- `CORS_ORIGINS=https://inventario.tu-joyeria.com`
- `STORAGE_BACKEND=s3` + `S3_ENDPOINT_URL`, `S3_BUCKET_NAME`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`
- `BACKUP_ENCRYPTION_KEY=<llave AES-256 base64 de 32 bytes>` *(guardar copia segura fuera del servidor en gestor de contraseñas)*
- `BACKUP_RETENTION_DAYS=30`
- `BACKUP_ALERT_WEBHOOK_URL=<URL webhook Slack/Discord/correo>`
- `BOOTSTRAP_ADMIN_USERNAME` y `BOOTSTRAP_ADMIN_PASSWORD` *(solo para primer arranque; luego rotar/eliminar de `.env`)*

---

## 3. Pasos de Despliegue

1. **Compilar Frontend PWA:**
   ```bash
   cd frontend
   npm ci
   npm run build
   # Copiar frontend/dist/ a /var/www/jewelry-inventory/dist/
   ```
2. **Construir y levantar Backend (Docker):**
   ```bash
   docker build -f infrastructure/deployment/Dockerfile.backend -t jewelry-backend:1.0 .
   # Aplicar migraciones Alembic antes de abrir tráfico:
   docker run --rm --env-file backend/.env jewelry-backend:1.0 alembic upgrade head
   docker run -d --name jewelry-api --restart unless-stopped -p 127.0.0.1:8000:8000 --env-file backend/.env jewelry-backend:1.0
   ```
3. **Configurar Nginx HTTPS:** instalar [`infrastructure/deployment/nginx.conf`](../infrastructure/deployment/nginx.conf) ajustando `server_name` y rutas de certificado Let's Encrypt, validar con `nginx -t` y recargar.
4. **Activar Respaldos Diarios y Monitoreo:**
   - Programar [`infrastructure/backups/cron_daily_backup.sh`](../infrastructure/backups/cron_daily_backup.sh) a las `02:00 UTC`.
   - Programar [`infrastructure/monitoring/healthcheck.py`](../infrastructure/monitoring/healthcheck.py) cada 15 minutos vía cron.
5. **Validación post-despliegue:**
   - Verificar `https://<dominio>/api/health` y cabeceras `Strict-Transport-Security`, `X-Content-Type-Options`, `X-Frame-Options`.
   - Ejecutar un respaldo inicial y comprobar su restauración con [`run_verify_restore.py`](../infrastructure/backups/run_verify_restore.py).
   - Instalar la PWA en al menos 1 celular Android y 1 PC Windows, crear una prenda offline y comprobar sincronización completa.
