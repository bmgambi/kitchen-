import { formatRoleLabel, useAuth } from '../lib/auth';

export function SettingsPage() {
  const { orgSettings, email, role, isLocalMode, permissions } = useAuth();
  const sortedPermissions = Array.from(permissions).sort((a, b) => a.localeCompare(b));

  const cutoffHour = orgSettings?.business_day_cutoff_hour ?? 0;
  const formattedCutoff = `${String(cutoffHour).padStart(2, '0')}:00`;

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">
          Settings
        </h1>
        <p className="text-sm text-stone-500 mt-0.5">
          Business configuration and your signed-in account permissions (read-only).
        </p>
      </div>

      {/* Business Settings */}
      <section className="bg-white border border-stone-200 rounded-xl divide-y divide-stone-100">
        <div className="px-5 py-3.5 bg-stone-50/70">
          <h2 className="text-sm font-semibold text-stone-900">Business details</h2>
        </div>

        <dl className="divide-y divide-stone-100 text-sm">
          <div className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
            <dt className="text-stone-500">Business name</dt>
            <dd className="font-medium text-stone-900">
              {orgSettings?.business_name ?? '—'}
            </dd>
          </div>
          <div className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
            <dt className="text-stone-500">Currency</dt>
            <dd className="font-mono font-medium text-stone-900">
              {orgSettings?.currency_code ?? '—'}
            </dd>
          </div>
          <div className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
            <dt className="text-stone-500">Timezone</dt>
            <dd className="font-mono text-stone-900">
              {orgSettings?.timezone ?? '—'}
            </dd>
          </div>
          <div className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
            <dt className="text-stone-500">Business-day cutoff hour</dt>
            <dd className="font-mono text-stone-900">
              {formattedCutoff} (hour {cutoffHour})
            </dd>
          </div>
        </dl>
      </section>

      {/* Signed-in Role & Permissions */}
      <section className="bg-white border border-stone-200 rounded-xl divide-y divide-stone-100">
        <div className="px-5 py-3.5 bg-stone-50/70">
          <h2 className="text-sm font-semibold text-stone-900">Account & permissions</h2>
        </div>

        <dl className="divide-y divide-stone-100 text-sm">
          <div className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
            <dt className="text-stone-500">
              {isLocalMode ? 'Workspace mode' : 'Signed-in email'}
            </dt>
            <dd className="font-mono text-stone-900">
              {isLocalMode ? 'Local browser storage (login off)' : email ?? '—'}
            </dd>
          </div>
          <div className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
            <dt className="text-stone-500">Role</dt>
            <dd className="font-medium text-stone-900">{formatRoleLabel(role)}</dd>
          </div>
          <div className="px-5 py-4 space-y-2">
            <dt className="text-stone-500">Permissions</dt>
            <dd>
              {sortedPermissions.length === 0 ? (
                <span className="text-stone-500">No permissions assigned</span>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {sortedPermissions.map((perm) => (
                    <span
                      key={perm}
                      className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-mono bg-stone-100 text-stone-800 border border-stone-200"
                    >
                      {perm}
                    </span>
                  ))}
                </div>
              )}
            </dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
