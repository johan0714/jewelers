import { db, getAppConfig, type JewelryDatabase } from '../dexie';
import { enqueueOutboxOperation } from '../../sync/outbox';
import type { JewelryPhoto, PhotoBlobRecord } from '../../types/domain';
import { generateUuid } from '../../utils/crypto';
import { processPhotoFile } from '../../utils/photoProcessor';

export interface PhotoStorageStats {
  totalActivePhotos: number;
  pendingPhotos: number;
  syncedPhotos: number;
  errorPhotos: number;
  localPhotoBytes: number;
  browserUsageBytes: number | null;
  browserQuotaBytes: number | null;
}

export async function addPhotoToItem(
  jewelryItemId: string,
  file: Blob,
  database: JewelryDatabase = db,
): Promise<JewelryPhoto> {
  const [config, activePhotos] = await Promise.all([
    getAppConfig(database),
    database.jewelry_photos
      .where('jewelry_item_id')
      .equals(jewelryItemId)
      .filter((p) => p.deleted_at === null)
      .toArray(),
  ]);

  if (activePhotos.length >= config.max_photos_per_item) {
    throw new Error(
      `Límite alcanzado: máximo ${config.max_photos_per_item} fotografías por prenda.`,
    );
  }

  const processed = await processPhotoFile(file);
  const now = new Date().toISOString();
  const photoId = generateUuid();
  const nextOrder =
    activePhotos.length === 0
      ? 0
      : Math.max(...activePhotos.map((p) => p.display_order)) + 1;

  const photoMeta: JewelryPhoto = {
    id: photoId,
    jewelry_item_id: jewelryItemId,
    storage_key: null,
    thumbnail_key: null,
    file_hash: processed.fileHash,
    file_size: processed.fileSize,
    display_order: nextOrder,
    sync_status: 'PENDING',
    created_at: now,
    deleted_at: null,
  };

  const blobRecord: PhotoBlobRecord = {
    photo_id: photoId,
    full_blob: processed.fullBlob,
    thumb_blob: processed.thumbBlob,
    size_bytes: processed.fullBlob.size + processed.thumbBlob.size,
    thumb_size_bytes: processed.thumbBlob.size,
    updated_at: now,
  };

  await database.transaction(
    'rw',
    [database.jewelry_photos, database.photo_blobs, database.outbox],
    async () => {
      await database.jewelry_photos.add(photoMeta);
      await database.photo_blobs.put(blobRecord);
      await enqueueOutboxOperation(
        {
          entity_id: photoId,
          entity_type: 'jewelry_photo',
          operation_type: 'PHOTO_META',
          user_id: config.local_user_id,
          device_id: config.device_id,
          base_version: null,
          payload: {
            photo_id: photoId,
            jewelry_item_id: jewelryItemId,
            file_hash: processed.fileHash,
            file_size: processed.fileSize,
            display_order: nextOrder,
          },
        },
        database,
      );
    },
  );

  return photoMeta;
}

export async function reorderItemPhotos(
  jewelryItemId: string,
  orderedPhotoIds: string[],
  database: JewelryDatabase = db,
): Promise<void> {
  const config = await getAppConfig(database);
  await database.transaction('rw', [database.jewelry_photos, database.outbox], async () => {
    for (let index = 0; index < orderedPhotoIds.length; index += 1) {
      await database.jewelry_photos.update(orderedPhotoIds[index], { display_order: index });
    }
    await enqueueOutboxOperation(
      {
        entity_id: jewelryItemId,
        entity_type: 'jewelry_photo',
        operation_type: 'PHOTO_META',
        user_id: config.local_user_id,
        device_id: config.device_id,
        base_version: null,
        payload: { jewelry_item_id: jewelryItemId, ordered_photo_ids: orderedPhotoIds },
      },
      database,
    );
  });
}

/**
 * Deletes an unsynced photo locally after explicit user confirmation.
 * Preserves logical deletion metadata and avoids removing already-synced remote records silently.
 */
