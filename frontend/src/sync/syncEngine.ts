import { db, type JewelryDatabase } from '../database/dexie';
import {
  apiCheckSession,
  ApiClientError,
  apiSyncPull,
  apiSyncPush,
  type ServerJewelryItem,
} from '../services/apiClient';
import type {
  AuthSession,
  Category,
  JewelryItem,
  JewelryMaterial,
  JewelryPhoto,
  JewelryStone,
  Material,
  MaterialFinish,
  Purity,
  StoneType,
} from '../types/domain';
import { normalizeCode } from '../utils/weights';
import { recordSyncConflict } from './conflictResolver';
import { syncPendingPhotos } from './photoSync';

export const AUTH_SESSION_KEY = 'auth_session';
export const LAST_PULL_CURSOR_KEY = 'last_pull_cursor';
export const LAST_SYNC_AT_KEY = 'last_sync_at';

export interface SyncRunResult {
  status: 'OK' | 'OFFLINE' | 'UNAUTHENTICATED' | 'REVOKED' | 'ERROR';
  pushedAccepted: number;
  pushedMerged: number;
  conflictsDetected: number;
  pulledItems: number;
  photosSynced: number;
  message: string;
}

export async function getStoredAuthSession(
  database: JewelryDatabase = db,
): Promise<AuthSession | null> {
  const rec = await database.sync_meta.get(AUTH_SESSION_KEY);
  return (rec?.value as AuthSession | undefined) ?? null;
}

export async function saveAuthSession(
  session: AuthSession | null,
  database: JewelryDatabase = db,
): Promise<void> {
  if (!session) {
    await database.sync_meta.delete(AUTH_SESSION_KEY);
    return;
  }
  await database.sync_meta.put({
    key: AUTH_SESSION_KEY,
    value: session,
    updated_at: new Date().toISOString(),
  });
}

export async function getLastSyncAt(database: JewelryDatabase = db): Promise<string | null> {
  const rec = await database.sync_meta.get(LAST_SYNC_AT_KEY);
  return typeof rec?.value === 'string' ? rec.value : null;
}

async function applyServerItemToLocal(
  serverItem: ServerJewelryItem,
  database: JewelryDatabase,
): Promise<void> {
  const localItem: JewelryItem = {
    id: serverItem.id,
    code: serverItem.code,
    code_normalized: normalizeCode(serverItem.code),
    category_id: serverItem.category_id,
    gross_weight_g: serverItem.gross_weight_g,
    length_cm: serverItem.length_cm,
    width_mm: serverItem.width_mm,
    height_mm: serverItem.height_mm,
    diameter_mm: serverItem.diameter_mm,
    ring_size: serverItem.ring_size,
    ring_size_system: serverItem.ring_size_system,
    observations: serverItem.observations,
    status: serverItem.status,
    version: serverItem.version,
    created_by: serverItem.created_by,
    device_id: serverItem.device_id,
    sync_status: 'SYNCED',
    created_at: serverItem.created_at,
    updated_at: serverItem.updated_at,
    deleted_at: serverItem.deleted_at,
  };

  const now = new Date().toISOString();
  const localMaterials: JewelryMaterial[] = serverItem.materials.map((m) => ({
    ...m,
    created_at: serverItem.created_at,
    updated_at: serverItem.updated_at,
    deleted_at: null,
  }));
  const localStones: JewelryStone[] = serverItem.stones.map((s) => ({
    ...s,
    created_at: serverItem.created_at,
    updated_at: serverItem.updated_at,
    deleted_at: null,
  }));

  await database.transaction(
    'rw',
    [database.jewelry_items, database.jewelry_materials, database.jewelry_stones, database.jewelry_photos],
    async () => {
      await database.jewelry_items.put(localItem);

      // Soft-delete stale local child rows no longer active on server
      const existingMats = await database.jewelry_materials
        .where('jewelry_item_id')
        .equals(serverItem.id)
        .toArray();
      const activeMatIds = new Set(localMaterials.map((m) => m.id));
      for (const em of existingMats) {
        if (!activeMatIds.has(em.id) && em.deleted_at === null) {
          await database.jewelry_materials.update(em.id, { deleted_at: now });
        }
      }
      if (localMaterials.length > 0) await database.jewelry_materials.bulkPut(localMaterials);

      const existingStones = await database.jewelry_stones
        .where('jewelry_item_id')
        .equals(serverItem.id)
        .toArray();
      const activeStoneIds = new Set(localStones.map((s) => s.id));
      for (const es of existingStones) {
        if (!activeStoneIds.has(es.id) && es.deleted_at === null) {
          await database.jewelry_stones.update(es.id, { deleted_at: now });
        }
      }
      if (localStones.length > 0) await database.jewelry_stones.bulkPut(localStones);

      // Merge remote photo metadata without clobbering unsynced local photos
      for (const sp of serverItem.photos) {
        const existingPhoto = await database.jewelry_photos.get(sp.id);
        if (!existingPhoto || existingPhoto.sync_status === 'SYNCED' || sp.sync_status === 'SYNCED') {
          const mergedPhoto: JewelryPhoto = {
            id: sp.id,
            jewelry_item_id: sp.jewelry_item_id,
            storage_key: sp.storage_key,
            thumbnail_key: sp.thumbnail_key,
            file_hash: sp.file_hash,
            file_size: sp.file_size,
            display_order: sp.display_order,
            sync_status: sp.sync_status,
            created_at: sp.created_at,
            deleted_at: null,
          };
          await database.jewelry_photos.put(mergedPhoto);
        }
      }
    },
  );
}

