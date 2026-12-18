import { db, getAppConfig, type JewelryDatabase } from '../dexie';
import { enqueueOutboxOperation } from '../../sync/outbox';
import type {
  InventoryFilterParams,
  ItemStatus,
  JewelryItem,
  JewelryItemDraft,
  JewelryItemSummary,
  JewelryMaterial,
  JewelryPhoto,
  JewelryStone,
  LocalAuditEntry,
} from '../../types/domain';
import { generateUuid } from '../../utils/crypto';
import {
  calculateItemWeights,
  calculateStoneGroupCarats,
  caratsToGrams,
  normalizeCode,
  roundDecimal,
  validateJewelryDraft,
} from '../../utils/weights';

export interface JewelryItemDetail {
  item: JewelryItem;
  materials: JewelryMaterial[];
  stones: JewelryStone[];
  photos: JewelryPhoto[];
  audit: LocalAuditEntry[];
}

export interface DashboardStats {
  totalItems: number;
  byStatus: Record<ItemStatus, number>;
  totalNetMetalG: number;
  totalStonesCt: number;
  totalStonesG: number;
  byCategory: Array<{ categoryId: string; categoryName: string; count: number }>;
  byMaterial: Array<{
    key: string;
    materialName: string;
    purityLabel: string;
    finishName: string;
    count: number;
    netMetalG: number;
  }>;
  pendingItemsCount: number;
  outboxPendingCount: number;
  conflictCount: number;
  errorCount: number;
}

export async function createJewelryItem(
  draft: JewelryItemDraft,
  database: JewelryDatabase = db,
): Promise<JewelryItem> {
  const [category, purities, finishes, config] = await Promise.all([
    database.categories.get(draft.category_id),
    database.purities.toArray(),
    database.material_finishes.toArray(),
    getAppConfig(database),
  ]);

  const validation = validateJewelryDraft(draft, { category, purities, finishes });
  if (!validation.valid) {
    const firstErr = Object.values(validation.errors)[0] ?? 'Datos inválidos.';
    throw new Error(firstErr);
  }

  const codeNorm = normalizeCode(draft.code);
  const existingCode = await database.jewelry_items.where('code_normalized').equals(codeNorm).first();
  if (existingCode) {
    throw new Error(`Ya existe una prenda registrada con el código "${codeNorm}".`);
  }

  const now = new Date().toISOString();
  const itemId = generateUuid();

  const item: JewelryItem = {
    id: itemId,
    code: codeNorm,
    code_normalized: codeNorm,
    category_id: draft.category_id,
    gross_weight_g: roundDecimal(draft.gross_weight_g, 3),
    length_cm: category?.dimension_config.length_cm ? draft.length_cm : null,
    width_mm: category?.dimension_config.width_mm ? draft.width_mm : null,
    height_mm: category?.dimension_config.height_mm ? draft.height_mm : null,
    diameter_mm: category?.dimension_config.diameter_mm ? draft.diameter_mm : null,
    ring_size: category?.dimension_config.ring_size ? draft.ring_size : null,
    ring_size_system:
      category?.dimension_config.ring_size && draft.ring_size !== null
        ? draft.ring_size_system || config.ring_size_system
        : null,
    observations: draft.observations?.trim() || null,
    status: draft.status || 'AVAILABLE',
    version: 1,
    created_by: config.local_user_id,
    device_id: config.device_id,
    sync_status: 'PENDING',
    created_at: now,
    updated_at: now,
    deleted_at: null,
  };

  const materials: JewelryMaterial[] = draft.materials.map((m) => ({
    id: m.id || generateUuid(),
    jewelry_item_id: itemId,
    material_id: m.material_id,
    purity_id: m.purity_id,
    finish_id: m.finish_id,
    net_metal_weight_g: roundDecimal(m.net_metal_weight_g, 3),
    created_at: now,
    updated_at: now,
    deleted_at: null,
  }));

  const stones: JewelryStone[] = draft.stones.map((s) => ({
    id: s.id || generateUuid(),
    jewelry_item_id: itemId,
    stone_type_id: s.stone_type_id,
    quantity: Math.floor(s.quantity),
    weight_entry_mode: s.weight_entry_mode,
    weight_ct_value: roundDecimal(s.weight_ct_value, 4),
    length_mm: s.length_mm,
    width_mm: s.width_mm,
    diameter_mm: s.diameter_mm,
    depth_mm: s.depth_mm,
    created_at: now,
    updated_at: now,
    deleted_at: null,
  }));

  await database.transaction(
    'rw',
    [database.jewelry_items, database.jewelry_materials, database.jewelry_stones, database.outbox, database.local_audit],
    async () => {
      await database.jewelry_items.add(item);
      await database.jewelry_materials.bulkAdd(materials);
      if (stones.length > 0) {
        await database.jewelry_stones.bulkAdd(stones);
      }
      const op = await enqueueOutboxOperation(
        {
          entity_id: item.id,
          entity_type: 'jewelry_item',
          operation_type: 'CREATE',
          user_id: config.local_user_id,
          device_id: config.device_id,
          base_version: null,
          payload: { item, materials, stones },
        },
        database,
      );
      await database.local_audit.add({
        id: generateUuid(),
        entity_type: 'jewelry_item',
        entity_id: item.id,
        action: 'CREATE',
        field_name: null,
        old_value: null,
        new_value: { code: item.code, status: item.status, gross_weight_g: item.gross_weight_g },
        user_id: config.local_user_id,
        device_id: config.device_id,
        operation_id: op.operation_id,
        sync_result: 'LOCAL_PENDING',
        client_timestamp: now,
      });
    },
  );

  return item;
}

