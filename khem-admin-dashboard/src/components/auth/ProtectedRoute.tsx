import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import type { AdminRole } from '../../types/database';
import { FullScreenLoader } from '../ui/FullScreenLoader';
import { EmptyState } from '../ui/EmptyState';

interface ProtectedRouteProps {
  children: ReactNode;
  /** Restrict to specific admin roles. Omit to allow any active admin. */
  roles?: AdminRole[];
}

/** Gate for authenticated + verified admins. Preserves the intended URL for post-login redirect. */
export function ProtectedRoute({ children, roles }: ProtectedRouteProps) {
  const { status, admin } = useAuth();
  const location = useLocation();

  if (status === 'loading') return <FullScreenLoader label="Verifying session…" />;

  if (status !== 'authenticated' || !admin) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (roles && !roles.includes(admin.role)) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="Insufficient permissions"
        description={`This area requires one of: ${roles.join(', ')}. Your role is “${admin.role}”.`}
      />
    );
  }

  return <>{children}</>;
}

/** Keeps signed-in admins away from /login. */
export function PublicOnlyRoute({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const location = useLocation();
  const from = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname ?? '/';

  if (status === 'loading') return <FullScreenLoader label="Checking session…" />;
  if (status === 'authenticated') return <Navigate to={from} replace />;
  return <>{children}</>;
}
