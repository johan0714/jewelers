import Dexie, { type Table } from 'dexie';
import { DEXIE_DB_NAME, DEXIE_SCHEMA_V1 } from './schema';
import type {
  AppConfig,
  Category,
  JewelryItem,
  JewelryMaterial,
  JewelryPhoto,
  JewelryStone,
  LocalAuditEntry,
  Material,
  MaterialFinish,
  OutboxOperation,
  PhotoBlobRecord,
  Purity,
  StoneType,
  SyncConflictRecord,
  SyncMetaRecord,
} from '../types/domain';
import { generateUuid } from '../utils/crypto';
import { DEFAULT_WEIGHT_TOLERANCE_ABS_G, DEFAULT_WEIGHT_TOLERANCE_PCT } from '../utils/weights';

export class JewelryDatabase extends Dexie {
  categories!: Table<Category, string>;
  materials!: Table<Material, string>;
  purities!: Table<Purity, string>;
  material_finishes!: Table<MaterialFinish, string>;
  stone_types!: Table<StoneType, string>;

  jewelry_items!: Table<JewelryItem, string>;
  jewelry_materials!: Table<JewelryMaterial, string>;
  jewelry_stones!: Table<JewelryStone, string>;

  jewelry_photos!: Table<JewelryPhoto, string>;
  photo_blobs!: Table<PhotoBlobRecord, string>;

  outbox!: Table<OutboxOperation, string>;
  conflicts!: Table<SyncConflictRecord, string>;
  local_audit!: Table<LocalAuditEntry, string>;
  sync_meta!: Table<SyncMetaRecord, string>;

  constructor(name = DEXIE_DB_NAME) {
    super(name);
    this.version(1).stores(DEXIE_SCHEMA_V1);
    this.version(2).stores(DEXIE_SCHEMA_V1);
  }
}

export const db = new JewelryDatabase();

// Deterministic UUIDs for confirmed initial business catalogs (Section 5.1 & 5.3)
export const SEED_IDS = {
  MAT_ORO: '10000000-0000-4000-8000-000000000001',
  MAT_PLATA: '10000000-0000-4000-8000-000000000002',
  MAT_ACERO: '10000000-0000-4000-8000-000000000003',

  PUR_ORO_18K: '20000000-0000-4000-8000-000000000001',
  PUR_PLATA_925: '20000000-0000-4000-8000-000000000002',
  PUR_ACERO_NA: '20000000-0000-4000-8000-000000000003',

  FIN_ORO_AMARILLO: '30000000-0000-4000-8000-000000000001',
  FIN_ORO_BLANCO: '30000000-0000-4000-8000-000000000002',
  FIN_ORO_ROSA: '30000000-0000-4000-8000-000000000003',
  FIN_PLATA_NATURAL: '30000000-0000-4000-8000-000000000004',
  FIN_PLATA_BANO_DORADO: '30000000-0000-4000-8000-000000000005',
  FIN_ACERO_NATURAL: '30000000-0000-4000-8000-000000000006',
  FIN_ACERO_PULIDO: '30000000-0000-4000-8000-000000000007',
  FIN_ACERO_MATE: '30000000-0000-4000-8000-000000000008',
  FIN_ACERO_DORADO: '30000000-0000-4000-8000-000000000009',

  CAT_ANILLO: '40000000-0000-4000-8000-000000000001',
  CAT_CADENA: '40000000-0000-4000-8000-000000000002',
  CAT_PULSERA: '40000000-0000-4000-8000-000000000003',
  CAT_ARETES: '40000000-0000-4000-8000-000000000004',
  CAT_DIJE: '40000000-0000-4000-8000-000000000005',
  CAT_ARGOLLA: '40000000-0000-4000-8000-000000000006',

  STONE_DIAMANTE: '50000000-0000-4000-8000-000000000001',
  STONE_ESMERALDA: '50000000-0000-4000-8000-000000000002',
  STONE_CIRCONIA: '50000000-0000-4000-8000-000000000003',
  STONE_RUBI: '50000000-0000-4000-8000-000000000004',
  STONE_ZAFIRO: '50000000-0000-4000-8000-000000000005',
  STONE_PERLA: '50000000-0000-4000-8000-000000000006',
} as const;

