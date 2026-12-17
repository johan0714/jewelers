# Requisitos del Sistema — Inventario de Joyería

**Versión del documento:** 1.0 (Fase 0 — Descubrimiento y Diseño)  
**Estado:** Pendiente de revisión y aprobación  
**Fecha:** 2026-12-17  

---

## 1. Propósito y Contexto

Diseñar y construir un sistema profesional de inventario individualizado para una joyería que gestiona aproximadamente **3.000 prendas nuevas**, operado por **2 a 5 usuarios** desde **celulares Android, tablets y computadores Windows**.

La aplicación será una **Aplicación Web Progresiva (PWA)** con arquitectura **offline-first**: cada dispositivo conserva su copia local en IndexedDB, permite consultar, registrar y editar prendas sin conexión a internet, sincroniza automáticamente al recuperar conectividad, detecta conflictos sin sobrescrituras silenciosas y protege la información mediante respaldos centrales e independientes de fotografías.

**Prioridad máxima del proyecto:** evitar pérdidas, duplicaciones y modificaciones incorrectas de información.

---

## 2. Alcance del Proyecto

### 2.1 Funcionalidades incluidas en el MVP

| Módulo | Capacidades |
|---|---|
| **Inventario de prendas** | Crear, consultar, editar y archivar (eliminación lógica) prendas individualizadas con código único, pesos, dimensiones condicionales, talla, observaciones, estado e historial. |
| **Fotografías** | Capturar desde cámara o galería, asociar múltiples fotografías por prenda, visualizar miniaturas, reordenar, eliminar antes de sincronizar (con confirmación), ver estado de carga y descargar progresivamente. |
| **Catálogos** | Administrar categorías, materiales, purezas, acabados y tipos de piedras. |
| **Búsqueda y filtros** | Búsqueda rápida por código y filtros por categoría, material, pureza, acabado, rango de peso y estado. |
| **Etiquetas** | Generar etiquetas imprimibles con código, QR o Code128, categoría y peso, adaptables a la impresora. |
| **Importación masiva** | Importar desde Excel (`.xlsx`) y CSV con mapeo de columnas, validación, detección de duplicados, vista previa, confirmación idempotente y auditoría. |
| **Usuarios, permisos y dispositivos** | Administrar usuarios, roles (`ADMIN`, `EMPLOYEE`, `READ_ONLY`) y autorización/revocación de dispositivos. |
| **Auditoría** | Registro central append-only de todas las modificaciones (entidad, campo, valor anterior/nuevo, usuario, dispositivo, fechas local y servidor, operación y resultado). |
| **Offline-first y sincronización** | Trabajo local completo, cola Outbox persistente e idempotente, sincronización incremental automática, control optimista de versiones y resolución de conflictos. |
| **Informes básicos** | Totales de prendas y pesos (metal neto en gramos, piedras en quilates y su equivalente en gramos) por categoría, material, pureza, acabado y estado, con exportación a Excel. |
| **Respaldos y recuperación** | Respaldos diarios cifrados de PostgreSQL (retención 30 días), respaldo independiente de fotografías y procedimientos probados de restauración. |

### 2.2 Funcionalidades fuera del MVP (propuestas futuras)

No se desarrollarán en este ciclo:

- Facturación electrónica o POS / punto de venta.
- Contabilidad o valoración económica automática de metales/piedras.
- Gestión de clientes o proveedores.
- E-commerce o catálogo público.
- Integración directa con básculas digitales.
- Etiquetado o lectura RFID.

---

## 3. Decisiones de Negocio Confirmadas

### 3.1 Materiales, Purezas y Acabados

Material, pureza y acabado se almacenan como entidades/atributos independientes. El baño dorado es un **acabado** de la Plata 925, nunca un material separado.

| Material | Pureza | Acabado |
|---|---|---|
| Oro | 18K | Amarillo |
| Oro | 18K | Blanco |
| Oro | 18K | Rosa |
| Plata | 925 | Natural |
| Plata | 925 | Baño dorado |
| Acero quirúrgico | No aplica (`N/A`) | Según catálogo (ej. Natural, Dorado PVD, Mate, Pulido) |

