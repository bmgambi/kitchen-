import { AlertTriangle } from 'lucide-react';

export function NotConfiguredScreen() {
  return (
    <main className="min-h-screen bg-[#F8F8F7] text-stone-900 flex items-center justify-center p-6">
      <section className="w-full max-w-lg bg-white border border-stone-200 rounded-xl p-6 sm:p-8">
        <div className="flex items-center gap-3 text-amber-800 mb-4">
          <AlertTriangle className="w-6 h-6 shrink-0" aria-hidden="true" />
          <h1 className="text-xl font-semibold tracking-tight text-stone-900">
            App is not configured
          </h1>
        </div>
        <p className="text-sm leading-relaxed text-stone-600 mb-4">
          StockLedger Kitchen cannot connect to its database because the required public environment variables are missing.
        </p>
        <div className="bg-stone-50 border border-stone-200 rounded-lg p-4 text-xs font-mono text-stone-700 space-y-1.5">
          <div>VITE_SUPABASE_URL</div>
          <div>VITE_SUPABASE_ANON_KEY</div>
        </div>
        <p className="text-xs text-stone-500 mt-4 leading-relaxed">
          Provide both variables in your build environment and redeploy the site. Never expose a service-role key in browser configuration.
        </p>
      </section>
    </main>
  );
}
