import { KhemLogo } from './KhemLogo';

export function FullScreenLoader({ label = 'Loading…' }: { label?: string }) {
  return (
    <div role="status" aria-busy="true" className="grid min-h-screen place-items-center bg-slate-950">
      <div className="animate-fade-in flex flex-col items-center gap-5">
        <div className="relative">
          <div className="absolute inset-0 animate-pulse rounded-2xl bg-brand-500/20 blur-2xl" />
          <KhemLogo className="relative size-12" />
        </div>
        <div className="h-0.5 w-32 overflow-hidden rounded-full bg-slate-800">
          <div className="skeleton h-full w-full !bg-brand-500/40" />
        </div>
        <p className="text-xs tracking-wide text-slate-500">{label}</p>
      </div>
    </div>
  );
}
