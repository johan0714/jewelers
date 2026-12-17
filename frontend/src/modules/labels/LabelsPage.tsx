import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import QRCode from 'qrcode';
import JsBarcode from 'jsbarcode';
import { Printer, QrCode } from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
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
    <div className="space-y-5">
      <div className="no-print flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#1e242b]">Generador de Etiquetas (QR / Code128)</h2>
          <p className="text-sm text-[#5b6470]">
            Generación 100% offline adaptable al tamaño físico de tu impresora de etiquetas.
          </p>
        </div>
        <button
          type="button"
          disabled={selectedItems.length === 0}
          onClick={() => window.print()}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#9a7b3e] px-4 py-2 text-sm font-semibold text-white hover:bg-[#7d622e] disabled:opacity-50"
        >
          <Printer className="h-4 w-4" />
          Imprimir ({selectedItems.length})
        </button>
      </div>

      {/* Controls */}
      <div className="no-print grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="rounded-xl border border-[#e7e5e0] bg-white p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold">
            <QrCode className="h-4 w-4 text-[#9a7b3e]" />
            <span>Formato y Tamaño</span>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#5b6470] mb-1">Tipo de código</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setFormat('QR')}
                className={`rounded-lg border px-3 py-2 text-xs font-semibold ${
                  format === 'QR'
                    ? 'border-[#9a7b3e] bg-[#f6f1e6] text-[#7d622e]'
                    : 'border-[#d6d3cc] bg-white'
                }`}
              >
                Código QR
              </button>
              <button
                type="button"
                onClick={() => setFormat('CODE128')}
                className={`rounded-lg border px-3 py-2 text-xs font-semibold ${
                  format === 'CODE128'
                    ? 'border-[#9a7b3e] bg-[#f6f1e6] text-[#7d622e]'
                    : 'border-[#d6d3cc] bg-white'
                }`}
              >
                Barras Code128
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#5b6470] mb-1">Plantilla rápida</label>
            <select
              onChange={(e) => {
                const preset = LABEL_PRESETS.find((p) => p.id === e.target.value);
                if (preset) {
                  setWidthMm(preset.widthMm);
                  setHeightMm(preset.heightMm);
                }
              }}
              className="w-full rounded-lg border border-[#d6d3cc] px-2.5 py-2 text-xs"
            >
              {LABEL_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-semibold text-[#5b6470] mb-1">Ancho (mm)</label>
              <input
                type="number"
                min={20}
                max={120}
                value={widthMm}
                onChange={(e) => setWidthMm(Math.max(20, Number(e.target.value) || 40))}
                className="w-full rounded-lg border border-[#d6d3cc] px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5b6470] mb-1">Alto (mm)</label>
              <input
                type="number"
                min={10}
                max={80}
                value={heightMm}
                onChange={(e) => setHeightMm(Math.max(10, Number(e.target.value) || 25))}
                className="w-full rounded-lg border border-[#d6d3cc] px-2.5 py-1.5 text-xs"
              />
            </div>
          </div>
        </div>

        {/* Item Picker */}
        <div className="lg:col-span-2 rounded-xl border border-[#e7e5e0] bg-white p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-bold">Seleccionar prendas ({selectedIds.size})</span>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar por código..."
              className="rounded-lg border border-[#d6d3cc] px-3 py-1.5 text-xs w-52"
            />
          </div>

          <div className="max-h-52 overflow-y-auto divide-y divide-[#f1efea] border border-[#e7e5e0] rounded-lg">
            {items.length === 0 ? (
              <p className="p-4 text-xs text-[#5b6470] text-center">
                No hay prendas registradas todavía para etiquetar.
              </p>
            ) : (
              items.slice(0, 100).map((row) => (
                <label
                  key={row.item.id}
                  className="flex items-center justify-between gap-3 px-3 py-2 text-xs cursor-pointer hover:bg-[#faf9f7]"
                >
                  <span className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={selectedIds.has(row.item.id)}
                      onChange={() => toggleSelection(row.item.id)}
                    />
                    <strong className="font-mono">{row.item.code}</strong>
                    <span className="text-[#5b6470]">
                      {categoryMap.get(row.item.category_id) ?? '—'}
                    </span>
                  </span>
                  <span className="font-mono text-[#5b6470]">
                    {formatGrams(row.item.gross_weight_g, 2)}
                  </span>
                </label>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Printable Preview Sheet */}
      <div className="rounded-xl border border-[#e7e5e0] bg-white p-5">
        <h3 className="no-print text-sm font-bold mb-4">
          Vista previa imprimible ({widthMm} × {heightMm} mm · {format})
        </h3>
        {selectedItems.length === 0 ? (
          <p className="text-xs text-[#5b6470]">
            Selecciona una o más prendas arriba para generar sus etiquetas imprimibles.
          </p>
        ) : (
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
        )}
      </div>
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
        // Ignore invalid barcode characters
      }
    }
  }, [summary.item.code, format, heightMm]);

  return (
    <div
      style={{ width: `${widthMm}mm`, minHeight: `${heightMm}mm` }}
      className="border border-dashed border-stone-400 bg-white p-1.5 flex items-center justify-between gap-2 overflow-hidden break-inside-avoid"
    >
      <div className="min-w-0 flex-1 leading-tight">
        <p className="font-mono font-bold text-[10px] truncate">{summary.item.code}</p>
        <p className="text-[9px] text-stone-700 truncate">{categoryName}</p>
        <p className="text-[9px] font-mono text-stone-800">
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
