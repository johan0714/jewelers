import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Plus, Save, Sparkles, Trash2 } from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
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

export function JewelryFormPage() {
  const { id } = useParams<{ id?: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const { catalogs, config, refreshState } = useAppContext();

  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Core fields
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

  // Metallic compositions (initial UI shows 1 composition by default, extensible to multiple)
  const [materials, setMaterials] = useState<JewelryMaterialDraft[]>([]);
  // Stones
  const [stones, setStones] = useState<JewelryStoneDraft[]>([]);

  // Photos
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

  // Initialize defaults for Create mode once catalogs load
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

  // Load existing item in Edit mode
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
        // When material changes, auto-select valid purity and finish for that material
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
        navigate(`/inventario/${id}`);
      } else {
        const created = await createJewelryItem(draft);
        // Persist staged photos immediately in local IndexedDB
        for (const staged of stagedPhotos) {
          await addPhotoToItem(created.id, staged.file);
          URL.revokeObjectURL(staged.previewUrl);
        }
        await refreshState();
        navigate(`/inventario/${created.id}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al guardar la prenda.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="rounded-xl border border-[#e7e5e0] bg-white p-8 text-center text-sm text-[#5b6470]">
        Cargando ficha para edición...
      </div>
    );
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5 max-w-4xl mx-auto">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            to={isEdit && id ? `/inventario/${id}` : '/inventario'}
            className="rounded-lg border border-[#e7e5e0] bg-white p-2 hover:bg-[#faf9f7]"
            aria-label="Volver"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <h2 className="text-xl font-bold">{isEdit ? `Editar prenda ${code}` : 'Registrar nueva prenda'}</h2>
            <p className="text-xs text-[#5b6470]">
              Guardado inmediato en IndexedDB local · Operación encolada como Pendiente.
            </p>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-800">
          {error}
        </div>
      )}

      {/* Block 1: Photos */}
      <section className="rounded-xl border border-[#e7e5e0] bg-white p-5">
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
      </section>

      {/* Block 2 & 3: Identification & Metal Composition */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="rounded-xl border border-[#e7e5e0] bg-white p-5 space-y-3.5">
          <h3 className="text-sm font-bold text-[#1e242b]">1. Identificación y Categoría</h3>

          <div>
            <label htmlFor="item-code" className="block text-xs font-semibold text-[#5b6470] mb-1">
              Código único *
            </label>
            <div className="flex gap-2">
              <input
                id="item-code"
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="Ej. ANI-00001"
                className="flex-1 rounded-lg border border-[#d6d3cc] px-3 py-2.5 text-sm uppercase font-mono"
              />
              <button
                type="button"
                onClick={() => void handleSuggestCode()}
                className="inline-flex items-center gap-1 rounded-lg border border-[#d6d3cc] bg-[#faf9f7] px-3 py-2 text-xs font-semibold text-[#1e242b] hover:bg-[#f1efea]"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#9a7b3e]" />
                Sugerir
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="item-category" className="block text-xs font-semibold text-[#5b6470] mb-1">
              Categoría *
            </label>
            <select
              id="item-category"
              required
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full rounded-lg border border-[#d6d3cc] px-3 py-2.5 text-sm"
            >
              {activeCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="item-status" className="block text-xs font-semibold text-[#5b6470] mb-1">
              Estado de la prenda
            </label>
            <select
              id="item-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as ItemStatus)}
              className="w-full rounded-lg border border-[#d6d3cc] px-3 py-2.5 text-sm"
            >
              <option value="AVAILABLE">Disponible</option>
              <option value="RESERVED">Reservada</option>
              <option value="SOLD">Vendida</option>
              <option value="ARCHIVED">Archivada</option>
            </select>
          </div>
        </section>

        <section className="rounded-xl border border-[#e7e5e0] bg-white p-5 space-y-3.5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#1e242b]">2. Composición Metálica</h3>
            <button
              type="button"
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
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#7d622e] hover:underline"
            >
              <Plus className="h-3.5 w-3.5" />
              Otro metal
            </button>
          </div>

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
                className="rounded-lg border border-[#e7e5e0] bg-[#faf9f7] p-3 space-y-2.5"
              >
                {materials.length > 1 && (
                  <div className="flex items-center justify-between text-xs font-semibold text-[#5b6470]">
                    <span>Metal #{idx + 1}</span>
                    <button
                      type="button"
                      onClick={() => setMaterials((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-rose-700 hover:underline"
                    >
                      Quitar
                    </button>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-[#5b6470] mb-1">Material *</label>
                  <select
                    value={mat.material_id}
                    onChange={(e) => updateMaterialRow(idx, { material_id: e.target.value })}
                    className="w-full rounded-lg border border-[#d6d3cc] bg-white px-3 py-2 text-sm"
                  >
                    {activeMaterials.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-[#5b6470] mb-1">Pureza</label>
                    <select
                      value={mat.purity_id ?? ''}
                      onChange={(e) =>
                        updateMaterialRow(idx, { purity_id: e.target.value || null })
                      }
                      className="w-full rounded-lg border border-[#d6d3cc] bg-white px-3 py-2 text-sm"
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
                    <label className="block text-xs font-semibold text-[#5b6470] mb-1">Acabado *</label>
                    <select
                      value={mat.finish_id}
                      onChange={(e) => updateMaterialRow(idx, { finish_id: e.target.value })}
                      className="w-full rounded-lg border border-[#d6d3cc] bg-white px-3 py-2 text-sm"
                    >
                      {matFinishes.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#5b6470] mb-1">
                    Peso neto del metal (gramos) *
                  </label>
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
                    className="w-full rounded-lg border border-[#d6d3cc] bg-white px-3 py-2 text-sm font-mono"
                  />
                </div>
              </div>
            );
          })}
        </section>
      </div>

      {/* Block 4: Gross weight & Stones */}
      <section className="rounded-xl border border-[#e7e5e0] bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[#1e242b]">3. Peso Bruto y Piedras</h3>
          <button
            type="button"
            onClick={addStoneRow}
            className="inline-flex items-center gap-1 rounded-lg border border-[#d6d3cc] bg-[#faf9f7] px-3 py-1.5 text-xs font-semibold text-[#1e242b] hover:bg-[#f1efea]"
          >
            <Plus className="h-3.5 w-3.5 text-[#9a7b3e]" />
            Agregar piedra
          </button>
        </div>

        <div className="max-w-xs">
          <label htmlFor="gross-weight" className="block text-xs font-semibold text-[#5b6470] mb-1">
            Peso bruto total de la joya (gramos) *
          </label>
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
            className="w-full rounded-lg border border-[#d6d3cc] px-3 py-2.5 text-sm font-mono"
          />
        </div>

        {stones.length > 0 && (
          <div className="space-y-3">
            {stones.map((stone, idx) => {
              const groupCt = calculateStoneGroupCarats(stone);
              const groupG = caratsToGrams(groupCt);
              return (
                <div
                  key={idx}
                  className="rounded-xl border border-[#e7e5e0] bg-[#faf9f7] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#1e242b]">
                      Grupo de piedras #{idx + 1} · Total: {groupCt.toFixed(4)} ct ({groupG.toFixed(3)} g)
                    </span>
                    <button
                      type="button"
                      onClick={() => setStones((prev) => prev.filter((_, i) => i !== idx))}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 hover:underline"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Quitar
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#5b6470] mb-1">Tipo *</label>
                      <select
                        value={stone.stone_type_id}
                        onChange={(e) => updateStoneRow(idx, { stone_type_id: e.target.value })}
                        className="w-full rounded-lg border border-[#d6d3cc] bg-white px-2.5 py-2 text-sm"
                      >
                        {activeStoneTypes.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[#5b6470] mb-1">Cantidad *</label>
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
                        className="w-full rounded-lg border border-[#d6d3cc] bg-white px-2.5 py-2 text-sm font-mono"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[#5b6470] mb-1">
                        Modalidad de peso *
                      </label>
                      <select
                        value={stone.weight_entry_mode}
                        onChange={(e) =>
                          updateStoneRow(idx, {
                            weight_entry_mode: e.target.value as WeightEntryMode,
                          })
                        }
                        className="w-full rounded-lg border border-[#d6d3cc] bg-white px-2.5 py-2 text-sm"
                      >
                        <option value="PER_STONE">Por piedra (multiplica)</option>
                        <option value="GROUP_TOTAL">Total del grupo (no multiplica)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[#5b6470] mb-1">
                        Peso ingresado (ct) *
                      </label>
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
                        className="w-full rounded-lg border border-[#d6d3cc] bg-white px-2.5 py-2 text-sm font-mono"
                      />
                    </div>
                  </div>

                  {/* Stone dimensions (mm) */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-medium text-[#5b6470] mb-1">
                        Largo piedra (mm)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={stone.length_mm ?? ''}
                        onChange={(e) =>
                          updateStoneRow(idx, { length_mm: parseOptionalNumber(e.target.value) })
                        }
                        className="w-full rounded-lg border border-[#d6d3cc] bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#5b6470] mb-1">
                        Ancho piedra (mm)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={stone.width_mm ?? ''}
                        onChange={(e) =>
                          updateStoneRow(idx, { width_mm: parseOptionalNumber(e.target.value) })
                        }
                        className="w-full rounded-lg border border-[#d6d3cc] bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#5b6470] mb-1">
                        Diámetro (mm)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={stone.diameter_mm ?? ''}
                        onChange={(e) =>
                          updateStoneRow(idx, { diameter_mm: parseOptionalNumber(e.target.value) })
                        }
                        className="w-full rounded-lg border border-[#d6d3cc] bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#5b6470] mb-1">
                        Profundidad (mm, opc.)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={stone.depth_mm ?? ''}
                        onChange={(e) =>
                          updateStoneRow(idx, { depth_mm: parseOptionalNumber(e.target.value) })
                        }
                        className="w-full rounded-lg border border-[#d6d3cc] bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Live Calculated Weights Panel */}
        <div className="rounded-xl bg-[#f6f1e6] p-3.5 text-xs sm:text-sm text-[#1e242b] flex flex-wrap gap-x-6 gap-y-1.5">
          <span>
            Metal neto: <strong>{weightSummary.totalNetMetalG.toFixed(3)} g</strong>
          </span>
          <span>
            Piedras: <strong>{weightSummary.totalStonesCt.toFixed(3)} ct</strong> (
            {weightSummary.totalStonesG.toFixed(3)} g)
          </span>
          <span>
            Suma componentes: <strong>{weightSummary.expectedTotalG.toFixed(3)} g</strong>
          </span>
          <span>
            Diferencia vs bruto: <strong>{weightSummary.differenceG.toFixed(3)} g</strong>
          </span>
        </div>

        {weightSummary.hasWarning && weightSummary.warningMessage && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700 mt-0.5" />
            <span>{weightSummary.warningMessage}</span>
          </div>
        )}
      </section>

      {/* Block 5: Conditional Dimensions & Observations */}
      <section className="rounded-xl border border-[#e7e5e0] bg-white p-5 space-y-4">
        <div>
          <h3 className="text-sm font-bold text-[#1e242b]">4. Dimensiones y Observaciones</h3>
          <p className="text-xs text-[#5b6470]">
            Solo se muestran los campos pertinentes para la categoría{' '}
            <strong>{selectedCategory?.name ?? 'seleccionada'}</strong>.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {selectedCategory?.dimension_config.ring_size && (
            <div>
              <label htmlFor="ring-size" className="block text-xs font-semibold text-[#5b6470] mb-1">
                Talla de anillo (3–16 · Sist. {config?.ring_size_system ?? 'US'})
              </label>
              <input
                id="ring-size"
                type="number"
                step="0.5"
                min="3"
                max="16"
                value={ringSize}
                onChange={(e) => setRingSize(e.target.value)}
                placeholder="Ej. 7"
                className="w-full rounded-lg border border-[#d6d3cc] px-3 py-2 text-sm"
              />
            </div>
          )}

          {selectedCategory?.dimension_config.length_cm && (
            <div>
              <label htmlFor="length-cm" className="block text-xs font-semibold text-[#5b6470] mb-1">
                Largo (cm)
              </label>
              <input
                id="length-cm"
                type="number"
                step="0.1"
                min="0"
                value={lengthCm}
                onChange={(e) => setLengthCm(e.target.value)}
                placeholder="Ej. 45"
                className="w-full rounded-lg border border-[#d6d3cc] px-3 py-2 text-sm"
              />
            </div>
          )}

          {selectedCategory?.dimension_config.width_mm && (
            <div>
              <label htmlFor="width-mm" className="block text-xs font-semibold text-[#5b6470] mb-1">
                Ancho (mm)
              </label>
              <input
                id="width-mm"
                type="number"
                step="0.1"
                min="0"
                value={widthMm}
                onChange={(e) => setWidthMm(e.target.value)}
                className="w-full rounded-lg border border-[#d6d3cc] px-3 py-2 text-sm"
              />
            </div>
          )}

          {selectedCategory?.dimension_config.height_mm && (
            <div>
              <label htmlFor="height-mm" className="block text-xs font-semibold text-[#5b6470] mb-1">
                Alto (mm)
              </label>
              <input
                id="height-mm"
                type="number"
                step="0.1"
                min="0"
                value={heightMm}
                onChange={(e) => setHeightMm(e.target.value)}
                className="w-full rounded-lg border border-[#d6d3cc] px-3 py-2 text-sm"
              />
            </div>
          )}

          {selectedCategory?.dimension_config.diameter_mm && (
            <div>
              <label htmlFor="diameter-mm" className="block text-xs font-semibold text-[#5b6470] mb-1">
                Diámetro (mm)
              </label>
              <input
                id="diameter-mm"
                type="number"
                step="0.1"
                min="0"
                value={diameterMm}
                onChange={(e) => setDiameterMm(e.target.value)}
                className="w-full rounded-lg border border-[#d6d3cc] px-3 py-2 text-sm"
              />
            </div>
          )}
        </div>

        <div>
          <label htmlFor="observations" className="block text-xs font-semibold text-[#5b6470] mb-1">
            Observaciones
          </label>
          <textarea
            id="observations"
            rows={3}
            value={observations}
            onChange={(e) => setObservations(e.target.value)}
            placeholder="Notas de engaste, contraste, acabado o detalles particulares..."
            className="w-full rounded-lg border border-[#d6d3cc] px-3 py-2 text-sm"
          />
        </div>
      </section>

      {/* Action Footer */}
      <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pb-4">
        <Link
          to={isEdit && id ? `/inventario/${id}` : '/inventario'}
          className="inline-flex items-center justify-center rounded-lg border border-[#d6d3cc] bg-white px-5 py-2.5 text-sm font-semibold text-[#1e242b] hover:bg-[#faf9f7]"
        >
          Cancelar
        </Link>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#9a7b3e] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#7d622e] disabled:opacity-50"
        >
          <Save className="h-4 w-4" />
          {saving ? 'Guardando localmente...' : isEdit ? 'Guardar cambios (Local)' : 'Guardar prenda (Local)'}
        </button>
      </div>
    </form>
  );
}
