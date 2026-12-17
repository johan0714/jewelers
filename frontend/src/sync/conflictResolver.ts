import { db, getAppConfig, type JewelryDatabase } from '../database/dexie';
import { enqueueOutboxOperation } from './outbox';
import type { SyncConflictRecord } from '../types/domain';
import { normalizeCode } from '../utils/weights';

export async function recordSyncConflict(
  input: {
    operation_id: string;
    entity_id: string;
    entity_type: string;
    base_version: number | null;
    conflict_details: Record<string, unknown>;
    server_item: Record<string, unknown> | null;
  },
  database: JewelryDatabase = db,
): Promise<SyncConflictRecord> {
  const record: SyncConflictRecord = {
    operation_id: input.operation_id,
    entity_id: input.entity_id,
    entity_type: input.entity_type,
    conflict_type: String(input.conflict_details.conflict_type ?? 'FIELD_CONFLICT'),
    message: String(
      input.conflict_details.message ??
        'Se detectó un conflicto de versión. Elige qué valores conservar.',
    ),
    base_version: input.base_version,
    server_version:
      typeof input.conflict_details.server_version === 'number'
        ? input.conflict_details.server_version
        : null,
    conflicting_fields: Array.isArray(input.conflict_details.conflicting_fields)
      ? input.conflict_details.conflicting_fields.map(String)
      : [],
    server_values:
      (input.conflict_details.server_values as Record<string, unknown> | undefined) ?? {},
    client_values:
      (input.conflict_details.client_values as Record<string, unknown> | undefined) ?? {},
    server_item: input.server_item,
    detected_at: new Date().toISOString(),
    resolved: false,
  };

  await database.transaction(
    'rw',
    [database.conflicts, database.outbox, database.jewelry_items],
    async () => {
      await database.conflicts.put(record);
      await database.outbox.update(input.operation_id, {
        sync_status: 'CONFLICT',
        last_error: record.message,
      });
      if (input.entity_type === 'jewelry_item') {
        await database.jewelry_items.update(input.entity_id, { sync_status: 'CONFLICT' });
      }
    },
  );

  return record;
}

export async function listUnresolvedConflicts(
  database: JewelryDatabase = db,
): Promise<SyncConflictRecord[]> {
  return database.conflicts.filter((c) => !c.resolved).toArray();
}

/**
 * Resolves a detected conflict by applying explicitly chosen field values on top of
 * the latest server version and enqueueing a RESOLVE_CONFLICT operation in Outbox.
 */
export async function resolveConflictManually(
  conflictOperationId: string,
  chosenChanges: Record<string, unknown>,
  database: JewelryDatabase = db,
): Promise<void> {
  const [conflict, config] = await Promise.all([
    database.conflicts.get(conflictOperationId),
    getAppConfig(database),
  ]);
  if (!conflict) throw new Error('Conflicto no encontrado.');

  const now = new Date().toISOString();
  const baseVersion = conflict.server_version ?? conflict.base_version ?? 1;

  await database.transaction(
    'rw',
    [database.conflicts, database.outbox, database.jewelry_items],
    async () => {
      if (conflict.entity_type === 'jewelry_item') {
        const localItem = await database.jewelry_items.get(conflict.entity_id);
        if (localItem) {
          const patch: Record<string, unknown> = {
            ...chosenChanges,
            version: baseVersion,
            sync_status: 'PENDING',
            updated_at: now,
          };
          if (typeof chosenChanges.code === 'string') {
            const norm = normalizeCode(chosenChanges.code);
            patch.code = norm;
            patch.code_normalized = norm;
          }
          await database.jewelry_items.update(conflict.entity_id, patch);
        }
      }

      // Remove superseded conflicted op only after replacing it with explicit resolution op
      await database.outbox.delete(conflictOperationId);
      await database.conflicts.update(conflictOperationId, { resolved: true });

      await enqueueOutboxOperation(
        {
          entity_id: conflict.entity_id,
          entity_type: conflict.entity_type as 'jewelry_item',
          operation_type: 'RESOLVE_CONFLICT',
          user_id: config.local_user_id,
          device_id: config.device_id,
          base_version: baseVersion,
          payload: { changes: chosenChanges },
        },
        database,
      );
    },
  );
}
