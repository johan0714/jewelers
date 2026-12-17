# Guía de Uso — Inventario de Joyería (Fase 1 — MVP Offline)

**Versión:** 1.0 (Fase 1)  
**Dispositivos soportados:** Celulares Android (Chrome), Tablets y Computadores Windows (Chrome / Edge).

---

## 1. Instalación como Aplicación (PWA)

1. Abre la aplicación en **Chrome** o **Edge** una primera vez con conexión a internet (para descargar el aplicativo en caché Workbox).
2. **En celular Android:** toca el menú (`⋮`) → **Instalar aplicación** o **Agregar a pantalla principal**.
3. **En computador Windows:** haz clic en el ícono de instalación en la barra de direcciones → **Instalar**.
4. A partir de ese momento podrás abrir la aplicación incluso **sin conexión a internet**.

---

## 2. Registrar una Prenda con Fotografías (Flujo Rápido <= 60 s)

1. Pulsa **+ Nueva prenda** (barra lateral en PC o botón central en la barra inferior del celular).
2. **Fotografías (opcional pero recomendado):** pulsa **Tomar foto** para abrir directamente la cámara trasera o **Galería** para adjuntar hasta **5 fotos** (se comprimen automáticamente a WebP). Puedes reordenarlas con las flechas; la primera será la **Portada**.
3. **Código único:** digita el código o pulsa **Sugerir** para generar el siguiente consecutivo según la categoría (ej. `ANI-00001`).
4. **Categoría:** selecciona el tipo de joya. El formulario mostrará **únicamente las dimensiones pertinentes** (ej. *Talla de anillo 3–16* solo para Anillos; *Largo cm* para Cadenas y Pulseras).
5. **Composición metálica:** selecciona **Material** (`Oro`, `Plata`, `Acero quirúrgico`). Las listas de **Pureza** y **Acabado** se ajustan automáticamente (ej. *Baño dorado* aparece como acabado de *Plata 925*). Ingresa el **Peso neto del metal (g)**.
6. **Peso bruto y piedras:**
   - Digita el **Peso bruto total (g)**.
   - Si la prenda tiene piedras, pulsa **+ Agregar piedra**, indica cantidad y elige con claridad si el peso en quilates corresponde **Por piedra (multiplica)** o al **Total del grupo (no multiplica)**.
   - El sistema calcula automáticamente el equivalente en gramos (`1 ct = 0,2 g`) y muestra una **advertencia amarilla** si hay diferencia fuera de tolerancia respecto al peso bruto (sin cambiar tus números).
7. Pulsa **Guardar prenda (Local)**. El registro queda guardado inmediatamente en el dispositivo con insignia **Pendiente**.

---

## 3. Buscar, Filtrar y Editar Prendas

1. Ve a **Inventario**.
2. Escribe cualquier código u observación en el buscador superior (diseñado para responder en `<= 300 ms` incluso con 3.000 prendas).
3. Usa **Filtros avanzados** para combinar categoría, material, pureza, acabado, estado (`Disponible`, `Reservada`, `Vendida`, `Archivada`), estado de sincronización o rango de peso bruto.
4. Toca una prenda para abrir su **Ficha Detallada**, ver sus fotografías, pesos calculados e historial local de modificaciones, o pulsa **Editar** / **Archivar** (archivado lógico sin borrado físico).

---

## 4. Generar e Imprimir Etiquetas (QR o Code128)

1. Abre **Etiquetas** (o pulsa **Etiqueta QR/Code128** desde la ficha de una prenda).
2. Selecciona **Código QR** o **Barras Code128**.
3. Elige una plantilla de tamaño (`40 × 25 mm` estándar, `70 × 12 mm` anillo/bandera o medidas personalizadas en milímetros).
4. Marca una o varias prendas y pulsa **Imprimir** para enviar a tu impresora de etiquetas o exportar a PDF.

---

## 5. Administrar Catálogos y Parámetros

Desde **Catálogos** puedes:
- Crear nuevas categorías definiendo qué dimensiones son pertinentes para cada una.
- Agregar materiales, purezas, acabados y tipos de piedras.
- Configurar el **sistema de tallaje de anillos**, el máximo de fotografías por prenda, la tolerancia de advertencia de pesos y el nombre del dispositivo.

---

## 6. Consultar la Cola Offline (Outbox)

Desde **Cola Offline** (o tocando el indicador superior de pendientes) puedes verificar:
- Cuántas operaciones locales esperan sincronización con el servidor central (Fase 2).
- Cuántas fotografías locales están almacenadas y cuánto espacio ocupan en el dispositivo.

> **Recomendación importante (Fase 1):** No borres los datos del navegador ni desinstales la aplicación mientras existan operaciones en estado **Pendiente**, ya que en Fase 1 todavía no están respaldadas en el servidor central.
