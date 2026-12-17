import type { ItemStatus, PhotoSyncStatus, SyncStatus } from '../types/domain';

export const ITEM_STATUS_LABELS: Record<ItemStatus, string> = {
  AVAILABLE: 'Disponible',
  SOLD: 'Vendida',
  RESERVED: 'Reservada',
  ARCHIVED: 'Archivada',
};

export const ITEM_STATUS_CLASSES: Record<ItemStatus, string> = {
  AVAILABLE: 'bg-[#EDF4F0] text-[#477A65] border-[#C9DED3]',
  RESERVED: 'bg-[#F8F2E4] text-[#8E6F32] border-[#E4D3AD]',
  SOLD: 'bg-[#EEF2F5] text-[#4A5F72] border-[#CFD9E2]',
  ARCHIVED: 'bg-[#F1EFE9] text-[#6E6B64] border-[#DDD8CC]',
};

export const ITEM_STATUS_DOTS: Record<ItemStatus, string> = {
  AVAILABLE: 'bg-[#477A65]',
  RESERVED: 'bg-[#B49A62]',
  SOLD: 'bg-[#4A5F72]',
  ARCHIVED: 'bg-[#8C8981]',
};

export const SYNC_STATUS_LABELS: Record<SyncStatus, string> = {
  PENDING: 'Pendiente',
  SYNCED: 'Sincronizado',
  CONFLICT: 'Conflicto',
  ERROR: 'Error',
};

export const SYNC_STATUS_CLASSES: Record<SyncStatus, string> = {
  PENDING: 'bg-[#F8F2E4] text-[#8E6F32] border-[#E4D3AD]',
  SYNCED: 'bg-[#EDF4F0] text-[#477A65] border-[#C9DED3]',
  CONFLICT: 'bg-[#FBF1F0] text-[#B85C55] border-[#E8C5C2]',
  ERROR: 'bg-[#FBF1F0] text-[#B85C55] border-[#E8C5C2]',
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
