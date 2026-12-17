# Arquitectura del Sistema — Inventario de Joyería

**Versión del documento:** 1.1 (Actualizado al cierre de Fase 1 — MVP Offline)  
**Estado:** Fase 1 implementada y verificada; Fase 2 pendiente de aprobación  
**Fecha:** 2026-12-17  

---

## 1. Diagnóstico Técnico del Entorno de Trabajo

Inspección realizada sobre el espacio de trabajo `c:\Users\Yesly\Desktop\Pedro Ramon Albarracin\Joyeria`:

| Elemento | Estado detectado | Evaluación / Acción recomendada |
|---|---|---|
| **Proyecto previo** | Ninguno (directorio vacío, sin `.git`) | Inicio limpio desde Fase 0; se preparará estructura Git (`.gitignore`, `README.md`, `docs/`). |
| **Sistema Operativo** | Windows (`Microsoft Windows NT 10.0.26300.0`) | Compatible para desarrollo y pruebas de escritorio Windows. |
| **Git** | `2.56.0.windows.4` (configurado con `user.name` y `user.email`) | Listo para inicializar repositorio cuando se apruebe Fase 0. |
| **Python / pip** | `Python 3.12.10` / `pip 25.0.1` | **Óptimo.** Totalmente compatible con FastAPI, Pydantic v2, SQLAlchemy 2.0, Alembic y Pytest. |
| **Node.js / npm** | `Node v26.13.1`, paquete `npm 11.20.0` | **Mitigación aplicada en Fase 1:** invocación directa vía `node "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js"` y scripts `node ./node_modules/...`, logrando instalación, pruebas Vitest y build Vite/PWA sin errores. Sigue recomendándose Node 22 LTS en estaciones definitivas. |
| **PowerShell ExecutionPolicy** | `Restricted` | Impide ejecutar `npm.ps1` directamente en PowerShell. Se recomienda `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` y estandarizar a **Node.js 22 LTS** antes de Fase 1. |
| **PostgreSQL (`psql`)** | No instalado localmente | No bloquea Fase 0 ni Fase 1 (offline), pero **se requerirá en Fase 2** (PostgreSQL 16 local o vía Docker). |
| **Docker / docker-compose** | No instalado localmente | Opcional para Fase 1; altamente recomendado para Fase 2–3 (PostgreSQL 16 + MinIO local reproducible). |

---

## 2. Principios Arquitectónicos

1. **Monolito modular (sin microservicios):** un único backend FastAPI organizado por dominios (`inventory`, `catalogs`, `sync`, `photos`, `auth`, `audit`, `import`, `reports`, `backups`) y un único frontend PWA React + TypeScript. Minimiza complejidad operativa para 2–5 usuarios y ~3.000 prendas.
2. **Offline-First real:** la fuente inmediata de lectura y escritura de la UI es **IndexedDB (Dexie.js)**. Ninguna operación cotidiana bloquea la interfaz esperando respuesta HTTP.
3. **Verdad compartida y honesta:** PostgreSQL es la fuente central autoritativa. Todo cambio local se etiqueta explícitamente como **Pendiente** (`PENDING`) hasta recibir confirmación del servidor (`SYNCED`).
4. **Cero pérdida y cero duplicación:** cola `Outbox` persistente, `operation_id` (UUID) idempotente, control optimista de versiones (`version`), sin Last-Write-Wins ciego y prohibición de eliminar Blobs locales de fotografías antes de confirmar su carga remota y hash.
5. **Separación de binarios y datos estructurados:** PostgreSQL guarda exclusivamente referencias, metadatos, hashes SHA-256 y relaciones; las imágenes viven en **Object Storage privado** (compatible con S3).
6. **Independencia de infraestructura personal:** el servidor de producción nunca dependerá de un computador personal.

---

## 3. Diagrama de Arquitectura General

