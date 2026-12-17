export const DEXIE_DB_NAME = 'JewelryInventoryDB';

export const DEXIE_SCHEMA_V1: Record<string, string> = {
  categories: 'id, name, is_active',
  materials: 'id, name, is_active',
  purities: 'id, material_id, label, is_active',
  material_finishes: 'id, material_id, name, is_active',
  stone_types: 'id, name, is_active',

  jewelry_items:
    'id, &code_normalized, category_id, status, gross_weight_g, sync_status, updated_at, [status+category_id], [sync_status+updated_at]',
  jewelry_materials:
    'id, jewelry_item_id, material_id, purity_id, finish_id, [material_id+purity_id+finish_id]',
  jewelry_stones: 'id, jewelry_item_id, stone_type_id',

  jewelry_photos:
    'id, jewelry_item_id, sync_status, display_order, file_hash, [jewelry_item_id+display_order]',
  photo_blobs: 'photo_id, updated_at',

  outbox:
    'operation_id, entity_id, entity_type, sync_status, created_at, [entity_id+created_at], [sync_status+created_at]',
  conflicts: 'operation_id, entity_id, entity_type, detected_at, resolved',
  local_audit: 'id, entity_id, entity_type, client_timestamp, [entity_type+entity_id]',
  sync_meta: 'key',
};