- **Composición metálica:** la interfaz inicial captura una composición metálica por prenda para agilizar el registro, pero el modelo de datos (`jewelry_materials`) soporta múltiples composiciones metálicas por joya sin rediseño futuro.

### 3.2 Pesos y Conversiones

Se registran de forma independiente y nunca se mezclan:

1. **Peso bruto de la joya** (`gross_weight_g`): gramos, ingreso manual, `>= 0`.
2. **Peso neto del metal** (`net_metal_weight_g`): gramos por composición metálica, ingreso manual, `>= 0`.
3. **Peso de piedras** (`weight_ct_value`): quilates (`ct`), ingreso por registro de piedra en modo `PER_STONE` o `GROUP_TOTAL`, `>= 0`.

Reglas de cálculo (valores derivados calculados dinámicamente, sin duplicación innecesaria):

- Factor de conversión oficial: **1 quilate (ct) = 0,2 gramos (g)**.
- `total_net_metal_g = SUM(jewelry_materials.net_metal_weight_g)`.
- `stone_group_ct`:
  - Modo `PER_STONE`: `quantity * weight_ct_value`.
  - Modo `GROUP_TOTAL`: `weight_ct_value` (sin multiplicar nuevamente por `quantity`).
- `total_stones_ct = SUM(stone_group_ct)`.
- `total_stones_g = total_stones_ct * 0.2`.
- **Validación de consistencia:** si `|gross_weight_g - (total_net_metal_g + total_stones_g)|` supera la tolerancia configurable (o si la suma de componentes supera el peso bruto), el sistema emite una **advertencia visual no bloqueante** y **jamás corrige automáticamente** los valores digitados.

### 3.3 Dimensiones y Tallas

- **Prenda:** largo (`cm`), ancho (`mm`), alto (`mm`), diámetro (`mm`), talla de anillo (`3` a `16` con sistema de tallaje configurable).
- **Piedras:** largo (`mm`), ancho (`mm`), diámetro (`mm`), profundidad (`mm`, opcional).
- **Visibilidad condicional:** los campos de dimensiones solo se muestran cuando aplican a la categoría seleccionada (ej. talla de anillo únicamente en anillos; largo en cadenas/pulseras/collares).

### 3.4 Estados de las Prendas y Eliminación Lógica

| Código interno | Etiqueta en español | Uso |
|---|---|---|
| `AVAILABLE` | Disponible | Prenda disponible en inventario. |
| `RESERVED` | Reservada | Prenda apartada o retenida temporalmente. |
| `SOLD` | Vendida | Prenda vendida (sale del inventario disponible pero mantiene historial). |
| `ARCHIVED` | Archivada | Prenda dada de baja lógica o archivada. |

- **Prohibición de borrado físico:** ningún registro con historial puede eliminarse físicamente. Se utiliza `deleted_at` y/o estado `ARCHIVED` con registro obligatorio en auditoría.

### 3.5 Roles y Permisos

| Rol | Consultar | Crear | Editar | Archivar | Catálogos | Usuarios y Dispositivos | Auditoría | Resolver Conflictos | Importar / Respaldos |
|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| `ADMIN` | Sí | Sí | Sí | Sí | Sí | Sí | Sí | Sí | Sí |
| `EMPLOYEE` | Sí | Sí | Sí | No | Solo lectura | No | No | Solo ver estado | No |
| `READ_ONLY` | Sí | No | No | No | Solo lectura | No | No | No | No |

Los permisos se aplican en interfaz **y obligatoriamente en el servidor**.

---

## 4. Requisitos No Funcionales y Métricas de Éxito

