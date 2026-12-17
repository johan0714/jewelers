import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  Edit3,
  Expand,
  Gem,
  History,
  Layers,
  Maximize2,
  Ruler,
  Scale,
  Tag,
} from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
import { ItemStatusBadge, PhotoBlobImage, SyncStatusBadge } from '../../components/StatusBadges';
import {
  Button,
  ConfirmModal,
  LightboxModal,
  PageLoader,
  Surface,
} from '../../components/ui/Primitives';
import { useToast } from '../../components/ui/ToastContext';
import {
  archiveJewelryItem,
  getJewelryItemDetail,
  type JewelryItemDetail,
} from '../../database/repositories/inventoryRepository';
import {
  formatCarats,
  formatDateTime,
  formatGrams,
  ITEM_STATUS_LABELS,
  PHOTO_SYNC_LABELS,
} from '../../utils/formatters';
import { calculateItemWeights, calculateStoneGroupCarats, caratsToGrams } from '../../utils/weights';

export function JewelryDetailPage() {
  const { id } = useParams<{ id?: string }>();
  const navigate = useNavigate();
  const { catalogs, config, authSession, refreshState } = useAppContext();
  const { notify } = useToast();

  const [detail, setDetail] = useState<JewelryItemDetail | null>(null);
  const [selectedPhotoId, setSelectedPhotoId] = useState<string | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [archiveModalOpen, setArchiveModalOpen] = useState(false);
  const [loading, setLoading] = useState(true);

  const canEdit = !authSession || authSession.user.role !== 'READ_ONLY';
  const canArchive = !authSession || authSession.user.role === 'ADMIN';

  async function loadDetail() {
    if (!id) return;
    setLoading(true);
    const data = await getJewelryItemDetail(id);
    setDetail(data);
    if (data && data.photos.length > 0) {
      setSelectedPhotoId((prev) =>
        prev && data.photos.some((p) => p.id === prev) ? prev : data.photos[0].id,
      );
    }
    setLoading(false);
  }

  useEffect(() => {
    void loadDetail();
  }, [id]);

  if (loading) {
    return <PageLoader message="Cargando ficha técnica de la pieza..." />;
  }

  if (!detail) {
    return (
      <Surface className="p-10 text-center space-y-3 max-w-lg mx-auto">
        <p className="font-display text-xl font-semibold text-[#252522]">Pieza no encontrada</p>
        <p className="text-xs text-[#8C8981]">
          El registro solicitado no se encuentra en la base de datos local.
        </p>
        <Link to="/inventario">
          <Button variant="secondary" size="sm">
            Volver al inventario
          </Button>
        </Link>
      </Surface>
    );
  }

  const { item, materials, stones, photos, audit } = detail;
  const category = catalogs.categories.find((c) => c.id === item.category_id);
  const activePhoto = photos.find((p) => p.id === selectedPhotoId) ?? photos[0] ?? null;

  const weights = calculateItemWeights(
    item.gross_weight_g,
    materials,
    stones,
    config?.weight_tolerance_abs_g,
    config?.weight_tolerance_pct,
  );

  async function confirmArchive() {
    await archiveJewelryItem(item.id);
    await refreshState();
    setArchiveModalOpen(false);
    notify({
      tone: 'info',
      title: `Pieza ${item.code} archivada`,
      description: 'Conservada con eliminación lógica y trazabilidad en historial.',
    });
    await loadDetail();
  }

  const hasDimensions =
    item.ring_size !== null ||
    item.length_cm !== null ||
    item.width_mm !== null ||
    item.height_mm !== null ||
    item.diameter_mm !== null;

  return (
    <div className="space-y-5 max-w-6xl mx-auto animate-jc-in">
      {/* 1. IDENTIFICACIÓN */}
      <Surface className="p-5 sm:p-6 relative overflow-hidden">
        <div className="absolute top-0 inset-x-0 h-[2px] bg-gradient-to-r from-[#B49A62] via-[#D5C39A] to-transparent" />
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <button
              type="button"
              onClick={() => navigate('/inventario')}
              aria-label="Volver al inventario"
              className="mt-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] text-[#5E5B54] hover:border-[#B49A62] hover:text-[#252522] transition-colors"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div>
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#B49A62]">
                {category?.name ?? 'Sin categoría'} · Versión v{item.version}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-2.5">
                <h1 className="font-mono text-2xl sm:text-3xl font-semibold tracking-tight text-[#252522]">
                  {item.code}
                </h1>
                <ItemStatusBadge status={item.status} />
                <SyncStatusBadge status={item.sync_status} />
              </div>
              <p className="mt-1 text-xs text-[#8C8981]">
                Registrada: {formatDateTime(item.created_at)} · Última actualización:{' '}
                {formatDateTime(item.updated_at)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <Link to={`/inventario/${item.id}/editar`}>
                <Button variant="secondary" size="sm">
                  <Edit3 className="h-3.5 w-3.5" />
                  Editar ficha
                </Button>
              </Link>
            )}
            <Link to={`/etiquetas?item=${item.id}`}>
              <Button variant="primary" size="sm">
                <Tag className="h-3.5 w-3.5 text-[#D5C39A]" />
                Etiqueta QR / Code128
              </Button>
            </Link>
            {canArchive && item.status !== 'ARCHIVED' && (
              <Button variant="ghost" size="sm" onClick={() => setArchiveModalOpen(true)}>
                <Archive className="h-3.5 w-3.5" />
                Archivar
              </Button>
            )}
          </div>
        </div>
      </Surface>

      {/* Weight Consistency Warning (Non-blocking) */}
      {weights.hasWarning && weights.warningMessage && (
        <div className="flex items-start gap-3 rounded-xl border border-[#E4D3AD] bg-[#FBF8F0] p-4 text-xs text-[#755C2A]">
          <AlertTriangle className="h-4 w-4 shrink-0 text-[#B49A62] mt-0.5" />
          <span>{weights.warningMessage}</span>
        </div>
      )}

      {/* MAIN TWO-COLUMN EDITORIAL SPLIT */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* 2. GALERÍA FOTOGRÁFICA (Left 5 Cols) */}
        <Surface className="lg:col-span-5 p-5 flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-xl font-semibold text-[#252522]">
                Galería Fotográfica
              </h2>
              <p className="text-[11px] text-[#8C8981]">
                {photos.length} {photos.length === 1 ? 'imagen registrada' : 'imágenes registradas'}
                {activePhoto ? ` · ${PHOTO_SYNC_LABELS[activePhoto.sync_status]}` : ''}
              </p>
            </div>
            {activePhoto && (
              <button
                type="button"
                onClick={() => setLightboxOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E5E0D5] px-2.5 py-1 text-[11px] font-medium text-[#5E5B54] hover:border-[#B49A62] hover:text-[#252522]"
              >
                <Maximize2 className="h-3 w-3" />
                Ampliar
              </button>
            )}
          </div>

          {photos.length === 0 ? (
            <div className="aspect-square rounded-xl border border-dashed border-[#D5C39A] bg-[#FAF8F4] flex flex-col items-center justify-center gap-2 text-center p-6">
              <Gem className="h-7 w-7 text-[#C4BCB0] stroke-[1.3]" />
              <p className="text-xs font-medium text-[#5E5B54]">Sin fotografías cargadas</p>
              {canEdit && (
                <Link to={`/inventario/${item.id}/editar`}>
                  <Button variant="secondary" size="sm">
                    Agregar fotografías
                  </Button>
                </Link>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => setLightboxOpen(true)}
                className="group relative block aspect-square w-full rounded-xl overflow-hidden bg-[#F3F0E9] border border-[#E5E0D5] cursor-zoom-in"
              >
                <PhotoBlobImage
                  photoId={activePhoto?.id ?? null}
                  variant="full"
                  alt={`Fotografía de ${item.code}`}
                  className="h-full w-full object-contain transition-transform duration-300 group-hover:scale-[1.02]"
                />
                <span className="absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-lg bg-[#252522]/80 px-2.5 py-1 text-[10.5px] font-medium text-[#F8F6F1] opacity-0 group-hover:opacity-100 transition-opacity">
                  <Expand className="h-3 w-3 text-[#D5C39A]" />
                  Ver en detalle
                </span>
              </button>

              {photos.length > 1 && (
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {photos.map((p, idx) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedPhotoId(p.id)}
                      className={`relative h-16 w-16 shrink-0 rounded-lg overflow-hidden border-2 transition-all cursor-pointer ${
                        activePhoto?.id === p.id
                          ? 'border-[#B49A62] shadow-sm'
                          : 'border-transparent opacity-70 hover:opacity-100'
                      }`}
                    >
                      <PhotoBlobImage photoId={p.id} variant="thumb" alt={`Miniatura ${idx + 1}`} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </Surface>

        {/* RIGHT 7 COLS: 3. PESOS · 4. MATERIALES · 5. DIMENSIONES · 6. PIEDRAS · 7. ESTADO · 8. OBSERVACIONES */}
        <div className="lg:col-span-7 space-y-5">
          {/* 3. PESOS (Distinción clara Bruto / Metal / Piedras) */}
          <Surface className="p-5 sm:p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-xl font-semibold text-[#252522]">
                Pesos de Precisión
              </h2>
              <Scale className="h-4 w-4 text-[#B49A62]" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-xl border border-[#EFECE4] bg-[#FAF8F4] p-4">
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#8C8981]">
                  Peso Bruto Total
                </p>
                <p className="mt-1.5 font-mono text-2xl font-semibold text-[#252522] tabular-nums">
                  {formatGrams(weights.grossWeightG, 3)}
                </p>
                <p className="mt-1 text-[11px] text-[#8C8981]">Registro manual en báscula</p>
              </div>

              <div className="rounded-xl border border-[#E4D3AD]/70 bg-[#FBF8F0] p-4">
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#8E6F32]">
                  Peso Neto del Metal
                </p>
                <p className="mt-1.5 font-mono text-2xl font-semibold text-[#252522] tabular-nums">
                  {formatGrams(weights.totalNetMetalG, 3)}
                </p>
                <p className="mt-1 text-[11px] text-[#8C8981]">
                  Calculado ({materials.length}{' '}
                  {materials.length === 1 ? 'composición' : 'composiciones'})
                </p>
              </div>

              <div className="rounded-xl border border-[#EFECE4] bg-[#FAF8F4] p-4">
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#8C8981]">
                  Peso de Piedras
                </p>
                <p className="mt-1.5 font-mono text-2xl font-semibold text-[#252522] tabular-nums">
                  {formatCarats(weights.totalStonesCt, 3)}
                </p>
                <p className="mt-1 text-[11px] font-mono text-[#5E5B54]">
                  ≈ {formatGrams(weights.totalStonesG, 3)} (1 ct = 0,2 g)
                </p>
              </div>
            </div>
          </Surface>

          {/* 4. MATERIALES Y ACABADOS + 5. DIMENSIONES */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <Surface className="p-5">
              <div className="flex items-center justify-between mb-3.5">
                <h2 className="font-display text-lg font-semibold text-[#252522]">
                  Materiales y Acabados
                </h2>
                <Layers className="h-4 w-4 text-[#B49A62]" />
              </div>
              <div className="space-y-2.5">
                {materials.map((m) => {
                  const mat = catalogs.materials.find((x) => x.id === m.material_id)?.name ?? '—';
                  const pur = m.purity_id
                    ? catalogs.purities.find((x) => x.id === m.purity_id)?.label ?? '—'
                    : 'No aplica';
                  const fin = catalogs.finishes.find((x) => x.id === m.finish_id)?.name ?? '—';
                  return (
                    <div
                      key={m.id}
                      className="rounded-lg border border-[#EFECE4] bg-[#FAF8F4] px-3.5 py-2.5 flex items-center justify-between gap-2"
                    >
                      <div>
                        <p className="text-xs font-semibold text-[#252522]">{mat}</p>
                        <p className="text-[11px] text-[#8C8981]">
                          Pureza: {pur} · Acabado: {fin}
                        </p>
                      </div>
                      <span className="font-mono text-xs font-semibold text-[#252522] tabular-nums">
                        {formatGrams(m.net_metal_weight_g, 3)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </Surface>

            <Surface className="p-5">
              <div className="flex items-center justify-between mb-3.5">
                <h2 className="font-display text-lg font-semibold text-[#252522]">Dimensiones</h2>
                <Ruler className="h-4 w-4 text-[#B49A62]" />
              </div>
              {!hasDimensions ? (
                <p className="text-xs text-[#8C8981]">
                  No se registraron dimensiones específicas para esta pieza.
                </p>
              ) : (
                <dl className="divide-y divide-[#F4F1EA] text-xs">
                  {item.ring_size !== null && (
                    <div className="py-2 flex justify-between">
                      <dt className="text-[#8C8981]">Talla de anillo</dt>
                      <dd className="font-mono font-semibold text-[#252522]">
                        {item.ring_size}{' '}
                        <span className="font-sans font-normal text-[#8C8981]">
                          ({item.ring_size_system ?? 'US'})
                        </span>
                      </dd>
                    </div>
                  )}
                  {item.length_cm !== null && (
                    <div className="py-2 flex justify-between">
                      <dt className="text-[#8C8981]">Largo</dt>
                      <dd className="font-mono font-semibold text-[#252522]">{item.length_cm} cm</dd>
                    </div>
                  )}
                  {item.width_mm !== null && (
                    <div className="py-2 flex justify-between">
                      <dt className="text-[#8C8981]">Ancho</dt>
                      <dd className="font-mono font-semibold text-[#252522]">{item.width_mm} mm</dd>
                    </div>
                  )}
                  {item.height_mm !== null && (
                    <div className="py-2 flex justify-between">
                      <dt className="text-[#8C8981]">Alto</dt>
                      <dd className="font-mono font-semibold text-[#252522]">{item.height_mm} mm</dd>
                    </div>
                  )}
                  {item.diameter_mm !== null && (
                    <div className="py-2 flex justify-between">
                      <dt className="text-[#8C8981]">Diámetro</dt>
                      <dd className="font-mono font-semibold text-[#252522]">{item.diameter_mm} mm</dd>
                    </div>
                  )}
                </dl>
              )}
            </Surface>
          </div>

          {/* 6. PIEDRAS */}
          <Surface className="p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-lg font-semibold text-[#252522]">
                Piedras ({stones.length})
              </h2>
              <Gem className="h-4 w-4 text-[#B49A62]" />
            </div>
            {stones.length === 0 ? (
              <p className="text-xs text-[#8C8981]">Esta pieza no contiene piedras registradas.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {stones.map((s) => {
                  const stName =
                    catalogs.stoneTypes.find((x) => x.id === s.stone_type_id)?.name ?? 'Piedra';
                  const totalCt = calculateStoneGroupCarats(s);
                  const totalG = caratsToGrams(totalCt);
                  return (
                    <div
                      key={s.id}
                      className="rounded-lg border border-[#EFECE4] bg-[#FAF8F4] p-3.5 text-xs space-y-1"
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-semibold text-[#252522]">
                          {stName} × {s.quantity}
                        </span>
                        <span className="font-mono font-semibold text-[#252522] tabular-nums">
                          {formatCarats(totalCt, 3)}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#8C8981]">
                        {s.weight_entry_mode === 'PER_STONE'
                          ? `${s.weight_ct_value} ct por piedra`
                          : `${s.weight_ct_value} ct total del grupo`}{' '}
                        · {formatGrams(totalG, 3)}
                      </p>
                      {(s.length_mm || s.width_mm || s.diameter_mm || s.depth_mm) && (
                        <p className="text-[10.5px] font-mono text-[#5E5B54]">
                          {s.length_mm ? `L:${s.length_mm}mm ` : ''}
                          {s.width_mm ? `A:${s.width_mm}mm ` : ''}
                          {s.diameter_mm ? `Ø:${s.diameter_mm}mm ` : ''}
                          {s.depth_mm ? `P:${s.depth_mm}mm` : ''}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Surface>

          {/* 7. ESTADO + 8. OBSERVACIONES */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <Surface className="p-5 space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-[#252522]">
                Estado y Trazabilidad
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <ItemStatusBadge status={item.status} />
                <SyncStatusBadge status={item.sync_status} />
              </div>
              <p className="text-[11px] text-[#8C8981] leading-relaxed">
                Estado operativo actual: <strong className="text-[#252522]">{ITEM_STATUS_LABELS[item.status]}</strong>.
                {item.sync_status === 'PENDING'
                  ? ' Guardada localmente y pendiente de confirmación central.'
                  : ' Confirmada en el servidor central.'}
              </p>
            </Surface>

            <Surface className="p-5 space-y-2">
              <h2 className="font-display text-lg font-semibold text-[#252522]">Observaciones</h2>
              <p className="text-xs text-[#5E5B54] leading-relaxed whitespace-pre-line">
                {item.observations || 'Sin observaciones registradas para esta pieza.'}
              </p>
            </Surface>
          </div>
        </div>
      </div>

      {/* 9. HISTORIAL */}
      <Surface className="p-5 sm:p-6">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#252522]">
              Historial de Modificaciones
            </h2>
            <p className="text-[11px] text-[#8C8981]">
              Registro cronológico de auditoría ({audit.length}{' '}
              {audit.length === 1 ? 'evento' : 'eventos'})
            </p>
          </div>
          <History className="h-4 w-4 text-[#B49A62]" />
        </div>

        {audit.length === 0 ? (
          <p className="text-xs text-[#8C8981]">Sin movimientos históricos registrados.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#EFECE4] text-left text-[10px] font-semibold uppercase tracking-[0.09em] text-[#8C8981]">
                  <th className="py-2.5 pr-3">Fecha</th>
                  <th className="py-2.5 px-3">Acción</th>
                  <th className="py-2.5 px-3">Campo</th>
                  <th className="py-2.5 px-3">Detalle</th>
                  <th className="py-2.5 pl-3 text-right">Resultado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F4F1EA]">
                {audit.map((entry) => (
                  <tr key={entry.id}>
                    <td className="py-2.5 pr-3 whitespace-nowrap text-[#5E5B54] tabular-nums">
                      {formatDateTime(entry.client_timestamp)}
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-[#252522]">{entry.action}</td>
                    <td className="py-2.5 px-3 font-mono text-[#5E5B54]">
                      {entry.field_name ?? '—'}
                    </td>
                    <td className="py-2.5 px-3 text-[#5E5B54]">
                      {entry.old_value !== null ? `${JSON.stringify(entry.old_value)} → ` : ''}
                      {JSON.stringify(entry.new_value)}
                    </td>
                    <td className="py-2.5 pl-3 text-right font-mono text-[11px] text-[#8E6F32]">
                      {entry.sync_result}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Surface>

      {/* Lightbox for Full-Quality Zoom */}
      <LightboxModal
        open={lightboxOpen && activePhoto !== null}
        title={item.code}
        subtitle={`${category?.name ?? 'Joya'} · Resolución completa WebP`}
        onClose={() => setLightboxOpen(false)}
      >
        <div className="max-h-[75vh] flex items-center justify-center">
          <PhotoBlobImage
            photoId={activePhoto?.id ?? null}
            variant="full"
            alt={`Vista ampliada ${item.code}`}
            className="max-h-[74vh] w-auto object-contain rounded-lg"
          />
        </div>
      </LightboxModal>

      {/* Logical Archive Confirm Modal */}
      <ConfirmModal
        open={archiveModalOpen}
        title={`Archivar pieza ${item.code}`}
        description="Esta acción cambia el estado de la prenda a Archivada mediante eliminación lógica. El registro, sus fotografías y su historial nunca se eliminan físicamente."
        confirmLabel="Confirmar archivado"
        danger
        onCancel={() => setArchiveModalOpen(false)}
        onConfirm={() => void confirmArchive()}
      />
    </div>
  );
}
