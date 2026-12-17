# Estrategia de Detección y Resolución de Conflictos (Fase 2)

**Versión:** 1.0 (Fase 2 — Backend y Sincronización)

---

## 1. Principio Rector: Cero Sobrescritura Silenciosa

El sistema **no utiliza Last-Write-Wins (LWW) indiscriminado**. Toda joya tiene un entero `version` gestionado exclusivamente por PostgreSQL (`version = version + 1` en cada escritura confirmada).

---

## 2. Matriz de Decisiones ante Versión Desactualizada (`base_version < server.version`)

| Escenario | Regla aplicada en `backend/app/sync/sync_service.py` | Resultado | Auditoría |
|---|---|---|---|
| **Misma versión** (`base_version == server.version`) | Se aplican cambios directamente y `version += 1`. | `ACCEPTED` | `UPDATE` |
| **Campos escalares estrictamente independientes** (ej. Dispositivo A editó `observations` y Dispositivo B editó `width_mm`, con `changed_fields` declarado y sin tocar `materials`/`stones` ni colisión de estado) | Fusión automática segura aplicando únicamente los campos cambiados por el cliente sobre la versión vigente del servidor (`version += 1`). | `MERGED` | `AUTO_MERGED` |
| **Mismo campo editado por dos dispositivos** (ej. `status`: `RESERVED` vs `SOLD`, o mismo `gross_weight_g` / `observations`) | Rechaza sobrescritura y devuelve ambos valores (`server_values` y `client_values`). | `CONFLICT` | `CONFLICT` |
| **Colisión de código único offline** (`CREATE` o cambio de `code` ya existente en servidor) | Devuelve conflicto `CODE_DUPLICATE` sin descartar el registro local para que el usuario reasigne el código. | `CONFLICT` | `CONFLICT` |
| **Cambio sobre metales/piedras desde versión vieja** | Requiere resolución manual para proteger integridad de pesos. | `CONFLICT` | `CONFLICT` |

---

## 3. Flujo de Resolución Manual (`RESOLVE_CONFLICT`)

1. Al recibir `CONFLICT`, el frontend almacena el detalle en la tabla local `conflicts` de IndexedDB y marca la prenda y la operación en `outbox` con estado `CONFLICT`.
2. En la pantalla **Cola Offline / Conflictos**, se presenta una comparativa campo por campo: **Valor Local** vs **Valor Servidor**.
3. El usuario o administrador selecciona explícitamente qué valor conservar por cada campo y confirma.
4. `conflictResolver.ts` actualiza la vista local con la versión actual del servidor, marca el conflicto local resuelto y encola una nueva operación `RESOLVE_CONFLICT` con `base_version = server_version`.
5. Al sincronizar, el servidor verifica que `base_version` siga coincidiendo con la versión vigente, aplica los valores elegidos, incrementa `version` y escribe `CONFLICT_RESOLVED` en `audit_log` (append-only).
