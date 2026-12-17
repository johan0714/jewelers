# Estrategia y Resultados de Pruebas Automatizadas (Fase 4)

**Versión:** 1.0 (Fase 4 — Endurecimiento)

---

## 1. Cobertura de Pruebas Implementada

### 1.1 Frontend — Vitest + React Testing Library + `fake-indexeddb` (`frontend/src/test/`)

| Suite | Archivo | Escenarios verificados |
|---|---|---|
| **Reglas de pesos y validaciones** | `weights.test.ts` (5 pruebas) | Conversión `1 ct = 0,2 g`; `PER_STONE` vs `GROUP_TOTAL` sin doble multiplicación; suma multi-metal; advertencia no bloqueante sin autocorrección; rechazo de negativos, tallas fuera de `3–16` y pureza/acabado incompatibles. |
| **CRUD offline, fotos y 3.000 prendas** | `offlineCrudAndPerformance.test.ts` (4 pruebas) | Semillas confirmadas (Oro 18K, Plata 925 + Baño dorado, Acero quirúrgico); unicidad de código offline; CRUD + archivado lógico + Outbox persistente + **supervivencia tras cerrar y reabrir IndexedDB**; límite 5 fotos + SHA-256 + reordenar + borrar antes de sync; **búsqueda y filtrado de 3.000 prendas `<= 300 ms`**. |
| **Interfaz condicional** | `uiFlow.test.tsx` (1 prueba) | Visibilidad dinámica de *Talla de anillo* (solo Anillo) vs *Largo cm* (solo Cadena/Collar) en `JewelryFormPage`. |
| **Motor de sincronización** | `syncEngine.test.ts` (2 pruebas) | Conservación de pendientes tras `403 DEVICE_REVOKED`; captura de `CONFLICT` sin sobrescritura silenciosa y resolución manual `RESOLVE_CONFLICT`. |
| **Endurecimiento** | `hardening.test.ts` (3 pruebas) | Desconexión abrupta a mitad del `push` (`0` operaciones perdidas, incremento de `retry_count` y recuperación limpia al reconectar); limpieza de caché local solo en fotos `SYNCED` sin tocar `PENDING`; **búsqueda `<= 300 ms` con 3.000 prendas y 9.000 registros de fotografías**. |

### 1.2 Backend — Pytest + FastAPI TestClient + Alembic (`backend/tests/`)

| Suite | Archivo | Escenarios verificados |
|---|---|---|
| **Seguridad, RBAC, Dispositivos y Auditoría** | `test_api_and_sync.py` | Migraciones Alembic `0001` + `0002`; RBAC (`ADMIN`/`EMPLOYEE`/`READ_ONLY`); `409 VERSION_CONFLICT` en `PATCH`; revocación de dispositivo (`403 DEVICE_REVOKED`); bloqueo DB append-only contra `UPDATE`/`DELETE` en `audit_log`. |
| **Sincronización entre 2 dispositivos** | `test_api_and_sync.py` | Idempotencia ante 3 reintentos (`0` duplicados); fusión automática segura de campos disjuntos (`MERGED`); conflicto en mismo campo (`CONFLICT` en `status` sin sobrescritura); `RESOLVE_CONFLICT`; colisión de código offline (`CODE_DUPLICATE`); `pull` incremental. |
| **Pipeline independiente de fotografías** | `test_api_and_sync.py` | Rechazo de archivo no-imagen (magic bytes); rechazo por hash corrupto (`422 HASH_MISMATCH`); subida `thumb` -> `full` -> `SYNCED`; reintento idempotente; descarga autenticada. |
| **Importación masiva e Informes Excel** | `test_phase3_protection.py` | Vista previa y commit `.xlsx` con duplicados/errores; reimportación estrictamente idempotente; informe operativo sin valoración económica; validación de archivo `.xlsx` descargado con `openpyxl`. |
| **Usuarios, Roles y Protección último ADMIN** | `test_phase3_protection.py` | Creación/edición de usuarios y roles; bloqueo `409 LAST_ADMIN_PROTECTED`. |
| **Respaldos cifrados, Retención 30 días y Restauración** | `test_phase3_protection.py` | Cifrado autenticado AES-256-GCM (rechazo con llave incorrecta); purga de respaldo de 35 días por retención de 30 días; respaldo independiente de fotografías; **restauración completa verificada con 100% coincidencia SHA-256**. |
| **Endurecimiento (Seguridad, Concurrencia y 9.000 fotos)** | `test_phase4_hardening.py` | Cabeceras HTTP de seguridad y rate-limit `429` en login; concurrencia de 4 dispositivos con 0 pérdida de operaciones; consultas paginadas y `pull` sobre **3.000 prendas + 9.000 fotografías**. |

---

## 2. Comandos de Ejecución

```powershell
# Backend (9 suites Pytest)
cd backend
.\.venv\Scripts\python.exe -m pytest -v

# Frontend (15 pruebas Vitest + TypeScript estricto + Build PWA)
cd frontend
node ./node_modules/vitest/vitest.mjs run
node ./node_modules/typescript/bin/tsc -b
node ./node_modules/vite/bin/vite.js build
```
