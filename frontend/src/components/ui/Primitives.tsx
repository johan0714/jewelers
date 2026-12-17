import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Loader2, X } from 'lucide-react';

type ButtonVariant = 'primary' | 'gold' | 'secondary' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md' | 'lg';

const BTN_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'bg-[#252522] text-[#FFFFFF] border border-[#252522] hover:bg-[#3B3A35] active:bg-[#1A1A18]',
  gold:
    'bg-[#B49A62] text-[#FFFFFF] border border-[#B49A62] hover:bg-[#9E8450]',
  secondary:
    'bg-[#FFFFFF] text-[#252522] border border-[#DCD6C9] hover:border-[#B49A62] hover:bg-[#FAF8F4]',
  ghost:
    'bg-transparent text-[#5E5B54] border border-transparent hover:bg-[#F1EDE4] hover:text-[#252522]',
  danger:
    'bg-[#FBF1F0] text-[#B85C55] border border-[#E8C5C2] hover:bg-[#F5E0DE]',
};

const BTN_SIZES: Record<ButtonSize, string> = {
  sm: 'px-3 py-1.5 text-xs gap-1.5',
  md: 'px-4 py-2 text-xs sm:text-sm gap-2',
  lg: 'px-5 py-2.5 text-sm gap-2',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  disabled,
  className = '',
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center rounded-lg font-medium tracking-[0.01em] transition-all duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${BTN_VARIANTS[variant]} ${BTN_SIZES[size]} ${className}`}
      {...rest}
    >
      {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
      {children}
    </button>
  );
}

export function Surface({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={`jc-surface rounded-xl ${className}`}>{children}</div>;
}

export function FieldLabel({
  htmlFor,
  children,
  required,
}: {
  htmlFor?: string;
  children: ReactNode;
  required?: boolean;
}) {
  return (
    <label
      htmlFor={htmlFor}
      className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6B64] mb-1.5"
    >
      {children}
      {required && <span className="text-[#B49A62] ml-0.5">*</span>}
    </label>
  );
}

export function PageLoader({ message = 'Cargando información...' }: { message?: string }) {
  return (
    <div className="jc-surface rounded-xl p-12 flex flex-col items-center justify-center gap-3 text-center">
      <Loader2 className="h-5 w-5 text-[#B49A62] animate-spin" />
      <p className="text-xs tracking-wide text-[#8C8981]">{message}</p>
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="jc-surface rounded-xl px-6 py-12 text-center flex flex-col items-center">
      <div className="flex h-11 w-11 items-center justify-center rounded-full border border-[#E5E0D5] bg-[#F8F6F1] text-[#B49A62] mb-3.5">
        <Icon className="h-5 w-5" />
      </div>
      <h3 className="font-display text-xl font-semibold text-[#252522]">{title}</h3>
      <p className="mt-1 max-w-md text-xs text-[#8C8981] leading-relaxed">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  danger = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#252522]/45 backdrop-blur-[2px] p-4"
    >
      <div className="animate-jc-in w-full max-w-md rounded-xl border border-[#E5E0D5] bg-white p-6 shadow-[0_20px_50px_-12px_rgba(37,37,34,0.28)] space-y-4">
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-display text-xl font-semibold text-[#252522] leading-snug">{title}</h3>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cerrar"
            className="text-[#8C8981] hover:text-[#252522] p-1"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="text-xs sm:text-sm text-[#5E5B54] leading-relaxed">{description}</p>
        <div className="flex justify-end gap-2 pt-2 border-t border-[#EFECE4]">
          <Button variant="secondary" size="sm" onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} size="sm" onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function LightboxModal({
  open,
  title,
  subtitle,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#252522]/85 backdrop-blur-sm p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-jc-in relative max-w-4xl w-full rounded-xl overflow-hidden bg-[#1D1D1A] border border-[#3B3A35] shadow-2xl"
      >
        <div className="flex items-center justify-between px-5 py-3 border-b border-[#34332E] text-white">
          <div>
            <p className="font-mono text-xs font-semibold tracking-wider text-[#D5C39A]">{title}</p>
            {subtitle && <p className="text-[11px] text-[#A8A49B]">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar vista ampliada"
            className="rounded-lg p-1.5 text-[#D5C39A] hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex items-center justify-center p-4 max-h-[80vh] overflow-auto">
          {children}
        </div>
      </div>
    </div>
  );
}
