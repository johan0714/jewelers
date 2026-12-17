import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initializeDatabase, JewelryDatabase, SEED_IDS } from '../database/dexie';
import { createJewelryItem, searchInventory } from '../database/repositories/inventoryRepository';
import { pruneSyncedFullPhotoBlobs } from '../database/repositories/photoRepository';
import { listPendingOutboxOperations } from '../sync/outbox';
import { runFullSync, saveAuthSession } from '../sync/syncEngine';
import type { AuthSession, JewelryItem, JewelryMaterial, JewelryPhoto } from '../types/domain';
import { generateUuid } from '../utils/crypto';

function createSession(): AuthSession {
  return {
    api_base_url: 'http://localhost:8000',
    access_token: 'tok-hardening',
    expires_at: new Date(Date.now() + 3600_000).toISOString(),
    offline_session_expires_at: new Date(Date.now() + 7 * 86400_000).toISOString(),
    user: {
      id: 'u-1',
      username: 'admin',
      email: 'admin@test.local',
      full_name: 'Admin',
      role: 'ADMIN',
      is_active: true,
    },
    device: {
      id: 'd-1',
      user_id: 'u-1',
      device_name: 'Android-Hardening',
      platform: 'ANDROID',
      app_version: '0.4.0',
      auth_status: 'AUTHORIZED',
      last_sync_at: null,
      revoked_at: null,
      created_at: new Date().toISOString(),
    },
    device_revoked: false,
  };
}