| Categoría | Requisito cuantificable |
|---|---|
| **Rendimiento de búsqueda** | Filtrar/buscar sobre **3.000 registros** locales en **<= 300 ms**. |
| **Eficiencia operativa** | Registrar una prenda completa con **2 fotografías** en **<= 60 segundos**. |
| **Volumen de fotografías** | Soportar **~9.000 fotografías** (promedio 3 por prenda, máximo inicial 5) con descarga progresiva (miniaturas primero). |
| **Configuración inicial de foto** | WebP, lado mayor `1600 px`, calidad `75–85%`, objetivo `150–300 KB`, miniatura `300 px`. |
| **Disponibilidad offline** | Lectura, creación y edición 100% operativas sin red tras la primera carga; persistencia garantizada tras cerrar y reabrir la app. |
| **Integridad de sincronización** | 0 operaciones pendientes perdidas, 0 duplicados ante reintentos, detección determinista de conflictos por control optimista de versiones (`version`). |
| **Respaldo y recuperación** | Respaldo diario cifrado de PostgreSQL (retención 30 días) + respaldo independiente de fotografías. **RPO:** 24 h para datos sincronizados. **RTO:** pendiente de validación con el cliente mediante prueba real. |
| **Seguridad** | HTTPS obligatorio en producción, contraseñas con hash seguro (Argon2id/bcrypt), secretos fuera del repositorio, revocación de dispositivos, auditoría append-only. |

---

## 5. Preguntas Abiertas y Decisiones Pendientes de Aprobación

> Estas preguntas no bloquean la arquitectura base ni los módulos independientes de Fase 1, pero deben responderse antes de cerrar la parametrización definitiva de producción. Cada respuesta confirmada actualizará esta tabla y su impacto.

### 5.1 Preguntas de negocio (Sección 6 del Prompt Maestro)

| # | Pregunta abierta | Impacto en diseño/implementación | Propuesta inicial recomendada | ¿Bloquea Fase 1? | Estado |
|---|---|---|---|---|---|
| **P1** | ¿Qué sistema de tallaje utilizan los anillos? | Define la lista/validación de tallas (enteras o medias tallas) y la etiqueta mostrada en ficha e impresiones. | Usar **US/Canadá (3 a 16, permitiendo medios puntos `.5`)** como valor predeterminado, configurable por parámetro global (`ring_size_system`) y editable en cada prenda. | No (se diseña configurable) | **Pendiente de aprobación** |
| **P2** | ¿Cuál será la cantidad máxima definitiva de fotografías por prenda? | Impacta el límite de UI, validación backend y capacidad de almacenamiento local/remoto. | Mantener **5 fotografías máximo** por prenda como parámetro configurable (`max_photos_per_item = 5`). | No | **Pendiente de aprobación** |
| **P3** | ¿Qué impresora se utilizará para las etiquetas? | Define si se imprime vía navegador (CSS `@page` / PDF) o integración térmica específica (ZPL/ESC-POS en fase futura). | Generar etiquetas imprimibles mediante **PDF / vista de impresión CSS `@page`** compatible con impresoras térmicas de escritorio (Zebra, Brother, Xprinter, TSC) y láser convencionales. | No | **Pendiente de aprobación** |
| **P4** | ¿Cuántos dispositivos pueden trabajar simultáneamente? | Dimensiona concurrencia, tasa de conflictos y cuota de dispositivos por usuario. | Soportar entre **2 y 10 dispositivos activos** simultáneos (con límite configurable por usuario/organización). | No | **Pendiente de aprobación** |
| **P5** | ¿Se permitirá editar una misma joya desde dos dispositivos? | Define la política de resolución de conflictos en Fase 2. | **Sí, controlado por versión optimista:** fusión automática solo si modifican campos independientes; conflicto manual obligatorio si tocan el mismo campo o estado crítico. | No (aplica en Fase 2) | **Pendiente de aprobación** |
| **P6** | ¿El código de las joyas será automático o manual? | Define si el campo `code` se autogenera offline (sin colisiones) o lo digita/escanea el usuario. | **Modo híbrido configurable:** permitir ingreso manual (o escaneo de código existente) y ofrecer generación asistida con prefijo de categoría + secuencia/código corto único por dispositivo, validando unicidad al sincronizar. | Parcial (definir formato por defecto antes de carga masiva) | **Pendiente de aprobación** |
| **P7** | ¿Cuánto tiempo puede permanecer un dispositivo sin sincronizar? | Define la expiración de sesión offline protegida y alertas preventivas de riesgo de pérdida local. | Permitir hasta **7 días offline** con sesión válida; mostrar advertencia visible a partir de **24 horas** con operaciones pendientes y exigir reautenticación online tras el límite. | No | **Pendiente de aprobación** |
| **P8** | ¿Se conservarán las fotografías originales sin compresión? | Duplica o multiplica por 10× el almacenamiento (3–8 MB vs 150–300 KB por foto; ~45 GB vs ~2,5 GB para 9.000 fotos). | **No conservar originales RAW/JPG de cámara** en el sistema; comprimir en cliente a WebP 1600 px (80%) tras validar nitidez con fotos reales de la joyería. | No | **Pendiente de aprobación** |
| **P9** | ¿Se permitirá marcar una joya como vendida (`SOLD`) mientras el dispositivo está offline? | Riesgo de doble venta si dos usuarios venden la misma prenda sin conexión. | **Permitir con advertencia explícita ("Cambio local pendiente de confirmación")**; si dos dispositivos cambian estado a `SOLD`/`RESERVED` sobre la misma versión, el servidor siempre genera `CONFLICT` para resolución de `ADMIN`. | No | **Pendiente de aprobación** |
| **P10** | ¿Qué tamaño físico tendrán las etiquetas? | Determina el layout exacto de impresión (ej. etiqueta mariposa/cola de ratón para anillos de 50×12 mm o 72×10 mm, vs colgante 30×20 mm). | Implementar **plantillas parametrizables en milímetros** con dos presets iniciales: *Anillo/Bandera (70×12 mm)* y *Estándar (40×25 mm)*, ajustables en configuración. | No | **Pendiente de aprobación** |