```mermaid
flowchart TD
    subgraph Devices["Dispositivos Cliente (Android, Tablet, Windows)"]
        UI["Frontend PWA\nReact + TypeScript + Tailwind"]
        SW["Service Worker\nWorkbox (App Shell Cache)"]
        IDB["IndexedDB (Dexie.js)\nPrendas, Catálogos, Fotos Blob,\nOutbox, Estados de Sync"]
        SYNC_CLI["Motor de Sincronización\nOutbox + Retry + Conflictos"]
        PHOTO_CLI["Pipeline de Fotos Cliente\nCompresión WebP + SHA-256 +\nUpload Reanudable"]

        UI <--> IDB
        UI --- SW
        IDB <--> SYNC_CLI
        IDB <--> PHOTO_CLI
    end

    subgraph Cloud["Servidor Central (HTTPS / TLS)"]
        API["Backend Monolítico Modular\nFastAPI + Pydantic + SQLAlchemy"]
        AUTH["Auth & RBAC\nJWT + Dispositivos"]
        SYNC_SRV["Servicio de Sync\nIdempotencia + Versiones +\nFusión / Conflictos"]
        PHOTO_SRV["Servicio de Fotos\nURLs Prefirmadas / Verificación Hash"]
        AUDIT_SRV["Auditoría Append-Only"]

        API --- AUTH
        API --- SYNC_SRV
        API --- PHOTO_SRV
        API --- AUDIT_SRV
    end

    subgraph Storage["Almacenamiento Central"]
        PG[("PostgreSQL 16\nDatos Maestros, Versiones,\nAuditoría, Metadatos Fotos")]
        OBJ[("Object Storage Privado\nS3-Compatible\nOriginales WebP 1600px + Miniaturas 300px")]
    end

    subgraph Backups["Respaldos Externos Independientes"]
        BK_PG[("Backup Diario PostgreSQL\nCifrado AES-256 / Retención 30 días\nAlmacenamiento Externo")]
        BK_OBJ[("Backup Independiente Fotos\nReplicación / Snapshot + Manifiesto\nHashes + Metadatos (30 días)")]
        MON["Alertas y Logs de Respaldo\nPruebas Periódicas de Restauración"]
    end

    SYNC_CLI <-->|"HTTPS JSON\n/api/sync/push & /pull"| API
    PHOTO_CLI <-->|"HTTPS Multipart / Presigned\n/api/photos/upload"| API
    API <--> PG
    PHOTO_SRV <--> OBJ
    PG -->|"pg_dump cifrado diario"| BK_PG
    OBJ -->|"Sync / Replicación externa"| BK_OBJ
    BK_PG --> MON
    BK_OBJ --> MON
```

---

## 4. Stack Tecnológico Seleccionado (Versiones Estables)

### 4.1 Frontend (PWA Offline-First)

| Tecnología | Versión objetivo | Responsabilidad |
|---|---|---|
| **React** | `19.x` (o `18.3.x` estable si alguna lib requiere peer 18) | Interfaz declarativa y modular. |
| **TypeScript** | `5.7.x` | Tipado estricto de dominio, DTOs y esquemas locales. |
| **Vite** | `6.x` | Empaquetado rápido y soporte PWA moderno. |
| **Tailwind CSS** | `4.x` (o `3.4.x` LTS) | Diseño responsive limpio sin sobrecarga CSS. |
| **Lucide React** | `0.4x+` | Iconografía consistente y liviana. |
| **React Router** | `7.x` (modo SPA) | Navegación adaptable desktop/móvil. |
| **vite-plugin-pwa + Workbox** | `0.21.x` / `7.x` | Caché del App Shell para apertura 100% offline. |
| **Dexie.js** | `4.x` | Abstracción robusta sobre IndexedDB con índices compuestos y transacciones ACID locales. |
| **Vitest + React Testing Library** | `3.x` / `16.x` | Pruebas unitarias y de componentes (reglas de peso, outbox, búsqueda < 300 ms). |
| **Playwright** | `1.50+` | Pruebas E2E de persistencia offline, PWA y flujos críticos. |

