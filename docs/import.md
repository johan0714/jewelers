# Importación Masiva desde Excel y CSV (Fase 3)

**Versión:** 1.0 (Fase 3 — Protección y Operación)

---

## 1. Flujo de Importación (Exclusivo `ADMIN`)

1. **Carga de archivo:** acepta `.xlsx` (Excel) o `.csv` (UTF-8 / UTF-8-BOM / Latin-1, coma o punto y coma).
2. **Detección y mapeo de columnas (`POST /api/import/preview`):** lee encabezados automáticamente y sugiere el mapeo con los campos del sistema (`code`, `category`, `material`, `purity`, `finish`, `gross_weight_g`, `net_metal_weight_g`, `status`, `ring_size`, dimensiones, observaciones y columnas opcionales de piedra). El administrador puede ajustar cualquier columna y revalidar.
3. **Validación y detección de duplicados:**
   - Valida existencia de categoría, material, pureza y acabado compatibles.
   - Valida pesos `>= 0` y talla de anillo entre `3` y `16`.
   - Detecta códigos duplicados dentro del mismo archivo y códigos ya existentes en la base de datos.
4. **Confirmación idempotente (`POST /api/import/commit`):**
   - Calcula el `SHA-256` del archivo completo (`import_batches.file_hash UNIQUE`).
   - Si el mismo archivo vuelve a enviarse, el servidor responde inmediatamente con `idempotent_replay: true` sin crear duplicados.
   - Registra un movimiento `IMPORTED` por prenda y un evento `IMPORT` en `audit_log`.

---

## 2. Ejemplo de Plantilla CSV / Excel

```csv
Codigo,Categoria,Material,Pureza,Acabado,Peso_Bruto,Peso_Neto,Estado,Talla,Piedra,Cantidad_Piedras,Modo_Piedra,Quilates
ANI-10001,Anillo,Oro,18K,Amarillo,4.20,4.05,Disponible,7,Diamante,10,PER_STONE,0.075
CAD-10002,Cadena / Collar,Plata,925,Baño dorado,12.50,12.50,Disponible,,,,,
```
