import { db, DEFAULT_APP_CONFIG_KEY, getAppConfig, type JewelryDatabase } from '../dexie';
import { enqueueOutboxOperation } from '../../sync/outbox';
import type {
  AppConfig,
  CatalogBundle,
  Category,
  DimensionConfig,
  Material,
  MaterialFinish,
  Purity,
  StoneType,
} from '../../types/domain';
import { generateUuid } from '../../utils/crypto';

export async function getAllCatalogs(database: JewelryDatabase = db): Promise<CatalogBundle> {
  const [categories, materials, purities, finishes, stoneTypes] = await Promise.all([
    database.categories.orderBy('name').toArray(),
    database.materials.orderBy('name').toArray(),
    database.purities.toArray(),
    database.material_finishes.toArray(),
    database.stone_types.orderBy('name').toArray(),
  ]);
  return { categories, materials, purities, finishes, stoneTypes };
}

export async function createCategory(
  input: { name: string; code_prefix: string | null; dimension_config: DimensionConfig },
  database: JewelryDatabase = db,
): Promise<Category> {
  const cleanName = input.name.trim();
  if (!cleanName) throw new Error('El nombre de la categoría es obligatorio.');

  const existing = await database.categories
    .filter((c) => c.name.toLowerCase() === cleanName.toLowerCase())
    .first();
  if (existing) throw new Error(`Ya existe la categoría "${cleanName}".`);

  const config = await getAppConfig(database);
  const now = new Date().toISOString();
  const category: Category = {
    id: generateUuid(),
    name: cleanName,
    code_prefix: input.code_prefix ? input.code_prefix.trim().toUpperCase().slice(0, 10) : null,
    dimension_config: input.dimension_config,
    is_active: true,
    version: 1,
    created_at: now,
    updated_at: now,
  };

  await database.transaction('rw', [database.categories, database.outbox], async () => {
    await database.categories.add(category);
    await enqueueOutboxOperation(
      {
        entity_id: category.id,
        entity_type: 'category',
        operation_type: 'CREATE',
        user_id: config.local_user_id,
        device_id: config.device_id,
        base_version: null,
        payload: category as unknown as Record<string, unknown>,
      },
      database,
    );
  });
  return category;
}

export async function toggleCategoryActive(
  id: string,
  is_active: boolean,
  database: JewelryDatabase = db,
): Promise<void> {
  const existing = await database.categories.get(id);
  if (!existing) throw new Error('Categoría no encontrada.');
  const config = await getAppConfig(database);
  const now = new Date().toISOString();
  await database.transaction('rw', [database.categories, database.outbox], async () => {
    await database.categories.update(id, { is_active, updated_at: now });
    await enqueueOutboxOperation(
      {
        entity_id: id,
        entity_type: 'category',
        operation_type: 'UPDATE',
        user_id: config.local_user_id,
        device_id: config.device_id,
        base_version: existing.version,
        payload: { is_active },
      },
      database,
    );
  });
}

export async function createMaterial(name: string, database: JewelryDatabase = db): Promise<Material> {
  const cleanName = name.trim();
  if (!cleanName) throw new Error('El nombre del material es obligatorio.');
  const existing = await database.materials
    .filter((m) => m.name.toLowerCase() === cleanName.toLowerCase())
    .first();
  if (existing) throw new Error(`Ya existe el material "${cleanName}".`);

  const config = await getAppConfig(database);
  const now = new Date().toISOString();
  const material: Material = {
    id: generateUuid(),
    name: cleanName,
    is_active: true,
    version: 1,
    created_at: now,
    updated_at: now,
  };
  await database.transaction('rw', [database.materials, database.outbox], async () => {
    await database.materials.add(material);
    await enqueueOutboxOperation(
      {
        entity_id: material.id,
        entity_type: 'material',
        operation_type: 'CREATE',
        user_id: config.local_user_id,
        device_id: config.device_id,
        base_version: null,
        payload: material as unknown as Record<string, unknown>,
      },
      database,
    );
  });
  return material;
}

