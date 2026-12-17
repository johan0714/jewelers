import { useState } from 'react';
import { Plus, Save, SlidersHorizontal } from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
import { Button, FieldLabel, Surface } from '../../components/ui/Primitives';
import { useToast } from '../../components/ui/ToastContext';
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
  const { notify } = useToast();
  const [tab, setTab] = useState<TabKey>('categories');
  const [error, setError] = useState<string | null>(null);

  const [catName, setCatName] = useState('');
  const [catPrefix, setCatPrefix] = useState('');
  const [dimCfg, setDimCfg] = useState<DimensionConfig>({
    length_cm: false,
    width_mm: true,
    height_mm: false,
    diameter_mm: false,
    ring_size: false,
  });

  const [matName, setMatName] = useState('');
  const [purityMatId, setPurityMatId] = useState('');
  const [purityLabel, setPurityLabel] = useState('');
  const [finishMatId, setFinishMatId] = useState('');
  const [finishName, setFinishName] = useState('');
  const [stoneName, setStoneName] = useState('');

  const [ringSystem, setRingSystem] = useState(config?.ring_size_system ?? 'US');
  const [maxPhotos, setMaxPhotos] = useState(String(config?.max_photos_per_item ?? 5));
  const [tolAbs, setTolAbs] = useState(String(config?.weight_tolerance_abs_g ?? 0.1));
  const [deviceName, setDeviceName] = useState(config?.device_name ?? '');

  async function runAction(fn: () => Promise<void>, successMessage: string) {
    setError(null);
    try {
      await fn();
      await refreshState();
      notify({ tone: 'success', title: successMessage });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ocurrió un error al guardar.');
    }
  }

  return (
    <div className="space-y-5 animate-jc-in">
      {/* Refined Pill Tab Navigation */}
      <Surface className="p-2 flex flex-wrap gap-1.5">
        {(
          [
            ['categories', 'Categorías'],
            ['materials', 'Materiales, Purezas y Acabados'],
            ['stones', 'Tipos de Piedras'],
            ['settings', 'Parámetros Locales'],
          ] as Array<[TabKey, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              setTab(key);
              setError(null);
            }}
            className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${
              tab === key
                ? 'bg-[#252522] text-white'
                : 'text-[#5E5B54] hover:bg-[#FAF8F4] hover:text-[#252522]'
            }`}
          >
            {label}
          </button>
        ))}
      </Surface>

      {error && (
        <div className="rounded-xl border border-[#E8C5C2] bg-[#FBF1F0] px-4 py-3 text-xs text-[#B85C55]">
          {error}
        </div>
      )}

      {tab === 'categories' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <Surface className="lg:col-span-4 p-5 sm:p-6">
            <form
              className="space-y-4"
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
                }, 'Categoría registrada');
              }}
            >
              <div>
                <h3 className="font-display text-xl font-semibold text-[#252522]">Nueva Categoría</h3>
                <p className="text-[11px] text-[#8C8981]">
                  Define qué dimensiones se muestran al registrar esta categoría
                </p>
              </div>
              <div>
                <FieldLabel required>Nombre</FieldLabel>
                <input
                  type="text"
                  required
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  placeholder="Ej. Tobillera"
                  className="jc-input"
                />
              </div>
              <div>
                <FieldLabel>Prefijo de código</FieldLabel>
                <input
                  type="text"
                  maxLength={10}
                  value={catPrefix}
                  onChange={(e) => setCatPrefix(e.target.value.toUpperCase())}
                  placeholder="Ej. TOB"
                  className="jc-input font-mono uppercase"
                />
              </div>
              <div className="space-y-2 pt-1">
                <FieldLabel>Dimensiones aplicables</FieldLabel>
                {(
                  [
                    ['ring_size', 'Talla de anillo (3–16)'],
                    ['length_cm', 'Largo (cm)'],
                    ['width_mm', 'Ancho (mm)'],
                    ['height_mm', 'Alto (mm)'],
                    ['diameter_mm', 'Diámetro (mm)'],
                  ] as Array<[keyof DimensionConfig, string]>
                ).map(([field, label]) => (
                  <label key={field} className="flex items-center gap-2.5 text-xs text-[#252522] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dimCfg[field]}
                      onChange={(e) => setDimCfg((prev) => ({ ...prev, [field]: e.target.checked }))}
                      className="accent-[#252522]"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
              <Button type="submit" variant="primary" size="md" className="w-full">
                <Plus className="h-3.5 w-3.5 text-[#D5C39A]" />
                Agregar categoría
              </Button>
            </form>
          </Surface>

          <Surface className="lg:col-span-8 p-5 sm:p-6 overflow-x-auto">
            <h3 className="font-display text-xl font-semibold text-[#252522] mb-4">
              Categorías registradas ({catalogs.categories.length})
            </h3>
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#EFECE4] text-left text-[10px] font-semibold uppercase tracking-[0.09em] text-[#8C8981]">
                  <th className="py-2.5 pr-3">Nombre</th>
                  <th className="py-2.5 px-3">Prefijo</th>
                  <th className="py-2.5 px-3">Dimensiones visibles</th>
                  <th className="py-2.5 pl-3 text-right">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F4F1EA]">
                {catalogs.categories.map((cat) => {
                  const activeDims = [
                    cat.dimension_config.ring_size && 'Talla',
                    cat.dimension_config.length_cm && 'Largo cm',
                    cat.dimension_config.width_mm && 'Ancho mm',
                    cat.dimension_config.height_mm && 'Alto mm',
                    cat.dimension_config.diameter_mm && 'Diámetro mm',
                  ].filter(Boolean);
                  return (
                    <tr key={cat.id} className="hover:bg-[#FAF8F4]">
                      <td className="py-3 pr-3 font-semibold text-[#252522]">{cat.name}</td>
                      <td className="py-3 px-3 font-mono text-[#8E6F32]">{cat.code_prefix ?? '—'}</td>
                      <td className="py-3 px-3 text-[#5E5B54]">
                        {activeDims.length ? activeDims.join(' · ') : 'Ninguna'}
                      </td>
                      <td className="py-3 pl-3 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            void runAction(
                              () => toggleCategoryActive(cat.id, !cat.is_active),
                              `Categoría ${cat.is_active ? 'desactivada' : 'activada'}`,
                            )
                          }
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold cursor-pointer ${
                            cat.is_active
                              ? 'bg-[#EDF4F0] text-[#477A65] border-[#C9DED3]'
                              : 'bg-[#F1EFE9] text-[#8C8981] border-[#DDD8CC]'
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
          </Surface>
        </div>
      )}

      {tab === 'materials' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Surface className="p-5">
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void runAction(async () => {
                    await createMaterial(matName);
                    setMatName('');
                  }, 'Material agregado');
                }}
              >
                <h3 className="font-display text-lg font-semibold text-[#252522]">Nuevo Material</h3>
                <input
                  type="text"
                  required
                  value={matName}
                  onChange={(e) => setMatName(e.target.value)}
                  placeholder="Ej. Platino"
                  className="jc-input"
                />
                <Button type="submit" variant="primary" size="sm" className="w-full">
                  Agregar material
                </Button>
              </form>
            </Surface>

            <Surface className="p-5">
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void runAction(async () => {
                    await createPurity({
                      material_id: purityMatId || catalogs.materials[0]?.id || '',
                      label: purityLabel,
                    });
                    setPurityLabel('');
                  }, 'Pureza agregada');
                }}
              >
                <h3 className="font-display text-lg font-semibold text-[#252522]">Nueva Pureza</h3>
                <select
                  value={purityMatId || catalogs.materials[0]?.id || ''}
                  onChange={(e) => setPurityMatId(e.target.value)}
                  className="jc-input"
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
                  className="jc-input"
                />
                <Button type="submit" variant="primary" size="sm" className="w-full">
                  Agregar pureza
                </Button>
              </form>
            </Surface>

            <Surface className="p-5">
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void runAction(async () => {
                    await createMaterialFinish({
                      material_id: finishMatId || catalogs.materials[0]?.id || null,
                      name: finishName,
                    });
                    setFinishName('');
                  }, 'Acabado agregado');
                }}
              >
                <h3 className="font-display text-lg font-semibold text-[#252522]">Nuevo Acabado</h3>
                <select
                  value={finishMatId || catalogs.materials[0]?.id || ''}
                  onChange={(e) => setFinishMatId(e.target.value)}
                  className="jc-input"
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
                  className="jc-input"
                />
                <Button type="submit" variant="primary" size="sm" className="w-full">
                  Agregar acabado
                </Button>
              </form>
            </Surface>
          </div>

          <Surface className="p-5 sm:p-6">
            <h3 className="font-display text-xl font-semibold text-[#252522] mb-1">
              Matriz de Metales, Purezas y Acabados
            </h3>
            <p className="text-xs text-[#8C8981] mb-4">
              Material, pureza y acabado se almacenan por separado. El baño dorado se gestiona como acabado de la Plata 925.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {catalogs.materials.map((mat) => {
                const matPurities = catalogs.purities.filter((p) => p.material_id === mat.id);
                const matFinishes = catalogs.finishes.filter((f) => f.material_id === mat.id);
                return (
                  <div
                    key={mat.id}
                    className="rounded-xl border border-[#EFECE4] bg-[#FAF8F4] p-4 space-y-3"
                  >
                    <h4 className="font-display text-lg font-semibold text-[#252522]">{mat.name}</h4>
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#8C8981]">
                        Purezas
                      </p>
                      <div className="flex flex-wrap gap-1.5 mt-1.5">
                        {matPurities.map((p) => (
                          <span
                            key={p.id}
                            className="rounded-md bg-white border border-[#E5E0D5] px-2.5 py-0.5 text-xs font-medium text-[#252522]"
                          >
                            {p.label}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#8C8981]">
                        Acabados
                      </p>
                      <div className="flex flex-wrap gap-1.5 mt-1.5">
                        {matFinishes.map((f) => (
                          <span
                            key={f.id}
                            className="rounded-md bg-white border border-[#E5E0D5] px-2.5 py-0.5 text-xs text-[#5E5B54]"
                          >
                            {f.name}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </Surface>
        </div>
      )}

      {tab === 'stones' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <Surface className="lg:col-span-4 p-5 sm:p-6">
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                void runAction(async () => {
                  await createStoneType(stoneName);
                  setStoneName('');
                }, 'Tipo de piedra agregado');
              }}
            >
              <h3 className="font-display text-xl font-semibold text-[#252522]">
                Nuevo Tipo de Piedra
              </h3>
              <input
                type="text"
                required
                value={stoneName}
                onChange={(e) => setStoneName(e.target.value)}
                placeholder="Ej. Topacio"
                className="jc-input"
              />
              <Button type="submit" variant="primary" size="md" className="w-full">
                Agregar piedra
              </Button>
            </form>
          </Surface>

          <Surface className="lg:col-span-8 p-5 sm:p-6">
            <h3 className="font-display text-xl font-semibold text-[#252522] mb-4">
              Catálogo de Piedras ({catalogs.stoneTypes.length})
            </h3>
            <div className="flex flex-wrap gap-2">
              {catalogs.stoneTypes.map((st) => (
                <span
                  key={st.id}
                  className="rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] px-3.5 py-2 text-xs font-medium text-[#252522]"
                >
                  {st.name}
                </span>
              ))}
            </div>
          </Surface>
        </div>
      )}

      {tab === 'settings' && (
        <Surface className="p-6 max-w-xl">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void runAction(async () => {
                await updateAppConfig({
                  ring_size_system: ringSystem.trim() || 'US',
                  max_photos_per_item: Math.max(1, Math.min(10, parseInt(maxPhotos, 10) || 5)),
                  weight_tolerance_abs_g: Math.max(0.01, parseFloat(tolAbs) || 0.1),
                  device_name: deviceName.trim() || 'Dispositivo Local',
                });
              }, 'Parámetros locales actualizados');
            }}
          >
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-[#B49A62]" />
              <h3 className="font-display text-xl font-semibold text-[#252522]">
                Parámetros del Dispositivo
              </h3>
            </div>

            <div>
              <FieldLabel>Sistema de tallaje de anillos (rango 3–16)</FieldLabel>
              <select
                value={ringSystem}
                onChange={(e) => setRingSystem(e.target.value)}
                className="jc-input"
              >
                <option value="US">US / Canadá (estándar 3–16)</option>
                <option value="CO_LOCAL">Numeración Joyería Colombia (3–16)</option>
                <option value="EU_CUSTOM">Sistema configurable personalizado</option>
              </select>
            </div>

            <div>
              <FieldLabel>Máximo de fotografías por prenda</FieldLabel>
              <input
                type="number"
                min={1}
                max={10}
                value={maxPhotos}
                onChange={(e) => setMaxPhotos(e.target.value)}
                className="jc-input font-mono"
              />
            </div>

            <div>
              <FieldLabel>Tolerancia mínima de advertencia de peso (g)</FieldLabel>
              <input
                type="number"
                step="0.01"
                min={0.01}
                value={tolAbs}
                onChange={(e) => setTolAbs(e.target.value)}
                className="jc-input font-mono"
              />
            </div>

            <div>
              <FieldLabel>Nombre descriptivo de este dispositivo</FieldLabel>
              <input
                type="text"
                value={deviceName}
                onChange={(e) => setDeviceName(e.target.value)}
                className="jc-input"
              />
            </div>

            <Button type="submit" variant="primary" size="md">
              <Save className="h-4 w-4 text-[#D5C39A]" />
              Guardar configuración
            </Button>
          </form>
        </Surface>
      )}
    </div>
  );
}
