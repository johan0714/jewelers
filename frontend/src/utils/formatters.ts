import type { ItemStatus, PhotoSyncStatus, SyncStatus } from '../types/domain';

export const ITEM_STATUS_LABELS: Record<ItemStatus, string> = {
  AVAILABLE: 'Disponible',
  SOLD: 'Vendida',
  RESERVED: 'Reservada',
  ARCHIVED: 'Archivada',
};

export const ITEM_STATUS_CLASSES: Record<ItemStatus, string> = {
  AVAILABLE: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  RESERVED: 'bg-amber-50 text-amber-800 border-amber-200',
  SOLD: 'bg-sky-50 text-sky-800 border-sky-200',
  ARCHIVED: 'bg-stone-100 text-stone-700 border-stone-200',
};

export const SYNC_STATUS_LABELS: Record<SyncStatus, string> = {
  PENDING: 'Pendiente',
  SYNCED: 'Sincronizado',
  CONFLICT: 'Conflicto',
  ERROR: 'Error',
};

export const SYNC_STATUS_CLASSES: Record<SyncStatus, string> = {
  PENDING: 'bg-amber-50 text-amber-800 border-amber-200',
  SYNCED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  CONFLICT: 'bg-rose-50 text-rose-800 border-rose-200',
  ERROR: 'bg-red-50 text-red-800 border-red-200',
};

export const PHOTO_SYNC_LABELS: Record<PhotoSyncStatus, string> = {
  PENDING: 'Pendiente local',
  THUMB_UPLOADED: 'Miniatura subida',
  SYNCED: 'Sincronizada',
  ERROR: 'Error de carga',
};

export function formatGrams(value: number, decimals = 3): string {
  return `${value.toLocaleString('es-CO', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })} g`;
}

export function formatCarats(value: number, decimals = 3): string {
  return `${value.toLocaleString('es-CO', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })} ct`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDateTime(isoUtc: string): string {
  try {
    return new Date(isoUtc).toLocaleString('es-CO', {
      dateStyle: 'short',
      timeStyle: 'short',
    });
  } catch {
    return isoUtc;
  }
}
