import { useEffect, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { getPhotoBlobRecord } from '../database/repositories/photoRepository';
import type { ItemStatus, SyncStatus } from '../types/domain';
import {
  ITEM_STATUS_CLASSES,
  ITEM_STATUS_LABELS,
  SYNC_STATUS_CLASSES,
  SYNC_STATUS_LABELS,
} from '../utils/formatters';

export function ItemStatusBadge({ status }: { status: ItemStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${ITEM_STATUS_CLASSES[status]}`}
    >
      {ITEM_STATUS_LABELS[status]}
    </span>
  );
}

export function SyncStatusBadge({ status }: { status: SyncStatus }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${SYNC_STATUS_CLASSES[status]}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {SYNC_STATUS_LABELS[status]}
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
      <div className="flex h-full w-full items-center justify-center bg-[#f3f1ec] text-[#8d8a82]">
        <ImageIcon className="h-5 w-5" />
      </div>
    );
  }

  return <img src={src} alt={alt} className={className} loading="lazy" />;
}
