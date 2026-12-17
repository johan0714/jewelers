# Estrategia Offline-First y Persistencia Local (Fase 1)

**Versión del documento:** 1.0 (Fase 1 — MVP Offline)  
**Fecha:** 2026-12-17  

---

## 1. Separación estricta: App Shell (Workbox) vs Datos de Inventario (IndexedDB)

El sistema mantiene dos capas independientes en el dispositivo del usuario:

1. **Caché de aplicación (Service Worker + Workbox vía `vite-plugin-pwa`):**
   - Almacena exclusivamente archivos estáticos del aplicativo (`index.html`, bundles JS/CSS, íconos SVG).
   - Permite abrir la aplicación sin conexión a internet tras su primera carga correcta (`navigateFallback: '/index.html'`).
   - **Nunca** guarda registros de inventario ni fotografías de prendas en Cache Storage.
2. **Base de datos local (IndexedDB vía Dexie.js 4):**
   - Almacena prendas, composiciones metálicas, piedras, catálogos, metadatos de fotografías, Blobs locales (`photo_blobs`), historial local (`local_audit`), cola `outbox` y configuración del dispositivo (`sync_meta`).
   - Al iniciar, solicita `navigator.storage.persist()` para reducir el riesgo de limpieza automática por parte del navegador en celulares Android.

---

## 2. Flujo de Escritura Offline (Local-First)

1. El usuario crea, edita o archiva una prenda o catálogo.
2. El frontend valida todas las reglas de negocio (códigos únicos normalizados, pesos no negativos, compatibilidad material/pureza/acabado, talla de anillo 3–16, límite máximo de fotografías).
3. Dentro de una **transacción ACID de Dexie**, se persisten simultáneamente:
   - El registro actualizado con `sync_status = 'PENDING'`.
   - Una operación en `outbox` con `operation_id` (UUID v4), `entity_id`, `entity_type`, `operation_type`, `base_version`, `payload`, `created_at` y `sync_status = 'PENDING'`.
   - El registro de auditoría local en `local_audit`.
4. La interfaz refleja inmediatamente el cambio con la insignia **`Pendiente`**.
5. **Regla de honestidad y conservación:**
   - Ninguna operación pendiente se marca como `Sincronizado` en Fase 1.
   - Ninguna operación en `outbox` se elimina antes de recibir confirmación explícita del servidor central (Fase 2).

---

## 3. Gestión Local de Fotografías

- Al tomar una foto desde cámara (`capture="environment"`) o seleccionar desde galería:
  1. Se comprime en cliente a **WebP máximo 1600 px** (calidad `80%`) y se genera una **miniatura de 300 px** (calidad `75%`).
  2. Se calcula el **hash SHA-256** del archivo principal (con fallback compatible vía `FileReader` si `Blob.arrayBuffer` no está presente en WebViews antiguos).
  3. Se almacenan los binarios en la tabla separada `photo_blobs` y los metadatos en `jewelry_photos` (`sync_status = 'PENDING'`).
- **Rendimiento:** la separación entre `jewelry_photos` y `photo_blobs` evita cargar imágenes al listar o buscar 3.000 prendas.
- **Eliminación antes de sincronizar:** el usuario puede eliminar una fotografía que aún está en estado `PENDING` previa confirmación explícita; si una foto ya fue sincronizada (`SYNCED`), no se permite eliminación silenciosa.

---

## 4. Rendimiento y Persistencia Verificados (Fase 1)

Pruebas automatizadas ejecutadas sobre IndexedDB (`fake-indexeddb` + Dexie 4 + Vitest):

- **Persistencia tras cierre y reapertura:** verificado cerrando completamente la conexión `JewelryDatabase` y reabriéndola sobre el mismo almacenamiento; prendas, cambios, auditoría local y cola `outbox` permanecen intactos.
- **Búsqueda y filtrado sobre 3.000 prendas:** consultas por código exacto/parcial y filtros combinados (categoría + material + estado) ejecutadas por debajo del límite máximo exigido de **300 ms**.
- **Visibilidad del espacio local:** el Dashboard y la pantalla *Cola Offline* muestran el tamaño ocupado por `photo_blobs`, la cantidad de fotografías pendientes y la cuota reportada por `navigator.storage.estimate()`.

---

## 5. Limitaciones Explícitas de la Fase 1

- En Fase 1 los datos residen **únicamente en el dispositivo local**.
- No existe aún sincronización multiusuario ni respaldo automático central (se implementarán en Fase 2 y Fase 3).
- La interfaz muestra advertencias visibles siempre que existen operaciones locales pendientes.