export async function updateJewelryItem(
  itemId: string,
  draft: JewelryItemDraft,
  database: JewelryDatabase = db,
): Promise<JewelryItem> {
  const [existing, category, purities, finishes, config] = await Promise.all([
    database.jewelry_items.get(itemId),
    database.categories.get(draft.category_id),
    database.purities.toArray(),
    database.material_finishes.toArray(),
    getAppConfig(database),
  ]);

  if (!existing) {
    throw new Error('La prenda solicitada no existe en la base local.');
  }

  const validation = validateJewelryDraft(draft, { category, purities, finishes });
  if (!validation.valid) {
    const firstErr = Object.values(validation.errors)[0] ?? 'Datos inválidos.';
    throw new Error(firstErr);
  }

  const codeNorm = normalizeCode(draft.code);
  const codeOwner = await database.jewelry_items.where('code_normalized').equals(codeNorm).first();
  if (codeOwner && codeOwner.id !== itemId) {
    throw new Error(`El código "${codeNorm}" ya está asignado a otra prenda.`);
  }

  const now = new Date().toISOString();
  const updatedItem: JewelryItem = {
    ...existing,
    code: codeNorm,
    code_normalized: codeNorm,
    category_id: draft.category_id,
    gross_weight_g: roundDecimal(draft.gross_weight_g, 3),
    length_cm: category?.dimension_config.length_cm ? draft.length_cm : null,
    width_mm: category?.dimension_config.width_mm ? draft.width_mm : null,
    height_mm: category?.dimension_config.height_mm ? draft.height_mm : null,
    diameter_mm: category?.dimension_config.diameter_mm ? draft.diameter_mm : null,
    ring_size: category?.dimension_config.ring_size ? draft.ring_size : null,
    ring_size_system:
      category?.dimension_config.ring_size && draft.ring_size !== null
        ? draft.ring_size_system || config.ring_size_system
        : null,
    observations: draft.observations?.trim() || null,
    status: draft.status,
    sync_status: 'PENDING',
    updated_at: now,
    deleted_at: draft.status === 'ARCHIVED' ? existing.deleted_at || now : null,
  };

  const newMaterials: JewelryMaterial[] = draft.materials.map((m) => ({
    id: m.id || generateUuid(),
    jewelry_item_id: itemId,
    material_id: m.material_id,
    purity_id: m.purity_id,
    finish_id: m.finish_id,
    net_metal_weight_g: roundDecimal(m.net_metal_weight_g, 3),
    created_at: now,
    updated_at: now,
    deleted_at: null,
  }));

  const newStones: JewelryStone[] = draft.stones.map((s) => ({
    id: s.id || generateUuid(),
    jewelry_item_id: itemId,
    stone_type_id: s.stone_type_id,
    quantity: Math.floor(s.quantity),
    weight_entry_mode: s.weight_entry_mode,
    weight_ct_value: roundDecimal(s.weight_ct_value, 4),
    length_mm: s.length_mm,
    width_mm: s.width_mm,
    diameter_mm: s.diameter_mm,
    depth_mm: s.depth_mm,
    created_at: now,
    updated_at: now,
    deleted_at: null,
  }));

  const auditDiffs: Array<{ field: string; oldVal: unknown; newVal: unknown }> = [];
  const trackedFields: Array<keyof JewelryItem> = [
    'code',
    'category_id',
    'gross_weight_g',
    'length_cm',
    'width_mm',
    'height_mm',
    'diameter_mm',
    'ring_size',
    'observations',
    'status',
  ];
  for (const field of trackedFields) {
    if (existing[field] !== updatedItem[field]) {
      auditDiffs.push({ field, oldVal: existing[field], newVal: updatedItem[field] });
    }
  }

  await database.transaction(
    'rw',
    [database.jewelry_items, database.jewelry_materials, database.jewelry_stones, database.outbox, database.local_audit],
    async () => {
      await database.jewelry_items.put(updatedItem);

      // Soft-delete previous child records instead of hard-deleting historical relations
      const prevMaterials = await database.jewelry_materials
        .where('jewelry_item_id')
        .equals(itemId)
        .filter((m) => m.deleted_at === null)
        .toArray();
      const keptMatIds = new Set(newMaterials.map((m) => m.id));
      for (const pm of prevMaterials) {
        if (!keptMatIds.has(pm.id)) {
          await database.jewelry_materials.update(pm.id, { deleted_at: now, updated_at: now });
        }
      }
      await database.jewelry_materials.bulkPut(newMaterials);

      const prevStones = await database.jewelry_stones
        .where('jewelry_item_id')
        .equals(itemId)
        .filter((s) => s.deleted_at === null)
        .toArray();
      const keptStoneIds = new Set(newStones.map((s) => s.id));
      for (const ps of prevStones) {
        if (!keptStoneIds.has(ps.id)) {
          await database.jewelry_stones.update(ps.id, { deleted_at: now, updated_at: now });
        }
      }
      if (newStones.length > 0) {
        await database.jewelry_stones.bulkPut(newStones);
      }

      const changedFields = auditDiffs.map((d) => d.field);
      const op = await enqueueOutboxOperation(
        {
          entity_id: itemId,
          entity_type: 'jewelry_item',
          operation_type: 'UPDATE',
          user_id: config.local_user_id,
          device_id: config.device_id,
          base_version: existing.version,
          payload: {
            changed_fields: changedFields,
            item: updatedItem,
            materials: newMaterials,
            stones: newStones,
          },
        },
        database,
      );

      if (auditDiffs.length === 0) {
        await database.local_audit.add({
          id: generateUuid(),
          entity_type: 'jewelry_item',
          entity_id: itemId,
          action: 'UPDATE',
          field_name: 'components',
          old_value: null,
          new_value: 'Actualización de metales o piedras',
          user_id: config.local_user_id,
          device_id: config.device_id,
          operation_id: op.operation_id,
          sync_result: 'LOCAL_PENDING',
          client_timestamp: now,
        });
      } else {
        await database.local_audit.bulkAdd(
          auditDiffs.map((d) => ({
            id: generateUuid(),
            entity_type: 'jewelry_item',
            entity_id: itemId,
            action: 'UPDATE',
            field_name: d.field,
            old_value: d.oldVal,
            new_value: d.newVal,
            user_id: config.local_user_id,
            device_id: config.device_id,
            operation_id: op.operation_id,
            sync_result: 'LOCAL_PENDING',
            client_timestamp: now,
          })),
        );
      }
    },
  );

  return updatedItem;
}

