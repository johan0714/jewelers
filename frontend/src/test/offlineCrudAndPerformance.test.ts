import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initializeDatabase, JewelryDatabase, SEED_IDS } from '../database/dexie';
import { createCategory } from '../database/repositories/catalogRepository';
import {
  archiveJewelryItem,
  createJewelryItem,
  getDashboardStats,
  getJewelryItemDetail,
  searchInventory,
  updateJewelryItem,
} from '../database/repositories/inventoryRepository';
import {
  addPhotoToItem,
  deletePhotoBeforeSync,
  reorderItemPhotos,
} from '../database/repositories/photoRepository';
import { listPendingOutboxOperations } from '../sync/outbox';
import type { JewelryItem, JewelryMaterial } from '../types/domain';
import { generateUuid } from '../utils/crypto';

describe('Offline CRUD, persistencia, fotos y rendimiento (3.000 prendas)', () => {
  let testDb: JewelryDatabase;
  let dbName: string;

  beforeEach(async () => {
    dbName = `JewelryTestDB_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    testDb = new JewelryDatabase(dbName);
    await initializeDatabase(testDb);
  });

  afterEach(async () => {
    testDb.close();
    await testDb.delete();
  });

  it('siembra catálogos confirmados (Oro 18K, Plata 925 + Baño dorado, Acero quirúrgico)', async () => {
    const materials = await testDb.materials.toArray();
    const finishes = await testDb.material_finishes.toArray();

    expect(materials.map((m) => m.name)).toEqual(
      expect.arrayContaining(['Oro', 'Plata', 'Acero quirúrgico']),
    );
    const banoDorado = finishes.find((f) => f.name === 'Baño dorado');
    expect(banoDorado).toBeDefined();
    expect(banoDorado?.material_id).toBe(SEED_IDS.MAT_PLATA);
  });

  it('ejecuta CRUD offline completo, mantiene Outbox y persiste tras cerrar y reabrir IndexedDB', async () => {
    const created = await createJewelryItem(
      {
        code: 'ani-00001',
        category_id: SEED_IDS.CAT_ANILLO,
        gross_weight_g: 4.2,
        length_cm: null,
        width_mm: 2.5,
        height_mm: null,
        diameter_mm: null,
        ring_size: 7,
        ring_size_system: 'US',
        observations: 'Solitario brillante',
        status: 'AVAILABLE',
        materials: [
          {
            material_id: SEED_IDS.MAT_ORO,
            purity_id: SEED_IDS.PUR_ORO_18K,
            finish_id: SEED_IDS.FIN_ORO_AMARILLO,
            net_metal_weight_g: 4.05,
          },
        ],
        stones: [
          {
            stone_type_id: SEED_IDS.STONE_DIAMANTE,
            quantity: 10,
            weight_entry_mode: 'PER_STONE',
            weight_ct_value: 0.075,
            length_mm: null,
            width_mm: null,
            diameter_mm: 2.0,
            depth_mm: 1.2,
          },
        ],
      },
      testDb,
    );

    expect(created.code).toBe('ANI-00001');
    expect(created.sync_status).toBe('PENDING');

    // Duplicate code must be blocked offline
    await expect(
      createJewelryItem(
        {
          code: 'ANI-00001',
          category_id: SEED_IDS.CAT_ANILLO,
          gross_weight_g: 3.0,
          length_cm: null,
          width_mm: null,
          height_mm: null,
          diameter_mm: null,
          ring_size: 6,
          ring_size_system: 'US',
          observations: null,
          status: 'AVAILABLE',
          materials: [
            {
              material_id: SEED_IDS.MAT_ORO,
              purity_id: SEED_IDS.PUR_ORO_18K,
              finish_id: SEED_IDS.FIN_ORO_AMARILLO,
              net_metal_weight_g: 3.0,
            },
          ],
          stones: [],
        },
        testDb,
      ),
    ).rejects.toThrow(/código/i);

    // Edit item
    await updateJewelryItem(
      created.id,
      {
        code: 'ANI-00001',
        category_id: SEED_IDS.CAT_ANILLO,
        gross_weight_g: 4.25,
        length_cm: null,
        width_mm: 2.5,
        height_mm: null,
        diameter_mm: null,
        ring_size: 7.5,
        ring_size_system: 'US',
        observations: 'Ajustado a talla 7.5',
        status: 'RESERVED',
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

    // Logical archive (no physical deletion)
    await archiveJewelryItem(created.id, 'Retirada de vitrina', testDb);

    // Close and reopen IndexedDB to verify real persistence
    testDb.close();
    const reopened = new JewelryDatabase(dbName);
    await reopened.open();

    const detail = await getJewelryItemDetail(created.id, reopened);
    expect(detail).not.toBeNull();
    expect(detail?.item.status).toBe('ARCHIVED');
    expect(detail?.item.deleted_at).not.toBeNull();
    expect(detail?.item.ring_size).toBe(7.5);
    expect(detail?.audit.length).toBeGreaterThanOrEqual(3);

    const outbox = await listPendingOutboxOperations(reopened);
    expect(outbox.map((o) => o.operation_type)).toEqual(['CREATE', 'UPDATE', 'ARCHIVE']);
    reopened.close();
  });

  it('gestiona fotografías locales (límite de 5, hash SHA-256, reordenamiento y borrado previo a sync)', async () => {
    const item = await createJewelryItem(
      {
        code: 'CAD-00010',
        category_id: SEED_IDS.CAT_CADENA,
        gross_weight_g: 10.5,
        length_cm: 45,
        width_mm: 2,
        height_mm: null,
        diameter_mm: null,
        ring_size: null,
        ring_size_system: null,
        observations: null,
        status: 'AVAILABLE',
        materials: [
          {
            material_id: SEED_IDS.MAT_PLATA,
            purity_id: SEED_IDS.PUR_PLATA_925,
            finish_id: SEED_IDS.FIN_PLATA_BANO_DORADO,
            net_metal_weight_g: 10.5,
          },
        ],
        stones: [],
      },
      testDb,
    );

    const photoIds: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      const fakeFile = new Blob([`image-bytes-${i}`], { type: 'image/webp' });
      const added = await addPhotoToItem(item.id, fakeFile, testDb);
      expect(added.file_hash).toHaveLength(64);
      expect(added.sync_status).toBe('PENDING');
      photoIds.push(added.id);
    }

    // 6th photo must fail
    await expect(
      addPhotoToItem(item.id, new Blob(['extra'], { type: 'image/webp' }), testDb),
    ).rejects.toThrow(/máximo 5/i);

    // Reorder
    await reorderItemPhotos(item.id, [photoIds[1], photoIds[0], photoIds[2], photoIds[3], photoIds[4]], testDb);
    const detailAfterReorder = await getJewelryItemDetail(item.id, testDb);
    expect(detailAfterReorder?.photos[0].id).toBe(photoIds[1]);

    // Delete unsynced photo
    await deletePhotoBeforeSync(photoIds[4], testDb);
    const detailAfterDelete = await getJewelryItemDetail(item.id, testDb);
    expect(detailAfterDelete?.photos).toHaveLength(4);
  });

  it('busca y filtra 3.000 prendas locales en máximo 300 ms', async () => {
    const now = new Date().toISOString();
    const items: JewelryItem[] = [];
    const materials: JewelryMaterial[] = [];

    for (let i = 1; i <= 3000; i += 1) {
      const id = generateUuid();
      const isRing = i % 2 === 0;
      const code = `${isRing ? 'ANI' : 'CAD'}-${String(i).padStart(5, '0')}`;
      items.push({
        id,
        code,
        code_normalized: code,
        category_id: isRing ? SEED_IDS.CAT_ANILLO : SEED_IDS.CAT_CADENA,
        gross_weight_g: Number((2 + (i % 15) * 0.5).toFixed(3)),
        length_cm: isRing ? null : 45,
        width_mm: 2,
        height_mm: null,
        diameter_mm: null,
        ring_size: isRing ? 7 : null,
        ring_size_system: isRing ? 'US' : null,
        observations: i === 2450 ? 'Anillo especial esmeralda' : null,
        status: i % 10 === 0 ? 'SOLD' : 'AVAILABLE',
        version: 1,
        created_by: 'user-1',
        device_id: 'dev-1',
        sync_status: 'PENDING',
        created_at: now,
        updated_at: now,
        deleted_at: null,
      });
      materials.push({
        id: generateUuid(),
        jewelry_item_id: id,
        material_id: i % 3 === 0 ? SEED_IDS.MAT_PLATA : SEED_IDS.MAT_ORO,
        purity_id: i % 3 === 0 ? SEED_IDS.PUR_PLATA_925 : SEED_IDS.PUR_ORO_18K,
        finish_id: i % 3 === 0 ? SEED_IDS.FIN_PLATA_NATURAL : SEED_IDS.FIN_ORO_AMARILLO,
        net_metal_weight_g: Number((1.9 + (i % 15) * 0.5).toFixed(3)),
        created_at: now,
        updated_at: now,
        deleted_at: null,
      });
    }

    await testDb.jewelry_items.bulkAdd(items);
    await testDb.jewelry_materials.bulkAdd(materials);

    const searchByCode = await searchInventory({ search: 'ANI-02450' }, testDb);
    expect(searchByCode.items).toHaveLength(1);
    expect(searchByCode.items[0].item.code).toBe('ANI-02450');
    expect(searchByCode.elapsedMs).toBeLessThanOrEqual(300);

    const filtered = await searchInventory(
      {
        categoryId: SEED_IDS.CAT_ANILLO,
        materialId: SEED_IDS.MAT_ORO,
        status: 'AVAILABLE',
      },
      testDb,
    );
    expect(filtered.items.length).toBeGreaterThan(500);
    expect(filtered.elapsedMs).toBeLessThanOrEqual(300);

    const dash = await getDashboardStats(testDb);
    expect(dash.totalItems).toBe(3000);
    expect(dash.totalNetMetalG).toBeGreaterThan(0);
  }, 20000);

  it('permite crear categorías personalizadas (ej. Pulsera para dama/hombre) y filtrar o buscar por nombre de categoría', async () => {
    const catDama = await createCategory(
      {
        name: 'Pulsera para dama',
        code_prefix: 'PDM',
        dimension_config: { length_cm: true, width_mm: true, height_mm: false, diameter_mm: true, ring_size: false },
      },
      testDb,
    );
    const catHombre = await createCategory(
      {
        name: 'Pulsera para hombre',
        code_prefix: 'PHM',
        dimension_config: { length_cm: true, width_mm: true, height_mm: false, diameter_mm: true, ring_size: false },
      },
      testDb,
    );

    await createJewelryItem(
      {
        code: 'PDM-001',
        category_id: catDama.id,
        gross_weight_g: 6.2,
        length_cm: 18,
        width_mm: 3,
        height_mm: null,
        diameter_mm: null,
        ring_size: null,
        ring_size_system: null,
        observations: 'Tejido italiano',
        status: 'AVAILABLE',
        materials: [
          {
            material_id: SEED_IDS.MAT_ORO,
            purity_id: SEED_IDS.PUR_ORO_18K,
            finish_id: SEED_IDS.FIN_ORO_AMARILLO,
            net_metal_weight_g: 6.2,
          },
        ],
        stones: [],
      },
      testDb,
    );

    await createJewelryItem(
      {
        code: 'PHM-001',
        category_id: catHombre.id,
        gross_weight_g: 14.5,
        length_cm: 21,
        width_mm: 7,
        height_mm: null,
        diameter_mm: null,
        ring_size: null,
        ring_size_system: null,
        observations: 'Eslabón cubano',
        status: 'AVAILABLE',
        materials: [
          {
            material_id: SEED_IDS.MAT_ORO,
            purity_id: SEED_IDS.PUR_ORO_18K,
            finish_id: SEED_IDS.FIN_ORO_AMARILLO,
            net_metal_weight_g: 14.5,
          },
        ],
        stones: [],
      },
      testDb,
    );

    // Exact filter by categoryId
    const onlyDama = await searchInventory({ categoryId: catDama.id }, testDb);
    expect(onlyDama.items).toHaveLength(1);
    expect(onlyDama.items[0].item.code).toBe('PDM-001');

    // Multi-word text search matching category name ("pulsera dama" -> "Pulsera para dama")
    const byText = await searchInventory({ search: 'pulsera dama' }, testDb);
    expect(byText.items).toHaveLength(1);
    expect(byText.items[0].item.code).toBe('PDM-001');

    const byHombre = await searchInventory({ search: 'pulsera hombre' }, testDb);
    expect(byHombre.items).toHaveLength(1);
    expect(byHombre.items[0].item.code).toBe('PHM-001');
  });
});
