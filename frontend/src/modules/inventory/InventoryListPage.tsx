import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronRight,
  Columns3,
  Edit3,
  Eye,
  Package,
  Plus,
  Search,
  SlidersHorizontal,
  Tag,
  X,
} from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
import { ItemStatusBadge, PhotoBlobImage, SyncStatusBadge } from '../../components/StatusBadges';
import { Button, EmptyState, PageLoader, Surface } from '../../components/ui/Primitives';
import { searchInventory } from '../../database/repositories/inventoryRepository';
import type { ItemStatus, JewelryItemSummary, SyncStatus } from '../../types/domain';
import { formatCarats, formatGrams } from '../../utils/formatters';

const PAGE_SIZE = 50;

type SortKey = 'updated_at' | 'code' | 'gross_weight_g';
type SortDir = 'asc' | 'desc';

interface ColumnVisibility {
  purity: boolean;
  finish: boolean;
  stones: boolean;
  sync: boolean;
}

const STATUS_TABS: Array<{ value: ItemStatus | ''; label: string }> = [
  { value: '', label: 'Todas' },
  { value: 'AVAILABLE', label: 'Disponibles' },
  { value: 'RESERVED', label: 'Reservadas' },
  { value: 'SOLD', label: 'Vendidas' },
  { value: 'ARCHIVED', label: 'Archivadas' },
];

