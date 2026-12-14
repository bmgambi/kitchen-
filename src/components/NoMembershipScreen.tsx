import { LogOut, RefreshCw, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../lib/auth';

export function NoMembershipScreen() {
  const { email, signOut, reloadMembership } = useAuth();
  const [checking, setChecking] = useState(false);

  const handleRetry = async () => {
    setChecking(true);
    try {
      await reloadMembership();
    } finally {
      setChecking(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#F8F8F7] text-stone-900 flex items-center justify-center p-6">
      <section className="w-full max-w-md bg-white border border-stone-200 rounded-xl p-6 sm:p-8">
        <div className="flex items-center gap-3 text-stone-800 mb-3">
          <ShieldAlert className="w-6 h-6 shrink-0 text-amber-700" aria-hidden="true" />
          <h1 className="text-xl font-semibold tracking-tight text-stone-900">
            Account Not Linked
          </h1>
        </div>

        <p className="text-sm leading-relaxed text-stone-700 mb-2">
          Your account is not linked to a business. Contact the owner.
        </p>

        {email && (
          <p className="text-xs text-stone-500 mb-6">
            Signed in as <span className="font-mono text-stone-700">{email}</span>
          </p>
        )}

        <div className="flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            onClick={() => void handleRetry()}
            disabled={checking}
            className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg border border-stone-300 bg-white text-stone-800 hover:bg-stone-50 active:scale-[0.99] transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{checking ? 'Checking...' : 'Check Again'}</span>
          </button>

          <button
            type="button"
            onClick={() => void signOut()}
            className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-stone-900 text-white hover:bg-stone-800 active:scale-[0.99] transition-colors"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>
      </section>
    </main>
  );
}
