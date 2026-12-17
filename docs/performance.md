# Rendimiento, Escala y Gestión de Espacio (Fase 4)

**Versión:** 1.0 (Fase 4 — Endurecimiento)

---

## 1. Metas de Rendimiento y Verificación

| Métrica objetivo | Estrategia técnica aplicada | Verificación |
|---|---|---|
| **Búsqueda de 3.000 prendas en `<= 300 ms`** | Índices compuestos Dexie (`&code_normalized`, `[status+category_id]`), lectura por lote en `Map` (cero N+1), paginación de 50 registros en UI y separación estricta entre `jewelry_photos` y `photo_blobs`. | Verificado en `offlineCrudAndPerformance.test.ts` y `hardening.test.ts` (incluso con 9.000 registros de fotos en IndexedDB). |
| **Registro de 1 prenda + 2 fotos en `<= 60 s`** | Formulario de flujo continuo en 1 pantalla: cámara directa al inicio, sugerencia automática de código, selectores dependientes Material → Pureza → Acabado, dimensiones condicionales por categoría y compresión WebP automática. | Flujo optimizado en `JewelryFormPage.tsx` y `PhotoManager.tsx`. |
| **Manejo de 9.000 fotografías** | Compresión cliente a WebP `1600 px` (calidad `80%`, ~150–300 KB) + miniatura `300 px` (~15–25 KB), descarga progresiva (miniaturas primero en listados), paginación en `GET /api/inventory` y `GET /api/sync/pull`. | Verificado en `test_scale_3000_items_and_9000_photos` (backend) y `hardening.test.ts` (frontend). |
| **Optimización de carga inicial PWA** | Code-splitting en `frontend/vite.config.ts` (`vendor-react`, `vendor-dexie`, `vendor-labels`, `vendor-icons`) + precache Workbox (`generateSW`). | Verificado mediante `vite build` sin advertencias de chunks monolíticos excesivos. |

---

## 2. Presupuesto de Almacenamiento para 9.000 Fotografías

- **Object Storage Privado (Central):** `9.000 fotos × ~220 KB ≈ 2,0 GB` + miniaturas `9.000 × ~20 KB ≈ 180 MB` → **~2,2 GB** totales (muy manejable en R2/S3/B2).
- **Dispositivo Cliente (Celular Android):**
  - Las 9.000 entradas de metadatos en `jewelry_photos` ocupan `< 3 MB`.
  - Si el usuario descarga o toma cientos de fotos de alta resolución, puede ejecutar **Liberar caché de fotos sincronizadas** (`pruneSyncedFullPhotoBlobs()`), que conserva las miniaturas `300 px` y **jamás elimina un Blob que no esté confirmado como `SYNCED`**.