### 5.2 Decisiones técnicas adicionales detectadas en Fase 0

| # | Decisión por confirmar | Impacto | Propuesta técnica | Estado |
|---|---|---|---|---|
| **T1** | Tolerancia de diferencia entre peso bruto y suma de componentes (`metal + piedras`). | Determina cuándo disparar la alerta no bloqueante de inconsistencia de peso. | Configurar tolerancia predeterminada en **0,10 g o 3%** (el mayor de ambos), editable por `ADMIN`. | **Pendiente de aprobación** |
| **T2** | Proveedor de despliegue (Backend + PostgreSQL + Object Storage privado + Bucket externo de respaldo). | Define scripts de infraestructura y respaldos en Fases 2–3. | VPS Linux gestionado o PaaS con PostgreSQL 16 + Object Storage S3-compatible privado (ej. Cloudflare R2 o AWS S3) + segundo proveedor/región independiente para respaldos cifrados (ej. Backblaze B2). Para desarrollo local: PostgreSQL 16 + MinIO (o Docker). | **Pendiente de aprobación** |
| **T3** | Protección local de datos en IndexedDB en dispositivos compartidos. | IndexedDB no está cifrada por defecto en el navegador. | Bloqueo de sesión por inactividad (PIN corto local opcional / reingreso), borrado controlado al cerrar sesión **únicamente si no hay operaciones pendientes** (si existen, advertir y bloquear borrado), más exigencia de bloqueo de pantalla a nivel SO Android/Windows. | **Pendiente de aprobación** |
| **T4** | RTO objetivo (Tiempo Máximo de Recuperación). | Define el nivel de automatización de restauración y costo operativo. | Proponer **RTO objetivo <= 4 horas** en pruebas controladas, a validar empíricamente en Fase 3 antes de comprometerlo formalmente. | **Pendiente de aprobación** |
| **T5** | Entorno de desarrollo local Windows (ver diagnóstico en `architecture.md`). | PowerShell tiene política `Restricted`, `Node v26.13.1` es versión bleeding-edge con `npm` bloqueado/lento, y faltan PostgreSQL y Docker localmente. | Estandarizar entorno dev con **Node.js 22 LTS**, habilitar `RemoteSigned` para usuario actual (o usar `cmd`), e instalar **PostgreSQL 16** (o Docker Desktop) antes de Fase 2. | **Pendiente de aprobación** |