/**
 * Logical archive only — NEVER physically deletes jewelry records with history.
 */
export async function archiveJewelryItem(
  itemId: string,
  reason = 'Archivado desde inventario local',
  database: JewelryDatabase = db,
): Promise<JewelryItem> {
  const [existing, config] = await Promise.all([
    database.jewelry_items.get(itemId),
    getAppConfig(database),
  ]);
  if (!existing) throw new Error('Prenda no encontrada.');

  const now = new Date().toISOString();
  const archived: JewelryItem = {
    ...existing,
    status: 'ARCHIVED',
    deleted_at: now,
    sync_status: 'PENDING',
    updated_at: now,
  };

  await database.transaction('rw', [database.jewelry_items, database.outbox, database.local_audit], async () => {
    await database.jewelry_items.put(archived);
    const op = await enqueueOutboxOperation(
      {
        entity_id: itemId,
        entity_type: 'jewelry_item',
        operation_type: 'ARCHIVE',
        user_id: config.local_user_id,
        device_id: config.device_id,
        base_version: existing.version,
        payload: { status: 'ARCHIVED', deleted_at: now, reason },
      },
      database,
    );
    await database.local_audit.add({
      id: generateUuid(),
      entity_type: 'jewelry_item',
      entity_id: itemId,
      action: 'ARCHIVE',
      field_name: 'status',
      old_value: existing.status,
      new_value: 'ARCHIVED',
      user_id: config.local_user_id,
      device_id: config.device_id,
      operation_id: op.operation_id,
      sync_result: 'LOCAL_PENDING',
      client_timestamp: now,
    });
  });

  return archived;
}