*(Librerías ligeras justificadas para requisitos explícitos del MVP: generación de QR/Code128 en cliente para etiquetas offline — ej. `bwip-js` o `qrcode` + `jsbarcode` — y exportación/lectura Excel en Fase 3 — ej. `exceljs` / `openpyxl` en backend).*

### 4.2 Backend (API y Sincronización)

| Tecnología | Versión objetivo | Responsabilidad |
|---|---|---|
| **Python** | `3.12.10` (instalado) | Runtime estable y de largo soporte. |
| **FastAPI** | `0.115.x` | API REST tipada, OpenAPI automático, validación de contratos. |
| **Pydantic** | `2.10.x` | Validación estricta de esquemas y reglas de negocio. |
| **SQLAlchemy** | `2.0.x` | ORM declarativo, transacciones, consultas eficientes. |
| **Alembic** | `1.14.x` | Migraciones versionadas e irreversibles sin pérdida. |
| **PostgreSQL** | `16.x` | Base de datos central autoritativa con integridad referencial y JSONB. |
| **Pytest + httpx** | `8.x` | Pruebas unitarias, integración, API, idempotencia y concurrencia. |
| **Passlib/Argon2 + PyJWT** | Estables vigentes | Hash seguro de contraseñas (Argon2id) y tokens firmados. |
| **boto3** | Estable vigente | Cliente estándar para Object Storage privado S3-compatible. |

---

## 5. Estrategia Offline-First y Sincronización

### 5.1 Separación clara: App Shell vs Datos

- **Workbox (Cache Storage):** almacena exclusivamente los archivos estáticos de la aplicación (HTML, JS, CSS, fuentes, íconos) para abrir la PWA sin red después de la primera carga.
- **IndexedDB (Dexie.js):** almacena los datos de negocio (prendas, composiciones, piedras, catálogos, metadatos de fotos, Blobs pendientes, cola `outbox`, `sync_meta` y estado de sesión offline).

### 5.2 Flujo de Escritura Offline y Sincronización Incremental

```mermaid
sequenceDiagram
    participant U as Usuario
    participant UI as Frontend PWA
    participant IDB as IndexedDB (Dexie)
    participant API as FastAPI /api/sync
    participant PG as PostgreSQL

    U->>UI: Crea o edita joya (sin conexión)
    UI->>UI: Valida reglas (pesos, códigos, requeridos)
    UI->>IDB: Transacción local: guarda registro (sync_status=PENDING) + agrega entrada a Outbox (operation_id=UUID, base_version)
    IDB-->>UI: Confirmación local inmediata
    UI-->>U: Muestra cambio con insignia "Pendiente"

    Note over UI,API: Al recuperar conexión (evento online / timer / botón manual)
    UI->>IDB: Lee operaciones Outbox en orden por entidad (FIFO)
    UI->>API: POST /api/sync/push (device_id, operations[])
    API->>PG: Verifica autorización de dispositivo y permisos de rol
    API->>PG: Busca operation_id en sync_operations (Idempotencia)
    alt Operación ya procesada anteriormente
        PG-->>API: Devuelve resultado previo sin duplicar
    else Operación nueva
        API->>PG: Compara base_version vs version actual en jewelry_items
        alt base_version == version actual
            API->>PG: Aplica cambio, version = version + 1, registra audit_log + sync_operations
            PG-->>API: ACCEPTED (new_version)
        else base_version < version actual
            API->>API: Evalúa campos modificados (diff contra versión base)
            alt Campos independientes y sin cambio de estado crítico
                API->>PG: Fusión segura, version = version + 1, registra audit_log (AUTO_MERGED)
                PG-->>API: MERGED (new_version, merged_item)
            else Mismo campo o transición de estado incompatible
                API->>PG: Registra conflicto en sync_operations (sin sobrescribir)
                PG-->>API: CONFLICT (server_version, server_data, conflicting_fields)
            end
        end
    end
    API-->>UI: Respuesta por operation_id
    UI->>IDB: Si ACCEPTED/MERGED: actualiza versión local, marca SYNCED y retira de Outbox.<br/>Si CONFLICT: conserva operación, marca CONFLICT y muestra panel de resolución.<br/>Si error de red/5xx: incrementa retry_count con backoff exponencial.

    UI->>API: GET /api/sync/pull?since_cursor=...
    API-->>UI: Cambios confirmados de otros dispositivos (paginados)
    UI->>IDB: Aplica cambios remotos sin pisar entidades con operaciones pendientes locales
```

