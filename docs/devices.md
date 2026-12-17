# Identidad de Dispositivos y Sesiones Offline (Fase 2)

**Versión:** 1.0 (Fase 2 — Backend y Sincronización)

---

## 1. Registro e Identidad de Dispositivos

Cada instalación del navegador/PWA genera un `device_id` (UUID v4) persistido en IndexedDB (`sync_meta.app_config`). Al autenticarse contra `POST /api/auth/login`, el servidor registra o actualiza el registro en la tabla `devices`:

- `id` (`device_id`)
- `user_id`
- `device_name` (descriptivo, editable por usuario)
- `platform` (`ANDROID`, `WINDOWS`, `TABLET`, `OTHER`)
- `app_version`
- `auth_status` (`AUTHORIZED` | `REVOKED`)
- `last_sync_at` y `revoked_at`

Todas las llamadas autenticadas envían `Authorization: Bearer <JWT>` y `X-Device-Id: <device_id>`. El backend valida que el `device_id` del header coincida con el claim del token y con un dispositivo activo del usuario.

---

## 2. Sesiones Offline Protegidas

1. **Autenticación inicial:** requiere conexión a internet contra `POST /api/auth/login` (contraseñas verificadas con **Argon2id**).
2. **Operación offline:** la app conserva en IndexedDB el metadato de sesión (`offline_session_expires_at`, predeterminado **7 días**) para permitir trabajo completo sin red.
3. **Revalidación al reconectar:** antes de enviar operaciones en `runFullSync()`, el cliente consulta `GET /api/auth/me` para verificar que el usuario siga activo, que su rol no haya cambiado y que el dispositivo siga `AUTHORIZED`.

---

## 3. Revocación de Dispositivos (Solo `ADMIN`)

- Un administrador puede consultar todos los dispositivos (`GET /api/devices`) y revocar cualquiera (`POST /api/devices/{id}/revoke`), quedando trazado en `audit_log` (`REVOKE_DEVICE`).
- Desde el instante de la revocación, cualquier solicitud del dispositivo revocado recibe `403 DEVICE_REVOKED`.
- **Protección contra pérdida de trabajo local:** cuando el frontend recibe `DEVICE_REVOKED`, bloquea el envío hacia el servidor, muestra una alerta roja visible y **conserva intactas todas las operaciones locales pendientes en `outbox`**. Si el administrador reautoriza posteriormente el dispositivo (`POST /api/devices/{id}/authorize`), esas operaciones pueden sincronizarse normalmente.
