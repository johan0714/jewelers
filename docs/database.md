# Modelo de Datos y Validaciones — Inventario de Joyería

**Versión del documento:** 1.1 (Actualizado al cierre de Fase 1 — Esquema Dexie implementado)  
**Estado:** Fase 1 verificada en IndexedDB; migraciones PostgreSQL pendientes de Fase 2  
**Fecha:** 2026-12-17  

---

## 1. Principios de Diseño de Datos

1. **Identificadores UUID v4:** todas las entidades usan `UUID` generables offline sin colisión entre dispositivos.
2. **Sin duplicación de valores derivados:** el peso neto total del metal y el peso total de piedras (en quilates y su equivalente en gramos) **se calculan dinámicamente** desde `jewelry_materials` y `jewelry_stones`; no se persisten como columnas redundantes en `jewelry_items`.
3. **Fechas siempre en UTC (`TIMESTAMPTZ`):** la conversión a hora local ocurre únicamente en la capa de presentación.
4. **Control optimista de versiones (`version`):** cada modificación confirmada incrementa `version = version + 1`.
5. **Eliminación lógica e integridad referencial:** `ON DELETE RESTRICT` en llaves foráneas históricas; ninguna joya ni catálogo con historial se elimina físicamente (`deleted_at` / `is_active` / `status = 'ARCHIVED'`).
6. **Auditoría inmutable (append-only):** `audit_log` restringido contra `UPDATE` y `DELETE` mediante privilegios y trigger de base de datos.
7. **Evolución controlada:** toda alteración de esquema en PostgreSQL se ejecuta exclusivamente mediante migraciones **Alembic**.

---

## 2. Diagrama Entidad-Relación (PostgreSQL)

```mermaid
erDiagram
    users ||--o{ devices : "posee"
    users ||--o{ jewelry_items : "crea"
    users ||--o{ inventory_movements : "registra"
    users ||--o{ audit_log : "ejecuta"
    users ||--o{ sync_operations : "envia"

    devices ||--o{ jewelry_items : "origina"
    devices ||--o{ inventory_movements : "origina"
    devices ||--o{ audit_log : "origina"
    devices ||--o{ sync_operations : "envia"

    categories ||--o{ jewelry_items : "clasifica"

    jewelry_items ||--|{ jewelry_materials : "compuesta_por"
    jewelry_items ||--o{ jewelry_stones : "contiene"
    jewelry_items ||--o{ jewelry_photos : "tiene_fotos"
    jewelry_items ||--o{ inventory_movements : "registra_movimientos"

    materials ||--o{ purities : "define"
    materials ||--o{ material_finishes : "admite"
    materials ||--o{ jewelry_materials : "usado_en"
    purities ||--o{ jewelry_materials : "califica"
    material_finishes ||--o{ jewelry_materials : "termina"

    stone_types ||--o{ jewelry_stones : "tipifica"

    users {
        uuid id PK
        varchar username UK
        varchar email UK
        varchar full_name
        varchar password_hash
        varchar role
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }

    devices {
        uuid id PK
        uuid user_id FK
        varchar device_name
        varchar platform
        varchar app_version
        varchar auth_status
        timestamptz last_sync_at
        timestamptz revoked_at
        timestamptz created_at
    }

    categories {
        uuid id PK
        varchar name UK
        varchar code_prefix
        jsonb dimension_config
        boolean is_active
        int version
        timestamptz created_at
        timestamptz updated_at
    }

    materials {
        uuid id PK
        varchar name UK
        boolean is_active
        int version
        timestamptz created_at
        timestamptz updated_at
    }

    purities {
        uuid id PK
        uuid material_id FK
        varchar label
        boolean is_active
        int version
        timestamptz created_at
        timestamptz updated_at
    }

    material_finishes {
        uuid id PK
        uuid material_id FK
        varchar name
        boolean is_active
        int version
        timestamptz created_at
        timestamptz updated_at
    }

    stone_types {
        uuid id PK
        varchar name UK
        boolean is_active
        int version
        timestamptz created_at
        timestamptz updated_at
    }

    jewelry_items {
        uuid id PK
        varchar code UK
        uuid category_id FK
        numeric gross_weight_g
        numeric length_cm
        numeric width_mm
        numeric height_mm
        numeric diameter_mm
        numeric ring_size
        varchar ring_size_system
        text observations
        varchar status
        int version
        uuid created_by FK
        uuid device_id FK
        timestamptz created_at
        timestamptz updated_at
        timestamptz deleted_at
    }

    jewelry_materials {
        uuid id PK
        uuid jewelry_item_id FK
        uuid material_id FK
        uuid purity_id FK
        uuid finish_id FK
        numeric net_metal_weight_g
        timestamptz created_at
        timestamptz updated_at
        timestamptz deleted_at
    }

    jewelry_stones {
        uuid id PK
        uuid jewelry_item_id FK
        uuid stone_type_id FK
        int quantity
        varchar weight_entry_mode
        numeric weight_ct_value
        numeric length_mm
        numeric width_mm
        numeric diameter_mm
        numeric depth_mm
        timestamptz created_at
        timestamptz updated_at
        timestamptz deleted_at
    }

    jewelry_photos {
        uuid id PK
        uuid jewelry_item_id FK
        varchar storage_key
        varchar thumbnail_key
        varchar file_hash
        bigint file_size
        int display_order
        varchar sync_status
        timestamptz created_at
        timestamptz deleted_at
    }

    inventory_movements {
        uuid id PK
        uuid jewelry_item_id FK
        varchar movement_type
        varchar previous_status
        varchar new_status
        text reason
        uuid user_id FK
        uuid device_id FK
        uuid operation_id UK
        timestamptz client_timestamp
        timestamptz server_timestamp
    }

    audit_log {
        uuid id PK
        varchar entity_type
        uuid entity_id
        varchar action
        varchar field_name
        jsonb old_value
        jsonb new_value
        uuid user_id FK
        uuid device_id FK
        uuid operation_id
        varchar sync_result
        timestamptz client_timestamp
        timestamptz server_timestamp
    }

    sync_operations {
        uuid operation_id PK
        varchar entity_type
        uuid entity_id
        varchar operation_type
        uuid user_id FK
        uuid device_id FK
        int base_version
        int resulting_version
        jsonb payload
        varchar sync_status
        jsonb conflict_details
        text error_message
        timestamptz client_created_at
        timestamptz processed_at
    }
```

