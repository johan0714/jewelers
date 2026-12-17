import { db, type JewelryDatabase } from '../database/dexie';
import { apiUploadPhotoVariant } from '../services/apiClient';
import type { AuthSession } from '../types/domain';

export interface PhotoSyncSummary {
  uploadedThumbs: number;
  uploadedFull: number;
  failed: number;
}

/**
 * Independent resumable photo upload pipeline:
 * 1. Only uploads photos whose parent jewelry_item is already SYNCED.
 * 2. Uploads thumbnail (300px) first -> THUMB_UPLOADED.
 * 3. Uploads full resolution (1600px) with SHA-256 verification -> SYNCED.
 * 4. NEVER deletes local Blob before server confirms full upload.
 */
export async function syncPendingPhotos(
  session: AuthSession,
  database: JewelryDatabase = db,
): Promise<PhotoSyncSummary> {
  const summary: PhotoSyncSummary = { uploadedThumbs: 0, uploadedFull: 0, failed: 0 };
  const pendingPhotos = await database.jewelry_photos
    .filter((p) => p.deleted_at === null && p.sync_status !== 'SYNCED')
    .sortBy('display_order');

  for (const photo of pendingPhotos) {
    const parent = await database.jewelry_items.get(photo.jewelry_item_id);
    if (!parent || parent.sync_status !== 'SYNCED') {
      continue; // Wait until parent jewelry item is confirmed on server
    }

    const blobs = await database.photo_blobs.get(photo.id);
    if (!blobs) continue;

    try {
      let currentStatus = photo.sync_status;
      if (currentStatus === 'PENDING' || currentStatus === 'ERROR') {
        const thumbRes = await apiUploadPhotoVariant(session, {
          photoId: photo.id,
          jewelryItemId: photo.jewelry_item_id,
          variant: 'thumb',
          fileHash: photo.file_hash,
          displayOrder: photo.display_order,
          blob: blobs.thumb_blob,
        });
        await database.jewelry_photos.update(photo.id, {
          thumbnail_key: thumbRes.photo.thumbnail_key,
          sync_status: thumbRes.photo.sync_status,
        });
        currentStatus = thumbRes.photo.sync_status;
        summary.uploadedThumbs += 1;
      }

      if (currentStatus !== 'SYNCED') {
        const fullRes = await apiUploadPhotoVariant(session, {
          photoId: photo.id,
          jewelryItemId: photo.jewelry_item_id,
          variant: 'full',
          fileHash: photo.file_hash,
          displayOrder: photo.display_order,
          blob: blobs.full_blob,
        });
        await database.jewelry_photos.update(photo.id, {
          storage_key: fullRes.photo.storage_key,
          thumbnail_key: fullRes.photo.thumbnail_key ?? photo.thumbnail_key,
          sync_status: 'SYNCED',
        });
        summary.uploadedFull += 1;
      }
    } catch {
      summary.failed += 1;
      // Preserve local Blob and mark retryable error state
      await database.jewelry_photos.update(photo.id, { sync_status: 'ERROR' });
    }
  }

  return summary;
}