describe('Fase 4 — Endurecimiento (desconexión, 9.000 fotos y gestión de espacio)', () => {
  let testDb: JewelryDatabase;

  beforeEach(async () => {
    testDb = new JewelryDatabase(`HardeningDB_${Date.now()}_${Math.random().toString(36).slice(2)}`);
    await initializeDatabase(testDb);
    await saveAuthSession(createSession(), testDb);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    testDb.close();
    await testDb.delete();
  });

  it('conserva 100% de operaciones pendientes ante desconexión abrupta y recupera al reconectar', async () => {
    const item = await createJewelryItem(
      {
        code: 'DISC-001',
        category_id: SEED_IDS.CAT_ANILLO,
        gross_weight_g: 4.1,
        length_cm: null,
        width_mm: null,
        height_mm: null,
        diameter_mm: null,
        ring_size: 7,
        ring_size_system: 'US',
        observations: 'Creada antes de corte de red',
        status: 'AVAILABLE',
        materials: [
          {
            material_id: SEED_IDS.MAT_ORO,
            purity_id: SEED_IDS.PUR_ORO_18K,
            finish_id: SEED_IDS.FIN_ORO_AMARILLO,
            net_metal_weight_g: 4.1,
          },
        ],
        stones: [],
      },
      testDb,
    );

    // 1. Abrupt network failure during /api/sync/push
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));

    const failedSync = await runFullSync(testDb);
    expect(failedSync.status).toBe('ERROR');

    // Pending op MUST remain preserved with incremented retry_count
    const opsAfterDrop = await listPendingOutboxOperations(testDb);
    expect(opsAfterDrop).toHaveLength(1);
    expect(opsAfterDrop[0].retry_count).toBe(1);
    const localPending = await testDb.jewelry_items.get(item.id);
    expect(localPending?.sync_status).toBe('PENDING');

    // 2. Network recovers -> push accepted & outbox cleared
    const opId = opsAfterDrop[0].operation_id;
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            results: [
              {
                operation_id: opId,
                entity_id: item.id,
                entity_type: 'jewelry_item',
                sync_status: 'ACCEPTED',
                resulting_version: 1,
                server_item: null,
                conflict_details: null,
                error_message: null,
                idempotent_replay: false,
              },
            ],
            server_time: new Date().toISOString(),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [],
            catalogs: { categories: [], materials: [], purities: [], finishes: [], stone_types: [], server_time: new Date().toISOString() },
            next_cursor: new Date().toISOString(),
            has_more: false,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    const recovered = await runFullSync(testDb);
    expect(recovered.status).toBe('OK');
    expect(recovered.pushedAccepted).toBe(1);
    expect(await listPendingOutboxOperations(testDb)).toHaveLength(0);
    expect((await testDb.jewelry_items.get(item.id))?.sync_status).toBe('SYNCED');
  });

  it('libera caché local únicamente de fotos SYNCED y jamás toca Blobs de fotos PENDING', async () => {
    const now = new Date().toISOString();
    const itemId = generateUuid();
    const syncedPhotoId = generateUuid();
    const pendingPhotoId = generateUuid();

    await testDb.jewelry_photos.bulkAdd([
      {
        id: syncedPhotoId,
        jewelry_item_id: itemId,
        storage_key: 'items/x/s_full.webp',
        thumbnail_key: 'items/x/s_thumb.webp',
        file_hash: 'a'.repeat(64),
        file_size: 200_000,
        display_order: 0,
        sync_status: 'SYNCED',
        created_at: now,
        deleted_at: null,
      },
      {
        id: pendingPhotoId,
        jewelry_item_id: itemId,
        storage_key: null,
        thumbnail_key: null,
        file_hash: 'b'.repeat(64),
        file_size: 200_000,
        display_order: 1,
        sync_status: 'PENDING',
        created_at: now,
        deleted_at: null,
      },
    ]);

    const largeBlob = new Blob([new Uint8Array(50_000)], { type: 'image/webp' });
    const smallThumb = new Blob([new Uint8Array(2_000)], { type: 'image/webp' });

    await testDb.photo_blobs.bulkPut([
      { photo_id: syncedPhotoId, full_blob: largeBlob, thumb_blob: smallThumb, size_bytes: 52_000, thumb_size_bytes: 2_000, updated_at: now },
      { photo_id: pendingPhotoId, full_blob: largeBlob, thumb_blob: smallThumb, size_bytes: 52_000, thumb_size_bytes: 2_000, updated_at: now },
    ]);

    const res = await pruneSyncedFullPhotoBlobs(testDb);
    expect(res.prunedCount).toBe(1);
    expect(res.freedBytes).toBe(50_000);

    const syncedRec = await testDb.photo_blobs.get(syncedPhotoId);
    const pendingRec = await testDb.photo_blobs.get(pendingPhotoId);
    expect(syncedRec?.size_bytes).toBe(2_000); // Thumbnail preserved
    expect(pendingRec?.size_bytes).toBe(52_000); // Pending full blob 100% untouched!
  });

  it('mantiene búsqueda <= 300 ms con 3.000 prendas y 9.000 registros de fotografías en IndexedDB', async () => {
    const now = new Date().toISOString();
    const items: JewelryItem[] = [];
    const mats: JewelryMaterial[] = [];
    const photos: JewelryPhoto[] = [];

    for (let i = 1; i <= 3000; i += 1) {
      const id = generateUuid();
      const code = `HDN-${String(i).padStart(5, '0')}`;
      items.push({
        id,
        code,
        code_normalized: code,
        category_id: SEED_IDS.CAT_ANILLO,
        gross_weight_g: 4.2,
        length_cm: null,
        width_mm: 2.2,
        height_mm: null,
        diameter_mm: null,
        ring_size: 7,
        ring_size_system: 'US',
        observations: null,
        status: 'AVAILABLE',
        version: 1,
        created_by: 'u-1',
        device_id: 'd-1',
        sync_status: 'SYNCED',
        created_at: now,
        updated_at: now,
        deleted_at: null,
      });
      mats.push({
        id: generateUuid(),
        jewelry_item_id: id,
        material_id: SEED_IDS.MAT_ORO,
        purity_id: SEED_IDS.PUR_ORO_18K,
        finish_id: SEED_IDS.FIN_ORO_AMARILLO,
        net_metal_weight_g: 4.1,
        created_at: now,
        updated_at: now,
        deleted_at: null,
      });
      for (let p = 0; p < 3; p += 1) {
        photos.push({
          id: generateUuid(),
          jewelry_item_id: id,
          storage_key: `items/${id}/${p}_full.webp`,
          thumbnail_key: `items/${id}/${p}_thumb.webp`,
          file_hash: 'c'.repeat(64),
          file_size: 190_000,
          display_order: p,
          sync_status: 'SYNCED',
          created_at: now,
          deleted_at: null,
        });
      }
    }

    await testDb.jewelry_items.bulkAdd(items);
    await testDb.jewelry_materials.bulkAdd(mats);
    await testDb.jewelry_photos.bulkAdd(photos);

    const res = await searchInventory({ search: 'HDN-02999' }, testDb);
    expect(res.items).toHaveLength(1);
    expect(res.items[0].photoCount).toBe(3);
    expect(res.elapsedMs).toBeLessThanOrEqual(300);
  }, 30000);
});
