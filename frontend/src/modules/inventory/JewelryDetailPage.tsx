import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  Edit3,
  History,
  Tag,
} from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
import { ItemStatusBadge, PhotoBlobImage, SyncStatusBadge } from '../../components/StatusBadges';
import {
  archiveJewelryItem,
  getJewelryItemDetail,
  type JewelryItemDetail,
} from '../../database/repositories/inventoryRepository';
import { formatCarats, formatDateTime, formatGrams } from '../../utils/formatters';
import { calculateItemWeights, calculateStoneGroupCarats, caratsToGrams } from '../../utils/weights';

export function JewelryDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { catalogs, config, refreshState } = useAppContext();

  const [detail, setDetail] = useState<JewelryItemDetail | null>(null);
  const [selectedPhotoId, setSelectedPhotoId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  async function loadDetail() {
    if (!id) return;
    setLoading(true);
    const data = await getJewelryItemDetail(id);
    setDetail(data);
    if (data && data.photos.length > 0) {
      setSelectedPhotoId((prev) => prev || data.photos[0].id);
    }
    setLoading(false);
  }

  useEffect(() => {
    void loadDetail();
  }, [id]);

  if (loading) {
    return (
      <div className="rounded-xl border border-[#e7e5e0] bg-white p-8 text-center text-sm text-[#5b6470]">
        Cargando ficha de joya...
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="rounded-xl border border-[#e7e5e0] bg-white p-8 text-center space-y-3">
        <p className="text-sm text-[#5b6470]">No se encontró la prenda solicitada.</p>
        <Link to="/inventario" className="text-sm font-semibold text-[#7d622e] hover:underline">
          Volver al inventario
        </Link>
      </div>
    );
  }

  const { item, materials, stones, photos, audit } = detail;
  const category = catalogs.categories.find((c) => c.id === item.category_id);
  const weights = calculateItemWeights(
    item.gross_weight_g,
    materials,
    stones,
    config?.weight_tolerance_abs_g,
    config?.weight_tolerance_pct,
  );

  async function handleArchive() {
    if (
      !window.confirm(
        `¿Deseas archivar la prenda ${item.code}? El registro nunca se elimina físicamente y permanecerá en el historial.`,
      )
    ) {
      return;
    }
    await archiveJewelryItem(item.id);
    await refreshState();
    await loadDetail();
  }

  return (
    <div className="space-y-5 max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl border border-[#e7e5e0] bg-white p-5">
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={() => navigate('/inventario')}
            className="rounded-lg border border-[#e7e5e0] p-2 hover:bg-[#faf9f7] mt-0.5"
            aria-label="Volver al inventario"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-bold font-mono">{item.code}</h2>
              <ItemStatusBadge status={item.status} />
              <SyncStatusBadge status={item.sync_status} />
            </div>
            <p className="text-xs text-[#5b6470] mt-1">
              {category?.name ?? 'Sin categoría'} · Versión v{item.version} · Actualizada:{' '}
              {formatDateTime(item.updated_at)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={`/inventario/${item.id}/editar`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#d6d3cc] bg-white px-3.5 py-2 text-xs font-semibold hover:bg-[#faf9f7]"
          >
            <Edit3 className="h-3.5 w-3.5" />
            Editar
          </Link>
          <Link
            to={`/etiquetas?item=${item.id}`}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#9a7b3e] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#7d622e]"
          >
            <Tag className="h-3.5 w-3.5" />
            Etiqueta QR/Code128
          </Link>
          {item.status !== 'ARCHIVED' && (
            <button
              type="button"
              onClick={() => void handleArchive()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-stone-50 px-3.5 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100"
            >
              <Archive className="h-3.5 w-3.5" />
              Archivar
            </button>
          )}
        </div>
      </div>

      {weights.hasWarning && weights.warningMessage && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700 mt-0.5" />
          <span>{weights.warningMessage}</span>
        </div>
      )}

      {/* Gallery & Specs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-xl border border-[#e7e5e0] bg-white p-5 space-y-3">
          <h3 className="text-sm font-bold">Fotografías ({photos.length})</h3>
          {photos.length === 0 ? (
            <div className="aspect-video rounded-xl border border-dashed border-[#d6d3cc] bg-[#faf9f7] flex items-center justify-center text-xs text-[#5b6470]">
              Esta prenda no tiene fotografías registradas aún.
            </div>
          ) : (
            <>
              <div className="aspect-square max-h-80 w-full rounded-xl overflow-hidden bg-[#f3f1ec] border border-[#e7e5e0]">
                <PhotoBlobImage
                  photoId={selectedPhotoId ?? photos[0].id}
                  variant="full"
                  alt={`Fotografía de ${item.code}`}
                  className="h-full w-full object-contain"
                />
              </div>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {photos.map((p, idx) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedPhotoId(p.id)}
                    className={`h-16 w-16 shrink-0 rounded-lg overflow-hidden border-2 ${
                      (selectedPhotoId ?? photos[0].id) === p.id
                        ? 'border-[#9a7b3e]'
                        : 'border-transparent'
                    }`}
                  >
                    <PhotoBlobImage photoId={p.id} variant="thumb" alt={`Miniatura ${idx + 1}`} />
                  </button>
                ))}
              </div>
            </>
          )}
        </section>

        <section className="rounded-xl border border-[#e7e5e0] bg-white p-5 space-y-4">
          <h3 className="text-sm font-bold">Pesos y Especificaciones</h3>

          <div className="grid grid-cols-3 gap-2.5 text-center">
            <div className="rounded-lg bg-[#faf9f7] border border-[#e7e5e0] p-3">
              <p className="text-[11px] uppercase text-[#5b6470] font-semibold">Bruto</p>
              <p className="text-sm font-bold mt-1 font-mono">{formatGrams(weights.grossWeightG, 3)}</p>
            </div>
            <div className="rounded-lg bg-[#faf9f7] border border-[#e7e5e0] p-3">
              <p className="text-[11px] uppercase text-[#5b6470] font-semibold">Metal neto</p>
              <p className="text-sm font-bold mt-1 font-mono">{formatGrams(weights.totalNetMetalG, 3)}</p>
            </div>
            <div className="rounded-lg bg-[#faf9f7] border border-[#e7e5e0] p-3">
              <p className="text-[11px] uppercase text-[#5b6470] font-semibold">Piedras</p>
              <p className="text-sm font-bold mt-1 font-mono">{formatCarats(weights.totalStonesCt, 3)}</p>
              <p className="text-[10px] text-[#5b6470]">{formatGrams(weights.totalStonesG, 3)}</p>
            </div>
          </div>

          <div className="space-y-2 text-sm">
            <h4 className="text-xs font-bold uppercase tracking-wide text-[#5b6470]">
              Composición Metálica
            </h4>
            {materials.map((m) => {
              const mat = catalogs.materials.find((x) => x.id === m.material_id)?.name ?? '—';
              const pur = m.purity_id
                ? catalogs.purities.find((x) => x.id === m.purity_id)?.label ?? '—'
                : 'No aplica';
              const fin = catalogs.finishes.find((x) => x.id === m.finish_id)?.name ?? '—';
              return (
                <div
                  key={m.id}
                  className="flex justify-between rounded-lg border border-[#f1efea] bg-[#faf9f7] px-3 py-2"
                >
                  <span>
                    {mat} · {pur} · {fin}
                  </span>
                  <span className="font-mono font-semibold">{formatGrams(m.net_metal_weight_g, 3)}</span>
                </div>
              );
            })}
          </div>

          {stones.length > 0 && (
            <div className="space-y-2 text-sm">
              <h4 className="text-xs font-bold uppercase tracking-wide text-[#5b6470]">Piedras</h4>
              {stones.map((s) => {
                const stName = catalogs.stoneTypes.find((x) => x.id === s.stone_type_id)?.name ?? 'Piedra';
                const totalCt = calculateStoneGroupCarats(s);
                const totalG = caratsToGrams(totalCt);
                return (
                  <div
                    key={s.id}
                    className="rounded-lg border border-[#f1efea] bg-[#faf9f7] px-3 py-2 text-xs space-y-0.5"
                  >
                    <div className="flex justify-between font-semibold text-sm">
                      <span>
                        {stName} × {s.quantity}
                      </span>
                      <span className="font-mono">
                        {formatCarats(totalCt, 3)} ({formatGrams(totalG, 3)})
                      </span>
                    </div>
                    <p className="text-[#5b6470]">
                      Modo: {s.weight_entry_mode === 'PER_STONE' ? 'Por piedra' : 'Total del grupo'} (
                      {s.weight_ct_value} ct)
                      {s.diameter_mm ? ` · Ø ${s.diameter_mm} mm` : ''}
                      {s.length_mm || s.width_mm ? ` · ${s.length_mm ?? '—'}×${s.width_mm ?? '—'} mm` : ''}
                      {s.depth_mm ? ` · Prof. ${s.depth_mm} mm` : ''}
                    </p>
                  </div>
                );
              })}
            </div>
          )}

          <div className="space-y-1.5 text-sm border-t border-[#e7e5e0] pt-3">
            <h4 className="text-xs font-bold uppercase tracking-wide text-[#5b6470]">Dimensiones</h4>
            <dl className="grid grid-cols-2 gap-y-1 text-xs">
              {item.ring_size !== null && (
                <>
                  <dt className="text-[#5b6470]">Talla anillo:</dt>
                  <dd className="font-semibold">
                    {item.ring_size} ({item.ring_size_system ?? 'US'})
                  </dd>
                </>
              )}
              {item.length_cm !== null && (
                <>
                  <dt className="text-[#5b6470]">Largo:</dt>
                  <dd className="font-semibold">{item.length_cm} cm</dd>
                </>
              )}
              {item.width_mm !== null && (
                <>
                  <dt className="text-[#5b6470]">Ancho:</dt>
                  <dd className="font-semibold">{item.width_mm} mm</dd>
                </>
              )}
              {item.height_mm !== null && (
                <>
                  <dt className="text-[#5b6470]">Alto:</dt>
                  <dd className="font-semibold">{item.height_mm} mm</dd>
                </>
              )}
              {item.diameter_mm !== null && (
                <>
                  <dt className="text-[#5b6470]">Diámetro:</dt>
                  <dd className="font-semibold">{item.diameter_mm} mm</dd>
                </>
              )}
            </dl>
            {item.observations && (
              <div className="pt-2">
                <p className="text-xs font-bold uppercase tracking-wide text-[#5b6470]">Observaciones</p>
                <p className="text-sm text-[#1e242b] mt-0.5 whitespace-pre-line">{item.observations}</p>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Audit Trail */}
      <section className="rounded-xl border border-[#e7e5e0] bg-white p-5">
        <div className="flex items-center gap-2 mb-3">
          <History className="h-4 w-4 text-[#9a7b3e]" />
          <h3 className="text-sm font-bold">Historial Local de Modificaciones ({audit.length})</h3>
        </div>
        {audit.length === 0 ? (
          <p className="text-xs text-[#5b6470]">Sin movimientos registrados.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#e7e5e0] text-left uppercase text-[#5b6470]">
                  <th className="py-2 pr-2">Fecha</th>
                  <th className="py-2 px-2">Acción</th>
                  <th className="py-2 px-2">Campo</th>
                  <th className="py-2 px-2">Anterior → Nuevo</th>
                  <th className="py-2 pl-2">Estado sync</th>
                </tr>
              </thead>
              <tbody>
                {audit.map((entry) => (
                  <tr key={entry.id} className="border-b border-[#f1efea] last:border-0">
                    <td className="py-2 pr-2 whitespace-nowrap">{formatDateTime(entry.client_timestamp)}</td>
                    <td className="py-2 px-2 font-semibold">{entry.action}</td>
                    <td className="py-2 px-2 font-mono">{entry.field_name ?? '—'}</td>
                    <td className="py-2 px-2">
                      {entry.old_value !== null ? `${JSON.stringify(entry.old_value)} → ` : ''}
                      {JSON.stringify(entry.new_value)}
                    </td>
                    <td className="py-2 pl-2">{entry.sync_result}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