### 5.3 Garantías clave de Sincronización

1. **Idempotencia estricta:** `sync_operations.operation_id` tiene restricción `UNIQUE` en PostgreSQL. Si una red inestable reenvía el mismo paquete tres veces, el servidor ejecuta la mutación exactamente una vez y devuelve el resultado guardado en los reintentos posteriores.
2. **Orden por entidad:** las operaciones sobre una misma `entity_id` se envían en estricto orden cronológico (`created_at`). Si una operación queda en `CONFLICT` o `ERROR`, las operaciones subsecuentes sobre esa misma entidad esperan para no corromper la secuencia.
3. **Política de conflictos (cero LWW ciego):**
   - Campos independientes (ej. Dispositivo A cambió `observations` y Dispositivo B cambió `length_cm`): fusión segura automática, auditada como `AUTO_MERGED`.
   - Mismo campo modificado en ambos dispositivos, colisión de `code` único o cambio simultáneo de `status` (ej. `SOLD` vs `RESERVED`): el servidor rechaza la sobrescritura y devuelve `CONFLICT` con ambos valores para resolución explícita del usuario/administrador.
4. **Identidad de dispositivos y sesiones offline:**
   - En el primer inicio de sesión online se registra un `device_id` (UUID) en el servidor asociado al `user_id`, nombre de dispositivo y `app_version`.
   - Se emite un token de sesión + metadatos de rol firmados para operar offline hasta el límite configurado (propuesto: 7 días).
   - Al reconectar, el backend revalida el estado del usuario y del `device_id`. Si el dispositivo fue revocado por un `ADMIN`, el servidor responde `403 DEVICE_REVOKED`, rechaza el `push`, pero **el cliente conserva intactas las operaciones locales pendientes** y muestra una alerta clara para que un administrador recupere o exporte esos cambios si corresponde.

---

## 6. Pipeline Independiente de Fotografías

Las fotografías nunca bloquean la sincronización de texto/pesos de la prenda.

```mermaid
flowchart LR
    A["1. Captura / Galería\n(Cámara móvil o PC)"] --> B["2. Compresión Cliente\nWebP max 1600px (75-85%)\n+ Miniatura 300px\n+ Hash SHA-256"]
    B --> C["3. Persistencia Local\nIndexedDB Blob +\nMetadato PENDING"]
    C --> D["4. Sync Prenda\n(Texto/Pesos SYNCED)"]
    D --> E["5. Sync Metadatos Foto\ny Upload Miniatura 300px"]
    E --> F["6. Upload Foto 1600px\n(Reanudable / Chunks o Retry)"]
    F --> G["7. Verificación Hash\nSHA-256 en Backend"]
    G --> H["8. Confirmación SYNCED\n(Solo aquí puede liberarse\nBlob completo si falta espacio)"]
```

- **Descarga progresiva:** en listados se descargan únicamente miniaturas (`300 px`) bajo demanda; la imagen completa (`1600 px`) se descarga solo al abrir la ficha de la joya.
- **Gestión de espacio local:** se consulta `navigator.storage.estimate()` para informar al usuario cuántas fotos están pendientes, sincronizadas, con error y cuánto espacio local ocupa la app.

