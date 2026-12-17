# Sistema de Inventario de Joyería (PWA Offline-First)

Sistema profesional de inventario individualizado para joyería (~3.000 prendas, 2–5 usuarios) diseñado con arquitectura **monolítica modular**, **offline-first** (IndexedDB/Dexie.js + Workbox), sincronización incremental multidispositivo con control optimista de versiones y respaldos independientes.

## Estado actual del proyecto

- **Fase 0 — Descubrimiento y Diseño:** Completada.
- **Fase 1 — MVP Offline (`frontend/`):** Completada y verificada.
- **Fase 2 — Backend y Sincronización (`backend/` + integración `frontend/`):** Completada y verificada.
- **Fase 3 — Protección y Operación:** Completada y verificada.
- **Fase 4 — Endurecimiento (Seguridad, Desconexión, Concurrencia, 9.000 fotos, Despliegue y Runbook):** Completada y verificada. **Proyecto listo para revisión final y despliegue.**

---

## Inicio rápido en Windows (instalación y uso en un clic)

- **Primera vez en un PC nuevo:** haz doble clic en [`instalar-en-pc.bat`](instalar-en-pc.bat) (ver guía sencilla en [`LEEME_CLIENTE.txt`](LEEME_CLIENTE.txt)).
- **Uso diario:** haz doble clic sobre [`iniciar-joyeria.bat`](iniciar-joyeria.bat) en la raíz del proyecto para levantar automáticamente el Backend (`http://127.0.0.1:8000`), el Frontend PWA (`http://127.0.0.1:5173/`) y abrir tu navegador.

## Cómo ejecutar el Backend (FastAPI + PostgreSQL + Alembic)

1. Copiar `backend/.env.example` a `backend/.env` y configurar `DATABASE_URL`, `JWT_SECRET_KEY` y credenciales iniciales (nunca subir `.env` a Git).
2. *(Opcional con Docker)* Levantar PostgreSQL 16 + MinIO privado:
   ```powershell
   docker compose -f infrastructure/deployment/docker-compose.yml up -d
   ```
3. Aplicar migraciones Alembic y ejecutar el servidor API:
   ```powershell
   cd backend
   .\.venv\Scripts\python.exe -m alembic upgrade head
   .\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
   ```
4. Ejecutar pruebas automatizadas del backend (`Pytest`):
   ```powershell
   cd backend
   .\.venv\Scripts\python.exe -m pytest -v
   ```

## Cómo ejecutar el Frontend PWA (React + TypeScript + Dexie + Workbox)

```powershell
cd frontend
# Desarrollo
node ./node_modules/vite/bin/vite.js

# Pruebas automatizadas (Vitest + IndexedDB + Sync + benchmark 3.000 prendas)
node ./node_modules/vitest/vitest.mjs run

# Compilación estricta TypeScript + Build PWA
node ./node_modules/typescript/bin/tsc -b
node ./node_modules/vite/bin/vite.js build
```

---

## Documentación técnica

- **Fase 0:** [requirements.md](docs/requirements.md), [architecture.md](docs/architecture.md), [database.md](docs/database.md), [ui-prototype.md](docs/ui-prototype.md), [prototype.html](docs/prototype.html)
- **Fase 1:** [offline.md](docs/offline.md), [user-guide.md](docs/user-guide.md)
- **Fase 2:** [api.md](docs/api.md), [sync.md](docs/sync.md), [conflicts.md](docs/conflicts.md), [devices.md](docs/devices.md)
- **Fase 3:** [backup.md](docs/backup.md), [recovery.md](docs/recovery.md), [audit.md](docs/audit.md), [roles.md](docs/roles.md), [import.md](docs/import.md)
- **Fase 4:** [testing.md](docs/testing.md), [performance.md](docs/performance.md), [deployment.md](docs/deployment.md), [runbook.md](docs/runbook.md)
