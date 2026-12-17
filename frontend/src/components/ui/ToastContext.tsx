import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export type ToastTone = 'success' | 'error' | 'info';

interface ToastItem {
  id: string;
  tone: ToastTone;
  title: string;
  description?: string;
}

interface ToastContextValue {
  notify: (toast: Omit<ToastItem, 'id'>) => void;
}

const ToastContext = createContext<ToastContextValue>({
  notify: () => {},
});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (toast: Omit<ToastItem, 'id'>) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
      window.setTimeout(() => dismiss(id), 4200);
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={{ notify }}>
      {children}
      <div
        aria-live="polite"
        className="no-print fixed bottom-20 lg:bottom-6 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className="animate-jc-in pointer-events-auto flex items-start gap-3 rounded-lg border border-[#E5E0D5] bg-white px-4 py-3 shadow-[0_12px_32px_-8px_rgba(37,37,34,0.16)]"
          >
            {t.tone === 'success' && (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#477A65] mt-0.5" />
            )}
            {t.tone === 'error' && (
              <AlertCircle className="h-4 w-4 shrink-0 text-[#B85C55] mt-0.5" />
            )}
            {t.tone === 'info' && <Info className="h-4 w-4 shrink-0 text-[#B49A62] mt-0.5" />}
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold text-[#252522]">{t.title}</p>
              {t.description && (
                <p className="text-[11px] text-[#8C8981] mt-0.5 leading-relaxed">{t.description}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              aria-label="Cerrar notificación"
              className="text-[#8C8981] hover:text-[#252522] p-0.5"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}