---

## 7. Contratos Preliminares de API REST

Convenciones generales: JSON UTF-8, UUID v4, fechas ISO-8601 UTC (`Z`), paginación por `limit`/`cursor` (o `page`/`page_size`), errores estructurados RFC 7807 / `{ "error": { "code", "message", "details" } }`.

| Método | Endpoint | Descripción | Seguridad / Reglas |
|---|---|---|---|
| `POST` | `/api/auth/login` | Autenticación y registro/actualización de dispositivo | Requiere conexión; emite tokens y registra `device_id`. |
| `POST` | `/api/auth/refresh` | Renovación y revalidación de sesión/dispositivo | Verifica dispositivo no revocado y rol vigente. |
| `GET` | `/api/devices` | Listar dispositivos registrados | Solo `ADMIN`. |
| `POST` | `/api/devices/{id}/revoke` | Revocar autorización de dispositivo | Solo `ADMIN`; audita revocación. |
| `GET` | `/api/inventory` | Consultar inventario con filtros y paginación | `ADMIN`, `EMPLOYEE`, `READ_ONLY`. |
| `GET` | `/api/inventory/{id}` | Consultar ficha completa de joya (metales, piedras, fotos, historial) | `ADMIN`, `EMPLOYEE`, `READ_ONLY`. |
| `POST` | `/api/inventory` | Crear joya (idempotente) | `ADMIN`, `EMPLOYEE`. |
| `PATCH` | `/api/inventory/{id}` | Editar joya con `base_version` (`409 Conflict` si desactualizada) | `ADMIN`, `EMPLOYEE`. |
| `POST` | `/api/inventory/{id}/archive` | Archivar joya (eliminación lógica) | Solo `ADMIN`. |
| `GET` | `/api/catalogs` | Descargar catálogos completos + versión de catálogo | Todos los roles autenticados (CRUD solo `ADMIN`). |
| `POST` | `/api/sync/push` | Enviar lote de operaciones de la cola Outbox | Idempotente por `operation_id`; control de versión y conflictos. |
| `GET` | `/api/sync/pull` | Descargar cambios incrementales desde último cursor | Paginado; devuelve prendas, catálogos y estados de fotos. |
| `POST` | `/api/photos/upload` | Subir miniatura y/o foto principal verificando `file_hash` | Idempotente por `(photo_id, variant, file_hash)`; objeto en Storage privado. |
| `GET` | `/api/photos/{id}/url` | Obtener URL firmada temporal para miniatura o foto completa | Nunca exponer bucket público. |
| `GET` | `/api/audit` | Consultar registro de auditoría append-only con filtros | Solo `ADMIN`. |
| `POST` | `/api/import/preview` | Validar archivo Excel/CSV, mapear columnas y detectar duplicados | Solo `ADMIN`. |
| `POST` | `/api/import/commit` | Ejecutar importación idempotente por hash de lote/filas | Solo `ADMIN`; genera auditoría. |
| `GET` | `/api/reports/summary` | Reportes agregados de prendas y pesos + exportación Excel | `ADMIN`, `READ_ONLY` (configurable). |

*(En Fase 2 se detallarán todos los esquemas JSON de request/response y códigos HTTP en `docs/api.md`).*

---

## 8. Estrategia de Seguridad

- **Contraseñas:** hash con **Argon2id** (vía `argon2-cffi`), nunca texto plano.
- **Transporte:** HTTPS/TLS obligatorio en producción; cookies/headers de seguridad (`HSTS`, `CSP`, `X-Content-Type-Options`).
- **Autorización:** verificación de rol y permisos en cada dependencia/endpoint de FastAPI (nunca confiar solo en el ocultamiento visual del frontend).
- **Secretos:** gestionados únicamente vía variables de entorno (`.env` fuera de Git, `.env.example` documentado sin valores reales).
- **Protección de archivos:** validación de MIME real (magic bytes), tamaño máximo, re-codificación/validación WebP y almacenamiento en bucket privado accesible únicamente mediante URLs firmadas temporales o proxy autenticado.
- **Protección local (IndexedDB):** como IndexedDB no se cifra automáticamente a nivel navegador, se documentará el endurecimiento del dispositivo (bloqueo de pantalla OS), cierre seguro que protege operaciones pendientes, y bloqueo por inactividad en la app.