---

## 3. Especificación Detallada de Entidades (PostgreSQL)

### 3.1 `users`

| Columna | Tipo | Restricciones | Descripción |
|---|---|---|---|
| `id` | `UUID` | `PK` | Identificador único del usuario. |
| `username` | `VARCHAR(64)` | `NOT NULL`, `UNIQUE` | Nombre de acceso (normalizado a minúsculas). |
| `email` | `VARCHAR(255)` | `UNIQUE` | Correo electrónico (opcional si se usa usuario interno). |
| `full_name` | `VARCHAR(150)` | `NOT NULL` | Nombre completo mostrado en auditoría. |
| `password_hash` | `VARCHAR(255)` | `NOT NULL` | Hash Argon2id (nunca texto plano). |
| `role` | `VARCHAR(20)` | `NOT NULL`, `CHECK IN ('ADMIN','EMPLOYEE','READ_ONLY')` | Rol de autorización. |
| `is_active` | `BOOLEAN` | `NOT NULL DEFAULT TRUE` | Desactivación lógica sin borrar auditoría. |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Fecha de creación UTC. |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Última actualización UTC. |

### 3.2 `devices`

| Columna | Tipo | Restricciones | Descripción |
|---|---|---|---|
| `id` | `UUID` | `PK` | `device_id` único por instalación de navegador/PWA. |
| `user_id` | `UUID` | `NOT NULL`, `FK -> users(id) ON DELETE RESTRICT` | Usuario titular de la sesión del dispositivo. |
| `device_name` | `VARCHAR(120)` | `NOT NULL` | Nombre descriptivo (ej. "Samsung A54 - Vitrina 1"). |
| `platform` | `VARCHAR(40)` | `NOT NULL` | `ANDROID`, `WINDOWS`, `TABLET`, `OTHER`. |
| `app_version` | `VARCHAR(32)` | `NOT NULL` | Versión del frontend instalada. |
| `auth_status` | `VARCHAR(20)` | `NOT NULL`, `CHECK IN ('AUTHORIZED','REVOKED')` | Estado de autorización. |
| `last_sync_at` | `TIMESTAMPTZ` | `NULL` | Última sincronización exitosa confirmada. |
| `revoked_at` | `TIMESTAMPTZ` | `NULL` | Fecha UTC de revocación si aplica. |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Fecha de registro UTC. |

