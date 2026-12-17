# Diseño de Formularios y Prototipo Visual — Inventario de Joyería

**Versión del documento:** 1.0 (Fase 0 — Descubrimiento y Diseño)  
**Estado:** Pendiente de revisión y aprobación  
**Prototipo navegable:** [`docs/prototype.html`](./prototype.html) *(abrir directamente en cualquier navegador para revisión de diseño; utiliza únicamente datos ilustrativos de muestra)*

---

## 1. Lineamientos de Diseño Visual

Orientado a una joyería profesional: **limpio, sobrio, legible y rápido de operar**, evitando saturación visual o exceso de colores.

### 1.1 Paleta Sobria
- **Fondo principal:** Marfil suave `#FAF9F7`
- **Superficies / tarjetas:** Blanco puro `#FFFFFF` con borde `#E7E5E0`
- **Texto principal:** Grafito `#1E242B` / Secundario `#5B6470`
- **Acento de marca:** Dorado champaña sobrio `#9A7B3E` (hover `#7E632F`)
- **Estados de prenda (etiquetas discretas):**
  - `Disponible` (`AVAILABLE`): Verde salvia suave
  - `Reservada` (`RESERVED`): Ámbar cálido
  - `Vendida` (`SOLD`): Azul pizarra
  - `Archivada` (`ARCHIVED`): Gris neutro
- **Estados de sincronización (siempre visibles y honestos):**
  - `Sincronizado` (`SYNCED`): Indicador verde discreto
  - `Pendiente` (`PENDING`): Indicador ámbar con texto *"Solo en este dispositivo"*
  - `Conflicto` (`CONFLICT`): Indicador rojo/terracota con acceso directo a resolución
  - `Error` (`ERROR`): Indicador rojo con botón de reintento y detalle

### 1.2 Adaptabilidad Responsive (Celular Android, Tablet y PC Windows)
- **Computador (`>= 1024px`):** navegación lateral fija a la izquierda, barra superior con estado de conexión/sincronización, tablas amplias con columnas claras, barra de filtros horizontal visible y formularios en 2 columnas balanceadas.
- **Celular (`< 768px`):** barra superior compacta con indicador offline/pendientes, navegación inferior de 4–5 accesos clave (*Inicio, Inventario, + Nueva, Sync, Más*), inventario en tarjetas táctiles con miniatura, formularios en **1 columna** con controles grandes (`>= 44px` de alto) y acceso inmediato a cámara.

---

## 2. Diseño de Formularios Principales

### 2.1 Formulario de Registro / Edición de Prenda (Meta: <= 60 segundos con 2 fotos)

Diseñado por bloques claros en orden natural de trabajo en vitrina/mesa de pesaje:

1. **Bloque 1 — Fotografías (Acceso prioritario en móvil)**
   - Botones grandes: **Tomar foto** (`capture="environment"`) y **Galería**.
   - Miniaturas reordenables (drag o botones ↑/↓), primera foto marcada como *Portada*.
   - Contador `N / 5`, peso comprimido en KB y estado (`Local pendiente` / `Sincronizada`).
   - Confirmación explícita antes de eliminar una foto no sincronizada.
2. **Bloque 2 — Identificación y Categoría**
   - `Código único` (manual o botón *Sugerir código* según prefijo de categoría; validación de unicidad instantánea en IndexedDB).
   - `Categoría` (selector rápido; al cambiar, muestra/oculta automáticamente solo las dimensiones pertinentes).
   - `Estado` (`Disponible` por defecto; en edición permite `Reservada`, `Vendida`; `Archivada` solo para `ADMIN` vía acción confirmada).
3. **Bloque 3 — Composición Metálica**
   - `Material` (`Oro`, `Plata`, `Acero quirúrgico`).
   - `Pureza` (filtrada automáticamente por material: ej. Oro → `18K`, Plata → `925`, Acero → `No aplica`).
   - `Acabado` (filtrado automáticamente por material: ej. Oro → `Amarillo/Blanco/Rosa`, Plata → `Natural/Baño dorado`).
   - `Peso neto del metal (g)` (`inputmode="decimal"`, `>= 0`).
   - *(El modelo soporta múltiples composiciones; en la UI inicial se presenta 1 composición para velocidad, preparada para habilitar "+ Agregar metal" en evolución futura sin migrar datos).*