---

## 9. Estrategia de Respaldo y Recuperación

La protección de datos es crítica y no se delega ciegamente al proveedor de hosting.

### 9.1 Respaldo de PostgreSQL
- **Frecuencia:** diario automático (ej. 02:00 UTC) mediante script versionado (`infrastructure/backups/`).
- **Formato:** `pg_dump --format=custom` (permite restauración selectiva y verificación de integridad).
- **Cifrado:** cifrado en cliente antes de subir (AES-256 / `age` o `gpg` con llave almacenada en gestor de secretos separado del servidor de BD).
- **Almacenamiento externo:** bucket en proveedor/cuenta independiente del entorno de producción.
- **Retención:** **30 días** rotativos (política de ciclo de vida + verificación).
- **Observabilidad:** log estructurado de cada ejecución (tamaño, duración, checksum SHA-256) y **alerta automática por correo/webhook** si el respaldo falla o supera la ventana esperada.

### 9.2 Respaldo Independiente de Fotografías
- **Alcance:** copia sincronizada/replicada de todos los objetos (`storage_key` y `thumbnail_key`) hacia un bucket externo distinto al principal, acompañada de un **manifiesto diario JSON/CSV** que contiene `photo_id`, `jewelry_item_id`, `storage_key`, `thumbnail_key`, `file_hash` y `file_size`.
- **Conservación:** retención/versionado equivalente a 30 días para proteger contra borrados accidentales o corrupción.

### 9.3 Validación y Recuperación
- **Regla inquebrantable:** un respaldo no es válido hasta probar su restauración.
- **Pruebas periódicas:** restauración mensual automatizada/guiada en una instancia temporal limpia comprobando:
  1. Restauración completa de PostgreSQL sin errores.
  2. Conteo de prendas, auditoría y catálogos coincidente.
  3. Verificación cruzada de que cada `jewelry_photos` activo existe en el respaldo de fotografías y su `SHA-256` coincide.
- **RPO / RTO:**
  - **RPO:** 24 horas para datos ya sincronizados.
  - **RTO:** objetivo inicial propuesto `<= 4 horas` (pendiente de validación empírica en Fase 3 antes de comprometerlo).
- **Transparencia ante datos no sincronizados:** la interfaz mostrará de forma clara que los cambios en estado `Pendiente` existen únicamente en el dispositivo local y **aún no están protegidos por los respaldos centrales**.

---

## 10. Estructura de Carpetas Definitiva

Se adopta la estructura modular definida en el Prompt Maestro directamente en la raíz del proyecto (`Joyeria/`):