export async function getJewelryItemDetail(
  itemId: string,
  database: JewelryDatabase = db,
): Promise<JewelryItemDetail | null> {
  const item = await database.jewelry_items.get(itemId);
  if (!item) return null;

  const [materials, stones, photos, audit] = await Promise.all([
    database.jewelry_materials
      .where('jewelry_item_id')
      .equals(itemId)
      .filter((m) => m.deleted_at === null)
      .toArray(),
    database.jewelry_stones
      .where('jewelry_item_id')
      .equals(itemId)
      .filter((s) => s.deleted_at === null)
      .toArray(),
    database.jewelry_photos
      .where('jewelry_item_id')
      .equals(itemId)
      .filter((p) => p.deleted_at === null)
      .sortBy('display_order'),
    database.local_audit
      .where('[entity_type+entity_id]')
      .equals(['jewelry_item', itemId])
      .reverse()
      .sortBy('client_timestamp'),
  ]);

  return { item, materials, stones, photos, audit: audit.reverse() };
}

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();
}

/**
 * High-performance indexed search over IndexedDB designed for <= 300ms on 3,000+ records.
 * Avoids N+1 queries by loading related material/stone/photo metadata in single batch scans.
 */
export async function searchInventory(
  filters: InventoryFilterParams = {},
  database: JewelryDatabase = db,
): Promise<{ items: JewelryItemSummary[]; elapsedMs: number }> {
  const start = performance.now();
  const normalizedQuery = filters.search ? normalizeSearchText(filters.search) : '';
  const queryTokens = normalizedQuery ? normalizedQuery.split(/\s+/).filter(Boolean) : [];

  let items: JewelryItem[];

  if (filters.status && filters.categoryId) {
    items = await database.jewelry_items
      .where('[status+category_id]')
      .equals([filters.status, filters.categoryId])
      .toArray();
  } else if (filters.status) {
    items = await database.jewelry_items.where('status').equals(filters.status).toArray();
  } else if (filters.categoryId) {
    items = await database.jewelry_items.where('category_id').equals(filters.categoryId).toArray();
  } else {
    items = await database.jewelry_items.toArray();
  }

  // Apply multi-token text search across code, category name, and observations
  if (queryTokens.length > 0) {
    const categories = await database.categories.toArray();
    const categoryNameById = new Map<string, string>();
    for (const c of categories) {
      categoryNameById.set(c.id, normalizeSearchText(c.name));
    }

    items = items.filter((i) => {
      const catText = categoryNameById.get(i.category_id) ?? '';
      const obsText = i.observations ? normalizeSearchText(i.observations) : '';
      const haystack = `${i.code_normalized} ${catText} ${obsText}`;
      return queryTokens.every((token) => haystack.includes(token));
    });
  }
  if (filters.syncStatus) {
    items = items.filter((i) => i.sync_status === filters.syncStatus);
  }
  if (filters.minWeightG !== undefined && filters.minWeightG !== null && Number.isFinite(filters.minWeightG)) {
    items = items.filter((i) => i.gross_weight_g >= filters.minWeightG!);
  }
  if (filters.maxWeightG !== undefined && filters.maxWeightG !== null && Number.isFinite(filters.maxWeightG)) {
    items = items.filter((i) => i.gross_weight_g <= filters.maxWeightG!);
  }

  // Fetch child tables efficiently: use indexed anyOf when candidate set is small, else single batch scan
  const matchedIds = items.map((i) => i.id);
  const [allMaterials, allStones, allPhotos] =
    matchedIds.length === 0
      ? [[], [], []]
      : matchedIds.length <= 250
        ? await Promise.all([
            database.jewelry_materials.where('jewelry_item_id').anyOf(matchedIds).toArray(),
            database.jewelry_stones.where('jewelry_item_id').anyOf(matchedIds).toArray(),
            database.jewelry_photos.where('jewelry_item_id').anyOf(matchedIds).toArray(),
          ])
        : await Promise.all([
            database.jewelry_materials.toArray(),
            database.jewelry_stones.toArray(),
            database.jewelry_photos.toArray(),
          ]);

  const materialsByItem = new Map<string, JewelryMaterial[]>();
  for (const m of allMaterials) {
    if (m.deleted_at !== null) continue;
    const list = materialsByItem.get(m.jewelry_item_id);
    if (list) list.push(m);
    else materialsByItem.set(m.jewelry_item_id, [m]);
  }

  const stonesByItem = new Map<string, JewelryStone[]>();
  for (const s of allStones) {
    if (s.deleted_at !== null) continue;
    const list = stonesByItem.get(s.jewelry_item_id);
    if (list) list.push(s);
    else stonesByItem.set(s.jewelry_item_id, [s]);
  }

  const photoMetaByItem = new Map<string, { count: number; coverId: string | null; minOrder: number }>();
  for (const p of allPhotos) {
    if (p.deleted_at !== null) continue;
    const cur = photoMetaByItem.get(p.jewelry_item_id);
    if (!cur) {
      photoMetaByItem.set(p.jewelry_item_id, { count: 1, coverId: p.id, minOrder: p.display_order });
    } else {
      cur.count += 1;
      if (p.display_order < cur.minOrder) {
        cur.minOrder = p.display_order;
        cur.coverId = p.id;
      }
    }
  }

  const summaries: JewelryItemSummary[] = [];
  for (const item of items) {
    const mats = materialsByItem.get(item.id) ?? [];

    if (filters.materialId && !mats.some((m) => m.material_id === filters.materialId)) {
      continue;
    }
    if (filters.purityId && !mats.some((m) => m.purity_id === filters.purityId)) {
      continue;
    }
    if (filters.finishId && !mats.some((m) => m.finish_id === filters.finishId)) {
      continue;
    }

    const stones = stonesByItem.get(item.id) ?? [];
    const weights = calculateItemWeights(item.gross_weight_g, mats, stones);
    const photoMeta = photoMetaByItem.get(item.id);

    summaries.push({
      item,
      materials: mats,
      stones,
      photoCount: photoMeta?.count ?? 0,
      coverPhotoId: photoMeta?.coverId ?? null,
      totalNetMetalG: weights.totalNetMetalG,
      totalStonesCt: weights.totalStonesCt,
      totalStonesG: weights.totalStonesG,
    });
  }

  summaries.sort((a, b) => (a.item.updated_at < b.item.updated_at ? 1 : -1));

  return {
    items: summaries,
    elapsedMs: Math.round((performance.now() - start) * 10) / 10,
  };
}

