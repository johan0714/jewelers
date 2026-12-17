import { useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Camera, ImagePlus, Trash2 } from 'lucide-react';
import { PhotoBlobImage } from '../../components/StatusBadges';
import {
  addPhotoToItem,
  deletePhotoBeforeSync,
  reorderItemPhotos,
} from '../../database/repositories/photoRepository';
import type { JewelryPhoto } from '../../types/domain';
import { formatBytes, PHOTO_SYNC_LABELS } from '../../utils/formatters';

export interface StagedPhotoFile {
  tempId: string;
  file: File;
  previewUrl: string;
}

interface PhotoManagerProps {
  mode: 'staged' | 'persisted';
  jewelryItemId?: string;
  maxPhotos: number;
  // For staged mode (during creation)
  stagedFiles?: StagedPhotoFile[];
  onStagedChange?: (next: StagedPhotoFile[]) => void;
  // For persisted mode (during edit/detail)
  persistedPhotos?: JewelryPhoto[];
  onPersistedChange?: () => Promise<void>;
}

export function PhotoManager({
  mode,
  jewelryItemId,
  maxPhotos,
  stagedFiles = [],
  onStagedChange,
  persistedPhotos = [],
  onPersistedChange,
}: PhotoManagerProps) {
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const currentCount = mode === 'staged' ? stagedFiles.length : persistedPhotos.length;
  const remaining = Math.max(0, maxPhotos - currentCount);

  async function handleFilesSelected(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setError(null);

    const files = Array.from(fileList);
    if (files.length > remaining) {
      setError(`Solo puedes agregar ${remaining} fotografía(s) más (máximo ${maxPhotos} por prenda).`);
    }
    const accepted = files.slice(0, remaining);
    if (accepted.length === 0) return;

    if (mode === 'staged' && onStagedChange) {
      const additions: StagedPhotoFile[] = accepted.map((file) => ({
        tempId: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        file,
        previewUrl: URL.createObjectURL(file),
      }));
      onStagedChange([...stagedFiles, ...additions]);
      return;
    }

    if (mode === 'persisted' && jewelryItemId) {
      setBusy(true);
      try {
        for (const file of accepted) {
          await addPhotoToItem(jewelryItemId, file);
        }
        if (onPersistedChange) await onPersistedChange();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error al procesar fotografía.');
      } finally {
        setBusy(false);
      }
    }
  }

  function moveStaged(index: number, direction: -1 | 1) {
    if (!onStagedChange) return;
    const target = index + direction;
    if (target < 0 || target >= stagedFiles.length) return;
    const copy = [...stagedFiles];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    onStagedChange(copy);
  }

  function removeStaged(index: number) {
    if (!onStagedChange) return;
    if (!window.confirm('¿Eliminar esta fotografía antes de guardar?')) return;
    const copy = [...stagedFiles];
    const [removed] = copy.splice(index, 1);
    if (removed) URL.revokeObjectURL(removed.previewUrl);
    onStagedChange(copy);
  }

  async function movePersisted(index: number, direction: -1 | 1) {
    if (!jewelryItemId) return;
    const target = index + direction;
    if (target < 0 || target >= persistedPhotos.length) return;
    setBusy(true);
    setError(null);
    try {
      const ids = persistedPhotos.map((p) => p.id);
      const [moved] = ids.splice(index, 1);
      ids.splice(target, 0, moved);
      await reorderItemPhotos(jewelryItemId, ids);
      if (onPersistedChange) await onPersistedChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo reordenar las fotografías.');
    } finally {
      setBusy(false);
    }
  }

  async function removePersisted(photo: JewelryPhoto) {
    if (
      !window.confirm(
        '¿Confirmas eliminar esta fotografía local antes de sincronizar? Esta acción quitará el archivo local.',
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await deletePhotoBeforeSync(photo.id);
      if (onPersistedChange) await onPersistedChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar la fotografía.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-[#1e242b]">
            Fotografías ({currentCount} / {maxPhotos})
          </h3>
          <p className="text-xs text-[#5b6470]">
            Compresión automática WebP (máx. 1600 px) y miniatura 300 px con verificación SHA-256.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              void handleFilesSelected(e.target.files);
              e.target.value = '';
            }}
          />
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              void handleFilesSelected(e.target.files);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            disabled={busy || remaining === 0}
            onClick={() => cameraInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#9a7b3e] px-3 py-2 text-xs font-semibold text-white hover:bg-[#7d622e] disabled:opacity-50"
          >
            <Camera className="h-4 w-4" />
            Tomar foto
          </button>
          <button
            type="button"
            disabled={busy || remaining === 0}
            onClick={() => galleryInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#d6d3cc] bg-white px-3 py-2 text-xs font-semibold text-[#1e242b] hover:bg-[#faf9f7] disabled:opacity-50"
          >
            <ImagePlus className="h-4 w-4" />
            Galería
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
          {error}
        </div>
      )}

      {busy && (
        <div className="text-xs text-[#7d622e] font-medium">Procesando y guardando fotografía en IndexedDB...</div>
      )}

      {/* Thumbnails grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
        {mode === 'staged' &&
          stagedFiles.map((item, idx) => (
            <div
              key={item.tempId}
              className="rounded-xl border border-[#e7e5e0] bg-[#faf9f7] overflow-hidden flex flex-col"
            >
              <div className="relative aspect-square bg-[#eceae4]">
                <img src={item.previewUrl} alt={`Foto ${idx + 1}`} className="h-full w-full object-cover" />
                {idx === 0 && (
                  <span className="absolute top-1.5 left-1.5 rounded bg-[#1e242b]/85 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                    Portada
                  </span>
                )}
              </div>
              <div className="p-2 text-[11px] space-y-1.5">
                <div className="flex justify-between text-[#5b6470]">
                  <span>Lista para guardar</span>
                  <span>{formatBytes(item.file.size)}</span>
                </div>
                <div className="flex items-center justify-between gap-1">
                  <div className="flex gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveStaged(idx, -1)}
                      aria-label="Mover izquierda"
                      className="rounded border border-[#d6d3cc] bg-white p-1 disabled:opacity-40"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === stagedFiles.length - 1}
                      onClick={() => moveStaged(idx, 1)}
                      aria-label="Mover derecha"
                      className="rounded border border-[#d6d3cc] bg-white p-1 disabled:opacity-40"
                    >
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeStaged(idx)}
                    aria-label="Eliminar fotografía"
                    className="rounded border border-rose-200 bg-rose-50 p-1 text-rose-700 hover:bg-rose-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}

        {mode === 'persisted' &&
          persistedPhotos.map((photo, idx) => (
            <div
              key={photo.id}
              className="rounded-xl border border-[#e7e5e0] bg-[#faf9f7] overflow-hidden flex flex-col"
            >
              <div className="relative aspect-square bg-[#eceae4]">
                <PhotoBlobImage photoId={photo.id} variant="thumb" alt={`Fotografía ${idx + 1}`} />
                {idx === 0 && (
                  <span className="absolute top-1.5 left-1.5 rounded bg-[#1e242b]/85 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                    Portada
                  </span>
                )}
              </div>
              <div className="p-2 text-[11px] space-y-1.5">
                <div className="flex justify-between text-[#5b6470]">
                  <span className="truncate">{PHOTO_SYNC_LABELS[photo.sync_status]}</span>
                  <span>{formatBytes(photo.file_size)}</span>
                </div>
                <div className="flex items-center justify-between gap-1">
                  <div className="flex gap-1">
                    <button
                      type="button"
                      disabled={busy || idx === 0}
                      onClick={() => void movePersisted(idx, -1)}
                      aria-label="Mover izquierda"
                      className="rounded border border-[#d6d3cc] bg-white p-1 disabled:opacity-40"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={busy || idx === persistedPhotos.length - 1}
                      onClick={() => void movePersisted(idx, 1)}
                      aria-label="Mover derecha"
                      className="rounded border border-[#d6d3cc] bg-white p-1 disabled:opacity-40"
                    >
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  {photo.sync_status !== 'SYNCED' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void removePersisted(photo)}
                      aria-label="Eliminar fotografía local"
                      className="rounded border border-rose-200 bg-rose-50 p-1 text-rose-700 hover:bg-rose-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}

        {currentCount === 0 && (
          <div className="col-span-full rounded-xl border border-dashed border-[#d6d3cc] bg-[#faf9f7] p-6 text-center text-xs text-[#5b6470]">
            Sin fotografías aún. Usa <strong>Tomar foto</strong> o <strong>Galería</strong> para adjuntar hasta {maxPhotos} imágenes.
          </div>
        )}
      </div>
    </div>
  );
}