### 3.3 `categories`

| Columna | Tipo | Restricciones | Descripción |
|---|---|---|---|
| `id` | `UUID` | `PK` | Identificador de categoría. |
| `name` | `VARCHAR(80)` | `NOT NULL`, `UNIQUE` | Ej.: Anillo, Cadena, Pulsera, Aretes, Dije, Reloj/Otro. |
| `code_prefix` | `VARCHAR(10)` | `NULL` | Prefijo sugerido opcional (ej. `ANI`, `CAD`, `PUL`). |
| `dimension_config` | `JSONB` | `NOT NULL` | Reglas de visibilidad condicional: `{"length_cm": bool, "width_mm": bool, "height_mm": bool, "diameter_mm": bool, "ring_size": bool}`. |
| `is_active` | `BOOLEAN` | `NOT NULL DEFAULT TRUE` | Desactivación lógica. |
| `version` | `INTEGER` | `NOT NULL DEFAULT 1` | Control de versión para sincronización de catálogos. |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Creación UTC. |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Actualización UTC. |

### 3.4 `materials`, `purities`, `material_finishes` y `stone_types`

- **`materials`**: `id (UUID PK)`, `name (VARCHAR(80) UNIQUE NOT NULL)`, `is_active (BOOLEAN DEFAULT TRUE)`, `version (INT DEFAULT 1)`, `created_at`, `updated_at`.
- **`purities`**: `id (UUID PK)`, `material_id (UUID FK -> materials.id NOT NULL)`, `label (VARCHAR(40) NOT NULL)`, `is_active (BOOLEAN DEFAULT TRUE)`, `version (INT DEFAULT 1)`, `created_at`, `updated_at`. Restricción `UNIQUE (material_id, label)`.
- **`material_finishes`**: `id (UUID PK)`, `material_id (UUID FK -> materials.id NULL)` *(vinculado a material o global si `NULL`)*, `name (VARCHAR(80) NOT NULL)`, `is_active (BOOLEAN DEFAULT TRUE)`, `version (INT DEFAULT 1)`, `created_at`, `updated_at`. Restricción `UNIQUE (COALESCE(material_id, '00000000-0000-0000-0000-000000000000'), name)`.
- **`stone_types`**: `id (UUID PK)`, `name (VARCHAR(80) UNIQUE NOT NULL)`, `is_active (BOOLEAN DEFAULT TRUE)`, `version (INT DEFAULT 1)`, `created_at`, `updated_at`.

### 3.5 `jewelry_items`

