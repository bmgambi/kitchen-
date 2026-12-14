import { X } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';

interface SheetModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  maxWidthClass?: string;
}

export function SheetModal({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidthClass = 'sm:max-w-lg',
}: SheetModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-stone-900/45 backdrop-blur-[1px] sm:p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sheet-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className={`w-full ${maxWidthClass} bg-white border border-stone-200 rounded-t-2xl sm:rounded-xl shadow-lg max-h-[92dvh] flex flex-col overflow-hidden`}
      >
        <div className="px-5 py-4 border-b border-stone-200 flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2 id="sheet-modal-title" className="text-base font-semibold text-stone-900 truncate">
              {title}
            </h2>
            {subtitle && (
              <p className="text-xs text-stone-500 mt-0.5 truncate">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="min-h-[44px] min-w-[44px] -mr-2 -my-1.5 inline-flex items-center justify-center rounded-lg text-stone-500 hover:text-stone-900 hover:bg-stone-100 transition-colors shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex-1">{children}</div>
      </div>
    </div>
  );
}
