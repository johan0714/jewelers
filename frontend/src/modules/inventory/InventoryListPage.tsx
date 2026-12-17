import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Filter, PlusCircle, Search, X } from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
import { ItemStatusBadge, PhotoBlobImage, SyncStatusBadge } from '../../components/StatusBadges';
import { searchInventory } from '../../database/repositories/inventoryRepository';
import type { ItemStatus, JewelryItemSummary, SyncStatus } from '../../types/domain';
import { formatCarats, formatGrams } from '../../utils/formatters';

const PAGE_SIZE = 50;

export function InventoryListPage() {
  const { catalogs } = useAppContext();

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

  const [results, setResults] = useState<JewelryItemSummary[]>([]);
  const [elapsedMs, setElapsedMs] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);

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

  const totalPages = Math.max(1, Math.ceil(results.length / PAGE_SIZE));
  const paginated = useMemo(
    () => results.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [results, page],
  );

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

  function describeMetal(summary: JewelryItemSummary): string {
    const first = summary.materials[0];
    if (!first) return 'Sin composición';
    const mat = materialMap.get(first.material_id) ?? '—';
    const pur = first.purity_id ? purityMap.get(first.purity_id) ?? '—' : 'N/A';
    const fin = finishMap.get(first.finish_id) ?? '—';
    const extra = summary.materials.length > 1 ? ` (+${summary.materials.length - 1})` : '';
    return `${mat} · ${pur} · ${fin}${extra}`;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#1e242b]">Inventario de Prendas</h2>
          <p className="text-xs text-[#5b6470]">
            {results.length} prenda{results.length === 1 ? '' : 's'} encontrada
            {results.length === 1 ? '' : 's'} en IndexedDB ({elapsedMs} ms)
          </p>
        </div>
        <Link
          to="/inventario/nuevo"
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#9a7b3e] px-4 py-2 text-sm font-semibold text-white hover:bg-[#7d622e]"
        >
          <PlusCircle className="h-4 w-4" />
          Nueva prenda
        </Link>
      </div>

      {/* Search & Filter Panel */}
      <div className="rounded-xl border border-[#e7e5e0] bg-white p-4 space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-[#5b6470] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por código (ej. ANI-00001) u observaciones..."
              className="w-full rounded-lg border border-[#d6d3cc] pl-9 pr-3 py-2 text-sm"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#d6d3cc] bg-[#faf9f7] px-3.5 py-2 text-xs font-semibold text-[#1e242b] hover:bg-[#f1efea]"
            >
              <Filter className="h-3.5 w-3.5 text-[#9a7b3e]" />
              {showFilters ? 'Ocultar filtros' : 'Filtros avanzados'}
            </button>
            {(search || categoryId || materialId || purityId || finishId || status || syncStatus || minWeight || maxWeight) && (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex items-center gap-1 rounded-lg border border-[#d6d3cc] px-3 py-2 text-xs font-semibold text-[#5b6470] hover:text-[#1e242b]"
              >
                <X className="h-3.5 w-3.5" />
                Limpiar
              </button>
            )}
          </div>
        </div>

        {/* Always visible on desktop or toggled on mobile */}
        <div
          className={`${showFilters ? 'grid' : 'hidden lg:grid'} grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1`}
        >
          <select
            aria-label="Filtrar por categoría"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="rounded-lg border border-[#d6d3cc] px-2.5 py-2 text-xs"
          >
            <option value="">Categoría: Todas</option>
            {catalogs.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por material"
            value={materialId}
            onChange={(e) => {
              setMaterialId(e.target.value);
              setPurityId('');
              setFinishId('');
            }}
            className="rounded-lg border border-[#d6d3cc] px-2.5 py-2 text-xs"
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
            className="rounded-lg border border-[#d6d3cc] px-2.5 py-2 text-xs"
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
            className="rounded-lg border border-[#d6d3cc] px-2.5 py-2 text-xs"
          >
            <option value="">Acabado: Todos</option>
            {filteredFinishes.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por estado"
            value={status}
            onChange={(e) => setStatus(e.target.value as ItemStatus | '')}
            className="rounded-lg border border-[#d6d3cc] px-2.5 py-2 text-xs"
          >
            <option value="">Estado: Todos</option>
            <option value="AVAILABLE">Disponible</option>
            <option value="RESERVED">Reservada</option>
            <option value="SOLD">Vendida</option>
            <option value="ARCHIVED">Archivada</option>
          </select>

          <select
            aria-label="Filtrar por sincronización"
            value={syncStatus}
            onChange={(e) => setSyncStatus(e.target.value as SyncStatus | '')}
            className="rounded-lg border border-[#d6d3cc] px-2.5 py-2 text-xs"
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
            className="rounded-lg border border-[#d6d3cc] px-2.5 py-2 text-xs"
          />

          <input
            type="number"
            step="0.1"
            min="0"
            value={maxWeight}
            onChange={(e) => setMaxWeight(e.target.value)}
            placeholder="Peso bruto máx. (g)"
            className="rounded-lg border border-[#d6d3cc] px-2.5 py-2 text-xs"
          />
        </div>
      </div>

      {/* Results */}
      {loading ? (
        <div className="rounded-xl border border-[#e7e5e0] bg-white p-8 text-center text-sm text-[#5b6470]">
          Consultando inventario local...
        </div>
      ) : paginated.length === 0 ? (
        <div className="rounded-xl border border-[#e7e5e0] bg-white p-10 text-center space-y-3">
          <p className="text-sm font-medium text-[#1e242b]">
            No se encontraron prendas con los criterios seleccionados.
          </p>
          <p className="text-xs text-[#5b6470]">
            Ajusta los filtros o registra una nueva prenda en el inventario offline.
          </p>
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block rounded-xl border border-[#e7e5e0] bg-white overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#e7e5e0] bg-[#faf9f7] text-left text-xs uppercase text-[#5b6470]">
                  <th className="py-3 pl-4 pr-2">Prenda</th>
                  <th className="py-3 px-2">Categoría</th>
                  <th className="py-3 px-2">Material · Pureza · Acabado</th>
                  <th className="py-3 px-2">Pesos (Bruto / Metal / Piedras)</th>
                  <th className="py-3 px-2">Estado</th>
                  <th className="py-3 px-2">Sync</th>
                  <th className="py-3 pr-4 pl-2 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {paginated.map((row) => (
                  <tr key={row.item.id} className="border-b border-[#f1efea] last:border-0 hover:bg-[#faf9f7]">
                    <td className="py-2.5 pl-4 pr-2">
                      <div className="flex items-center gap-3">
                        <div className="h-11 w-11 shrink-0 rounded-lg overflow-hidden border border-[#e7e5e0]">
                          <PhotoBlobImage photoId={row.coverPhotoId} variant="thumb" alt={row.item.code} />
                        </div>
                        <div>
                          <Link
                            to={`/inventario/${row.item.id}`}
                            className="font-mono font-bold text-[#1e242b] hover:text-[#7d622e]"
                          >
                            {row.item.code}
                          </Link>
                          <p className="text-[11px] text-[#5b6470]">
                            {row.photoCount} foto{row.photoCount === 1 ? '' : 's'}
                            {row.item.ring_size !== null ? ` · Talla ${row.item.ring_size}` : ''}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-2">{categoryMap.get(row.item.category_id) ?? '—'}</td>
                    <td className="py-2.5 px-2 text-xs">{describeMetal(row)}</td>
                    <td className="py-2.5 px-2 text-xs font-mono">
                      <div>B: {formatGrams(row.item.gross_weight_g, 2)}</div>
                      <div className="text-[#5b6470]">
                        M: {formatGrams(row.totalNetMetalG, 2)} · P: {formatCarats(row.totalStonesCt, 2)}
                      </div>
                    </td>
                    <td className="py-2.5 px-2">
                      <ItemStatusBadge status={row.item.status} />
                    </td>
                    <td className="py-2.5 px-2">
                      <SyncStatusBadge status={row.item.sync_status} />
                    </td>
                    <td className="py-2.5 pr-4 pl-2 text-right whitespace-nowrap">
                      <Link
                        to={`/inventario/${row.item.id}`}
                        className="rounded-lg border border-[#d6d3cc] bg-white px-2.5 py-1.5 text-xs font-semibold hover:bg-[#f6f1e6]"
                      >
                        Ver ficha
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {paginated.map((row) => (
              <Link
                key={row.item.id}
                to={`/inventario/${row.item.id}`}
                className="flex gap-3 rounded-xl border border-[#e7e5e0] bg-white p-3.5 active:bg-[#faf9f7]"
              >
                <div className="h-20 w-20 shrink-0 rounded-lg overflow-hidden border border-[#e7e5e0]">
                  <PhotoBlobImage photoId={row.coverPhotoId} variant="thumb" alt={row.item.code} />
                </div>
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-sm truncate">{row.item.code}</span>
                    <ItemStatusBadge status={row.item.status} />
                  </div>
                  <p className="text-xs text-[#5b6470] truncate">
                    {categoryMap.get(row.item.category_id) ?? '—'} · {describeMetal(row)}
                  </p>
                  <p className="text-xs font-mono text-[#1e242b]">
                    Bruto {formatGrams(row.item.gross_weight_g, 2)} · Metal {formatGrams(row.totalNetMetalG, 2)}
                  </p>
                  <div className="flex items-center justify-between pt-0.5">
                    <SyncStatusBadge status={row.item.sync_status} />
                    <span className="text-[11px] text-[#5b6470]">{row.photoCount} fotos</span>
                  </div>
                </div>
              </Link>
            ))}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between rounded-xl border border-[#e7e5e0] bg-white px-4 py-3 text-xs">
              <span>
                Página <strong>{page}</strong> de <strong>{totalPages}</strong> ({results.length} registros)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded-lg border border-[#d6d3cc] px-3 py-1.5 font-semibold disabled:opacity-40"
                >
                  Anterior
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="rounded-lg border border-[#d6d3cc] px-3 py-1.5 font-semibold disabled:opacity-40"
                >
                  Siguiente
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