export async function deletePhotoBeforeSync(
  photoId: string,
  database: JewelryDatabase = db,
): Promise<void> {
  const [photo, config] = await Promise.all([
    database.jewelry_photos.get(photoId),
    getAppConfig(database),
  ]);
  if (!photo) return;
  if (photo.sync_status === 'SYNCED') {
    throw new Error('Esta fotografía ya fue sincronizada con el servidor y requiere autorización administrativa para archivarse.');
  }

  const now = new Date().toISOString();
  await database.transaction(
    'rw',
    [database.jewelry_photos, database.photo_blobs, database.outbox],
    async () => {
      await database.jewelry_photos.update(photoId, { deleted_at: now });
      await database.photo_blobs.delete(photoId);
      await enqueueOutboxOperation(
        {
          entity_id: photoId,
          entity_type: 'jewelry_photo',
          operation_type: 'PHOTO_DELETE',
          user_id: config.local_user_id,
          device_id: config.device_id,
          base_version: null,
          payload: { photo_id: photoId, jewelry_item_id: photo.jewelry_item_id, deleted_at: now },
        },
        database,
      );
    },
  );
}

export async function getPhotoBlobRecord(
  photoId: string,
  database: JewelryDatabase = db,
): Promise<PhotoBlobRecord | undefined> {
  return database.photo_blobs.get(photoId);
}

export async function getPhotoStorageStats(
  database: JewelryDatabase = db,
): Promise<PhotoStorageStats> {
  const [photos, blobs] = await Promise.all([
    database.jewelry_photos.filter((p) => p.deleted_at === null).toArray(),
    database.photo_blobs.toArray(),
  ]);

  let pendingPhotos = 0;
  let syncedPhotos = 0;
  let errorPhotos = 0;
  for (const p of photos) {
    if (p.sync_status === 'SYNCED') syncedPhotos += 1;
    else if (p.sync_status === 'ERROR') errorPhotos += 1;
    else pendingPhotos += 1;
  }

  const localPhotoBytes = blobs.reduce((acc, b) => acc + b.size_bytes, 0);

  let browserUsageBytes: number | null = null;
  let browserQuotaBytes: number | null = null;
  if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.estimate === 'function') {
    try {
      const est = await navigator.storage.estimate();
      browserUsageBytes = est.usage ?? null;
      browserQuotaBytes = est.quota ?? null;
    } catch {
      // Ignore storage estimate failure
    }
  }

  return {
    totalActivePhotos: photos.length,
    pendingPhotos,
    syncedPhotos,
    errorPhotos,
    localPhotoBytes,
    browserUsageBytes,
    browserQuotaBytes,
  };
}

/**
 * Safely frees local IndexedDB space by replacing heavy full-resolution Blobs with thumbnails
 * ONLY for photos whose upload and SHA-256 verification are already confirmed (`SYNCED`).
 * NEVER touches PENDING, THUMB_UPLOADED, or ERROR photo Blobs.
 */
export async function pruneSyncedFullPhotoBlobs(
  database: JewelryDatabase = db,
): Promise<{ prunedCount: number; freedBytes: number }> {
  const syncedPhotos = await database.jewelry_photos
    .filter((p) => p.deleted_at === null && p.sync_status === 'SYNCED')
    .toArray();

  let prunedCount = 0;
  let freedBytes = 0;
  const now = new Date().toISOString();

  for (const photo of syncedPhotos) {
    const rec = await database.photo_blobs.get(photo.id);
    if (!rec) continue;
    const thumbSize =
      typeof rec.thumb_size_bytes === 'number'
        ? rec.thumb_size_bytes
        : typeof rec.thumb_blob?.size === 'number'
          ? rec.thumb_blob.size
          : 0;
    const saved = rec.size_bytes - thumbSize;
    if (saved > 0) {
      await database.photo_blobs.put({
        photo_id: photo.id,
        full_blob: rec.thumb_blob,
        thumb_blob: rec.thumb_blob,
        size_bytes: thumbSize,
        thumb_size_bytes: thumbSize,
        updated_at: now,
      });
      prunedCount += 1;
      freedBytes += saved;
    }
  }

  return { prunedCount, freedBytes };
}
