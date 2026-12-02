import { Link, useLocation } from 'react-router-dom';
import { Compass, Hammer } from 'lucide-react';
import { EmptyState } from '../components/ui/EmptyState';
import { findNavItem } from '../components/layout/navigation';

/** Placeholder for modules scheduled in the next build step. */
export function ModulePlaceholderPage() {
  const { pathname } = useLocation();
  const item = findNavItem(pathname);
  return (
    <div className="card">
      <EmptyState
        icon={item?.icon ?? Hammer}
        title={`${item?.label ?? 'This'} module is next`}
        description="The data layer for this screen is already wired in khemApi — the full UI ships in the next step."
        action={
          <Link to="/" className="btn-secondary py-2">
            Back to overview
          </Link>
        }
      />
    </div>
  );
}

export function NotFoundPage() {
  return (
    <div className="grid min-h-[60vh] place-items-center">
      <EmptyState
        icon={Compass}
        title="Page not found"
        description="The page you’re looking for doesn’t exist or has moved."
        action={
          <Link to="/" className="btn-primary py-2">
            Go to overview
          </Link>
        }
      />
    </div>
  );
}
