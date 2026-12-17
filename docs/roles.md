# Matriz de Roles y Permisos — RBAC (Fase 3)

**Versión:** 1.0 (Fase 3 — Protección y Operación)

Los permisos se aplican visualmente en el frontend (`AppLayout.tsx`, `ImportPage.tsx`, `UsersAuditPage.tsx`) y **obligatoriamente en el servidor FastAPI** mediante `require_roles(...)` y validaciones dentro de `sync_service.py`.

| Capacidad / Endpoint | `ADMIN` | `EMPLOYEE` | `READ_ONLY` |
|---|:---:|:---:|:---:|
| Consultar inventario, fichas, fotos, catálogos e informes (`GET`) | Sí | Sí | Sí |
| Exportar informes a Excel (`GET /api/reports/export.xlsx`) | Sí | Sí | Sí |
| Crear y editar prendas (`POST/PATCH /api/inventory`, sync `CREATE`/`UPDATE`) | Sí | Sí | **No (`403` / `REJECTED`)** |
| Subir fotografías (`POST /api/photos/upload`) | Sí | Sí | **No (`403`)** |
| Archivar prendas (`POST /api/inventory/{id}/archive`, sync `ARCHIVE`) | Sí | **No (`403` / `REJECTED`)** | **No (`403` / `REJECTED`)** |
| Administrar catálogos (sync/edición de categorías, materiales, purezas, acabados, piedras) | Sí | **No (`REJECTED`)** | **No (`REJECTED`)** |
| Importación masiva Excel/CSV (`/api/import/preview`, `/api/import/commit`) | Sí | **No (`403`)** | **No (`403`)** |
| Administrar usuarios y roles (`/api/users`, `PATCH /api/users/{id}`) | Sí | **No (`403`)** | **No (`403`)** |
| Administrar y revocar dispositivos (`/api/devices/*`) | Sí | **No (`403`)** | **No (`403`)** |
| Consultar auditoría central (`/api/audit`) | Sí | **No (`403`)** | **No (`403`)** |

**Regla de continuidad administrativa:** el backend bloquea (`409 LAST_ADMIN_PROTECTED`) cualquier intento de desactivar o cambiar de rol al último usuario `ADMIN` activo del sistema.
