import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { getSupabaseClient, isSupabaseConfigured } from './supabase';
import { toFriendlyError } from './errors';
import type {
  MembershipRow,
  OrgSettings,
  RoleName,
  RolePermissionRow,
} from './types';

const INACTIVITY_LIMIT_MS = 30 * 60 * 1000; // 30 minutes
const CHECK_INTERVAL_MS = 30 * 1000; // Check every 30 seconds

// Temporary bypass requested by user; set to false to re-enable strict login & membership gating.
export const AUTH_DISABLED = true;

const HEAD_CHEF_PREVIEW_PERMISSIONS = [
  'items.view',
  'items.edit',
  'menu.view',
  'menu.edit',
  'recipes.view',
  'recipes.edit',
  'export.kitchen',
] as const;

const DEFAULT_ORG_SETTINGS: OrgSettings = {
  business_name: 'StockLedger Kitchen',
  currency_code: 'USD',
  timezone: 'UTC',
  business_day_cutoff_hour: 4,
};

export type AuthStatus =
  | 'loading'
  | 'unauthenticated'
  | 'no_membership'
  | 'ready'
  | 'error';

interface AuthContextValue {
  status: AuthStatus;
  userId: string | null;
  email: string | null;
  organizationId: string | null;
  role: RoleName | null;
  orgSettings: OrgSettings | null;
  permissions: Set<string>;
  authError: string | null;
  idleLogoutNotice: string | null;
  isLocalMode: boolean;
  can: (permissionKey: string) => boolean;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signOut: (reason?: string) => Promise<void>;
  reloadMembership: () => Promise<void>;
  clearIdleNotice: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function formatRoleLabel(role: RoleName | null): string {
  switch (role) {
    case 'owner':
      return 'Owner';
    case 'admin':
      return 'Admin';
    case 'head_chef':
      return 'Head Chef';
    case 'storekeeper':
      return 'Storekeeper';
    case 'chef':
      return 'Chef';
    case 'viewer':
      return 'Viewer';
    default:
      return 'Staff';
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>(
    isSupabaseConfigured ? 'loading' : AUTH_DISABLED ? 'ready' : 'unauthenticated',
  );
  const [userId, setUserId] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [organizationId, setOrganizationId] = useState<string | null>(null);
  const [role, setRole] = useState<RoleName | null>(AUTH_DISABLED && !isSupabaseConfigured ? 'head_chef' : null);
  const [orgSettings, setOrgSettings] = useState<OrgSettings | null>(
    AUTH_DISABLED && !isSupabaseConfigured ? DEFAULT_ORG_SETTINGS : null,
  );
  const [permissions, setPermissions] = useState<Set<string>>(() =>
    AUTH_DISABLED && !isSupabaseConfigured
      ? new Set<string>(HEAD_CHEF_PREVIEW_PERMISSIONS)
      : new Set(),
  );
  const [authError, setAuthError] = useState<string | null>(null);
  const [idleLogoutNotice, setIdleLogoutNotice] = useState<string | null>(null);

  const lastActivityRef = useRef<number>(Date.now());
  const mountedRef = useRef<boolean>(true);
  const loadPromiseRef = useRef<Promise<void> | null>(null);

  const resetContextState = useCallback(() => {
    setUserId(null);
    setEmail(null);
    setOrganizationId(null);
    setRole(null);
    setOrgSettings(null);
    setPermissions(new Set());
  }, []);

  const applyBypassState = useCallback((signedInUserId: string | null, signedInEmail: string | null) => {
    setUserId(signedInUserId);
    setEmail(signedInEmail);
    setOrganizationId(null);
    setRole('head_chef');
    setOrgSettings(DEFAULT_ORG_SETTINGS);
    setPermissions(new Set<string>(HEAD_CHEF_PREVIEW_PERMISSIONS));
    lastActivityRef.current = Date.now();
    setStatus('ready');
  }, []);

  const loadUserWorkspace = useCallback(async () => {
    if (!isSupabaseConfigured) {
      return;
    }

    if (loadPromiseRef.current) {
      return loadPromiseRef.current;
    }

    const run = async () => {
      const supabase = getSupabaseClient();
      setStatus('loading');
      setAuthError(null);

    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();

      if (userError || !userData.user) {
        if (!mountedRef.current) return;
        if (AUTH_DISABLED) {
          applyBypassState(null, null);
          return;
        }
        resetContextState();
        setStatus('unauthenticated');
        return;
      }

      const currentUser = userData.user;
      if (!mountedRef.current) return;
      setUserId(currentUser.id);
      setEmail(currentUser.email ?? null);

      const { data: memberships, error: membershipError } = await supabase
        .from('memberships')
        .select('organization_id, role, active')
        .eq('user_id', currentUser.id)
        .eq('active', true);

      if (membershipError) {
        if (!mountedRef.current) return;
        if (AUTH_DISABLED) {
          applyBypassState(currentUser.id, currentUser.email ?? null);
          return;
        }
        setAuthError(toFriendlyError(membershipError, 'Unable to load your business membership.'));
        setStatus('error');
        return;
      }

      const membershipRows = (memberships ?? []) as MembershipRow[];
      const primaryMembership = membershipRows[0];

      if (!primaryMembership) {
        if (!mountedRef.current) return;
        if (AUTH_DISABLED) {
          applyBypassState(currentUser.id, currentUser.email ?? null);
          return;
        }
        setOrganizationId(null);
        setRole(null);
        setOrgSettings(null);
        setPermissions(new Set());
        setStatus('no_membership');
        return;
      }

      const orgId = primaryMembership.organization_id;
      const memberRole = primaryMembership.role;

      const [permResult, settingsResult] = await Promise.all([
        supabase
          .from('role_permissions')
          .select('permission_key')
          .eq('organization_id', orgId)
          .eq('role', memberRole),
        supabase.rpc('get_org_settings', { p_org: orgId }),
      ]);

      if (permResult.error) {
        if (!mountedRef.current) return;
        setAuthError(toFriendlyError(permResult.error, 'Unable to load role permissions.'));
        setStatus('error');
        return;
      }

      if (settingsResult.error) {
        if (!mountedRef.current) return;
        setAuthError(toFriendlyError(settingsResult.error, 'Unable to load business settings.'));
        setStatus('error');
        return;
      }

      const permSet = new Set<string>(
        ((permResult.data ?? []) as RolePermissionRow[]).map((r) => r.permission_key),
      );

      const settingsRows = (settingsResult.data ?? []) as OrgSettings[];
      const firstSettings: OrgSettings = settingsRows[0] ?? DEFAULT_ORG_SETTINGS;

      if (!mountedRef.current) return;
      setOrganizationId(orgId);
      setRole(memberRole);
      setPermissions(permSet);
      setOrgSettings(firstSettings);
      lastActivityRef.current = Date.now();
      setStatus('ready');
    } catch (err) {
      if (!mountedRef.current) return;
      if (AUTH_DISABLED) {
        applyBypassState(null, null);
        return;
      }
      setAuthError(toFriendlyError(err, 'Unable to verify your account right now.'));
      setStatus('error');
    }
    };

    loadPromiseRef.current = run().finally(() => {
      loadPromiseRef.current = null;
    });
    return loadPromiseRef.current;
  }, [applyBypassState, resetContextState]);

  useEffect(() => {
    mountedRef.current = true;
    if (!isSupabaseConfigured) {
      return () => {
        mountedRef.current = false;
      };
    }

    const supabase = getSupabaseClient();
    void loadUserWorkspace();

    const { data: subscription } = supabase.auth.onAuthStateChange((event) => {
      if (!mountedRef.current) return;
      if (event === 'SIGNED_OUT') {
        if (AUTH_DISABLED) {
          applyBypassState(null, null);
          return;
        }
        resetContextState();
        setStatus('unauthenticated');
      } else if (event === 'SIGNED_IN') {
        void loadUserWorkspace();
      }
    });

    return () => {
      mountedRef.current = false;
      subscription.subscription.unsubscribe();
    };
  }, [applyBypassState, loadUserWorkspace, resetContextState]);

  const signOut = useCallback(
    async (reason?: string) => {
      if (!isSupabaseConfigured) return;
      const supabase = getSupabaseClient();
      try {
        await supabase.auth.signOut();
      } finally {
        if (AUTH_DISABLED) {
          applyBypassState(null, null);
          return;
        }
        resetContextState();
        if (reason) {
          setIdleLogoutNotice(reason);
        }
        setStatus('unauthenticated');
      }
    },
    [applyBypassState, resetContextState],
  );

  // 30-minute inactivity auto-sign-out
  useEffect(() => {
    if (!isSupabaseConfigured || AUTH_DISABLED) return;
    if (status !== 'ready' && status !== 'no_membership' && status !== 'error') {
      return;
    }

    const markActivity = () => {
      lastActivityRef.current = Date.now();
    };

    const checkInactivity = () => {
      const elapsed = Date.now() - lastActivityRef.current;
      if (elapsed >= INACTIVITY_LIMIT_MS) {
        void signOut('You were signed out after 30 minutes of inactivity.');
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkInactivity();
      }
    };

    const events: Array<keyof WindowEventMap> = [
      'pointerdown',
      'keydown',
      'scroll',
      'touchstart',
    ];

    events.forEach((evt) => window.addEventListener(evt, markActivity, { passive: true }));
    document.addEventListener('visibilitychange', handleVisibility);
    const intervalId = window.setInterval(checkInactivity, CHECK_INTERVAL_MS);

    return () => {
      events.forEach((evt) => window.removeEventListener(evt, markActivity));
      document.removeEventListener('visibilitychange', handleVisibility);
      window.clearInterval(intervalId);
    };
  }, [signOut, status]);

  const signIn = useCallback(
    async (rawEmail: string, password: string): Promise<{ error: string | null }> => {
      if (!isSupabaseConfigured) {
        return { error: 'Application is not configured.' };
      }

      const supabase = getSupabaseClient();
      setIdleLogoutNotice(null);
      setAuthError(null);

      try {
        const { error } = await supabase.auth.signInWithPassword({
          email: rawEmail.trim(),
          password,
        });

        if (error) {
          return { error: toFriendlyError(error, 'Sign-in failed. Please try again.') };
        }

        lastActivityRef.current = Date.now();
        await loadUserWorkspace();
        return { error: null };
      } catch (err) {
        return { error: toFriendlyError(err, 'Unable to sign in right now.') };
      }
    },
    [loadUserWorkspace],
  );

  const can = useCallback(
    (permissionKey: string): boolean => {
      return permissions.has(permissionKey);
    },
    [permissions],
  );

  const clearIdleNotice = useCallback(() => {
    setIdleLogoutNotice(null);
  }, []);

  const isLocalMode = status === 'ready' && organizationId === null;

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      userId,
      email,
      organizationId,
      role,
      orgSettings,
      permissions,
      authError,
      idleLogoutNotice,
      isLocalMode,
      can,
      signIn,
      signOut,
      reloadMembership: loadUserWorkspace,
      clearIdleNotice,
    }),
    [
      status,
      userId,
      email,
      organizationId,
      role,
      orgSettings,
      permissions,
      authError,
      idleLogoutNotice,
      isLocalMode,
      can,
      signIn,
      signOut,
      loadUserWorkspace,
      clearIdleNotice,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider');
  }
  return ctx;
}