| Columna | Tipo | Restricciones | Descripción |
|---|---|---|---|
| `id` | `UUID` | `PK` | Identificador único inmutable de la prenda. |
| `code` | `VARCHAR(64)` | `NOT NULL`, `UNIQUE` | Código único de la joya (normalizado: trim, mayúsculas). |
| `category_id` | `UUID` | `NOT NULL`, `FK -> categories(id) ON DELETE RESTRICT` | Categoría principal. |
| `gross_weight_g` | `NUMERIC(10,3)` | `NOT NULL`, `CHECK (gross_weight_g >= 0)` | Peso bruto total en gramos. |
| `length_cm` | `NUMERIC(8,2)` | `NULL`, `CHECK (length_cm IS NULL OR length_cm > 0)` | Largo de la prenda en centímetros. |
| `width_mm` | `NUMERIC(8,2)` | `NULL`, `CHECK (width_mm IS NULL OR width_mm > 0)` | Ancho en milímetros. |
| `height_mm` | `NUMERIC(8,2)` | `NULL`, `CHECK (height_mm IS NULL OR height_mm > 0)` | Alto en milímetros. |
| `diameter_mm` | `NUMERIC(8,2)` | `NULL`, `CHECK (diameter_mm IS NULL OR diameter_mm > 0)` | Diámetro en milímetros. |
| `ring_size` | `NUMERIC(4,1)` | `NULL`, `CHECK (ring_size IS NULL OR (ring_size >= 3 AND ring_size <= 16))` | Talla de anillo (rango 3 a 16, admite medios puntos `.5`). |
| `ring_size_system` | `VARCHAR(30)` | `NULL` | Sistema de tallaje configurado (ej. `US`, `EU`, `CUSTOM`), obligatorio si `ring_size IS NOT NULL`. |
| `observations` | `TEXT` | `NULL` | Observaciones libres de la prenda. |
| `status` | `VARCHAR(20)` | `NOT NULL DEFAULT 'AVAILABLE'`, `CHECK IN ('AVAILABLE','SOLD','RESERVED','ARCHIVED')` | Estado operativo. |
| `version` | `INTEGER` | `NOT NULL DEFAULT 1`, `CHECK (version >= 1)` | Versión optimista de concurrencia. |
| `created_by` | `UUID` | `NOT NULL`, `FK -> users(id) ON DELETE RESTRICT` | Usuario creador. |
| `device_id` | `UUID` | `NOT NULL`, `FK -> devices(id) ON DELETE RESTRICT` | Dispositivo donde se creó el registro. |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Fecha creación UTC. |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Fecha última modificación UTC. |
| `deleted_at` | `TIMESTAMPTZ` | `NULL` | Marca de eliminación lógica (si se archiva/anula). |

### 3.6 `jewelry_materials`

| Columna | Tipo | Restricciones | Descripción |
|---|---|---|---|
| `id` | `UUID` | `PK` | Identificador de composición metálica. |
| `jewelry_item_id` | `UUID` | `NOT NULL`, `FK -> jewelry_items(id) ON DELETE RESTRICT` | Joya propietaria. |
| `material_id` | `UUID` | `NOT NULL`, `FK -> materials(id) ON DELETE RESTRICT` | Material (Oro, Plata, Acero quirúrgico). |
| `purity_id` | `UUID` | `NULL`, `FK -> purities(id) ON DELETE RESTRICT` | Pureza (18K, 925, No aplica). |
| `finish_id` | `UUID` | `NOT NULL`, `FK -> material_finishes(id) ON DELETE RESTRICT` | Acabado (Amarillo, Blanco, Rosa, Natural, Baño dorado, etc.). |
| `net_metal_weight_g` | `NUMERIC(10,3)` | `NOT NULL`, `CHECK (net_metal_weight_g >= 0)` | Peso neto de esta composición metálica en gramos. |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Creación UTC. |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Actualización UTC. |
| `deleted_at` | `TIMESTAMPTZ` | `NULL` | Eliminación lógica. |

### 3.7 `jewelry_stones`

| Columna | Tipo | Restricciones | Descripción |
|---|---|---|---|
| `id` | `UUID` | `PK` | Identificador del grupo de piedras. |
| `jewelry_item_id` | `UUID` | `NOT NULL`, `FK -> jewelry_items(id) ON DELETE RESTRICT` | Joya propietaria. |
| `stone_type_id` | `UUID` | `NOT NULL`, `FK -> stone_types(id) ON DELETE RESTRICT` | Tipo de piedra (Diamante, Esmeralda, Circonia, Rubí, etc.). |
| `quantity` | `INTEGER` | `NOT NULL`, `CHECK (quantity >= 1)` | Cantidad de piedras del grupo. |
| `weight_entry_mode` | `VARCHAR(20)` | `NOT NULL`, `CHECK IN ('PER_STONE','GROUP_TOTAL')` | Modalidad de peso ingresado. |
| `weight_ct_value` | `NUMERIC(10,4)` | `NOT NULL`, `CHECK (weight_ct_value >= 0)` | Peso en quilates según modalidad (no duplicar multiplicación). |
| `length_mm` | `NUMERIC(8,2)` | `NULL`, `CHECK (length_mm IS NULL OR length_mm > 0)` | Largo de piedra en mm. |
| `width_mm` | `NUMERIC(8,2)` | `NULL`, `CHECK (width_mm IS NULL OR width_mm > 0)` | Ancho de piedra en mm. |
| `diameter_mm` | `NUMERIC(8,2)` | `NULL`, `CHECK (diameter_mm IS NULL OR diameter_mm > 0)` | Diámetro de piedra en mm. |
| `depth_mm` | `NUMERIC(8,2)` | `NULL`, `CHECK (depth_mm IS NULL OR depth_mm > 0)` | Profundidad de piedra en mm (opcional). |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Creación UTC. |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Actualización UTC. |
| `deleted_at` | `TIMESTAMPTZ` | `NULL` | Eliminación lógica. |