export const DEFAULT_APP_CONFIG_KEY = 'app_config';

export async function getAppConfig(database: JewelryDatabase = db): Promise<AppConfig> {
  const existing = await database.sync_meta.get(DEFAULT_APP_CONFIG_KEY);
  if (existing && existing.value) {
    return existing.value as AppConfig;
  }
  const now = new Date().toISOString();
  const config: AppConfig = {
    ring_size_system: 'US',
    max_photos_per_item: 5,
    weight_tolerance_abs_g: DEFAULT_WEIGHT_TOLERANCE_ABS_G,
    weight_tolerance_pct: DEFAULT_WEIGHT_TOLERANCE_PCT,
    device_id: generateUuid(),
    device_name: typeof navigator !== 'undefined' ? (navigator.userAgent.includes('Android') ? 'Dispositivo Android' : 'Navegador Local') : 'Dispositivo Local',
    local_user_id: '00000000-0000-4000-8000-000000000001',
    local_user_name: 'Operador Local (Fase 1)',
  };
  await database.sync_meta.put({ key: DEFAULT_APP_CONFIG_KEY, value: config, updated_at: now });
  return config;
}

export async function initializeDatabase(database: JewelryDatabase = db): Promise<AppConfig> {
  const now = new Date().toISOString();

  await database.transaction(
    'rw',
    [database.categories, database.materials, database.purities, database.material_finishes, database.stone_types],
    async () => {
      const materialCount = await database.materials.count();
      if (materialCount === 0) {
        await database.materials.bulkPut([
          { id: SEED_IDS.MAT_ORO, name: 'Oro', is_active: true, version: 1, created_at: now, updated_at: now },
          { id: SEED_IDS.MAT_PLATA, name: 'Plata', is_active: true, version: 1, created_at: now, updated_at: now },
          { id: SEED_IDS.MAT_ACERO, name: 'Acero quirúrgico', is_active: true, version: 1, created_at: now, updated_at: now },
        ]);
      }

      const purityCount = await database.purities.count();
      if (purityCount === 0) {
        await database.purities.bulkPut([
          { id: SEED_IDS.PUR_ORO_18K, material_id: SEED_IDS.MAT_ORO, label: '18K', is_active: true, version: 1, created_at: now, updated_at: now },
          { id: SEED_IDS.PUR_PLATA_925, material_id: SEED_IDS.MAT_PLATA, label: '925', is_active: true, version: 1, created_at: now, updated_at: now },
          { id: SEED_IDS.PUR_ACERO_NA, material_id: SEED_IDS.MAT_ACERO, label: 'No aplica', is_active: true, version: 1, created_at: now, updated_at: now },
        ]);
      }

      const finishCount = await database.material_finishes.count();
      if (finishCount === 0) {
        await database.material_finishes.bulkPut([
          { id: SEED_IDS.FIN_ORO_AMARILLO, material_id: SEED_IDS.MAT_ORO, name: 'Amarillo', is_active: true, version: 1, created_at: now, updated_at: now },
          { id: SEED_IDS.FIN_ORO_BLANCO, material_id: SEED_IDS.MAT_ORO, name: 'Blanco', is_active: true, version: 1, created_at: now, updated_at: now },
          { id: SEED_IDS.FIN_ORO_ROSA, material_id: SEED_IDS.MAT_ORO, name: 'Rosa', is_active: true, version: 1, created_at: now, updated_at: now },
          { id: SEED_IDS.FIN_PLATA_NATURAL, material_id: SEED_IDS.MAT_PLATA, name: 'Natural', is_active: true, version: 1, created_at: now, updated_at: now },
          { id: SEED_IDS.FIN_PLATA_BANO_DORADO, material_id: SEED_IDS.MAT_PLATA, name: 'Baño dorado', is_active: true, version: 1, created_at: now, updated_at: now },
          { id: SEED_IDS.FIN_ACERO_NATURAL, material_id: SEED_IDS.MAT_ACERO, name: 'Natural', is_active: true, version: 1, created_at: now, updated_at: now },
          { id: SEED_IDS.FIN_ACERO_PULIDO, material_id: SEED_IDS.MAT_ACERO, name: 'Pulido', is_active: true, version: 1, created_at: now, updated_at: now },
          { id: SEED_IDS.FIN_ACERO_MATE, material_id: SEED_IDS.MAT_ACERO, name: 'Mate', is_active: true, version: 1, created_at: now, updated_at: now },
          { id: SEED_IDS.FIN_ACERO_DORADO, material_id: SEED_IDS.MAT_ACERO, name: 'Dorado', is_active: true, version: 1, created_at: now, updated_at: now },
        ]);
      }

      const categoryCount = await database.categories.count();
      if (categoryCount === 0) {
        await database.categories.bulkPut([
          {
            id: SEED_IDS.CAT_ANILLO,
            name: 'Anillo',
            code_prefix: 'ANI',
            dimension_config: { length_cm: false, width_mm: true, height_mm: true, diameter_mm: true, ring_size: true },
            is_active: true,
            version: 1,
            created_at: now,
            updated_at: now,
          },
          {
            id: SEED_IDS.CAT_CADENA,
            name: 'Cadena / Collar',
            code_prefix: 'CAD',
            dimension_config: { length_cm: true, width_mm: true, height_mm: false, diameter_mm: false, ring_size: false },
            is_active: true,
            version: 1,
            created_at: now,
            updated_at: now,
          },
          {
            id: SEED_IDS.CAT_PULSERA,
            name: 'Pulsera / Brazalete',
            code_prefix: 'PUL',
            dimension_config: { length_cm: true, width_mm: true, height_mm: false, diameter_mm: true, ring_size: false },
            is_active: true,
            version: 1,
            created_at: now,
            updated_at: now,
          },
          {
            id: SEED_IDS.CAT_ARETES,
            name: 'Aretes / Topos',
            code_prefix: 'ARE',
            dimension_config: { length_cm: false, width_mm: true, height_mm: true, diameter_mm: true, ring_size: false },
            is_active: true,
            version: 1,
            created_at: now,
            updated_at: now,
          },
          {
            id: SEED_IDS.CAT_DIJE,
            name: 'Dije / Medalla',
            code_prefix: 'DIJ',
            dimension_config: { length_cm: false, width_mm: true, height_mm: true, diameter_mm: true, ring_size: false },
            is_active: true,
            version: 1,
            created_at: now,
            updated_at: now,
          },
          {
            id: SEED_IDS.CAT_ARGOLLA,
            name: 'Argolla / Candonga',
            code_prefix: 'ARG',
            dimension_config: { length_cm: false, width_mm: true, height_mm: false, diameter_mm: true, ring_size: false },
            is_active: true,
            version: 1,
            created_at: now,
            updated_at: now,
          },
        ]);
      }

      const stoneTypeCount = await database.stone_types.count();
      if (stoneTypeCount === 0) {
        await database.stone_types.bulkPut([
          { id: SEED_IDS.STONE_DIAMANTE, name: 'Diamante', is_active: true, version: 1, created_at: now, updated_at: now },
          { id: SEED_IDS.STONE_ESMERALDA, name: 'Esmeralda', is_active: true, version: 1, created_at: now, updated_at: now },
          { id: SEED_IDS.STONE_CIRCONIA, name: 'Circonia', is_active: true, version: 1, created_at: now, updated_at: now },
          { id: SEED_IDS.STONE_RUBI, name: 'Rubí', is_active: true, version: 1, created_at: now, updated_at: now },
          { id: SEED_IDS.STONE_ZAFIRO, name: 'Zafiro', is_active: true, version: 1, created_at: now, updated_at: now },
          { id: SEED_IDS.STONE_PERLA, name: 'Perla', is_active: true, version: 1, created_at: now, updated_at: now },
        ]);
      }
    },
  );

  // Request persistent storage so mobile browsers avoid evicting offline IndexedDB data
  if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.persist === 'function') {
    navigator.storage.persist().catch(() => {
      // Non-fatal if browser denies persistence prompt
    });
  }

  return getAppConfig(database);
}
