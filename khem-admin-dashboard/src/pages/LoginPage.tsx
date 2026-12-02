import { useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowRight, Eye, EyeOff, FlaskConical, Loader2, Lock, Mail, PackageSearch, ReceiptText, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useDataMode } from '../context/DataModeContext';
import { useTheme } from '../context/ThemeContext';
import { ModeToggle } from '../components/layout/ModeToggle';
import { ThemeToggle } from '../components/layout/ThemeToggle';
import { KhemLogo } from '../components/ui/KhemLogo';
import { useToast } from '../components/ui/Toast';
import { getErrorMessage } from '../services/khemApi';

const FEATURES = [
  { icon: ReceiptText, title: 'Live order pipeline', text: 'Every Telegram order, from pending to delivered.' },
  { icon: PackageSearch, title: 'Stock intelligence', text: 'Recipe-driven deductions with low-stock alerts.' },
  { icon: ShieldCheck, title: 'Secure by design', text: 'Row-level security & verified admin accounts only.' },
];

export function LoginPage() {
  const { signIn, signInDemo } = useAuth();
  const { mode, isLiveConfigured } = useDataMode();
  const { palette } = useTheme();
  const isMono = palette !== 'emerald';
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname ?? '/';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isDemo = mode === 'demo';

  const onSuccess = (name: string) => {
    toast.success('Welcome back', `Signed in as ${name}`);
    navigate(from, { replace: true });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password) {
      setError('Please enter both email and password.');
      return;
    }
    setSubmitting(true);
    try {
      await signIn(email, password);
      onSuccess(email.trim());
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemo = async () => {
    setError(null);
    setSubmitting(true);
    try {
      await signInDemo();
      onSuccess('Demo Owner');
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid min-h-screen bg-slate-950 lg:grid-cols-[1.1fr_1fr]">
      {/* ---------- Brand panel ---------- */}
      <section
        className={`keep-white relative hidden overflow-hidden border-r border-slate-800/80 lg:flex lg:flex-col lg:justify-between lg:p-12 ${
          isMono
            ? 'bg-[#09090b]'
            : 'bg-gradient-to-br from-[#090B0E] via-[#0B1C17] to-[#071411]'
        }`}
      >
        {!isMono && (
          <>
            <div className="pointer-events-none absolute -top-32 -left-32 size-[520px] rounded-full bg-brand-500/20 blur-[130px]" />
            <div className="pointer-events-none absolute -right-40 bottom-0 size-[420px] rounded-full bg-teal-400/12 blur-[120px]" />
          </>
        )}

        <div className="relative flex items-center gap-3">
          <KhemLogo forceWhite className="h-7" />
          <span
            className="inline-block text-xl font-normal tracking-[0.06em] text-white uppercase leading-none skew-x-[7deg]"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            KHEM
          </span>
        </div>

        <div className="relative max-w-lg">
          <h2 className="text-4xl leading-[1.1] font-extrabold tracking-tight text-white">
            Run your kitchen with{' '}
            <span className={isMono ? 'text-zinc-400' : 'text-[#5CF2B8]'}>clarity &amp; speed</span>.
          </h2>
          <p className={`mt-4 text-[15px] leading-relaxed ${isMono ? 'text-zinc-400' : 'text-emerald-100/85'}`}>
            The command center for orders captured by the KHEM AI Telegram agent — inventory, recipes, menu, and live operations in one modern workspace.
          </p>

          <ul className="mt-10 space-y-5">
            {FEATURES.map(({ icon: Icon, title, text }, i) => (
              <li key={title} className="animate-fade-up flex gap-4" style={{ animationDelay: `${150 + i * 90}ms` }}>
                <span
                  className={`grid size-10 shrink-0 place-items-center rounded-2xl border ${
                    isMono
                      ? 'border-zinc-800 bg-zinc-900 text-white'
                      : 'border-white/15 bg-white/10 text-emerald-300 backdrop-blur-md'
                  }`}
                >
                  <Icon className="size-[18px]" />
                </span>
                <div>
                  <p className="text-sm font-bold text-white">{title}</p>
                  <p className={`text-sm ${isMono ? 'text-zinc-400' : 'text-emerald-100/75'}`}>{text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <p className={`relative text-xs ${isMono ? 'text-zinc-500' : 'text-emerald-200/60'}`}>
          DEPI Graduation Project · Admin access only
        </p>
      </section>

      {/* ---------- Form panel ---------- */}
      <section className="relative flex items-center justify-center px-5 py-12 sm:px-10">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-64 bg-gradient-to-b from-brand-500/[0.04] to-transparent lg:hidden" />

        <div className="animate-fade-up card relative w-full max-w-md p-7 sm:p-9">
          <div className="mb-8 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 lg:hidden">
              <KhemLogo className="h-5" />
              <span
                className="inline-block text-base font-normal tracking-[0.06em] uppercase leading-none skew-x-[7deg]"
                style={{ fontFamily: 'var(--font-display)', color: 'var(--logo-fg)' }}
              >
                KHEM
              </span>
            </div>
            <div className="ml-auto flex items-center gap-2">
              <ThemeToggle />
              <ModeToggle />
            </div>
          </div>

          <h1 className="text-2xl font-semibold tracking-tight text-slate-50">Sign in to dashboard</h1>
          <p className="mt-1.5 text-sm text-slate-500">
            {isDemo ? 'Demo mode — explore with realistic sample data.' : 'Use your Supabase admin credentials.'}
          </p>

          {!isDemo && !isLiveConfigured && (
            <div className="mt-6 flex gap-3 rounded-xl border border-amber-500/20 bg-amber-500/5 p-3.5 text-[13px] text-amber-200/90">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              Supabase URL isn’t configured. Update <code className="font-mono text-amber-100">VITE_SUPABASE_URL</code> in
              .env.
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="animate-fade-up mt-6 flex gap-3 rounded-xl border border-rose-500/20 bg-rose-500/5 p-3.5 text-[13px] text-rose-200"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-rose-400" />
              {error}
            </div>
          )}

          {isDemo ? (
            <div className="mt-8 space-y-4">
              <button id="login-demo-submit" onClick={handleDemo} disabled={submitting} className="btn-primary w-full py-3">
                {submitting ? <Loader2 className="size-4 animate-spin" /> : <FlaskConical className="size-4" />}
                Continue with demo account
              </button>
              <div className="card p-4 text-[13px] leading-relaxed text-slate-400">
                Signs in locally as <span className="font-medium text-slate-200">admin@khem.ai</span> (owner). No network
                calls are made and nothing is written to Supabase. Switch to <span className="text-brand-300">Live</span>{' '}
                once your project URL and test credentials are ready.
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-8 space-y-5" noValidate>
              <div className="space-y-1.5">
                <label htmlFor="login-email" className="text-xs font-medium text-slate-400">
                  Email
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-slate-500" />
                  <input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    placeholder="admin@restaurant.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="input pl-10"
                    disabled={submitting}
                    required
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="login-password" className="text-xs font-medium text-slate-400">
                  Password
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-slate-500" />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="input pr-10 pl-10"
                    disabled={submitting}
                    required
                  />
                  <button
                    id="login-toggle-password"
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1.5 text-slate-500 transition hover:text-slate-300"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </div>

              <button
                id="login-submit"
                type="submit"
                disabled={submitting || !isLiveConfigured}
                className="btn-primary group w-full py-3"
              >
                {submitting ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    Verifying…
                  </>
                ) : (
                  <>
                    Sign in
                    <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
                  </>
                )}
              </button>

              <p className="flex items-center justify-center gap-1.5 text-center text-xs text-slate-600">
                <ShieldCheck className="size-3.5" />
                Access restricted to accounts listed in admin_users
              </p>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}
