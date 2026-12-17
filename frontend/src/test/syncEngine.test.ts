import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initializeDatabase, JewelryDatabase, SEED_IDS } from '../database/dexie';
import { createJewelryItem } from '../database/repositories/inventoryRepository';
import { listUnresolvedConflicts, resolveConflictManually } from '../sync/conflictResolver';
import { listPendingOutboxOperations } from '../sync/outbox';
import { getStoredAuthSession, runFullSync, saveAuthSession } from '../sync/syncEngine';
import type { AuthSession } from '../types/domain';

function mockSession(): AuthSession {
  return {
    api_base_url: 'http://localhost:8000',
    access_token: 'test-token',
    expires_at: new Date(Date.now() + 3600_000).toISOString(),
    offline_session_expires_at: new Date(Date.now() + 7 * 86400_000).toISOString(),
    user: {
      id: 'user-1',
      username: 'admin',
      email: 'admin@test.local',
      full_name: 'Admin',
      role: 'ADMIN',
      is_active: true,
    },
    device: {
      id: 'dev-1',
      user_id: 'user-1',
      device_name: 'Android-1',
      platform: 'ANDROID',
      app_version: '0.2.0',
      auth_status: 'AUTHORIZED',
      last_sync_at: null,
      revoked_at: null,
      created_at: new Date().toISOString(),
    },
    device_revoked: false,
  };
}

describe('Motor de sincronización frontend (Outbox, conflictos y revocación)', () => {
  let testDb: JewelryDatabase;

  beforeEach(async () => {
    testDb = new JewelryDatabase(`SyncTestDB_${Date.now()}_${Math.random().toString(36).slice(2)}`);
    await initializeDatabase(testDb);
    await saveAuthSession(mockSession(), testDb);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    testDb.close();
    await testDb.delete();
  });

  it('conserva operaciones pendientes cuando el dispositivo es revocado (403 DEVICE_REVOKED)', async () => {
    await createJewelryItem(
      {
        code: 'ANI-REV-01',
        category_id: SEED_IDS.CAT_ANILLO,
        gross_weight_g: 4.0,
        length_cm: null,
        width_mm: null,
        height_mm: null,
        diameter_mm: null,
        ring_size: 7,
        ring_size_system: 'US',
        observations: null,
        status: 'AVAILABLE',
        materials: [
          {
            material_id: SEED_IDS.MAT_ORO,
            purity_id: SEED_IDS.PUR_ORO_18K,
            finish_id: SEED_IDS.FIN_ORO_AMARILLO,
            net_metal_weight_g: 4.0,
          },
        ],
        stones: [],
      },
      testDb,
    );

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: { code: 'DEVICE_REVOKED', message: 'Dispositivo revocado' },
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const res = await runFullSync(testDb);
    expect(res.status).toBe('REVOKED');

    const session = await getStoredAuthSession(testDb);
    expect(session?.device_revoked).toBe(true);

    // Pending operation MUST still be preserved in Outbox
    const ops = await listPendingOutboxOperations(testDb);
    expect(ops).toHaveLength(1);
    expect(ops[0].sync_status).toBe('PENDING');
  });

  it('registra conflictos sin sobrescritura silenciosa y encola RESOLVE_CONFLICT al resolver', async () => {
    const item = await createJewelryItem(
      {
        code: 'ANI-CONF-01',
        category_id: SEED_IDS.CAT_ANILLO,
        gross_weight_g: 3.5,
        length_cm: null,
        width_mm: null,
        height_mm: null,
        diameter_mm: null,
        ring_size: 6,
        ring_size_system: 'US',
        observations: null,
        status: 'SOLD',
        materials: [
          {
            material_id: SEED_IDS.MAT_ORO,
            purity_id: SEED_IDS.PUR_ORO_18K,
            finish_id: SEED_IDS.FIN_ORO_AMARILLO,
            net_metal_weight_g: 3.5,
          },
        ],
        stones: [],
      },
      testDb,
    );
    const opsBefore = await listPendingOutboxOperations(testDb);
    const opId = opsBefore[0].operation_id;

    vi.spyOn(globalThis, 'fetch')
      // 1. /api/auth/me
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }))
      // 2. /api/sync/push -> CONFLICT
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            results: [
              {
                operation_id: opId,
                entity_id: item.id,
                entity_type: 'jewelry_item',
                sync_status: 'CONFLICT',
                resulting_version: 2,
                server_item: null,
                conflict_details: {
                  conflict_type: 'FIELD_CONFLICT',
                  conflicting_fields: ['status'],
                  server_version: 2,
                  server_values: { status: 'RESERVED' },
                  client_values: { status: 'SOLD' },
                  message: 'Conflicto de estado',
                },
                error_message: null,
                idempotent_replay: false,
              },
            ],
            server_time: new Date().toISOString(),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      // 3. /api/sync/pull -> empty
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

    const res = await runFullSync(testDb);
    expect(res.status).toBe('OK');
    expect(res.conflictsDetected).toBe(1);

    const conflicts = await listUnresolvedConflicts(testDb);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].conflicting_fields).toEqual(['status']);

    const localAfter = await testDb.jewelry_items.get(item.id);
    expect(localAfter?.sync_status).toBe('CONFLICT');

    // Manual resolution chooses RESERVED on server version 2
    await resolveConflictManually(opId, { status: 'RESERVED' }, testDb);
    const opsAfter = await listPendingOutboxOperations(testDb);
    expect(opsAfter).toHaveLength(1);
    expect(opsAfter[0].operation_type).toBe('RESOLVE_CONFLICT');
    expect(opsAfter[0].base_version).toBe(2);
    expect(await listUnresolvedConflicts(testDb)).toHaveLength(0);
  });
});