/**
 * Full incremental synchronization cycle:
 * 1. Revalidates session & device authorization (preserves local Outbox if REVOKED).
 * 2. Pushes Outbox operations in strict chronological order per entity.
 * 3. Pulls incremental server changes without overwriting entities that have local pending ops.
 * 4. Runs independent photo upload pipeline.
 */
export async function runFullSync(database: JewelryDatabase = db): Promise<SyncRunResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      status: 'OFFLINE',
      pushedAccepted: 0,
      pushedMerged: 0,
      conflictsDetected: 0,
      pulledItems: 0,
      photosSynced: 0,
      message: 'Sin conexión a internet. Las operaciones locales permanecen seguras en Outbox.',
    };
  }

  const session = await getStoredAuthSession(database);
  if (!session) {
    return {
      status: 'UNAUTHENTICATED',
      pushedAccepted: 0,
      pushedMerged: 0,
      conflictsDetected: 0,
      pulledItems: 0,
      photosSynced: 0,
      message: 'Inicia sesión con el servidor central para sincronizar.',
    };
  }

  try {
    // 1. Revalidate user permissions & device authorization
    await apiCheckSession(session);
    if (session.device_revoked) {
      await saveAuthSession({ ...session, device_revoked: false }, database);
    }
  } catch (err) {
    if (err instanceof ApiClientError && err.code === 'DEVICE_REVOKED') {
      await saveAuthSession({ ...session, device_revoked: true }, database);
      return {
        status: 'REVOKED',
        pushedAccepted: 0,
        pushedMerged: 0,
        conflictsDetected: 0,
        pulledItems: 0,
        photosSynced: 0,
        message:
          'Este dispositivo fue revocado por un administrador. Tus operaciones pendientes se conservan localmente sin eliminarse.',
      };
    }
    return {
      status: 'ERROR',
      pushedAccepted: 0,
      pushedMerged: 0,
      conflictsDetected: 0,
      pulledItems: 0,
      photosSynced: 0,
      message: err instanceof Error ? err.message : 'No se pudo conectar al servidor.',
    };
  }

  let pushedAccepted = 0;
  let pushedMerged = 0;
  let conflictsDetected = 0;

  try {
    // 2. Select eligible Outbox operations in chronological order per entity
    const allOps = await database.outbox.orderBy('created_at').toArray();
    const blockedEntities = new Set<string>();
    const toSend = [];

    for (const op of allOps) {
      if (op.sync_status === 'CONFLICT') {
        blockedEntities.add(op.entity_id);
        continue;
      }
      if (blockedEntities.has(op.entity_id)) {
        continue; // Preserve strict per-entity ordering when an earlier op is conflicted
      }
      if (op.sync_status === 'PENDING' || op.sync_status === 'ERROR') {
        toSend.push(op);
      }
    }

    if (toSend.length > 0) {
      const pushResp = await apiSyncPush(
        session,
        toSend.map((o) => ({
          operation_id: o.operation_id,
          entity_id: o.entity_id,
          entity_type: o.entity_type,
          operation_type: o.operation_type,
          base_version: o.base_version,
          payload: o.payload,
          created_at: o.created_at,
        })),
      );

      for (const res of pushResp.results) {
        const originalOp = toSend.find((o) => o.operation_id === res.operation_id);
        if (res.sync_status === 'ACCEPTED' || res.sync_status === 'MERGED') {
          if (res.sync_status === 'ACCEPTED') pushedAccepted += 1;
          else pushedMerged += 1;

          // Remove from Outbox ONLY after explicit server confirmation
          await database.outbox.delete(res.operation_id);

          // Check if entity still has other pending ops in outbox
          const remainingForEntity = await database.outbox
            .where('entity_id')
            .equals(res.entity_id)
            .count();

          if (res.server_item && remainingForEntity === 0) {
            await applyServerItemToLocal(res.server_item, database);
          } else if (res.entity_type === 'jewelry_item' && remainingForEntity === 0) {
            await database.jewelry_items.update(res.entity_id, {
              sync_status: 'SYNCED',
              ...(res.resulting_version ? { version: res.resulting_version } : {}),
            });
          }
        } else if (res.sync_status === 'CONFLICT') {
          conflictsDetected += 1;
          await recordSyncConflict(
            {
              operation_id: res.operation_id,
              entity_id: res.entity_id,
              entity_type: res.entity_type,
              base_version: originalOp?.base_version ?? null,
              conflict_details: res.conflict_details ?? {},
              server_item: (res.server_item as unknown as Record<string, unknown>) ?? null,
            },
            database,
          );
        } else {
          // REJECTED -> keep in outbox with ERROR status so nothing is lost silently
          await database.outbox.update(res.operation_id, {
            sync_status: 'ERROR',
            retry_count: (originalOp?.retry_count ?? 0) + 1,
            last_error: res.error_message ?? 'Operación rechazada por el servidor.',
          });
          if (res.entity_type === 'jewelry_item') {
            await database.jewelry_items.update(res.entity_id, { sync_status: 'ERROR' });
          }
        }
      }
    }

    // 3. Incremental Pull
    const cursorRec = await database.sync_meta.get(LAST_PULL_CURSOR_KEY);
    let cursor = typeof cursorRec?.value === 'string' ? cursorRec.value : null;
    let pulledItems = 0;
    let hasMore = true;

    const pendingEntityIds = new Set(
      (await database.outbox.toArray()).map((o) => o.entity_id),
    );

    while (hasMore) {
      const pullResp = await apiSyncPull(session, cursor, 100);
      for (const sItem of pullResp.items) {
        if (!pendingEntityIds.has(sItem.id)) {
          await applyServerItemToLocal(sItem, database);
          pulledItems += 1;
        }
      }

      // Sync central catalogs locally
      await database.transaction(
        'rw',
        [database.categories, database.materials, database.purities, database.material_finishes, database.stone_types],
        async () => {
          if (pullResp.catalogs.categories.length) {
            await database.categories.bulkPut(pullResp.catalogs.categories as unknown as Category[]);
          }
          if (pullResp.catalogs.materials.length) {
            await database.materials.bulkPut(pullResp.catalogs.materials as unknown as Material[]);
          }
          if (pullResp.catalogs.purities.length) {
            await database.purities.bulkPut(pullResp.catalogs.purities as unknown as Purity[]);
          }
          if (pullResp.catalogs.finishes.length) {
            await database.material_finishes.bulkPut(pullResp.catalogs.finishes as unknown as MaterialFinish[]);
          }
          if (pullResp.catalogs.stone_types.length) {
            await database.stone_types.bulkPut(pullResp.catalogs.stone_types as unknown as StoneType[]);
          }
        },
      );

      cursor = pullResp.next_cursor;
      hasMore = pullResp.has_more;
      await database.sync_meta.put({
        key: LAST_PULL_CURSOR_KEY,
        value: cursor,
        updated_at: new Date().toISOString(),
      });
    }

    // 4. Independent Photo Sync Pipeline
    const photoSummary = await syncPendingPhotos(session, database);

    await database.sync_meta.put({
      key: LAST_SYNC_AT_KEY,
      value: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });

    return {
      status: 'OK',
      pushedAccepted,
      pushedMerged,
      conflictsDetected,
      pulledItems,
      photosSynced: photoSummary.uploadedFull,
      message:
        conflictsDetected > 0
          ? `Sincronización completada con ${conflictsDetected} conflicto(s) pendiente(s) de resolución manual.`
          : 'Sincronización completada correctamente.',
    };
  } catch (err) {
    if (err instanceof ApiClientError && err.code === 'DEVICE_REVOKED') {
      await saveAuthSession({ ...session, device_revoked: true }, database);
      return {
        status: 'REVOKED',
        pushedAccepted,
        pushedMerged,
        conflictsDetected,
        pulledItems: 0,
        photosSynced: 0,
        message: 'Dispositivo revocado durante la sincronización. Operaciones pendientes conservadas.',
      };
    }

    // Increment retry_count on network errors without ever deleting Outbox operations
    const ops = await database.outbox.where('sync_status').equals('PENDING').toArray();
    for (const op of ops) {
      await database.outbox.update(op.operation_id, {
        retry_count: op.retry_count + 1,
        last_error: err instanceof Error ? err.message : 'Error de red temporal',
      });
    }

    return {
      status: 'ERROR',
      pushedAccepted,
      pushedMerged,
      conflictsDetected,
      pulledItems: 0,
      photosSynced: 0,
      message: err instanceof Error ? err.message : 'Error de red durante la sincronización.',
    };
  }
}