4. **Bloque 4 — Peso Bruto y Piedras**
   - `Peso bruto total (g)` (`inputmode="decimal"`, `>= 0`).
   - Sección colapsable / opcional **Piedras** (`+ Agregar piedra`):
     - `Tipo de piedra` (catálogo).
     - `Cantidad` (`>= 1`).
     - `Modalidad de peso`: radio/switch claro **`Peso por piedra (ct)`** (`PER_STONE`) vs **`Peso total del grupo (ct)`** (`GROUP_TOTAL`).
     - `Valor en quilates (ct)` con cálculo en vivo visible: ej. `12 × 0,05 ct = 0,60 ct (0,120 g)` o `Total grupo: 0,60 ct (0,120 g)` para evitar confusiones y doble multiplicación.
     - Dimensiones de piedra opcionales (`largo`, `ancho`, `diámetro`, `profundidad` en mm).
   - **Panel resumen de pesos en vivo:**
     - Muestra: Peso bruto | Metal neto calculado | Piedras calculadas (`ct` y `g`) | Diferencia.
     - Si la diferencia excede la tolerancia configurable → **Banner de advertencia amarillo no bloqueante** (nunca cambia el número digitado por el usuario).
5. **Bloque 5 — Dimensiones Condicionales y Observaciones**
   - Renderiza únicamente los campos activos en `category.dimension_config` (ej. para *Anillo*: `Talla [3–16]` + etiqueta de sistema configurado + `Ancho (mm)`; para *Cadena*: `Largo (cm)` + `Ancho (mm)`).
   - `Observaciones` (texto libre multilínea).
6. **Barra de acciones fija inferior**
   - Botón secundario `Cancelar` y botón primario `Guardar prenda` (con subtexto *"Se guarda localmente al instante"* cuando está offline).

### 2.2 Ficha Detallada de Joya
- Encabezado con código, badge de estado de prenda, badge de sincronización, botón **Editar**, botón **Imprimir etiqueta** y (solo `ADMIN`) **Archivar**.
- Galería de fotografías con carga progresiva (miniatura inmediata + imagen completa bajo demanda) e indicador de estado de subida por foto.
- Tarjeta de pesos desglosados (bruto, metal neto calculado, piedras en `ct` y `g`).
- Tarjeta de composición metálica, piedras detalladas, dimensiones y observaciones.
- Pestaña/sección **Historial de modificaciones** (auditoría cronológica: usuario, dispositivo, fecha, campo, valor anterior → nuevo).

### 2.3 Listado de Inventario y Filtros
- Barra de búsqueda inmediata por código (objetivo `<= 300 ms` sobre 3.000 registros en IndexedDB).
- Filtros combinables: Categoría, Material, Pureza, Acabado, Estado, Rango de peso bruto (mín–máx) y Estado de sincronización.
- Paginación virtualizada o por lotes de 50 ítems para mantener fluidez en celulares Android.

### 2.4 Panel de Resolución de Conflictos (Sin sobrescritura silenciosa)
- Lista de conflictos activos indicando código de prenda, fecha y dispositivo involucrado.
- Vista comparativa lado a lado por cada campo en conflicto:
  - **Valor en este dispositivo (Local)** vs **Valor confirmado en servidor (Versión actual)**.
- El usuario/administrador elige explícitamente por campo (o versión completa) y confirma **Resolver y encolar nueva operación** sobre la última versión del servidor, dejando traza en `audit_log`.

### 2.5 Generación de Etiquetas (QR / Code128)
- Selector de tipo de código (`QR` o `Code128`) y tamaño de etiqueta en mm (ej. `70 × 12 mm` anillo / `40 × 25 mm` estándar).
- Vista previa fiel con: Código, QR/Code128, Categoría y Peso bruto/neto.
- Impresión directa individual o por lote seleccionado.

### 2.6 Asistente de Importación Masiva (Excel / CSV) — Fase 3
1. **Cargar archivo** (`.xlsx` / `.csv`) y cálculo de hash del archivo para idempotencia.
2. **Mapear columnas** del archivo a campos del sistema (auto-detección + ajuste manual).
3. **Vista previa y validación** (filas válidas, advertencias de peso, duplicados detectados y errores bloqueantes).
4. **Confirmar importación** con resumen auditable.

---

## 3. Cómo Revisar el Prototipo Visual

Abra el archivo [`docs/prototype.html`](./prototype.html) en su navegador (Chrome o Edge). Incluye:
- Selector de vistas: **Dashboard**, **Inventario**, **Nueva Prenda**, **Ficha de Joya** y **Conflictos**.
- Interruptor **Vista Escritorio / Vista Celular (390 px)** para evaluar la ergonomía responsive.
- Simulación interactiva de reglas de negocio de Fase 0 en el formulario (campos condicionales por categoría, selectores dependientes Material → Pureza → Acabado, cálculo en vivo `PER_STONE` vs `GROUP_TOTAL` y advertencia no bloqueante de consistencia de peso).