export async function createPurity(
  input: { material_id: string; label: string },
  database: JewelryDatabase = db,
): Promise<Purity> {
  const cleanLabel = input.label.trim();
  if (!cleanLabel) throw new Error('La etiqueta de pureza es obligatoria.');
  const existing = await database.purities
    .where('material_id')
    .equals(input.material_id)
    .filter((p) => p.label.toLowerCase() === cleanLabel.toLowerCase())
    .first();
  if (existing) throw new Error(`Ya existe la pureza "${cleanLabel}" para este material.`);

  const config = await getAppConfig(database);
  const now = new Date().toISOString();
  const purity: Purity = {
    id: generateUuid(),
    material_id: input.material_id,
    label: cleanLabel,
    is_active: true,
    version: 1,
    created_at: now,
    updated_at: now,
  };
  await database.transaction('rw', [database.purities, database.outbox], async () => {
    await database.purities.add(purity);
    await enqueueOutboxOperation(
      {
        entity_id: purity.id,
        entity_type: 'purity',
        operation_type: 'CREATE',
        user_id: config.local_user_id,
        device_id: config.device_id,
        base_version: null,
        payload: purity as unknown as Record<string, unknown>,
      },
      database,
    );
  });
  return purity;
}

export async function createMaterialFinish(
  input: { material_id: string | null; name: string },
  database: JewelryDatabase = db,
): Promise<MaterialFinish> {
  const cleanName = input.name.trim();
  if (!cleanName) throw new Error('El nombre del acabado es obligatorio.');
  const existing = await database.material_finishes
    .filter(
      (f) => f.material_id === input.material_id && f.name.toLowerCase() === cleanName.toLowerCase(),
    )
    .first();
  if (existing) throw new Error(`Ya existe el acabado "${cleanName}" para este material.`);

  const config = await getAppConfig(database);
  const now = new Date().toISOString();
  const finish: MaterialFinish = {
    id: generateUuid(),
    material_id: input.material_id,
    name: cleanName,
    is_active: true,
    version: 1,
    created_at: now,
    updated_at: now,
  };
  await database.transaction('rw', [database.material_finishes, database.outbox], async () => {
    await database.material_finishes.add(finish);
    await enqueueOutboxOperation(
      {
        entity_id: finish.id,
        entity_type: 'material_finish',
        operation_type: 'CREATE',
        user_id: config.local_user_id,
        device_id: config.device_id,
        base_version: null,
        payload: finish as unknown as Record<string, unknown>,
      },
      database,
    );
  });
  return finish;
}

export async function createStoneType(name: string, database: JewelryDatabase = db): Promise<StoneType> {
  const cleanName = name.trim();
  if (!cleanName) throw new Error('El nombre del tipo de piedra es obligatorio.');
  const existing = await database.stone_types
    .filter((s) => s.name.toLowerCase() === cleanName.toLowerCase())
    .first();
  if (existing) throw new Error(`Ya existe el tipo de piedra "${cleanName}".`);

  const config = await getAppConfig(database);
  const now = new Date().toISOString();
  const stoneType: StoneType = {
    id: generateUuid(),
    name: cleanName,
    is_active: true,
    version: 1,
    created_at: now,
    updated_at: now,
  };
  await database.transaction('rw', [database.stone_types, database.outbox], async () => {
    await database.stone_types.add(stoneType);
    await enqueueOutboxOperation(
      {
        entity_id: stoneType.id,
        entity_type: 'stone_type',
        operation_type: 'CREATE',
        user_id: config.local_user_id,
        device_id: config.device_id,
        base_version: null,
        payload: stoneType as unknown as Record<string, unknown>,
      },
      database,
    );
  });
  return stoneType;
}

export async function updateAppConfig(
  patch: Partial<Pick<AppConfig, 'ring_size_system' | 'max_photos_per_item' | 'weight_tolerance_abs_g' | 'weight_tolerance_pct' | 'device_name'>>,
  database: JewelryDatabase = db,
): Promise<AppConfig> {
  const current = await getAppConfig(database);
  const next: AppConfig = { ...current, ...patch };
  await database.sync_meta.put({
    key: DEFAULT_APP_CONFIG_KEY,
    value: next,
    updated_at: new Date().toISOString(),
  });
  return next;
}