### 3.8 `jewelry_photos`

| Columna | Tipo | Restricciones | Descripción |
|---|---|---|---|
| `id` | `UUID` | `PK` | Identificador de fotografía. |
| `jewelry_item_id` | `UUID` | `NOT NULL`, `FK -> jewelry_items(id) ON DELETE RESTRICT` | Joya asociada. |
| `storage_key` | `VARCHAR(512)` | `NULL` *(NOT NULL al confirmar upload)*, `UNIQUE` | Clave en Object Storage privado (WebP 1600 px). |
| `thumbnail_key` | `VARCHAR(512)` | `NULL`, `UNIQUE` | Clave de miniatura en Object Storage privado (300 px). |
| `file_hash` | `CHAR(64)` | `NOT NULL` | SHA-256 hexadecimal del archivo principal para verificación e idempotencia. |
| `file_size` | `BIGINT` | `NOT NULL`, `CHECK (file_size > 0)` | Tamaño en bytes. |
| `display_order` | `SMALLINT` | `NOT NULL DEFAULT 0`, `CHECK (display_order >= 0)` | Orden de visualización en la galería (0 = portada). |
| `sync_status` | `VARCHAR(20)` | `NOT NULL DEFAULT 'PENDING'`, `CHECK IN ('PENDING','THUMB_UPLOADED','SYNCED','ERROR')` | Estado de sincronización de binarios. |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Fecha de captura/registro UTC. |
| `deleted_at` | `TIMESTAMPTZ` | `NULL` | Eliminación lógica. |

### 3.9 `inventory_movements`

| Columna | Tipo | Restricciones | Descripción |
|---|---|---|---|
| `id` | `UUID` | `PK` | Identificador del movimiento. |
| `jewelry_item_id` | `UUID` | `NOT NULL`, `FK -> jewelry_items(id) ON DELETE RESTRICT` | Joya afectada. |
| `movement_type` | `VARCHAR(30)` | `NOT NULL`, `CHECK IN ('CREATED','STATUS_CHANGE','ARCHIVED','RESTORED','IMPORTED')` | Tipo de evento de ciclo de vida. |
| `previous_status` | `VARCHAR(20)` | `NULL` | Estado previo. |
| `new_status` | `VARCHAR(20)` | `NOT NULL` | Estado resultante. |
| `reason` | `TEXT` | `NULL` | Motivo o nota del movimiento. |
| `user_id` | `UUID` | `NOT NULL`, `FK -> users(id) ON DELETE RESTRICT` | Usuario responsable. |
| `device_id` | `UUID` | `NOT NULL`, `FK -> devices(id) ON DELETE RESTRICT` | Dispositivo origen. |
| `operation_id` | `UUID` | `NOT NULL`, `UNIQUE` | Garantiza idempotencia del movimiento. |
| `client_timestamp` | `TIMESTAMPTZ` | `NOT NULL` | Fecha registrada en dispositivo (UTC). |
| `server_timestamp` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Fecha de aceptación en servidor (UTC). |

### 3.10 `audit_log` (Append-Only)

