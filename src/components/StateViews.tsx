import { AlertCircle, CheckCircle2, RefreshCw } from 'lucide-react';
import type { ReactNode } from 'react';

export function LoadingRows({ rows = 6 }: { rows?: number }) {
  return (
    <div className="bg-white border border-stone-200 rounded-xl divide-y divide-stone-100" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, idx) => (
        <div key={idx} className="px-4 py-3.5 flex items-center justify-between gap-4">
          <div className="space-y-2 flex-1">
            <div className="h-4 w-48 max-w-[65%] bg-stone-200/75 rounded animate-pulse" />
            <div className="h-3 w-32 max-w-[40%] bg-stone-100 rounded animate-pulse" />
          </div>
          <div className="h-4 w-16 bg-stone-100 rounded animate-pulse shrink-0" />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="bg-white border border-stone-200 rounded-xl px-6 py-12 text-center">
      <h3 className="text-base font-semibold text-stone-900 mb-1.5">{title}</h3>
      <p className="text-sm text-stone-500 max-w-md mx-auto leading-relaxed">{description}</p>
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}

export function ErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="bg-red-50 border border-red-200 rounded-xl px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-red-900"
    >
      <div className="flex items-start gap-2.5">
        <AlertCircle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
        <p className="text-sm leading-snug">{message}</p>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="min-h-[44px] px-3.5 py-2 text-xs font-medium rounded-lg border border-red-300 bg-white text-red-800 hover:bg-red-50 inline-flex items-center gap-1.5 self-start sm:self-auto shrink-0 whitespace-nowrap"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Retry</span>
        </button>
      )}
    </div>
  );
}

export function SuccessBanner({ message }: { message: string }) {
  return (
    <div
      role="status"
      className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 flex items-center gap-2.5 text-emerald-900"
    >
      <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" aria-hidden="true" />
      <p className="text-sm leading-snug">{message}</p>
    </div>
  );
}