```text
Joyeria/
├── frontend/
│   ├── public/
│   └── src/
│       ├── app/                 # Configuración global, rutas, providers
│       ├── components/          # UI reutilizable (botones, tablas, badges sync, modales)
│       ├── layouts/             # Layout responsive (Sidebar desktop + Nav móvil)
│       ├── modules/
│       │   ├── dashboard/       # Panel principal y salud de sincronización (ajuste documentado)
│       │   ├── inventory/       # Listado, ficha, creación/edición de prendas
│       │   ├── categories/      # Administración de categorías y dimensiones aplicables
│       │   ├── materials/       # Materiales, purezas y acabados
│       │   ├── stones/          # Tipos de piedras y cálculos ct/g
│       │   ├── photos/          # Captura, compresión WebP, galería, estados de carga
│       │   ├── labels/          # Generación e impresión QR / Code128
│       │   ├── users/           # Usuarios, roles y gestión de dispositivos
│       │   ├── import/          # Asistente de importación Excel/CSV (ajuste documentado)
│       │   └── reports/         # Informes y exportación Excel
│       ├── database/
│       │   ├── dexie.ts         # Instancia Dexie e inicialización
│       │   ├── schema.ts        # Definición de tablas e índices locales
│       │   └── repositories/    # Acceso a datos locales desacoplado
│       ├── sync/
│       │   ├── syncEngine.ts    # Orquestador push/pull y conectividad
│       │   ├── outbox.ts        # Cola persistente idempotente
│       │   ├── photoSync.ts     # Pipeline independiente de fotos (ajuste documentado)
│       │   ├── conflictResolver.ts
│       │   └── retryManager.ts
│       ├── services/            # Cliente HTTP tipado
│       ├── hooks/               # Hooks React (useOnlineStatus, useSyncStatus, etc.)
│       ├── types/               # Contratos TypeScript de dominio
│       └── utils/               # Cálculos de peso, hashes SHA-256, formateadores
│
├── backend/
│   ├── app/
│   │   ├── api/                 # Routers FastAPI por dominio
│   │   ├── models/              # Modelos SQLAlchemy
│   │   ├── schemas/             # Esquemas Pydantic
│   │   ├── services/            # Lógica de negocio
│   │   ├── repositories/        # Consultas a PostgreSQL
│   │   ├── sync/                # Motor de sincronización, versiones y conflictos
│   │   ├── auth/                # JWT, Argon2, RBAC, dispositivos
│   │   ├── storage/             # Adaptador S3 / MinIO privado
│   │   ├── backups/             # Verificación de integridad y utilidades
│   │   └── core/                # Configuración, logging, excepciones, BD
│   ├── migrations/              # Alembic
│   ├── tests/                   # Pytest (unit, integration, api, sync)
│   └── requirements.txt
│
├── infrastructure/
│   ├── deployment/              # Docker Compose / reverse proxy / systemd
│   ├── backups/                 # Scripts de backup cifrado PG y fotos + test restore
│   ├── storage/                 # Políticas de bucket privado y ciclo de vida
│   └── monitoring/              # Healthchecks y alertas de respaldo
│
├── docs/
│   ├── requirements.md          # [Fase 0]
│   ├── architecture.md          # [Fase 0]
│   ├── database.md              # [Fase 0]
│   ├── ui-prototype.md          # [Fase 0] Diseño de formularios y prototipo visual
│   ├── prototype.html           # [Fase 0] Prototipo visual navegable de revisión
│   ├── offline.md               # [Fase 1]
│   ├── api.md                   # [Fase 2]
│   ├── sync.md                  # [Fase 2]
│   ├── conflicts.md             # [Fase 2]
│   ├── devices.md               # [Fase 2]
│   ├── backup.md                # [Fase 3]
│   ├── recovery.md              # [Fase 3]
│   ├── audit.md                 # [Fase 3]
│   ├── roles.md                 # [Fase 3]
│   ├── import.md                # [Fase 3]
│   ├── testing.md               # [Fase 4]
│   ├── performance.md           # [Fase 4]
│   ├── deployment.md            # [Fase 4]
│   └── runbook.md               # [Fase 4]
│
├── README.md
└── .gitignore
```

**Ajustes menores documentados respecto a la plantilla base:**
1. Se añaden `frontend/src/modules/dashboard/` y `frontend/src/modules/import/` para mantener clara la modularidad de UI de dos módulos explícitos del MVP.
2. Se añade `frontend/src/sync/photoSync.ts` para aislar el pipeline independiente de fotografías del motor de texto/entidades.
3. Se incluyen `docs/ui-prototype.md` y `docs/prototype.html` para cubrir el entregable de prototipo visual de la Fase 0.
