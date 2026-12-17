import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import QRCode from 'qrcode';
import JsBarcode from 'jsbarcode';
import { Printer, QrCode, Search, Tag } from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
import { Button, EmptyState, FieldLabel, Surface } from '../../components/ui/Primitives';
import { searchInventory } from '../../database/repositories/inventoryRepository';
import type { JewelryItemSummary } from '../../types/domain';
import { formatGrams } from '../../utils/formatters';

type BarcodeFormat = 'QR' | 'CODE128';

interface LabelPreset {
  id: string;
  name: string;
  widthMm: number;
  heightMm: number;
}

const LABEL_PRESETS: LabelPreset[] = [
  { id: 'standard', name: 'Estándar colgante (40 × 25 mm)', widthMm: 40, heightMm: 25 },
  { id: 'ring', name: 'Anillo / Bandera (70 × 12 mm)', widthMm: 70, heightMm: 12 },
  { id: 'large', name: 'Etiqueta amplia (50 × 30 mm)', widthMm: 50, heightMm: 30 },
];

export function LabelsPage() {
  const { catalogs } = useAppContext();
  const [searchParams] = useSearchParams();
  const preselectedItemId = searchParams.get('item');

  const [items, setItems] = useState<JewelryItemSummary[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [format, setFormat] = useState<BarcodeFormat>('QR');
  const [widthMm, setWidthMm] = useState<number>(40);
  const [heightMm, setHeightMm] = useState<number>(25);
  const [search, setSearch] = useState('');

  const categoryMap = useMemo(
    () => new Map(catalogs.categories.map((c) => [c.id, c.name])),
    [catalogs.categories],
  );

  useEffect(() => {
    searchInventory({ search }).then((res) => {
      setItems(res.items);
      if (preselectedItemId && selectedIds.size === 0) {
        if (res.items.some((i) => i.item.id === preselectedItemId)) {
          setSelectedIds(new Set([preselectedItemId]));
        }
      }
    });
  }, [search, preselectedItemId]);

  const selectedItems = useMemo(
    () => items.filter((s) => selectedIds.has(s.item.id)),
    [items, selectedIds],
  );

  function toggleSelection(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="space-y-5 animate-jc-in">
      <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-xs text-[#8C8981]">
          Generación offline de etiquetas imprimibles adaptables al tamaño físico de tu impresora.
        </p>
        <Button
          type="button"
          variant="primary"
          size="md"
          disabled={selectedItems.length === 0}
          onClick={() => window.print()}
        >
          <Printer className="h-4 w-4 text-[#D5C39A]" />
          Imprimir ({selectedItems.length})
        </Button>
      </div>

      <div className="no-print grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Surface className="lg:col-span-4 p-5 space-y-4">
          <div className="flex items-center gap-2">
            <QrCode className="h-4 w-4 text-[#B49A62]" />
            <h3 className="font-display text-xl font-semibold text-[#252522]">Formato y Tamaño</h3>
          </div>

          <div>
            <FieldLabel>Tipo de código</FieldLabel>
            <div className="grid grid-cols-2 gap-2">
              {(['QR', 'CODE128'] as BarcodeFormat[]).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setFormat(fmt)}
                  className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    format === fmt
                      ? 'border-[#252522] bg-[#252522] text-white'
                      : 'border-[#E5E0D5] bg-white text-[#5E5B54] hover:border-[#B49A62]'
                  }`}
                >
                  {fmt === 'QR' ? 'Código QR' : 'Code128'}
                </button>
              ))}
            </div>
          </div>

          <div>
            <FieldLabel>Plantilla rápida</FieldLabel>
            <select
              onChange={(e) => {
                const preset = LABEL_PRESETS.find((p) => p.id === e.target.value);
                if (preset) {
                  setWidthMm(preset.widthMm);
                  setHeightMm(preset.heightMm);
                }
              }}
              className="jc-input !text-xs"
            >
              {LABEL_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel>Ancho (mm)</FieldLabel>
              <input
                type="number"
                min={20}
                max={120}
                value={widthMm}
                onChange={(e) => setWidthMm(Math.max(20, Number(e.target.value) || 40))}
                className="jc-input font-mono"
              />
            </div>
            <div>
              <FieldLabel>Alto (mm)</FieldLabel>
              <input
                type="number"
                min={10}
                max={80}
                value={heightMm}
                onChange={(e) => setHeightMm(Math.max(10, Number(e.target.value) || 25))}
                className="jc-input font-mono"
              />
            </div>
          </div>
        </Surface>

        <Surface className="lg:col-span-8 p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-xl font-semibold text-[#252522]">
              Seleccionar piezas ({selectedIds.size})
            </h3>
            <div className="relative w-full sm:w-60">
              <Search className="h-3.5 w-3.5 text-[#8C8981] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filtrar por código..."
                className="jc-input !pl-9 !py-1.5 !text-xs"
              />
            </div>
          </div>

          <div className="max-h-60 overflow-y-auto divide-y divide-[#F4F1EA] border border-[#E5E0D5] rounded-xl">
            {items.length === 0 ? (
              <p className="p-6 text-xs text-[#8C8981] text-center">
                No hay prendas registradas todavía para etiquetar.
              </p>
            ) : (
              items.slice(0, 100).map((row) => (
                <label
                  key={row.item.id}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs cursor-pointer hover:bg-[#FAF8F4]"
                >
                  <span className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={selectedIds.has(row.item.id)}
                      onChange={() => toggleSelection(row.item.id)}
                      className="accent-[#252522]"
                    />
                    <strong className="font-mono text-[#252522]">{row.item.code}</strong>
                    <span className="text-[#8C8981]">
                      {categoryMap.get(row.item.category_id) ?? '—'}
                    </span>
                  </span>
                  <span className="font-mono text-[#5E5B54] tabular-nums">
                    {formatGrams(row.item.gross_weight_g, 2)}
                  </span>
                </label>
              ))
            )}
          </div>
        </Surface>
      </div>

      {selectedItems.length === 0 ? (
        <EmptyState
          icon={Tag}
          title="Vista previa de impresión"
          description="Selecciona una o varias piezas arriba para generar sus etiquetas QR o Code128 en milímetros exactos."
        />
      ) : (
        <Surface className="p-6">
          <p className="no-print text-[11px] font-semibold uppercase tracking-[0.12em] text-[#8C8981] mb-4">
            Hoja de impresión · {widthMm} × {heightMm} mm · {format}
          </p>
          <div className="flex flex-wrap gap-3">
            {selectedItems.map((summary) => (
              <PrintableLabelCard
                key={`${summary.item.id}-${format}-${widthMm}-${heightMm}`}
                summary={summary}
                categoryName={categoryMap.get(summary.item.category_id) ?? 'Joya'}
                format={format}
                widthMm={widthMm}
                heightMm={heightMm}
              />
            ))}
          </div>
        </Surface>
      )}
    </div>
  );
}

function PrintableLabelCard({
  summary,
  categoryName,
  format,
  widthMm,
  heightMm,
}: {
  summary: JewelryItemSummary;
  categoryName: string;
  format: BarcodeFormat;
  widthMm: number;
  heightMm: number;
}) {
  const qrCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const barcodeSvgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (format === 'QR' && qrCanvasRef.current) {
      const sizePx = Math.max(36, Math.min(84, Math.round(heightMm * 2.6)));
      QRCode.toCanvas(qrCanvasRef.current, summary.item.code, {
        width: sizePx,
        margin: 0,
      }).catch(() => {});
    }
    if (format === 'CODE128' && barcodeSvgRef.current) {
      try {
        JsBarcode(barcodeSvgRef.current, summary.item.code, {
          format: 'CODE128',
          width: 1.2,
          height: Math.max(16, Math.round(heightMm * 1.1)),
          displayValue: false,
          margin: 0,
        });
      } catch {
        // Ignore non-ASCII characters
      }
    }
  }, [summary.item.code, format, heightMm]);

  return (
    <div
      style={{ width: `${widthMm}mm`, minHeight: `${heightMm}mm` }}
      className="border border-dashed border-[#B49A62] bg-white p-1.5 flex items-center justify-between gap-2 overflow-hidden break-inside-avoid"
    >
      <div className="min-w-0 flex-1 leading-tight">
        <p className="font-mono font-bold text-[10px] text-[#252522] truncate">
          {summary.item.code}
        </p>
        <p className="text-[9px] text-[#5E5B54] truncate">{categoryName}</p>
        <p className="text-[9px] font-mono text-[#252522] tabular-nums">
          B: {summary.item.gross_weight_g.toFixed(2)}g
          {summary.totalNetMetalG > 0 ? ` · M: ${summary.totalNetMetalG.toFixed(2)}g` : ''}
        </p>
      </div>
      {format === 'QR' ? (
        <canvas ref={qrCanvasRef} className="shrink-0" />
      ) : (
        <svg ref={barcodeSvgRef} className="max-w-[55%] shrink-0" />
      )}
    </div>
  );
}