export async function getDashboardStats(database: JewelryDatabase = db): Promise<DashboardStats> {
  const [items, materials, stones, categories, catMaterials, purities, finishes, outbox] =
    await Promise.all([
      database.jewelry_items.toArray(),
      database.jewelry_materials.toArray(),
      database.jewelry_stones.toArray(),
      database.categories.toArray(),
      database.materials.toArray(),
      database.purities.toArray(),
      database.material_finishes.toArray(),
      database.outbox.toArray(),
    ]);

  const byStatus: Record<ItemStatus, number> = {
    AVAILABLE: 0,
    SOLD: 0,
    RESERVED: 0,
    ARCHIVED: 0,
  };

  let pendingItemsCount = 0;
  const activeItemIds = new Set<string>();
  const categoryCounts = new Map<string, number>();

  for (const item of items) {
    byStatus[item.status] += 1;
    if (item.sync_status === 'PENDING') pendingItemsCount += 1;
    if (item.status !== 'ARCHIVED') {
      activeItemIds.add(item.id);
    }
    categoryCounts.set(item.category_id, (categoryCounts.get(item.category_id) ?? 0) + 1);
  }

  const catNameMap = new Map(categories.map((c) => [c.id, c.name]));
  const matNameMap = new Map(catMaterials.map((m) => [m.id, m.name]));
  const purLabelMap = new Map(purities.map((p) => [p.id, p.label]));
  const finNameMap = new Map(finishes.map((f) => [f.id, f.name]));

  let totalNetMetalG = 0;
  const materialAgg = new Map<
    string,
    { materialName: string; purityLabel: string; finishName: string; itemIds: Set<string>; netMetalG: number }
  >();

  for (const m of materials) {
    if (m.deleted_at !== null) continue;
    totalNetMetalG += m.net_metal_weight_g;
    const matName = matNameMap.get(m.material_id) ?? 'Desconocido';
    const purLabel = m.purity_id ? purLabelMap.get(m.purity_id) ?? '—' : 'No aplica';
    const finName = finNameMap.get(m.finish_id) ?? '—';
    const key = `${m.material_id}|${m.purity_id ?? ''}|${m.finish_id}`;
    const entry = materialAgg.get(key);
    if (entry) {
      entry.itemIds.add(m.jewelry_item_id);
      entry.netMetalG += m.net_metal_weight_g;
    } else {
      materialAgg.set(key, {
        materialName: matName,
        purityLabel: purLabel,
        finishName: finName,
        itemIds: new Set([m.jewelry_item_id]),
        netMetalG: m.net_metal_weight_g,
      });
    }
  }

  let totalStonesCt = 0;
  for (const s of stones) {
    if (s.deleted_at !== null) continue;
    totalStonesCt += calculateStoneGroupCarats(s);
  }

  let outboxPendingCount = 0;
  let conflictCount = 0;
  let errorCount = 0;
  for (const op of outbox) {
    if (op.sync_status === 'PENDING') outboxPendingCount += 1;
    else if (op.sync_status === 'CONFLICT') conflictCount += 1;
    else if (op.sync_status === 'ERROR') errorCount += 1;
  }

  return {
    totalItems: items.length,
    byStatus,
    totalNetMetalG: roundDecimal(totalNetMetalG, 3),
    totalStonesCt: roundDecimal(totalStonesCt, 4),
    totalStonesG: roundDecimal(caratsToGrams(totalStonesCt), 3),
    byCategory: Array.from(categoryCounts.entries())
      .map(([categoryId, count]) => ({
        categoryId,
        categoryName: catNameMap.get(categoryId) ?? 'Sin categoría',
        count,
      }))
      .sort((a, b) => b.count - a.count),
    byMaterial: Array.from(materialAgg.entries())
      .map(([key, v]) => ({
        key,
        materialName: v.materialName,
        purityLabel: v.purityLabel,
        finishName: v.finishName,
        count: v.itemIds.size,
        netMetalG: roundDecimal(v.netMetalG, 3),
      }))
      .sort((a, b) => b.count - a.count),
    pendingItemsCount,
    outboxPendingCount,
    conflictCount,
    errorCount,
  };
}