| Columna | Tipo | Restricciones | Descripción |
|---|---|---|---|
| `id` | `UUID` | `PK` | Identificador del registro de auditoría. |
| `entity_type` | `VARCHAR(50)` | `NOT NULL` | Ej.: `jewelry_item`, `jewelry_material`, `jewelry_stone`, `jewelry_photo`, `category`, `user`, `device`. |
| `entity_id` | `UUID` | `NOT NULL` | ID de la entidad afectada. |
| `action` | `VARCHAR(30)` | `NOT NULL` | `CREATE`, `UPDATE`, `ARCHIVE`, `CONFLICT_RESOLVED`, `AUTO_MERGED`, `REVOKE_DEVICE`, `IMPORT`. |
| `field_name` | `VARCHAR(80)` | `NULL` | Campo específico modificado (`NULL` en creación global si se registra snapshot, o 1 fila por campo modificado). |
| `old_value` | `JSONB` | `NULL` | Valor anterior serializado. |
| `new_value` | `JSONB` | `NULL` | Valor nuevo serializado. |
| `user_id` | `UUID` | `NOT NULL`, `FK -> users(id) ON DELETE RESTRICT` | Usuario actor. |
| `device_id` | `UUID` | `NULL`, `FK -> devices(id) ON DELETE RESTRICT` | Dispositivo actor (puede ser `NULL` en acciones administrativas vía CLI/script). |
| `operation_id` | `UUID` | `NULL` | Vínculo con `sync_operations.operation_id`. |
| `sync_result` | `VARCHAR(30)` | `NOT NULL` | `ACCEPTED`, `MERGED`, `CONFLICT`, `REJECTED`, `DIRECT`. |
| `client_timestamp` | `TIMESTAMPTZ` | `NULL` | Fecha local convertida a UTC. |
| `server_timestamp` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Fecha autoritativa del servidor UTC. |

> **Protección inmutable:** en la migración inicial de PostgreSQL se creará un trigger `BEFORE UPDATE OR DELETE ON audit_log` que lanza excepción `audit_log is append-only`, adicional a la revocación de `UPDATE`/`DELETE` al rol de aplicación de PostgreSQL.

### 3.11 `sync_operations`

