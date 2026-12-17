import { useState } from 'react';
import { Plus, Save, SlidersHorizontal } from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
import {
  createCategory,
  createMaterial,
  createMaterialFinish,
  createPurity,
  createStoneType,
  toggleCategoryActive,
  updateAppConfig,
} from '../../database/repositories/catalogRepository';
import type { DimensionConfig } from '../../types/domain';

type TabKey = 'categories' | 'materials' | 'stones' | 'settings';

export function CatalogsPage() {
  const { catalogs, config, refreshState } = useAppContext();
  const [tab, setTab] = useState<TabKey>('categories');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Category form state
  const [catName, setCatName] = useState('');
  const [catPrefix, setCatPrefix] = useState('');
  const [dimCfg, setDimCfg] = useState<DimensionConfig>({
    length_cm: false,
    width_mm: true,
    height_mm: false,
    diameter_mm: false,
    ring_size: false,
  });

  // Material / Purity / Finish states
  const [matName, setMatName] = useState('');
  const [purityMatId, setPurityMatId] = useState('');
  const [purityLabel, setPurityLabel] = useState('');
  const [finishMatId, setFinishMatId] = useState('');
  const [finishName, setFinishName] = useState('');
  const [stoneName, setStoneName] = useState('');

  // Settings
  const [ringSystem, setRingSystem] = useState(config?.ring_size_system ?? 'US');
  const [maxPhotos, setMaxPhotos] = useState(String(config?.max_photos_per_item ?? 5));
  const [tolAbs, setTolAbs] = useState(String(config?.weight_tolerance_abs_g ?? 0.1));
  const [deviceName, setDeviceName] = useState(config?.device_name ?? '');

  async function runAction(fn: () => Promise<void>, successMessage: string) {
    setFeedback(null);
    try {
      await fn();
      await refreshState();
      setFeedback({ type: 'ok', text: successMessage });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Ocurrió un error al guardar.',
      });
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-[#1e242b]">Catálogos y Parámetros</h2>
        <p className="text-sm text-[#5b6470]">
          Administra categorías, materiales, purezas, acabados, piedras y configuración del sistema offline.
        </p>
      </div>

      {feedback && (
        <div
          className={`rounded-xl border p-3.5 text-sm ${
            feedback.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[#e7e5e0] pb-2">
        {(
          [
            ['categories', 'Categorías'],
            ['materials', 'Materiales, Purezas y Acabados'],
            ['stones', 'Tipos de Piedras'],
            ['settings', 'Configuración Local'],
          ] as Array<[TabKey, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              setTab(key);
              setFeedback(null);
            }}
            className={`rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors ${
              tab === key
                ? 'bg-[#f6f1e6] text-[#7d622e]'
                : 'text-[#5b6470] hover:bg-white hover:text-[#1e242b]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Categories Tab */}
      {tab === 'categories' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <form
            className="rounded-xl border border-[#e7e5e0] bg-white p-5 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void runAction(async () => {
                await createCategory({
                  name: catName,
                  code_prefix: catPrefix || null,
                  dimension_config: dimCfg,
                });
                setCatName('');
                setCatPrefix('');
              }, 'Categoría registrada localmente.');
            }}
          >
            <h3 className="text-sm font-bold">Nueva Categoría</h3>
            <div>
              <label className="block text-xs font-semibold text-[#5b6470] mb-1">Nombre *</label>
              <input
                type="text"
                required
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="Ej. Tobillera"
                className="w-full rounded-lg border border-[#d6d3cc] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5b6470] mb-1">
                Prefijo sugerido de código
              </label>
              <input
                type="text"
                maxLength={10}
                value={catPrefix}
                onChange={(e) => setCatPrefix(e.target.value.toUpperCase())}
                placeholder="Ej. TOB"
                className="w-full rounded-lg border border-[#d6d3cc] px-3 py-2 text-sm uppercase"
              />
            </div>
            <div className="space-y-1.5 pt-1">
              <p className="text-xs font-semibold text-[#5b6470]">Dimensiones visibles para esta categoría:</p>
              {(
                [
                  ['ring_size', 'Talla de anillo (3–16)'],
                  ['length_cm', 'Largo (cm)'],
                  ['width_mm', 'Ancho (mm)'],
                  ['height_mm', 'Alto (mm)'],
                  ['diameter_mm', 'Diámetro (mm)'],
                ] as Array<[keyof DimensionConfig, string]>
              ).map(([field, label]) => (
                <label key={field} className="flex items-center gap-2 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={dimCfg[field]}
                    onChange={(e) => setDimCfg((prev) => ({ ...prev, [field]: e.target.checked }))}
                    className="rounded border-[#d6d3cc]"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#9a7b3e] px-4 py-2 text-sm font-semibold text-white hover:bg-[#7d622e]"
            >
              <Plus className="h-4 w-4" />
              Agregar categoría
            </button>
          </form>

          <div className="lg:col-span-2 rounded-xl border border-[#e7e5e0] bg-white p-5 overflow-x-auto">
            <h3 className="text-sm font-bold mb-3">Categorías existentes ({catalogs.categories.length})</h3>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#e7e5e0] text-left text-xs uppercase text-[#5b6470]">
                  <th className="py-2 pr-2">Nombre</th>
                  <th className="py-2 px-2">Prefijo</th>
                  <th className="py-2 px-2">Dimensiones activas</th>
                  <th className="py-2 pl-2 text-right">Estado</th>
                </tr>
              </thead>
              <tbody>
                {catalogs.categories.map((cat) => {
                  const activeDims = [
                    cat.dimension_config.ring_size && 'Talla',
                    cat.dimension_config.length_cm && 'Largo cm',
                    cat.dimension_config.width_mm && 'Ancho mm',
                    cat.dimension_config.height_mm && 'Alto mm',
                    cat.dimension_config.diameter_mm && 'Diámetro mm',
                  ].filter(Boolean);
                  return (
                    <tr key={cat.id} className="border-b border-[#f1efea] last:border-0">
                      <td className="py-2.5 pr-2 font-medium">{cat.name}</td>
                      <td className="py-2.5 px-2 font-mono text-xs">{cat.code_prefix ?? '—'}</td>
                      <td className="py-2.5 px-2 text-xs text-[#5b6470]">
                        {activeDims.length ? activeDims.join(', ') : 'Ninguna'}
                      </td>
                      <td className="py-2.5 pl-2 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            void runAction(
                              () => toggleCategoryActive(cat.id, !cat.is_active),
                              `Categoría ${cat.is_active ? 'desactivada' : 'activada'}.`,
                            )
                          }
                          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            cat.is_active
                              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                              : 'bg-stone-100 text-stone-600 border border-stone-200'
                          }`}
                        >
                          {cat.is_active ? 'Activa' : 'Inactiva'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Materials / Purities / Finishes Tab */}
      {tab === 'materials' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <form
              className="rounded-xl border border-[#e7e5e0] bg-white p-4 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                void runAction(async () => {
                  await createMaterial(matName);
                  setMatName('');
                }, 'Material agregado.');
              }}
            >
              <h3 className="text-sm font-bold">Nuevo Material</h3>
              <input
                type="text"
                required
                value={matName}
                onChange={(e) => setMatName(e.target.value)}
                placeholder="Ej. Platino"
                className="w-full rounded-lg border border-[#d6d3cc] px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="w-full rounded-lg bg-[#9a7b3e] px-3 py-2 text-sm font-semibold text-white hover:bg-[#7d622e]"
              >
                Agregar material
              </button>
            </form>

            <form
              className="rounded-xl border border-[#e7e5e0] bg-white p-4 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                void runAction(async () => {
                  await createPurity({
                    material_id: purityMatId || catalogs.materials[0]?.id || '',
                    label: purityLabel,
                  });
                  setPurityLabel('');
                }, 'Pureza agregada.');
              }}
            >
              <h3 className="text-sm font-bold">Nueva Pureza</h3>
              <select
                value={purityMatId || catalogs.materials[0]?.id || ''}
                onChange={(e) => setPurityMatId(e.target.value)}
                className="w-full rounded-lg border border-[#d6d3cc] px-3 py-2 text-sm"
              >
                {catalogs.materials.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                value={purityLabel}
                onChange={(e) => setPurityLabel(e.target.value)}
                placeholder="Ej. 14K o 950"
                className="w-full rounded-lg border border-[#d6d3cc] px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="w-full rounded-lg bg-[#9a7b3e] px-3 py-2 text-sm font-semibold text-white hover:bg-[#7d622e]"
              >
                Agregar pureza
              </button>
            </form>

            <form
              className="rounded-xl border border-[#e7e5e0] bg-white p-4 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                void runAction(async () => {
                  await createMaterialFinish({
                    material_id: finishMatId || catalogs.materials[0]?.id || null,
                    name: finishName,
                  });
                  setFinishName('');
                }, 'Acabado agregado.');
              }}
            >
              <h3 className="text-sm font-bold">Nuevo Acabado</h3>
              <select
                value={finishMatId || catalogs.materials[0]?.id || ''}
                onChange={(e) => setFinishMatId(e.target.value)}
                className="w-full rounded-lg border border-[#d6d3cc] px-3 py-2 text-sm"
              >
                {catalogs.materials.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                value={finishName}
                onChange={(e) => setFinishName(e.target.value)}
                placeholder="Ej. Rodinado / Satinado"
                className="w-full rounded-lg border border-[#d6d3cc] px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="w-full rounded-lg bg-[#9a7b3e] px-3 py-2 text-sm font-semibold text-white hover:bg-[#7d622e]"
              >
                Agregar acabado
              </button>
            </form>
          </div>

          <div className="rounded-xl border border-[#e7e5e0] bg-white p-5">
            <h3 className="text-sm font-bold mb-3">Matriz de Materiales, Purezas y Acabados</h3>
            <p className="text-xs text-[#5b6470] mb-3">
              Nota de negocio: Material, pureza y acabado se almacenan por separado. El baño dorado es un acabado de la Plata 925.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {catalogs.materials.map((mat) => {
                const matPurities = catalogs.purities.filter((p) => p.material_id === mat.id);
                const matFinishes = catalogs.finishes.filter((f) => f.material_id === mat.id);
                return (
                  <div key={mat.id} className="rounded-lg border border-[#e7e5e0] bg-[#faf9f7] p-4 space-y-2">
                    <h4 className="font-bold text-sm">{mat.name}</h4>
                    <div>
                      <span className="text-xs font-semibold text-[#5b6470]">Purezas:</span>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {matPurities.map((p) => (
                          <span key={p.id} className="rounded bg-white border border-[#e7e5e0] px-2 py-0.5 text-xs">
                            {p.label}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div>
                      <span className="text-xs font-semibold text-[#5b6470]">Acabados:</span>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {matFinishes.map((f) => (
                          <span key={f.id} className="rounded bg-white border border-[#e7e5e0] px-2 py-0.5 text-xs">
                            {f.name}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Stone Types Tab */}
      {tab === 'stones' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <form
            className="rounded-xl border border-[#e7e5e0] bg-white p-5 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void runAction(async () => {
                await createStoneType(stoneName);
                setStoneName('');
              }, 'Tipo de piedra agregado.');
            }}
          >
            <h3 className="text-sm font-bold">Nuevo Tipo de Piedra</h3>
            <input
              type="text"
              required
              value={stoneName}
              onChange={(e) => setStoneName(e.target.value)}
              placeholder="Ej. Topacio"
              className="w-full rounded-lg border border-[#d6d3cc] px-3 py-2 text-sm"
            />
            <button
              type="submit"
              className="w-full rounded-lg bg-[#9a7b3e] px-4 py-2 text-sm font-semibold text-white hover:bg-[#7d622e]"
            >
              Agregar piedra
            </button>
          </form>

          <div className="lg:col-span-2 rounded-xl border border-[#e7e5e0] bg-white p-5">
            <h3 className="text-sm font-bold mb-3">Catálogo de Piedras ({catalogs.stoneTypes.length})</h3>
            <div className="flex flex-wrap gap-2">
              {catalogs.stoneTypes.map((st) => (
                <span
                  key={st.id}
                  className="rounded-lg border border-[#e7e5e0] bg-[#faf9f7] px-3 py-1.5 text-sm font-medium"
                >
                  {st.name}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Settings Tab */}
      {tab === 'settings' && (
        <form
          className="rounded-xl border border-[#e7e5e0] bg-white p-5 max-w-xl space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void runAction(async () => {
              await updateAppConfig({
                ring_size_system: ringSystem.trim() || 'US',
                max_photos_per_item: Math.max(1, Math.min(10, parseInt(maxPhotos, 10) || 5)),
                weight_tolerance_abs_g: Math.max(0.01, parseFloat(tolAbs) || 0.1),
                device_name: deviceName.trim() || 'Dispositivo Local',
              });
            }, 'Parámetros locales actualizados.');
          }}
        >
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-[#9a7b3e]" />
            <h3 className="text-sm font-bold">Parámetros Configurables</h3>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#5b6470] mb-1">
              Sistema de tallaje de anillos (rango 3–16)
            </label>
            <select
              value={ringSystem}
              onChange={(e) => setRingSystem(e.target.value)}
              className="w-full rounded-lg border border-[#d6d3cc] px-3 py-2 text-sm"
            >
              <option value="US">US / Canadá (estándar 3–16)</option>
              <option value="CO_LOCAL">Numeración Joyería Colombia (3–16)</option>
              <option value="EU_CUSTOM">Sistema configurable personalizado</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#5b6470] mb-1">
              Máximo de fotografías por prenda (propuesta inicial: 5)
            </label>
            <input
              type="number"
              min={1}
              max={10}
              value={maxPhotos}
              onChange={(e) => setMaxPhotos(e.target.value)}
              className="w-full rounded-lg border border-[#d6d3cc] px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#5b6470] mb-1">
              Tolerancia mínima de advertencia de peso (g)
            </label>
            <input
              type="number"
              step="0.01"
              min={0.01}
              value={tolAbs}
              onChange={(e) => setTolAbs(e.target.value)}
              className="w-full rounded-lg border border-[#d6d3cc] px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#5b6470] mb-1">
              Nombre descriptivo de este dispositivo
            </label>
            <input
              type="text"
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              className="w-full rounded-lg border border-[#d6d3cc] px-3 py-2 text-sm"
            />
          </div>

          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-lg bg-[#9a7b3e] px-4 py-2 text-sm font-semibold text-white hover:bg-[#7d622e]"
          >
            <Save className="h-4 w-4" />
            Guardar configuración
          </button>
        </form>
      )}
    </div>
  );
}