export function InventoryListPage() {
  const { catalogs, authSession } = useAppContext();

  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [materialId, setMaterialId] = useState('');
  const [purityId, setPurityId] = useState('');
  const [finishId, setFinishId] = useState('');
  const [status, setStatus] = useState<ItemStatus | ''>('');
  const [syncStatus, setSyncStatus] = useState<SyncStatus | ''>('');
  const [minWeight, setMinWeight] = useState('');
  const [maxWeight, setMaxWeight] = useState('');

  const [showFilters, setShowFilters] = useState(false);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [columns, setColumns] = useState<ColumnVisibility>({
    purity: true,
    finish: true,
    stones: false,
    sync: true,
  });

  const [sortKey, setSortKey] = useState<SortKey>('updated_at');
  const [sortDir, setSortDir] = useState<SortDir>('desc');

  const [results, setResults] = useState<JewelryItemSummary[]>([]);
  const [elapsedMs, setElapsedMs] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);

  const colsRef = useRef<HTMLDivElement | null>(null);
  const canEdit = !authSession || authSession.user.role !== 'READ_ONLY';

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (colsRef.current && !colsRef.current.contains(e.target as Node)) {
        setColumnsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const categoryMap = useMemo(
    () => new Map(catalogs.categories.map((c) => [c.id, c.name])),
    [catalogs.categories],
  );
  const materialMap = useMemo(
    () => new Map(catalogs.materials.map((m) => [m.id, m.name])),
    [catalogs.materials],
  );
  const purityMap = useMemo(
    () => new Map(catalogs.purities.map((p) => [p.id, p.label])),
    [catalogs.purities],
  );
  const finishMap = useMemo(
    () => new Map(catalogs.finishes.map((f) => [f.id, f.name])),
    [catalogs.finishes],
  );

  const filteredPurities = useMemo(
    () =>
      materialId
        ? catalogs.purities.filter((p) => p.material_id === materialId)
        : catalogs.purities,
    [catalogs.purities, materialId],
  );

  const filteredFinishes = useMemo(
    () =>
      materialId
        ? catalogs.finishes.filter((f) => f.material_id === materialId || f.material_id === null)
        : catalogs.finishes,
    [catalogs.finishes, materialId],
  );

  useEffect(() => {
    let active = true;
    const minW = minWeight.trim() === '' ? null : Number(minWeight);
    const maxW = maxWeight.trim() === '' ? null : Number(maxWeight);

    searchInventory({
      search,
      categoryId: categoryId || undefined,
      materialId: materialId || undefined,
      purityId: purityId || undefined,
      finishId: finishId || undefined,
      status: status || undefined,
      syncStatus: syncStatus || undefined,
      minWeightG: minW,
      maxWeightG: maxW,
    }).then((res) => {
      if (!active) return;
      setResults(res.items);
      setElapsedMs(res.elapsedMs);
      setPage(1);
      setLoading(false);
    });

    return () => {
      active = false;
    };
  }, [search, categoryId, materialId, purityId, finishId, status, syncStatus, minWeight, maxWeight]);

  const sortedResults = useMemo(() => {
    const copy = [...results];
    copy.sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'code') {
        cmp = a.item.code.localeCompare(b.item.code);
      } else if (sortKey === 'gross_weight_g') {
        cmp = a.item.gross_weight_g - b.item.gross_weight_g;
      } else {
        cmp = a.item.updated_at.localeCompare(b.item.updated_at);
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return copy;
  }, [results, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sortedResults.length / PAGE_SIZE));
  const paginated = useMemo(
    () => sortedResults.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [sortedResults, page],
  );

  const hasActiveFilters = Boolean(
    search || categoryId || materialId || purityId || finishId || status || syncStatus || minWeight || maxWeight,
  );
  const advancedFilterCount = [
    materialId,
    purityId,
    finishId,
    syncStatus,
    minWeight,
    maxWeight,
  ].filter(Boolean).length;

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'code' ? 'asc' : 'desc');
    }
  }

  function clearFilters() {
    setSearch('');
    setCategoryId('');
    setMaterialId('');
    setPurityId('');
    setFinishId('');
    setStatus('');
    setSyncStatus('');
    setMinWeight('');
    setMaxWeight('');
  }

  function getMetalParts(summary: JewelryItemSummary) {
    const first = summary.materials[0];
    if (!first) return { material: '—', purity: '—', finish: '—', extra: 0 };
    return {
      material: materialMap.get(first.material_id) ?? '—',
      purity: first.purity_id ? purityMap.get(first.purity_id) ?? '—' : 'No aplica',
      finish: finishMap.get(first.finish_id) ?? '—',
      extra: Math.max(0, summary.materials.length - 1),
    };
  }

  return (
    <div className="space-y-5 animate-jc-in">
      {/* Control Toolbar Surface */}
      <Surface className="p-4 space-y-3">
        {/* Row 1: Quick Status Tabs + Tools */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Status Pill Bar */}
          <div className="flex items-center gap-1 overflow-x-auto pb-0.5 min-w-0">
            {STATUS_TABS.map((t) => (
              <button
                key={t.label}
                type="button"
                onClick={() => setStatus(t.value)}
                className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  status === t.value
                    ? 'bg-[#252522] text-white'
                    : 'text-[#5E5B54] hover:bg-[#F8F6F1] hover:text-[#252522]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Filter & Column Tools */}
          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant={showFilters || advancedFilterCount > 0 ? 'gold' : 'secondary'}
              size="sm"
              onClick={() => setShowFilters((v) => !v)}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Filtros</span>
              {advancedFilterCount > 0 && (
                <span className="ml-0.5 rounded-full bg-[#252522] px-1.5 py-0.5 text-[10px] font-semibold text-white tabular-nums leading-none">
                  {advancedFilterCount}
                </span>
              )}
            </Button>

            {/* Desktop Column Selector */}
            <div ref={colsRef} className="relative hidden md:block">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setColumnsOpen((v) => !v)}
              >
                <Columns3 className="h-3.5 w-3.5 text-[#B49A62]" />
                <span>Columnas</span>
              </Button>
              {columnsOpen && (
                <div className="animate-jc-in absolute right-0 mt-2 w-48 rounded-xl border border-[#E5E0D5] bg-white p-2.5 shadow-[0_12px_32px_-8px_rgba(37,37,34,0.16)] z-30 space-y-1.5 text-xs">
                  <p className="px-1 text-[10px] font-semibold uppercase tracking-wider text-[#8C8981]">
                    Columnas opcionales
                  </p>
                  {(
                    [
                      ['purity', 'Pureza'],
                      ['finish', 'Acabado'],
                      ['stones', 'Piedras (ct)'],
                      ['sync', 'Estado Sync'],
                    ] as Array<[keyof ColumnVisibility, string]>
                  ).map(([key, label]) => (
                    <label
                      key={key}
                      className="flex items-center gap-2 rounded-md px-1.5 py-1 hover:bg-[#FAF8F4] cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={columns[key]}
                        onChange={(e) =>
                          setColumns((prev) => ({ ...prev, [key]: e.target.checked }))
                        }
                        className="accent-[#252522]"
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Row 2: Search Input + Always-Visible Category Quick Selector */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search className="h-3.5 w-3.5 text-[#8C8981] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por código, categoría u observaciones..."
              className="jc-input pl-9 py-2 text-xs"
            />
          </div>

          <div className="w-full sm:w-64 shrink-0">
            <select
              aria-label="Filtrar por categoría"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className={`jc-input py-2 text-xs ${
                categoryId ? 'border-[#B49A62] bg-[#FBF7EE] font-medium' : ''
              }`}
            >
              <option value="">Categoría: Todas</option>
              {catalogs.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Expandable Advanced Filters */}
        {showFilters && (
          <div className="animate-jc-in pt-3.5 border-t border-[#EFECE4] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <select
              aria-label="Filtrar por material"
              value={materialId}
              onChange={(e) => {
                setMaterialId(e.target.value);
                setPurityId('');
                setFinishId('');
              }}
              className="jc-input !py-2 !text-xs"
            >
              <option value="">Material: Todos</option>
              {catalogs.materials.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrar por pureza"
              value={purityId}
              onChange={(e) => setPurityId(e.target.value)}
              className="jc-input !py-2 !text-xs"
            >
              <option value="">Pureza: Todas</option>
              {filteredPurities.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrar por acabado"
              value={finishId}
              onChange={(e) => setFinishId(e.target.value)}
              className="jc-input !py-2 !text-xs"
            >
              <option value="">Acabado: Todos</option>
              {filteredFinishes.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrar por sincronización"
              value={syncStatus}
              onChange={(e) => setSyncStatus(e.target.value as SyncStatus | '')}
              className="jc-input !py-2 !text-xs"
            >
              <option value="">Sincronización: Todas</option>
              <option value="PENDING">Pendiente</option>
              <option value="SYNCED">Sincronizado</option>
              <option value="CONFLICT">Conflicto</option>
              <option value="ERROR">Error</option>
            </select>

            <input
              type="number"
              step="0.1"
              min="0"
              value={minWeight}
              onChange={(e) => setMinWeight(e.target.value)}
              placeholder="Peso bruto mín. (g)"
              className="jc-input !py-2 !text-xs"
            />

            <input
              type="number"
              step="0.1"
              min="0"
              value={maxWeight}
              onChange={(e) => setMaxWeight(e.target.value)}
              placeholder="Peso bruto máx. (g)"
              className="jc-input !py-2 !text-xs"
            />

            <div className="flex items-center justify-end">
              {hasActiveFilters && (
                <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
                  <X className="h-3.5 w-3.5" />
                  Limpiar filtros
                </Button>
              )}
            </div>
          </div>
        )}

        {/* Meta Summary Line */}
        <div className="flex items-center justify-between text-[11px] text-[#8C8981] pt-1">
          <span>
            <strong className="text-[#252522] tabular-nums">
              {sortedResults.length.toLocaleString('es-CO')}
            </strong>{' '}
            {sortedResults.length === 1 ? 'pieza encontrada' : 'piezas encontradas'}
            <span className="ml-2 font-mono text-[10px] text-[#A29E95]">({elapsedMs} ms)</span>
          </span>
          {hasActiveFilters && !showFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex items-center gap-1 text-[#8E6F32] font-medium hover:text-[#252522]"
            >
              <X className="h-3 w-3" />
              Restablecer filtros
            </button>
          )}
        </div>
      </Surface>

      {/* Content: Loading / Empty / Desktop Table + Mobile Cards */}
      {loading ? (
        <PageLoader message="Consultando catálogo local..." />
      ) : paginated.length === 0 ? (
        <EmptyState
          icon={Package}
          title={hasActiveFilters ? 'Sin coincidencias para tu búsqueda' : 'Tu inventario aún está vacío'}
          description={
            hasActiveFilters
              ? 'Ajusta los filtros de material, categoría, estado o rango de peso para encontrar otras piezas.'
              : 'Comienza registrando la primera prenda con sus pesos, especificaciones y fotografías locales.'
          }
          action={
            hasActiveFilters ? (
              <Button variant="secondary" size="sm" onClick={clearFilters}>
                Limpiar filtros
              </Button>
            ) : canEdit ? (
              <Link to="/inventario/nuevo">
                <Button variant="primary" size="md">
                  <Plus className="h-4 w-4 text-[#D5C39A]" />
                  Registrar primera prenda
                </Button>
              </Link>
            ) : undefined
          }
        />
      ) : (
        <>
          {/* DESKTOP PROFESSIONAL TABLE */}
          <Surface className="hidden md:block overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#E5E0D5] bg-[#FAF8F4] text-left text-[10.5px] font-semibold uppercase tracking-[0.09em] text-[#8C8981]">
                    <th className="py-3.5 pl-5 pr-3">
                      <SortButton
                        label="Pieza / Código"
                        active={sortKey === 'code'}
                        dir={sortDir}
                        onClick={() => toggleSort('code')}
                      />
                    </th>
                    <th className="py-3.5 px-3">Categoría</th>
                    <th className="py-3.5 px-3">Material</th>
                    {columns.purity && <th className="py-3.5 px-3">Pureza</th>}
                    {columns.finish && <th className="py-3.5 px-3">Acabado</th>}
                    <th className="py-3.5 px-3 text-right">
                      <SortButton
                        label="Peso"
                        active={sortKey === 'gross_weight_g'}
                        dir={sortDir}
                        onClick={() => toggleSort('gross_weight_g')}
                        align="right"
                      />
                    </th>
                    {columns.stones && <th className="py-3.5 px-3 text-right">Piedras</th>}
                    <th className="py-3.5 px-3">Estado</th>
                    {columns.sync && <th className="py-3.5 px-3">Sync</th>}
                    <th className="py-3.5 pr-5 pl-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE4]">
                  {paginated.map((row) => {
                    const metal = getMetalParts(row);
                    return (
                      <tr
                        key={row.item.id}
                        className="group hover:bg-[#FAF8F4]/90 transition-colors"
                      >
                        <td className="py-3 pl-5 pr-3">
                          <div className="flex items-center gap-3.5">
                            <Link
                              to={`/inventario/${row.item.id}`}
                              className="h-13 w-13 shrink-0 rounded-lg overflow-hidden border border-[#E5E0D5] bg-[#F3F0E9] shadow-2xs"
                            >
                              <PhotoBlobImage
                                photoId={row.coverPhotoId}
                                variant="thumb"
                                alt={row.item.code}
                              />
                            </Link>
                            <div className="min-w-0">
                              <Link
                                to={`/inventario/${row.item.id}`}
                                className="font-mono text-[13px] font-semibold text-[#252522] group-hover:text-[#8E6F32] transition-colors"
                              >
                                {row.item.code}
                              </Link>
                              <p className="text-[11px] text-[#8C8981] mt-0.5">
                                {row.photoCount} {row.photoCount === 1 ? 'foto' : 'fotos'}
                                {row.item.ring_size !== null ? ` · Talla ${row.item.ring_size}` : ''}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-xs font-medium text-[#252522]">
                          {categoryMap.get(row.item.category_id) ?? '—'}
                        </td>
                        <td className="py-3 px-3 text-xs font-semibold text-[#252522]">
                          {metal.material}
                          {metal.extra > 0 && (
                            <span className="ml-1 text-[10px] font-normal text-[#B49A62]">
                              +{metal.extra}
                            </span>
                          )}
                        </td>
                        {columns.purity && (
                          <td className="py-3 px-3 text-xs text-[#5E5B54]">{metal.purity}</td>
                        )}
                        {columns.finish && (
                          <td className="py-3 px-3 text-xs text-[#5E5B54]">{metal.finish}</td>
                        )}
                        <td className="py-3 px-3 text-right font-mono tabular-nums">
                          <div className="text-xs font-semibold text-[#252522]">
                            {formatGrams(row.item.gross_weight_g, 2)}
                          </div>
                          <div className="text-[10.5px] text-[#8C8981]">
                            Neto {formatGrams(row.totalNetMetalG, 2)}
                          </div>
                        </td>
                        {columns.stones && (
                          <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-[#5E5B54]">
                            {row.totalStonesCt > 0 ? formatCarats(row.totalStonesCt, 2) : '—'}
                          </td>
                        )}
                        <td className="py-3 px-3">
                          <ItemStatusBadge status={row.item.status} />
                        </td>
                        {columns.sync && (
                          <td className="py-3 px-3">
                            <SyncStatusBadge status={row.item.sync_status} />
                          </td>
                        )}
                        <td className="py-3 pr-5 pl-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <Link
                              to={`/inventario/${row.item.id}`}
                              title="Ver ficha"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-[#5E5B54] hover:border-[#E5E0D5] hover:bg-white hover:text-[#252522] transition-colors"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </Link>
                            {canEdit && (
                              <Link
                                to={`/inventario/${row.item.id}/editar`}
                                title="Editar prenda"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-[#5E5B54] hover:border-[#E5E0D5] hover:bg-white hover:text-[#252522] transition-colors"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </Link>
                            )}
                            <Link
                              to={`/etiquetas?item=${row.item.id}`}
                              title="Generar etiqueta"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-[#5E5B54] hover:border-[#E5E0D5] hover:bg-white hover:text-[#B49A62] transition-colors"
                            >
                              <Tag className="h-3.5 w-3.5" />
                            </Link>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Surface>

          {/* MOBILE COMPACT CARDS */}
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {paginated.map((row) => {
              const metal = getMetalParts(row);
              return (
                <Link
                  key={row.item.id}
                  to={`/inventario/${row.item.id}`}
                  className="jc-surface rounded-xl p-3 flex items-center gap-3.5 active:scale-[0.995] transition-transform"
                >
                  <div className="h-[74px] w-[74px] shrink-0 rounded-lg overflow-hidden border border-[#E5E0D5] bg-[#F3F0E9]">
                    <PhotoBlobImage photoId={row.coverPhotoId} variant="thumb" alt={row.item.code} />
                  </div>
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-sm font-semibold text-[#252522] truncate">
                        {row.item.code}
                      </span>
                      <ItemStatusBadge status={row.item.status} />
                    </div>
                    <p className="text-xs text-[#5E5B54] truncate">
                      {categoryMap.get(row.item.category_id) ?? '—'} · {metal.material}{' '}
                      {metal.purity !== 'No aplica' ? metal.purity : ''} {metal.finish}
                    </p>
                    <div className="flex items-center justify-between pt-0.5 text-[11px]">
                      <span className="font-mono font-medium text-[#252522] tabular-nums">
                        {formatGrams(row.item.gross_weight_g, 2)}
                        <span className="text-[#8C8981]"> · Neto {formatGrams(row.totalNetMetalG, 2)}</span>
                      </span>
                      <ChevronRight className="h-4 w-4 text-[#B49A62] shrink-0" />
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <Surface className="px-4 py-3 flex items-center justify-between text-xs text-[#5E5B54]">
              <span className="tabular-nums">
                Página <strong className="text-[#252522]">{page}</strong> de{' '}
                <strong className="text-[#252522]">{totalPages}</strong> ·{' '}
                {sortedResults.length.toLocaleString('es-CO')} piezas
              </span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Anterior
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Siguiente
                </Button>
              </div>
            </Surface>
          )}
        </>
      )}
    </div>
  );
}

function SortButton({
  label,
  active,
  dir,
  onClick,
  align = 'left',
}: {
  label: string;
  active: boolean;
  dir: SortDir;
  onClick: () => void;
  align?: 'left' | 'right';
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1 uppercase tracking-[0.09em] hover:text-[#252522] transition-colors cursor-pointer ${
        active ? 'text-[#252522]' : ''
      } ${align === 'right' ? 'flex-row-reverse' : ''}`}
    >
      <span>{label}</span>
      {active ? (
        dir === 'asc' ? (
          <ArrowUp className="h-3 w-3 text-[#B49A62]" />
        ) : (
          <ArrowDown className="h-3 w-3 text-[#B49A62]" />
        )
      ) : (
        <ArrowUpDown className="h-3 w-3 opacity-45" />
      )}
    </button>
  );
}