| Columna | Tipo | Restricciones | Descripción |
|---|---|---|---|
| `operation_id` | `UUID` | `PK` *(UNIQUE idempotente)* | Identificador único generado por el cliente en Outbox. |
| `entity_type` | `VARCHAR(50)` | `NOT NULL` | Tipo de entidad objetivo. |
| `entity_id` | `UUID` | `NOT NULL` | ID de entidad objetivo. |
| `operation_type` | `VARCHAR(30)` | `NOT NULL` | `CREATE`, `UPDATE`, `ARCHIVE`, `PHOTO_META`, `RESOLVE_CONFLICT`. |
| `user_id` | `UUID` | `NOT NULL`, `FK -> users(id) ON DELETE RESTRICT` | Usuario que emitió la operación. |
| `device_id` | `UUID` | `NOT NULL`, `FK -> devices(id) ON DELETE RESTRICT` | Dispositivo emisor. |
| `base_version` | `INTEGER` | `NULL` | Versión observada por el cliente antes de editar (`NULL` en `CREATE`). |
| `resulting_version` | `INTEGER` | `NULL` | Versión generada en el servidor tras aplicar. |
| `payload` | `JSONB` | `NOT NULL` | Diferencial o carga útil de la operación. |
| `sync_status` | `VARCHAR(20)` | `NOT NULL`, `CHECK IN ('ACCEPTED','MERGED','CONFLICT','REJECTED')` | Resultado determinista guardado para idempotencia. |
| `conflict_details` | `JSONB` | `NULL` | Campos en conflicto y valores servidor/cliente si aplica. |
| `error_message` | `TEXT` | `NULL` | Motivo estructurado en caso de rechazo. |
| `client_created_at` | `TIMESTAMPTZ` | `NOT NULL` | Timestamp UTC de creación offline. |
| `processed_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Timestamp UTC de procesamiento en servidor. |

> **Nota para Fase 3 (propuesta documentada):** se añadirá una tabla auxiliar `import_batches` (`id`, `file_hash UNIQUE`, `filename`, `total_rows`, `imported_rows`, `status`, `user_id`, `created_at`) para garantizar la idempotencia total de la importación masiva de Excel/CSV.

---

## 4. Índices Clave de Rendimiento

Diseñados para cumplir búsqueda `<= 300 ms` sobre 3.000+ prendas y sincronización incremental eficiente:

| Tabla | Índice | Propósito |
|---|---|---|
| `jewelry_items` | `UNIQUE (UPPER(TRIM(code)))` | Unicidad estricta de código sin importar mayúsculas/espacios. |
| `jewelry_items` | `(status, category_id, updated_at DESC)` | Filtros combinados en listado de inventario. |
| `jewelry_items` | `(updated_at, id)` | Cursor eficiente para `GET /api/sync/pull`. |
| `jewelry_items` | `GIN (code gin_trgm_ops)` *(opcional con `pg_trgm`)* | Búsqueda parcial rápida por código en servidor. |
| `jewelry_materials` | `(jewelry_item_id)` y `(material_id, purity_id, finish_id)` | Cálculo de peso neto y filtros por material/pureza/acabado. |
| `jewelry_stones` | `(jewelry_item_id)` y `(stone_type_id)` | Cálculo rápido de quilates totales. |
| `jewelry_photos` | `(jewelry_item_id, display_order)` y `(file_hash)` | Galería ordenada y deduplicación/verificación de carga. |
| `audit_log` | `(entity_type, entity_id, server_timestamp DESC)` | Consulta instantánea del historial en la ficha de joya. |
| `sync_operations` | `(device_id, processed_at DESC)` y `(entity_id, processed_at DESC)` | Diagnóstico de sincronización y trazabilidad de conflictos. |

---

## 5. Reglas de Validación (Frontend + Backend + BD)

| Regla | Validación exacta | Comportamiento si falla |
|---|---|---|
| **Código único** | Obligatorio, 2–64 caracteres, trim y mayúsculas, sin duplicados locales ni remotos. | Bloqueante en formulario; en sync genera `CONFLICT (CODE_DUPLICATE)` sin perder el registro. |
| **Peso bruto** | `gross_weight_g >= 0`, máximo 3 decimales. | Bloqueante. |
| **Peso neto metal** | `net_metal_weight_g >= 0`, máximo 3 decimales; al menos 1 composición activa por prenda. | Bloqueante. |
| **Piedras y modalidad** | `quantity >= 1` (entero), `weight_ct_value >= 0`, `weight_entry_mode IN ('PER_STONE','GROUP_TOTAL')`. | Bloqueante. Prohibida doble multiplicación. |
| **Consistencia de pesos** | `expected_g = SUM(net_metal_weight_g) + (SUM(stone_ct) * 0.2)`. Alerta si `abs(gross_weight_g - expected_g) > max(0.10, gross_weight_g * 0.03)` o si `expected_g > gross_weight_g + 0.05`. | **Advertencia visual no bloqueante.** Jamás autocorregir pesos ingresados. |
| **Pureza y acabado válidos** | `purity_id` y `finish_id` deben corresponder al `material_id` seleccionado (ej. "Baño dorado" pertenece a Plata, "18K" pertenece a Oro). | Bloqueante en selector dependiente y en validación FastAPI. |
| **Talla de anillo** | Solo visible si `category.dimension_config.ring_size == true`; valor entre `3` y `16` (incrementos `0.5`); requiere `ring_size_system`. | Bloqueante si está fuera de rango. |
| **Límite de fotografías** | Máximo `max_photos_per_item` (inicial: `5`) fotos activas (`deleted_at IS NULL`) por prenda. | Bloqueante al intentar agregar una 6.ª foto. |
| **Borrado físico prohibido** | No existe endpoint `DELETE` físico para `jewelry_items` ni `audit_log`. | Solo `ARCHIVE` (lógico) permitido a `ADMIN`. |

### 5.1 Matriz inicial de dimensiones condicionales por categoría (Catálogo semilla)

| Categoría inicial | Largo (`cm`) | Ancho (`mm`) | Alto (`mm`) | Diámetro (`mm`) | Talla anillo (`3–16`) |
|---|:---:|:---:|:---:|:---:|:---:|
| **Anillo** | No | Sí | Opcional | Opcional | **Sí** |
| **Cadena / Collar** | **Sí** | Sí | No | No | No |
| **Pulsera / Brazalete** | **Sí** | Sí | No | Opcional | No |
| **Aretes / Topos** | No | Sí | Sí | Opcional | No |
| **Dije / Medalla** | No | Sí | Sí | Opcional | No |
| **Argolla / Candonga** | No | Sí | No | **Sí** | No |

*(Totalmente editable por `ADMIN` desde el módulo de Catálogos).*

### 5.2 Catálogos semilla iniciales (Confirmados)

- **Oro** → Pureza: `18K` → Acabados: `Amarillo`, `Blanco`, `Rosa`.
- **Plata** → Pureza: `925` → Acabados: `Natural`, `Baño dorado`.
- **Acero quirúrgico** → Pureza: `No aplica` → Acabados: `Natural`, `Dorado`, `Mate`, `Pulido` *(editables según catálogo del cliente)*.

---

## 6. Esquema Local Espejo en IndexedDB (Dexie.js)

Para garantizar búsqueda local `<= 300 ms` en 3.000 prendas y soporte offline robusto, Dexie mantiene tiendas locales con claves e índices optimizados:

```typescript
// Diseño de referencia para frontend/src/database/schema.ts (se implementará en Fase 1)
export const DEXIE_SCHEMA_V1 = {
  // Catálogos cacheados localmente
  categories: 'id, name, is_active',
  materials: 'id, name, is_active',
  purities: 'id, material_id, label, is_active',
  material_finishes: 'id, material_id, name, is_active',
  stone_types: 'id, name, is_active',

  // Inventario local (incluye campos indexables para búsqueda < 300 ms)
  jewelry_items:
    'id, &code_normalized, category_id, status, gross_weight_g, sync_status, updated_at, [status+category_id], [sync_status+updated_at]',
  jewelry_materials:
    'id, jewelry_item_id, material_id, purity_id, finish_id, [material_id+purity_id+finish_id]',
  jewelry_stones:
    'id, jewelry_item_id, stone_type_id',

  // Metadatos de fotos + Blobs locales separados para no penalizar lecturas de texto
  jewelry_photos:
    'id, jewelry_item_id, sync_status, display_order, file_hash, [jewelry_item_id+display_order]',
  photo_blobs:
    'photo_id, updated_at', // { photo_id, full_blob?: Blob, thumb_blob?: Blob, size_bytes }

  // Cola Outbox persistente e idempotente (nunca borrar hasta confirmación del servidor)
  outbox:
    'operation_id, entity_id, entity_type, sync_status, created_at, [entity_id+created_at], [sync_status+created_at]',

  // Auditoría local de cambios (espejo local antes de confirmación en audit_log central)
  local_audit: 'id, entity_id, entity_type, client_timestamp, [entity_type+entity_id]',

  // Metadatos de sesión, dispositivo y configuración local
  sync_meta: 'key',
};
```
*(Implementado en `frontend/src/database/schema.ts` y `frontend/src/database/dexie.ts` con semillas confirmadas de Oro 18K, Plata 925 + Baño dorado y Acero quirúrgico).*

### Decisiones clave del esquema IndexedDB
1. **Separación `jewelry_photos` vs `photo_blobs`:** evita cargar megabytes de `Blob` en memoria al listar o buscar 3.000 prendas, asegurando tiempos de búsqueda locales muy por debajo de 300 ms incluso en celulares Android de gama media.
2. **Índice único `&code_normalized`:** impide crear dos prendas con el mismo código localmente incluso estando sin conexión.
3. **Conservación de `photo_blobs`:** un `full_blob` nunca se elimina mientras `jewelry_photos.sync_status !== 'SYNCED'`. Solo después de confirmar carga y hash SHA-256 en el servidor puede liberarse bajo política de caché LRU conservando la miniatura (`300 px`).
