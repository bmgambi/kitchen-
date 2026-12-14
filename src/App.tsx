import { type ReactNode } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { NoMembershipScreen } from './components/NoMembershipScreen';
import { NotConfiguredScreen } from './components/NotConfiguredScreen';
import { EmptyState, ErrorBanner, LoadingRows } from './components/StateViews';
import { AUTH_DISABLED, AuthProvider, useAuth } from './lib/auth';
import { isSupabaseConfigured } from './lib/supabase';
import { CostsPage } from './pages/CostsPage';
import { ExportsPage } from './pages/ExportsPage';
import { IngredientsPage } from './pages/IngredientsPage';
import { LoginPage } from './pages/LoginPage';
import { MenuPage } from './pages/MenuPage';
import { RecipeEditorPage } from './pages/RecipeEditorPage';
import { SettingsPage } from './pages/SettingsPage';

function PermissionGate({
  allowed,
  children,
}: {
  allowed: boolean;
  children: ReactNode;
}) {
  if (!allowed) {
    return (
      <EmptyState
        title="Access restricted"
        description="Your current role does not include permission to open this section."
      />
    );
  }
  return <>{children}</>;
}

function AuthenticatedRoutes() {
  const { can } = useAuth();

  // Default landing page: Menu if the user has menu.edit, otherwise Ingredients
  const defaultRoute =
    can('menu.edit') && can('menu.view')
      ? '/menu'
      : can('items.view')
        ? '/ingredients'
        : can('menu.view')
          ? '/menu'
          : can('export.kitchen')
            ? '/print'
            : can('costs.view')
              ? '/costs'
              : '/settings';

  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<Navigate to={defaultRoute} replace />} />
        <Route
          path="/ingredients"
          element={
            <PermissionGate allowed={can('items.view')}>
              <IngredientsPage />
            </PermissionGate>
          }
        />
        <Route
          path="/menu"
          element={
            <PermissionGate allowed={can('menu.view')}>
              <MenuPage />
            </PermissionGate>
          }
        />
        <Route
          path="/recipes/dish/:menuItemId"
          element={
            <PermissionGate allowed={can('recipes.view')}>
              <RecipeEditorPage />
            </PermissionGate>
          }
        />
        <Route
          path="/print"
          element={
            <PermissionGate allowed={can('export.kitchen')}>
              <ExportsPage />
            </PermissionGate>
          }
        />
        <Route
          path="/costs"
          element={
            <PermissionGate allowed={can('costs.view')}>
              <CostsPage />
            </PermissionGate>
          }
        />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to={defaultRoute} replace />} />
      </Routes>
    </AppShell>
  );
}

function AppContent() {
  const { status, authError, reloadMembership, signOut } = useAuth();

  if (status === 'loading') {
    return (
      <main className="min-h-screen bg-[#F8F8F7] flex items-center justify-center p-6">
        <div className="w-full max-w-md space-y-3">
          <p className="text-sm font-medium text-stone-600 text-center">
            Loading StockLedger Kitchen...
          </p>
          <LoadingRows rows={3} />
        </div>
      </main>
    );
  }

  if (status === 'unauthenticated') {
    return <LoginPage />;
  }

  if (status === 'no_membership') {
    return <NoMembershipScreen />;
  }

  if (status === 'error') {
    return (
      <main className="min-h-screen bg-[#F8F8F7] flex items-center justify-center p-6">
        <div className="w-full max-w-md space-y-4">
          <ErrorBanner
            message={authError || 'Something went wrong. Please try again.'}
            onRetry={() => void reloadMembership()}
          />
          <button
            type="button"
            onClick={() => void signOut()}
            className="min-h-[44px] w-full px-4 py-2.5 rounded-lg border border-stone-300 bg-white text-stone-800 text-sm font-medium hover:bg-stone-50"
          >
            Sign out
          </button>
        </div>
      </main>
    );
  }

  return (
    <HashRouter>
      <AuthenticatedRoutes />
    </HashRouter>
  );
}

export default function App() {
  if (!isSupabaseConfigured && !AUTH_DISABLED) {
    return <NotConfiguredScreen />;
  }

  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}
