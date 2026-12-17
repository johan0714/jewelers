import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  Check,
  Gem,
  Layers,
  Plus,
  Ruler,
  Save,
  Scale,
  Sparkles,
  Tag,
  Trash2,
} from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
import { Button, FieldLabel, PageLoader, Surface } from '../../components/ui/Primitives';
import { useToast } from '../../components/ui/ToastContext';
import {
  createJewelryItem,
  getJewelryItemDetail,
  suggestNextCode,
  updateJewelryItem,
} from '../../database/repositories/inventoryRepository';
import { addPhotoToItem } from '../../database/repositories/photoRepository';
import type {
  ItemStatus,
  JewelryMaterialDraft,
  JewelryPhoto,
  JewelryStoneDraft,
  WeightEntryMode,
} from '../../types/domain';
import {
  calculateItemWeights,
  calculateStoneGroupCarats,
  caratsToGrams,
} from '../../utils/weights';
import { PhotoManager, type StagedPhotoFile } from '../photos/PhotoManager';

function parseOptionalNumber(val: string): number | null {
  if (val.trim() === '') return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

const FORM_ANCHORS = [
  { id: 'sec-id', label: 'Identificación', icon: Tag },
  { id: 'sec-material', label: 'Material', icon: Layers },
  { id: 'sec-weights', label: 'Peso y Piedras', icon: Scale },
  { id: 'sec-dims', label: 'Dimensiones', icon: Ruler },
  { id: 'sec-photos', label: 'Fotografías', icon: Camera },
];

export function JewelryFormPage() {
  const { id } = useParams<{ id?: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const { catalogs, config, refreshState } = useAppContext();
  const { notify } = useToast();

  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [code, setCode] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [status, setStatus] = useState<ItemStatus>('AVAILABLE');
  const [grossWeight, setGrossWeight] = useState('');
  const [lengthCm, setLengthCm] = useState('');
  const [widthMm, setWidthMm] = useState('');
  const [heightMm, setHeightMm] = useState('');
  const [diameterMm, setDiameterMm] = useState('');
  const [ringSize, setRingSize] = useState('');
  const [observations, setObservations] = useState('');

  const [materials, setMaterials] = useState<JewelryMaterialDraft[]>([]);
  const [stones, setStones] = useState<JewelryStoneDraft[]>([]);
  const [stagedPhotos, setStagedPhotos] = useState<StagedPhotoFile[]>([]);
  const [persistedPhotos, setPersistedPhotos] = useState<JewelryPhoto[]>([]);

  const activeCategories = useMemo(
    () => catalogs.categories.filter((c) => c.is_active),
    [catalogs.categories],
  );
  const activeMaterials = useMemo(
    () => catalogs.materials.filter((m) => m.is_active),
    [catalogs.materials],
  );
  const activeStoneTypes = useMemo(
    () => catalogs.stoneTypes.filter((s) => s.is_active),
    [catalogs.stoneTypes],
  );
  const selectedCategory = useMemo(
    () => catalogs.categories.find((c) => c.id === categoryId),
    [catalogs.categories, categoryId],
  );

  useEffect(() => {
    if (isEdit || catalogs.categories.length === 0 || catalogs.materials.length === 0) return;

    if (!categoryId && activeCategories[0]) {
      setCategoryId(activeCategories[0].id);
    }
    if (materials.length === 0 && activeMaterials[0]) {
      const firstMat = activeMaterials[0];
      const firstPur = catalogs.purities.find((p) => p.material_id === firstMat.id && p.is_active);
      const firstFin = catalogs.finishes.find(
        (f) => (f.material_id === firstMat.id || f.material_id === null) && f.is_active,
      );
      setMaterials([
        {
          material_id: firstMat.id,
          purity_id: firstPur?.id ?? null,
          finish_id: firstFin?.id ?? '',
          net_metal_weight_g: 0,
        },
      ]);
    }
  }, [isEdit, catalogs, activeCategories, activeMaterials, categoryId, materials.length]);

  async function loadEditItem(itemId: string) {
    const detail = await getJewelryItemDetail(itemId);
    if (!detail) {
      setError('No se encontró la prenda solicitada.');
      setLoading(false);
      return;
    }
    const { item } = detail;
    setCode(item.code);
    setCategoryId(item.category_id);
    setStatus(item.status);
    setGrossWeight(String(item.gross_weight_g));
    setLengthCm(item.length_cm !== null ? String(item.length_cm) : '');
    setWidthMm(item.width_mm !== null ? String(item.width_mm) : '');
    setHeightMm(item.height_mm !== null ? String(item.height_mm) : '');
    setDiameterMm(item.diameter_mm !== null ? String(item.diameter_mm) : '');
    setRingSize(item.ring_size !== null ? String(item.ring_size) : '');
    setObservations(item.observations ?? '');
    setMaterials(
      detail.materials.map((m) => ({
        id: m.id,
        material_id: m.material_id,
        purity_id: m.purity_id,
        finish_id: m.finish_id,
        net_metal_weight_g: m.net_metal_weight_g,
      })),
    );
    setStones(
      detail.stones.map((s) => ({
        id: s.id,
        stone_type_id: s.stone_type_id,
        quantity: s.quantity,
        weight_entry_mode: s.weight_entry_mode,
        weight_ct_value: s.weight_ct_value,
        length_mm: s.length_mm,
        width_mm: s.width_mm,
        diameter_mm: s.diameter_mm,
        depth_mm: s.depth_mm,
      })),
    );
    setPersistedPhotos(detail.photos);
    setLoading(false);
  }

  useEffect(() => {
    if (!isEdit || !id) return;
    void loadEditItem(id);
  }, [isEdit, id]);

  const weightSummary = useMemo(
    () =>
      calculateItemWeights(
        Number(grossWeight) || 0,
        materials,
        stones,
        config?.weight_tolerance_abs_g,
        config?.weight_tolerance_pct,
      ),
    [grossWeight, materials, stones, config],
  );

  function updateMaterialRow(index: number, patch: Partial<JewelryMaterialDraft>) {
    setMaterials((prev) =>
      prev.map((row, i) => {
        if (i !== index) return row;
        const next = { ...row, ...patch };
        if (patch.material_id && patch.material_id !== row.material_id) {
          const validPurity = catalogs.purities.find(
            (p) => p.material_id === patch.material_id && p.is_active,
          );
          const validFinish = catalogs.finishes.find(
            (f) => (f.material_id === patch.material_id || f.material_id === null) && f.is_active,
          );
          next.purity_id = validPurity?.id ?? null;
          next.finish_id = validFinish?.id ?? '';
        }
        return next;
      }),
    );
  }

  function addStoneRow() {
    const firstType = activeStoneTypes[0]?.id ?? '';
    setStones((prev) => [
      ...prev,
      {
        stone_type_id: firstType,
        quantity: 1,
        weight_entry_mode: 'PER_STONE',
        weight_ct_value: 0,
        length_mm: null,
        width_mm: null,
        diameter_mm: null,
        depth_mm: null,
      },
    ]);
  }

  function updateStoneRow(index: number, patch: Partial<JewelryStoneDraft>) {
    setStones((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  async function handleSuggestCode() {
    if (!categoryId) return;
    const suggested = await suggestNextCode(categoryId);
    setCode(suggested);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);

    try {
      const draft = {
        code,
        category_id: categoryId,
        gross_weight_g: Number(grossWeight),
        length_cm: parseOptionalNumber(lengthCm),
        width_mm: parseOptionalNumber(widthMm),
        height_mm: parseOptionalNumber(heightMm),
        diameter_mm: parseOptionalNumber(diameterMm),
        ring_size: parseOptionalNumber(ringSize),
        ring_size_system: config?.ring_size_system ?? 'US',
        observations: observations || null,
        status,
        materials,
        stones,
      };

      if (isEdit && id) {
        await updateJewelryItem(id, draft);
        await refreshState();
        notify({
          tone: 'success',
          title: `Pieza ${code.trim().toUpperCase()} actualizada`,
          description: 'Cambios guardados localmente y encolados para sincronización.',
        });
        navigate(`/inventario/${id}`);
      } else {
        const created = await createJewelryItem(draft);
        for (const staged of stagedPhotos) {
          await addPhotoToItem(created.id, staged.file);
          URL.revokeObjectURL(staged.previewUrl);
        }
        await refreshState();
        notify({
          tone: 'success',
          title: `Pieza ${created.code} registrada`,
          description: 'Guardada en IndexedDB local como Pendiente de sincronización.',
        });
        navigate(`/inventario/${created.id}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al guardar la prenda.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <PageLoader message="Cargando datos de la pieza..." />;
  }

  const photoCount = isEdit ? persistedPhotos.length : stagedPhotos.length;

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5 animate-jc-in">
      {/* Step / Section Quick Navigator */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            to={isEdit && id ? `/inventario/${id}` : '/inventario'}
            aria-label="Volver"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E5E0D5] bg-white text-[#5E5B54] hover:border-[#B49A62] hover:text-[#252522]"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <p className="text-[11px] text-[#8C8981]">
              {isEdit ? 'Edición de registro existente' : 'Alta rápida offline (objetivo ≤ 60 s)'}
            </p>
            <h1 className="font-display text-2xl font-semibold text-[#252522] leading-tight">
              {isEdit ? `Editar ${code}` : 'Nueva Prenda de Joyería'}
            </h1>
          </div>
        </div>

        {/* Anchor Pill Strip */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {FORM_ANCHORS.map((step, idx) => (
            <a
              key={step.id}
              href={`#${step.id}`}
              className="shrink-0 inline-flex items-center gap-1.5 rounded-full border border-[#E5E0D5] bg-white px-3 py-1 text-[11px] font-medium text-[#5E5B54] hover:border-[#B49A62] hover:text-[#252522] transition-colors"
            >
              <span className="font-mono text-[10px] text-[#B49A62]">{idx + 1}</span>
              <span>{step.label}</span>
            </a>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-[#E8C5C2] bg-[#FBF1F0] px-4 py-3 text-xs text-[#B85C55] font-medium">
          {error}
        </div>
      )}

      {/* 12-Column Layout: Form Blocks (8 cols) + Sticky Precision Summary (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-8 space-y-5">
          {/* BLOCK 1: IDENTIFICACIÓN Y CATEGORÍA */}
          <Surface className="p-5 sm:p-6 space-y-4">
            <BlockHeader
              id="sec-id"
              step="01"
              title="Identificación y Categoría"
              subtitle="Código único y clasificación de la joya"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <FieldLabel htmlFor="item-code" required>
                  Código único
                </FieldLabel>
                <div className="flex gap-2">
                  <input
                    id="item-code"
                    type="text"
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="Ej. ANI-00001"
                    className="jc-input font-mono uppercase tracking-wider"
                  />
                  <Button type="button" variant="secondary" size="md" onClick={() => void handleSuggestCode()}>
                    <Sparkles className="h-3.5 w-3.5 text-[#B49A62]" />
                    Sugerir
                  </Button>
                </div>
              </div>

              <div>
                <FieldLabel htmlFor="item-category" required>
                  Categoría
                </FieldLabel>
                <select
                  id="item-category"
                  required
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="jc-input"
                >
                  {activeCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <FieldLabel htmlFor="item-status">Estado operativo</FieldLabel>
                <select
                  id="item-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as ItemStatus)}
                  className="jc-input"
                >
                  <option value="AVAILABLE">Disponible</option>
                  <option value="RESERVED">Reservada</option>
                  <option value="SOLD">Vendida</option>
                  <option value="ARCHIVED">Archivada</option>
                </select>
              </div>
            </div>
          </Surface>

          {/* BLOCK 2: MATERIAL, PUREZA Y ACABADO */}
          <Surface className="p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <BlockHeader
                id="sec-material"
                step="02"
                title="Material, Pureza y Acabado"
                subtitle="Atributos independientes · Soporta múltiples metales"
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  const mat = activeMaterials[0];
                  if (!mat) return;
                  const pur = catalogs.purities.find((p) => p.material_id === mat.id && p.is_active);
                  const fin = catalogs.finishes.find(
                    (f) => (f.material_id === mat.id || f.material_id === null) && f.is_active,
                  );
                  setMaterials((prev) => [
                    ...prev,
                    {
                      material_id: mat.id,
                      purity_id: pur?.id ?? null,
                      finish_id: fin?.id ?? '',
                      net_metal_weight_g: 0,
                    },
                  ]);
                }}
              >
                <Plus className="h-3.5 w-3.5 text-[#B49A62]" />
                Añadir metal
              </Button>
            </div>

            <div className="space-y-3">
              {materials.map((mat, idx) => {
                const matPurities = catalogs.purities.filter(
                  (p) => p.material_id === mat.material_id && p.is_active,
                );
                const matFinishes = catalogs.finishes.filter(
                  (f) => (f.material_id === mat.material_id || f.material_id === null) && f.is_active,
                );

                return (
                  <div
                    key={idx}
                    className="rounded-xl border border-[#EFECE4] bg-[#FAF8F4] p-4 space-y-3"
                  >
                    {materials.length > 1 && (
                      <div className="flex items-center justify-between text-xs font-semibold text-[#5E5B54]">
                        <span>Composición metálica #{idx + 1}</span>
                        <button
                          type="button"
                          onClick={() => setMaterials((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-[#B85C55] hover:underline"
                        >
                          Quitar
                        </button>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div>
                        <FieldLabel required>Material</FieldLabel>
                        <select
                          value={mat.material_id}
                          onChange={(e) => updateMaterialRow(idx, { material_id: e.target.value })}
                          className="jc-input"
                        >
                          {activeMaterials.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <FieldLabel>Pureza</FieldLabel>
                        <select
                          value={mat.purity_id ?? ''}
                          onChange={(e) =>
                            updateMaterialRow(idx, { purity_id: e.target.value || null })
                          }
                          className="jc-input"
                        >
                          {matPurities.length === 0 && <option value="">No aplica</option>}
                          {matPurities.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <FieldLabel required>Acabado</FieldLabel>
                        <select
                          value={mat.finish_id}
                          onChange={(e) => updateMaterialRow(idx, { finish_id: e.target.value })}
                          className="jc-input"
                        >
                          {matFinishes.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <FieldLabel required>Peso neto metal (g)</FieldLabel>
                        <input
                          type="number"
                          inputMode="decimal"
                          step="0.001"
                          min="0"
                          required
                          value={mat.net_metal_weight_g}
                          onChange={(e) =>
                            updateMaterialRow(idx, {
                              net_metal_weight_g: e.target.value === '' ? 0 : Number(e.target.value),
                            })
                          }
                          className="jc-input font-mono tabular-nums"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </Surface>

          {/* BLOCK 3: PESO BRUTO Y PIEDRAS */}
          <Surface className="p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <BlockHeader
                id="sec-weights"
                step="03"
                title="Peso Bruto y Piedras"
                subtitle="Pesos de metal (g) y piedras (ct) separados · 1 ct = 0,2 g"
              />
              <Button type="button" variant="secondary" size="sm" onClick={addStoneRow}>
                <Gem className="h-3.5 w-3.5 text-[#B49A62]" />
                Agregar piedra
              </Button>
            </div>

            <div className="max-w-xs">
              <FieldLabel htmlFor="gross-weight" required>
                Peso bruto total de la joya (gramos)
              </FieldLabel>
              <input
                id="gross-weight"
                type="number"
                inputMode="decimal"
                step="0.001"
                min="0"
                required
                value={grossWeight}
                onChange={(e) => setGrossWeight(e.target.value)}
                placeholder="0.000"
                className="jc-input font-mono text-base tabular-nums"
              />
            </div>

            {stones.length > 0 && (
              <div className="space-y-3 pt-1">
                {stones.map((stone, idx) => {
                  const groupCt = calculateStoneGroupCarats(stone);
                  const groupG = caratsToGrams(groupCt);
                  return (
                    <div
                      key={idx}
                      className="rounded-xl border border-[#EFECE4] bg-[#FAF8F4] p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#252522]">
                          Grupo #{idx + 1} ·{' '}
                          <span className="font-mono text-[#8E6F32]">
                            {groupCt.toFixed(4)} ct ({groupG.toFixed(3)} g)
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setStones((prev) => prev.filter((_, i) => i !== idx))}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#B85C55] hover:underline"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Quitar
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <div>
                          <FieldLabel required>Tipo de piedra</FieldLabel>
                          <select
                            value={stone.stone_type_id}
                            onChange={(e) => updateStoneRow(idx, { stone_type_id: e.target.value })}
                            className="jc-input"
                          >
                            {activeStoneTypes.map((st) => (
                              <option key={st.id} value={st.id}>
                                {st.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <FieldLabel required>Cantidad</FieldLabel>
                          <input
                            type="number"
                            min={1}
                            step={1}
                            required
                            value={stone.quantity}
                            onChange={(e) =>
                              updateStoneRow(idx, {
                                quantity: Math.max(1, parseInt(e.target.value, 10) || 1),
                              })
                            }
                            className="jc-input font-mono"
                          />
                        </div>

                        <div>
                          <FieldLabel required>Modalidad de peso</FieldLabel>
                          <select
                            value={stone.weight_entry_mode}
                            onChange={(e) =>
                              updateStoneRow(idx, {
                                weight_entry_mode: e.target.value as WeightEntryMode,
                              })
                            }
                            className="jc-input"
                          >
                            <option value="PER_STONE">Por piedra (multiplica)</option>
                            <option value="GROUP_TOTAL">Total del grupo (no multiplica)</option>
                          </select>
                        </div>

                        <div>
                          <FieldLabel required>Peso ingresado (ct)</FieldLabel>
                          <input
                            type="number"
                            inputMode="decimal"
                            step="0.0001"
                            min="0"
                            required
                            value={stone.weight_ct_value}
                            onChange={(e) =>
                              updateStoneRow(idx, {
                                weight_ct_value: e.target.value === '' ? 0 : Number(e.target.value),
                              })
                            }
                            className="jc-input font-mono tabular-nums"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                        <div>
                          <FieldLabel>Largo (mm)</FieldLabel>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={stone.length_mm ?? ''}
                            onChange={(e) =>
                              updateStoneRow(idx, { length_mm: parseOptionalNumber(e.target.value) })
                            }
                            className="jc-input !py-1.5 !text-xs font-mono"
                          />
                        </div>
                        <div>
                          <FieldLabel>Ancho (mm)</FieldLabel>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={stone.width_mm ?? ''}
                            onChange={(e) =>
                              updateStoneRow(idx, { width_mm: parseOptionalNumber(e.target.value) })
                            }
                            className="jc-input !py-1.5 !text-xs font-mono"
                          />
                        </div>
                        <div>
                          <FieldLabel>Diámetro (mm)</FieldLabel>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={stone.diameter_mm ?? ''}
                            onChange={(e) =>
                              updateStoneRow(idx, { diameter_mm: parseOptionalNumber(e.target.value) })
                            }
                            className="jc-input !py-1.5 !text-xs font-mono"
                          />
                        </div>
                        <div>
                          <FieldLabel>Profundidad (mm)</FieldLabel>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={stone.depth_mm ?? ''}
                            onChange={(e) =>
                              updateStoneRow(idx, { depth_mm: parseOptionalNumber(e.target.value) })
                            }
                            className="jc-input !py-1.5 !text-xs font-mono"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Surface>

          {/* BLOCK 4: DIMENSIONES CONDICIONALES */}
          <Surface className="p-5 sm:p-6 space-y-4">
            <BlockHeader
              id="sec-dims"
              step="04"
              title="Dimensiones Pertinentes"
              subtitle={`Campos habilitados para ${selectedCategory?.name ?? 'esta categoría'}`}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {selectedCategory?.dimension_config.ring_size && (
                <div>
                  <FieldLabel htmlFor="ring-size">
                    Talla de anillo (3–16 · {config?.ring_size_system ?? 'US'})
                  </FieldLabel>
                  <input
                    id="ring-size"
                    type="number"
                    step="0.5"
                    min="3"
                    max="16"
                    value={ringSize}
                    onChange={(e) => setRingSize(e.target.value)}
                    placeholder="Ej. 7"
                    className="jc-input font-mono"
                  />
                </div>
              )}

              {selectedCategory?.dimension_config.length_cm && (
                <div>
                  <FieldLabel htmlFor="length-cm">Largo (cm)</FieldLabel>
                  <input
                    id="length-cm"
                    type="number"
                    step="0.1"
                    min="0"
                    value={lengthCm}
                    onChange={(e) => setLengthCm(e.target.value)}
                    placeholder="Ej. 45"
                    className="jc-input font-mono"
                  />
                </div>
              )}

              {selectedCategory?.dimension_config.width_mm && (
                <div>
                  <FieldLabel htmlFor="width-mm">Ancho (mm)</FieldLabel>
                  <input
                    id="width-mm"
                    type="number"
                    step="0.1"
                    min="0"
                    value={widthMm}
                    onChange={(e) => setWidthMm(e.target.value)}
                    className="jc-input font-mono"
                  />
                </div>
              )}

              {selectedCategory?.dimension_config.height_mm && (
                <div>
                  <FieldLabel htmlFor="height-mm">Alto (mm)</FieldLabel>
                  <input
                    id="height-mm"
                    type="number"
                    step="0.1"
                    min="0"
                    value={heightMm}
                    onChange={(e) => setHeightMm(e.target.value)}
                    className="jc-input font-mono"
                  />
                </div>
              )}

              {selectedCategory?.dimension_config.diameter_mm && (
                <div>
                  <FieldLabel htmlFor="diameter-mm">Diámetro (mm)</FieldLabel>
                  <input
                    id="diameter-mm"
                    type="number"
                    step="0.1"
                    min="0"
                    value={diameterMm}
                    onChange={(e) => setDiameterMm(e.target.value)}
                    className="jc-input font-mono"
                  />
                </div>
              )}
            </div>
          </Surface>

          {/* BLOCK 5: FOTOGRAFÍAS Y OBSERVACIONES */}
          <Surface className="p-5 sm:p-6 space-y-5">
            <div id="sec-photos" className="scroll-mt-20">
              <PhotoManager
                mode={isEdit ? 'persisted' : 'staged'}
                jewelryItemId={id}
                maxPhotos={config?.max_photos_per_item ?? 5}
                stagedFiles={stagedPhotos}
                onStagedChange={setStagedPhotos}
                persistedPhotos={persistedPhotos}
                onPersistedChange={async () => {
                  if (id) await loadEditItem(id);
                  await refreshState();
                }}
              />
            </div>

            <div className="pt-4 border-t border-[#EFECE4]">
              <FieldLabel htmlFor="observations">Observaciones técnicas</FieldLabel>
              <textarea
                id="observations"
                rows={3}
                value={observations}
                onChange={(e) => setObservations(e.target.value)}
                placeholder="Detalles de engaste, contraste, brillo, acabados especiales o notas internas..."
                className="jc-input"
              />
            </div>
          </Surface>
        </div>

        {/* STICKY RIGHT COLUMN: PRECISION WEIGHT SUMMARY & SUBMIT */}
        <div className="lg:col-span-4 lg:sticky lg:top-22 space-y-4">
          <Surface className="p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#EFECE4] pb-3">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#B49A62]">
                  Control de Precisión
                </p>
                <h3 className="font-display text-lg font-semibold text-[#252522]">
                  Balance de la Pieza
                </h3>
              </div>
              <Scale className="h-4 w-4 text-[#B49A62]" />
            </div>

            <dl className="space-y-2.5 text-xs">
              <div className="flex justify-between">
                <dt className="text-[#8C8981]">Peso bruto</dt>
                <dd className="font-mono font-semibold text-[#252522] tabular-nums">
                  {weightSummary.grossWeightG.toFixed(3)} g
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#8C8981]">Metal neto (calculado)</dt>
                <dd className="font-mono font-semibold text-[#252522] tabular-nums">
                  {weightSummary.totalNetMetalG.toFixed(3)} g
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#8C8981]">Piedras</dt>
                <dd className="font-mono text-[#5E5B54] tabular-nums">
                  {weightSummary.totalStonesCt.toFixed(3)} ct ({weightSummary.totalStonesG.toFixed(3)} g)
                </dd>
              </div>
              <div className="pt-2.5 border-t border-[#EFECE4] flex justify-between">
                <dt className="font-medium text-[#252522]">Diferencia vs bruto</dt>
                <dd
                  className={`font-mono font-semibold tabular-nums ${
                    weightSummary.hasWarning ? 'text-[#8E6F32]' : 'text-[#477A65]'
                  }`}
                >
                  {weightSummary.differenceG >= 0 ? '+' : ''}
                  {weightSummary.differenceG.toFixed(3)} g
                </dd>
              </div>
            </dl>

            {weightSummary.hasWarning && weightSummary.warningMessage ? (
              <div className="flex items-start gap-2 rounded-lg border border-[#E4D3AD] bg-[#FBF8F0] p-3 text-[11px] text-[#755C2A] leading-relaxed">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#B49A62] mt-0.5" />
                <span>{weightSummary.warningMessage}</span>
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-lg border border-[#C9DED3] bg-[#EDF4F0] px-3 py-2 text-[11px] text-[#477A65]">
                <Check className="h-3.5 w-3.5 shrink-0" />
                <span>Pesos consistentes dentro de la tolerancia.</span>
              </div>
            )}

            <div className="text-[11px] text-[#8C8981] flex justify-between pt-1">
              <span>Fotografías adjuntas</span>
              <span className="font-mono font-medium text-[#252522]">
                {photoCount} / {config?.max_photos_per_item ?? 5}
              </span>
            </div>

            <div className="pt-3 border-t border-[#EFECE4] space-y-2">
              <Button type="submit" variant="primary" size="lg" loading={saving} className="w-full">
                <Save className="h-4 w-4 text-[#D5C39A]" />
                {isEdit ? 'Guardar cambios' : 'Guardar prenda'}
              </Button>
              <Link
                to={isEdit && id ? `/inventario/${id}` : '/inventario'}
                className="block w-full"
              >
                <Button type="button" variant="secondary" size="md" className="w-full">
                  Cancelar
                </Button>
              </Link>
              <p className="text-[10.5px] text-center text-[#8C8981] pt-1">
                Se persiste al instante en IndexedDB como operación Pendiente.
              </p>
            </div>
          </Surface>
        </div>
      </div>
    </form>
  );
}

function BlockHeader({
  id,
  step,
  title,
  subtitle,
}: {
  id: string;
  step: string;
  title: string;
  subtitle: string;
}) {
  return (
    <div id={id} className="scroll-mt-20 flex items-baseline gap-3">
      <span className="font-mono text-xs font-semibold text-[#B49A62]">{step}</span>
      <div>
        <h2 className="font-display text-xl font-semibold text-[#252522] leading-tight">{title}</h2>
        <p className="text-[11px] text-[#8C8981]">{subtitle}</p>
      </div>
    </div>
  );
}
