import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Gem,
  RefreshCw,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { getPhotoBlobRecord } from '../database/repositories/photoRepository';
import type { ItemStatus, SyncStatus } from '../types/domain';
import {
  ITEM_STATUS_CLASSES,
  ITEM_STATUS_DOTS,
  ITEM_STATUS_LABELS,
  SYNC_STATUS_CLASSES,
  SYNC_STATUS_LABELS,
} from '../utils/formatters';

export function ItemStatusBadge({ status }: { status: ItemStatus }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-[0.01em] ${ITEM_STATUS_CLASSES[status]}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${ITEM_STATUS_DOTS[status]}`} />
      {ITEM_STATUS_LABELS[status]}
    </span>
  );
}

export function SyncStatusBadge({ status }: { status: SyncStatus }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${SYNC_STATUS_CLASSES[status]}`}
    >
      {status === 'SYNCED' && <CheckCircle2 className="h-3 w-3" />}
      {status === 'PENDING' && <Clock className="h-3 w-3" />}
      {(status === 'CONFLICT' || status === 'ERROR') && <AlertTriangle className="h-3 w-3" />}
      {SYNC_STATUS_LABELS[status]}
    </span>
  );
}

/**
 * Refined, honest indicator covering all 7 required offline/sync states:
 * En línea, Sin conexión, Pendiente, Sincronizando, Sincronizado, Conflicto, Error.
 */
export function ConnectionSyncPill({
  isOnline,
  syncing,
  pending,
  conflict,
  error,
  revoked,
  connectedToServer,
}: {
  isOnline: boolean;
  syncing: boolean;
  pending: number;
  conflict: number;
  error: number;
  revoked: boolean;
  connectedToServer: boolean;
}) {
  if (syncing) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D5C39A] bg-[#F5F0E3] px-2.5 py-1 text-[11px] font-medium text-[#7D6534]">
        <RefreshCw className="h-3 w-3 animate-spin" />
        <span>Sincronizando</span>
      </span>
    );
  }

  if (revoked || conflict > 0 || error > 0) {
    const label = revoked
      ? 'Dispositivo revocado'
      : conflict > 0
        ? `${conflict} conflicto${conflict === 1 ? '' : 's'}`
        : `${error} error${error === 1 ? '' : 'es'} de sync`;
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E8C5C2] bg-[#FBF1F0] px-2.5 py-1 text-[11px] font-medium text-[#B85C55]">
        <AlertTriangle className="h-3 w-3" />
        <span>{label}</span>
      </span>
    );
  }

  if (!isOnline) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E4D3AD] bg-[#F8F2E4] px-2.5 py-1 text-[11px] font-medium text-[#8E6F32]">
        <WifiOff className="h-3 w-3" />
        <span>Sin conexión{pending > 0 ? ` · ${pending} pend.` : ''}</span>
      </span>
    );
  }

  if (pending > 0) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E4D3AD] bg-[#F8F2E4] px-2.5 py-1 text-[11px] font-medium text-[#8E6F32]">
        <Clock className="h-3 w-3" />
        <span>
          En línea · {pending} pendiente{pending === 1 ? '' : 's'}
        </span>
      </span>
    );
  }

  if (connectedToServer) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#C9DED3] bg-[#EDF4F0] px-2.5 py-1 text-[11px] font-medium text-[#477A65]">
        <Wifi className="h-3 w-3" />
        <span>En línea · Sincronizado</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E0D5] bg-[#F8F6F1] px-2.5 py-1 text-[11px] font-medium text-[#6E6B64]">
      <Wifi className="h-3 w-3 text-[#477A65]" />
      <span>En línea · Modo local</span>
    </span>
  );
}

export function PhotoBlobImage({
  photoId,
  variant = 'thumb',
  alt,
  className = 'h-full w-full object-cover',
}: {
  photoId: string | null;
  variant?: 'thumb' | 'full';
  alt: string;
  className?: string;
}) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;

    if (!photoId) {
      setSrc(null);
      return;
    }

    getPhotoBlobRecord(photoId)
      .then((rec) => {
        if (!active || !rec) return;
        const blob = variant === 'full' ? rec.full_blob : rec.thumb_blob;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      })
      .catch(() => {
        if (active) setSrc(null);
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [photoId, variant]);

  if (!src) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#F3F0E9] text-[#C4BCB0]">
        <Gem className="h-4 w-4 stroke-[1.5]" />
      </div>
    );
  }

  return <img src={src} alt={alt} className={className} loading="lazy" />;
}