---

## 6. Criterios de Aceptación por Fase

### Fase 0 — Descubrimiento y Diseño (Actual)
- [x] Entorno de trabajo inspeccionado y diagnóstico técnico emitido.
- [x] Requisitos, alcance MVP/no-MVP, reglas de negocio y preguntas abiertas documentados en `docs/requirements.md`.
- [x] Arquitectura, diagrama de arquitectura, estrategia offline/sync, respaldo y estructura de carpetas documentados en `docs/architecture.md`.
- [x] Modelo entidad-relación, tablas, índices, validaciones y esquema IndexedDB documentados en `docs/database.md`.
- [x] Formularios principales y prototipo visual interactivo creados en `docs/ui-prototype.md` y `docs/prototype.html`.
- [ ] Revisión y aprobación explícita del cliente para iniciar Fase 1.

### Fase 1 — MVP Offline
- PWA instalable y operable sin conexión tras primera carga (Workbox + Dexie/IndexedDB).
- CRUD completo de prendas, catálogos, fotografías locales, búsqueda/filtros y generación de etiquetas offline.
- Persistencia verificada al cerrar y volver a abrir la app.
- Búsqueda sobre 3.000 prendas en `<= 300 ms`.
- Flujo completo de registro de 1 prenda + 2 fotos en `<= 60 s`.
- Adaptabilidad verificada en celular y computador.

### Fase 2 — Backend y Sincronización
- API FastAPI + PostgreSQL + migraciones Alembic + autenticación y registro/revocación de dispositivos.
- Cola Outbox idempotente, sincronización incremental `push`/`pull`, control optimista de versiones y resolución de conflictos.
- Sincronización independiente y reanudable de fotografías hacia Object Storage privado con verificación de hash SHA-256.
- Pruebas verificadas con al menos 2 dispositivos reales (sin duplicados por reintentos ni pérdida de pendientes).

### Fase 3 — Protección y Operación
- Importación masiva Excel/CSV idempotente con vista previa y auditoría.
- RBAC completo en frontend y backend + auditoría append-only verificada.
- Respaldos diarios cifrados de PostgreSQL (30 días) + respaldo independiente de fotografías + **restauración comprobada**.
- Informes básicos con exportación a Excel.

### Fase 4 — Endurecimiento
- Pruebas de desconexión abrupta, concurrencia, rendimiento (3.000 prendas / 9.000 fotos), cuota de almacenamiento local y seguridad.
- Despliegue definitivo y documentación operativa (`testing.md`, `performance.md`, `deployment.md`, `runbook.md`).

---

## 7. Riesgos y Supuestos Iniciales

| ID | Riesgo | Probabilidad | Impacto | Mitigación |
|---|---|---|---|---|
| **R1** | Pérdida de datos locales por borrado de caché/navegador antes de sincronizar. | Media | Crítico | Solicitar `navigator.storage.persist()`, mostrar banner persistente cuando hay operaciones pendientes y educar en instalación como PWA. |
| **R2** | Incompatibilidad de paquetes Vite/Tailwind/Workbox con Node `v26.13.1` y bloqueo de `npm.ps1`. | Alta | Medio | Migrar/confirmar Node `22 LTS` antes de iniciar Fase 1 y documentar solución en `README.md`. |
| **R3** | Colisión de códigos manuales creados offline en dos dispositivos distintos. | Media | Alto | Detectar colisión en `POST /api/sync/push` devolviendo conflicto estructurado sin descartar el registro local, permitiendo reasignar código al usuario/admin. |
| **R4** | Saturación de IndexedDB en celulares con fotos pesadas si pasan muchos días offline. | Media | Alto | Comprimir en cliente antes de persistir (WebP 1600 px, 150–300 KB), monitorear `navigator.storage.estimate()` y mostrar espacio ocupado y fotos pendientes. |
| **R5** | Respaldos configurados que fallen silenciosamente o no se puedan restaurar. | Baja | Crítico | Logs de ejecución, alertas automáticas ante fallo y simulacros periódicos de restauración verificando conteos y hashes de fotos. |
