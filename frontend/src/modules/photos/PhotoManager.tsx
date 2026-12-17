import { useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Camera, ImagePlus, Trash2 } from 'lucide-react';
import { PhotoBlobImage } from '../../components/StatusBadges';
import { Button, ConfirmModal } from '../../components/ui/Primitives';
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
  stagedFiles?: StagedPhotoFile[];
  onStagedChange?: (next: StagedPhotoFile[]) => void;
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
  const [pendingDelete, setPendingDelete] = useState<
    | { kind: 'staged'; index: number }
    | { kind: 'persisted'; photo: JewelryPhoto }
    | null
  >(null);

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

  async function confirmRemoval() {
    if (!pendingDelete) return;
    if (pendingDelete.kind === 'staged' && onStagedChange) {
      const copy = [...stagedFiles];
      const [removed] = copy.splice(pendingDelete.index, 1);
      if (removed) URL.revokeObjectURL(removed.previewUrl);
      onStagedChange(copy);
      setPendingDelete(null);
      return;
    }

    if (pendingDelete.kind === 'persisted') {
      setBusy(true);
      setError(null);
      try {
        await deletePhotoBeforeSync(pendingDelete.photo.id);
        if (onPersistedChange) await onPersistedChange();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'No se pudo eliminar la fotografía.');
      } finally {
        setBusy(false);
        setPendingDelete(null);
      }
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="font-display text-lg font-semibold text-[#252522]">
              Fotografías de la pieza
            </h3>
            <span className="rounded-full border border-[#E5E0D5] bg-[#FAF8F4] px-2 py-0.5 text-[11px] font-mono text-[#5E5B54] tabular-nums">
              {currentCount} / {maxPhotos}
            </span>
          </div>
          <p className="text-[11px] text-[#8C8981] mt-0.5">
            Compresión automática WebP (1600 px) y miniatura (300 px) con huella SHA-256.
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
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={busy || remaining === 0}
            onClick={() => cameraInputRef.current?.click()}
          >
            <Camera className="h-3.5 w-3.5 text-[#D5C39A]" />
            Tomar foto
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy || remaining === 0}
            onClick={() => galleryInputRef.current?.click()}
          >
            <ImagePlus className="h-3.5 w-3.5 text-[#B49A62]" />
            Galería
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-[#E8C5C2] bg-[#FBF1F0] px-3 py-2 text-xs text-[#B85C55]">
          {error}
        </div>
      )}

      {busy && (
        <p className="text-xs font-medium text-[#8E6F32]">
          Optimizando y guardando fotografía localmente...
        </p>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
        {mode === 'staged' &&
          stagedFiles.map((item, idx) => (
            <div
              key={item.tempId}
              className="rounded-xl border border-[#E5E0D5] bg-[#FAF8F4] overflow-hidden flex flex-col"
            >
              <div className="relative aspect-square bg-[#F1EDE4]">
                <img src={item.previewUrl} alt={`Foto ${idx + 1}`} className="h-full w-full object-cover" />
                {idx === 0 && (
                  <span className="absolute top-2 left-2 rounded-md bg-[#252522]/85 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-[#D5C39A]">
                    Portada
                  </span>
                )}
              </div>
              <div className="p-2 text-[10.5px] space-y-1.5 bg-white border-t border-[#EFECE4]">
                <div className="flex justify-between text-[#8C8981] tabular-nums">
                  <span>Lista</span>
                  <span className="font-mono">{formatBytes(item.file.size)}</span>
                </div>
                <div className="flex items-center justify-between gap-1">
                  <div className="flex gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveStaged(idx, -1)}
                      aria-label="Mover izquierda"
                      className="rounded border border-[#E5E0D5] bg-[#FAF8F4] p-1 text-[#252522] hover:border-[#B49A62] disabled:opacity-35"
                    >
                      <ArrowLeft className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === stagedFiles.length - 1}
                      onClick={() => moveStaged(idx, 1)}
                      aria-label="Mover derecha"
                      className="rounded border border-[#E5E0D5] bg-[#FAF8F4] p-1 text-[#252522] hover:border-[#B49A62] disabled:opacity-35"
                    >
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPendingDelete({ kind: 'staged', index: idx })}
                    aria-label="Eliminar fotografía"
                    className="rounded border border-[#E8C5C2] bg-[#FBF1F0] p-1 text-[#B85C55] hover:bg-[#F5E0DE]"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            </div>
          ))}

        {mode === 'persisted' &&
          persistedPhotos.map((photo, idx) => (
            <div
              key={photo.id}
              className="rounded-xl border border-[#E5E0D5] bg-[#FAF8F4] overflow-hidden flex flex-col"
            >
              <div className="relative aspect-square bg-[#F1EDE4]">
                <PhotoBlobImage photoId={photo.id} variant="thumb" alt={`Fotografía ${idx + 1}`} />
                {idx === 0 && (
                  <span className="absolute top-2 left-2 rounded-md bg-[#252522]/85 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-[#D5C39A]">
                    Portada
                  </span>
                )}
              </div>
              <div className="p-2 text-[10.5px] space-y-1.5 bg-white border-t border-[#EFECE4]">
                <div className="flex justify-between gap-1 text-[#8C8981] tabular-nums">
                  <span className="truncate">{PHOTO_SYNC_LABELS[photo.sync_status]}</span>
                  <span className="font-mono shrink-0">{formatBytes(photo.file_size)}</span>
                </div>
                <div className="flex items-center justify-between gap-1">
                  <div className="flex gap-1">
                    <button
                      type="button"
                      disabled={busy || idx === 0}
                      onClick={() => void movePersisted(idx, -1)}
                      aria-label="Mover izquierda"
                      className="rounded border border-[#E5E0D5] bg-[#FAF8F4] p-1 text-[#252522] hover:border-[#B49A62] disabled:opacity-35"
                    >
                      <ArrowLeft className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={busy || idx === persistedPhotos.length - 1}
                      onClick={() => void movePersisted(idx, 1)}
                      aria-label="Mover derecha"
                      className="rounded border border-[#E5E0D5] bg-[#FAF8F4] p-1 text-[#252522] hover:border-[#B49A62] disabled:opacity-35"
                    >
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                  {photo.sync_status !== 'SYNCED' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setPendingDelete({ kind: 'persisted', photo })}
                      aria-label="Eliminar fotografía local"
                      className="rounded border border-[#E8C5C2] bg-[#FBF1F0] p-1 text-[#B85C55] hover:bg-[#F5E0DE]"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}

        {currentCount === 0 && (
          <div className="col-span-full rounded-xl border border-dashed border-[#D5C39A] bg-[#FAF8F4] px-6 py-8 text-center">
            <Camera className="h-5 w-5 text-[#B49A62] mx-auto mb-2" />
            <p className="text-xs font-medium text-[#252522]">Sin fotografías adjuntas todavía</p>
            <p className="text-[11px] text-[#8C8981] mt-0.5">
              Captura directamente desde la cámara o selecciona imágenes desde la galería (máx. {maxPhotos}).
            </p>
          </div>
        )}
      </div>

      <ConfirmModal
        open={pendingDelete !== null}
        title="Eliminar fotografía local"
        description="¿Confirmas que deseas eliminar esta fotografía antes de sincronizar? Esta acción retirará el archivo local de la galería de la pieza."
        confirmLabel="Sí, eliminar"
        danger
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => void confirmRemoval()}
      />
    </div>
  );
}