export async function suggestNextCode(
  categoryId: string,
  database: JewelryDatabase = db,
): Promise<string> {
  const category = await database.categories.get(categoryId);
  const prefix = category?.code_prefix || 'JOY';
  const existing = await database.jewelry_items
    .where('code_normalized')
    .startsWith(`${prefix}-`)
    .toArray();

  let maxNum = 0;
  for (const item of existing) {
    const suffix = item.code_normalized.slice(prefix.length + 1);
    const parsed = parseInt(suffix, 10);
    if (Number.isFinite(parsed) && parsed > maxNum) {
      maxNum = parsed;
    }
  }
  return `${prefix}-${String(maxNum + 1).padStart(5, '0')}`;
}

export interface RecentActivityItem {
  id: string;
  action: string;
  entityId: string;
  code: string | null;
  fieldName: string | null;
  syncResult: string;
  timestamp: string;
}

export async function getRecentLocalActivity(
  limit = 6,
  database: JewelryDatabase = db,
): Promise<RecentActivityItem[]> {
  const entries = await database.local_audit
    .orderBy('client_timestamp')
    .reverse()
    .limit(limit)
    .toArray();

  const itemIds = Array.from(new Set(entries.map((e) => e.entity_id)));
  const items = await database.jewelry_items.bulkGet(itemIds);
  const codeMap = new Map<string, string>();
  for (const item of items) {
    if (item) codeMap.set(item.id, item.code);
  }

  return entries.map((e) => ({
    id: e.id,
    action: e.action,
    entityId: e.entity_id,
    code: codeMap.get(e.entity_id) ?? null,
    fieldName: e.field_name,
    syncResult: e.sync_result,
    timestamp: e.client_timestamp,
  }));
}
