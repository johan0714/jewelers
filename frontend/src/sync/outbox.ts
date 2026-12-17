import { db, type JewelryDatabase } from '../database/dexie';
import type {
  OutboxEntityType,
  OutboxOperation,
  OutboxOperationType,
} from '../types/domain';
import { generateUuid } from '../utils/crypto';

export interface EnqueueOperationInput {
  entity_id: string;
  entity_type: OutboxEntityType;
  operation_type: OutboxOperationType;
  user_id: string;
  device_id: string;
  base_version: number | null;
  payload: Record<string, unknown>;
}

/**
 * Registers a persistent idempotent operation in the local Outbox.
 * Pending operations are NEVER deleted before explicit server confirmation (Phase 2).
 */
export async function enqueueOutboxOperation(
  input: EnqueueOperationInput,
  database: JewelryDatabase = db,
): Promise<OutboxOperation> {
  const op: OutboxOperation = {
    operation_id: generateUuid(),
    entity_id: input.entity_id,
    entity_type: input.entity_type,
    operation_type: input.operation_type,
    user_id: input.user_id,
    device_id: input.device_id,
    base_version: input.base_version,
    payload: input.payload,
    created_at: new Date().toISOString(),
    sync_status: 'PENDING',
    retry_count: 0,
    last_error: null,
  };
  await database.outbox.add(op);
  return op;
}

export async function getOutboxStats(database: JewelryDatabase = db): Promise<{
  pending: number;
  conflict: number;
  error: number;
  totalUnsynced: number;
}> {
  const all = await database.outbox.toArray();
  let pending = 0;
  let conflict = 0;
  let error = 0;
  for (const op of all) {
    if (op.sync_status === 'PENDING') pending += 1;
    else if (op.sync_status === 'CONFLICT') conflict += 1;
    else if (op.sync_status === 'ERROR') error += 1;
  }
  return {
    pending,
    conflict,
    error,
    totalUnsynced: pending + conflict + error,
  };
}

export async function listPendingOutboxOperations(
  database: JewelryDatabase = db,
): Promise<OutboxOperation[]> {
  return database.outbox.orderBy('created_at').toArray();
}
