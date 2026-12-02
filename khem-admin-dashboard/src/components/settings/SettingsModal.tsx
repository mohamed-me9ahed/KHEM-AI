import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Blocks,
  Bot,
  Check,
  CheckCircle2,
  Crown,
  Database,
  ExternalLink,
  Eye,
  EyeOff,
  Flame,
  FlaskConical,
  KeyRound,
  Keyboard,
  Loader2,
  Lock,
  LogOut,
  Moon,
  Palette,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Sun,
  User,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useDataMode } from '../../context/DataModeContext';
import { useTheme, type ThemePalette } from '../../context/ThemeContext';
import { useOrderDrawer } from '../../context/OrderDrawerContext';
import { useToast } from '../ui/Toast';
import { CustomSelect } from '../ui/CustomSelect';
import { KhemLogo } from '../ui/KhemLogo';
import {
  AI_MODEL_OPTIONS,
  aiModelPrefs,
  aiService,
  SUPABASE_SECRETS_URL,
  type AiModelId,
  type AiPingResult,
  type AiStatusResult,
} from '../../services/aiService';
import { getErrorMessage, khemApi, type ConnectionState, type DataMode } from '../../services/khemApi';
import { supabase, SUPABASE_URL } from '../../lib/supabase';
import { formatRelativeTime, initials, titleCase } from '../../lib/format';
import { appPreferences, useAppPreferences, type FontScale } from '../../lib/preferences';
import { playLateOrderAlert, playOrderChime, playSystemErrorAlert } from '../../lib/sound';

export type SettingsTabId =
  | 'account'
  | 'appearance'
  | 'notifications'
  | 'shortcuts'
  | 'ai-engine'
  | 'data'
  | 'integrations';

interface SettingsModalProps {
  open: boolean;
  initialTab?: SettingsTabId;
  onClose: () => void;
  sidebarCollapsed: boolean;
  onToggleSidebarCollapsed: () => void;
}

const TAB_META: Record<
  SettingsTabId,
  { label: string; subtitle: string; group: 'account' | 'workspace'; icon: typeof User }
> = {
  account: {
    label: 'My Account',
    subtitle: 'Manage your Telegram chat display name, security credentials, and active session.',
    group: 'account',
    icon: User,
  },
  appearance: {
    label: 'Appearance',
    subtitle: 'Customize color theme, text scale, sidebar layout, and motion preferences.',
    group: 'account',
    icon: Palette,
  },
  notifications: {
    label: 'Notifications',
    subtitle: 'Control real-time audio chimes for incoming orders, kitchen SLA alerts, and escalations.',
    group: 'account',
    icon: Bell,
  },
  shortcuts: {
    label: 'Shortcuts',
    subtitle: 'Speed up daily restaurant operations with global keyboard commands.',
    group: 'account',
    icon: Keyboard,
  },
  'ai-engine': {
    label: 'AI Engine',
    subtitle: 'Configure the KHEM AI Gemini gateway, active model, auto-fallback, and connection tests.',
    group: 'workspace',
    icon: Sparkles,
  },
  data: {
    label: 'Data & Demo',
    subtitle: 'Switch between Live Supabase DB and Demo Mode, check latency, or run sandbox tools.',
    group: 'workspace',
    icon: Database,
  },
  integrations: {
    label: 'Integrations',
    subtitle: 'Connected Telegram AI agents, real-time kitchen channels, and workspace info.',
    group: 'workspace',
    icon: Blocks,
  },
};

const ACCOUNT_TABS: SettingsTabId[] = ['account', 'appearance', 'notifications', 'shortcuts'];
const WORKSPACE_TABS: SettingsTabId[] = ['ai-engine', 'data', 'integrations'];

const CONNECTION_STATE_UI: Record<ConnectionState, { label: string; dot: string; text: string }> = {
  connected: { label: 'Connected', dot: 'bg-emerald-400', text: 'text-emerald-400' },
  connecting: { label: 'Connecting', dot: 'bg-sky-400', text: 'text-sky-400' },
  disconnected: { label: 'Offline', dot: 'bg-rose-400', text: 'text-rose-400' },
  unconfigured: { label: 'Not configured', dot: 'bg-slate-500', text: 'text-slate-400' },
  demo: { label: 'Demo sandbox', dot: 'bg-amber-400', text: 'text-amber-400' },
};

export function SettingsModal({
  open,
  initialTab = 'account',
  onClose,
  sidebarCollapsed,
  onToggleSidebarCollapsed,
}: SettingsModalProps) {
  const { admin, user, updateDisplayName, signOut } = useAuth();
  const { mode, setMode, isLiveConfigured, connection, refreshConnection, demo, updateDemo, resetDemoData } =
    useDataMode();
  const { theme, setTheme, palette, setPalette } = useTheme();
  const { openOrder } = useOrderDrawer();
  const [prefs, updatePrefs] = useAppPreferences();
  const toast = useToast();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState<SettingsTabId>(initialTab);

  // Account state
  const [draftName, setDraftName] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [showPwdForm, setShowPwdForm] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPwdChars, setShowPwdChars] = useState(false);
  const [savingPwd, setSavingPwd] = useState(false);

  // AI Engine Gateway state
  const [selectedModel, setSelectedModel] = useState<AiModelId>(() => aiModelPrefs.getModel());
  const [autoFallback, setAutoFallback] = useState<boolean>(() => aiModelPrefs.getAutoFallback());
  const [aiStatus, setAiStatus] = useState<AiStatusResult | null>(null);
  const [loadingAiStatus, setLoadingAiStatus] = useState(false);
  const [testingAi, setTestingAi] = useState(false);
  const [pingResult, setPingResult] = useState<AiPingResult | null>(null);
  const [pingError, setPingError] = useState<string | null>(null);

  // Data & Demo state
  const [checkingConn, setCheckingConn] = useState(false);
  const [simulatingOrder, setSimulatingOrder] = useState(false);

  const displayEmail = admin?.email ?? user?.email ?? '';
  const displayName = admin?.full_name?.trim() || displayEmail || 'Admin';
  const aiReady = Boolean(aiStatus?.ok && aiStatus?.configured);

  const refreshAiStatus = useCallback(async () => {
    setLoadingAiStatus(true);
    try {
      const res = await aiService.checkStatus();
      setAiStatus(res);
    } finally {
      setLoadingAiStatus(false);
    }
  }, []);

  // Sync tab + fresh data whenever modal opens
  useEffect(() => {
    if (!open) return;
    setActiveTab(initialTab);
    setDraftName(admin?.full_name?.trim() || '');
    setPingError(null);
    setShowPwdForm(false);
    setNewPassword('');
    setConfirmPassword('');
    void refreshAiStatus();
  }, [open, initialTab, admin?.full_name, refreshAiStatus]);

  // Escape key closes modal
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSaveName = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = draftName.trim();
    if (!cleaned) {
      toast.warning('Display name required', 'Enter a name to show in Telegram chats.');
      return;
    }
    setSavingName(true);
    try {
      await updateDisplayName(cleaned);
      toast.success(
        'Display Name Saved',
        `Telegram replies now appear as "${cleaned}" (login email unchanged).`,
      );
    } catch (err) {
      toast.error('Failed to update name', getErrorMessage(err));
    } finally {
      setSavingName(false);
    }
  };

  const handleUpdatePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (mode !== 'live') {
      toast.info('Live mode only', 'Switch to Live DB to change your Supabase account password.');
      return;
    }
    if (newPassword.length < 8) {
      toast.warning('Password too short', 'Use at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.warning('Passwords do not match', 'Confirm your new password identically.');
      return;
    }
    setSavingPwd(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      setNewPassword('');
      setConfirmPassword('');
      setShowPwdForm(false);
      toast.success('Password updated', 'Your new login password is active immediately.');
    } catch (err) {
      toast.error('Password update failed', getErrorMessage(err));
    } finally {
      setSavingPwd(false);
    }
  };

  const handleSignOut = async () => {
    onClose();
    await signOut();
    toast.success('Signed out');
    navigate('/login', { replace: true });
  };

  const handleModelChange = (next: AiModelId) => {
    setSelectedModel(next);
    aiModelPrefs.setModel(next);
    setPingResult(null);
    setPingError(null);
    toast.info('Active Gemini model updated', next);
  };

  const handleFallbackToggle = (checked: boolean) => {
    setAutoFallback(checked);
    aiModelPrefs.setAutoFallback(checked);
  };

  const handleTestAiPing = async () => {
    setTestingAi(true);
    setPingError(null);
    setPingResult(null);
    try {
      const res = await aiService.ping(selectedModel);
      setPingResult(res);
      setAiStatus((prev) => ({
        ...(prev ?? { ok: true, hasLiveSession: true }),
        ok: true,
        configured: true,
        model: res.model ?? selectedModel,
      }));
    } catch (err) {
      setPingError(getErrorMessage(err));
    } finally {
      setTestingAi(false);
    }
  };

  const handleModeSwitch = (next: DataMode) => {
    if (next === mode) return;
    if (next === 'live' && !isLiveConfigured) {
      toast.warning('Live mode unavailable', 'Set VITE_SUPABASE_URL in .env, then restart the dev server.');
      return;
    }
    setMode(next);
    toast.info(
      next === 'live' ? 'Switched to Live DB' : 'Switched to Demo Mode',
      next === 'live' ? 'Connected to live Supabase database.' : 'Using local sandbox dataset.',
    );
  };

  const handleRecheckConnection = async () => {
    setCheckingConn(true);
    await refreshConnection();
    setCheckingConn(false);
  };

  const handleSimulateOrder = async () => {
    setSimulatingOrder(true);
    try {
      const created = await khemApi.simulateIncomingOrder();
      toast.success(`Demo Order #${created.order_number} Created`, 'Opening the order drawer to inspect it.');
      onClose();
      openOrder(created.id);
    } catch (err) {
      toast.error('Simulation failed', getErrorMessage(err));
    } finally {
      setSimulatingOrder(false);
    }
  };

  const jumpToPage = (path: string) => {
    onClose();
    navigate(path);
  };

  const currentMeta = TAB_META[activeTab];
  const currentModelMeta = AI_MODEL_OPTIONS.find((m) => m.id === selectedModel) ?? AI_MODEL_OPTIONS[0];
  const connUi =
    connection?.state && CONNECTION_STATE_UI[connection.state]
      ? CONNECTION_STATE_UI[connection.state]
      : CONNECTION_STATE_UI.connecting;

  let supabaseHost = '—';
  try {
    supabaseHost = SUPABASE_URL ? new URL(SUPABASE_URL).host : '—';
  } catch {
    /* ignore invalid URL */
  }

  const nameChanged = draftName.trim().length > 0 && draftName.trim() !== (admin?.full_name?.trim() || '');

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/75 p-3 sm:p-6 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Workspace Settings"
    >
      <div
        className="animate-fade-up flex h-[min(90dvh,680px)] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-slate-800 bg-[var(--app-surface)] shadow-2xl shadow-black/45 md:flex-row"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ================= Left Navigation Rail (Desktop) ================= */}
        <aside className="hidden w-60 shrink-0 flex-col border-r border-slate-800/80 bg-[var(--app-surface-elevated)] md:flex">
          {/* Top Profile Chip */}
          <button
            type="button"
            onClick={() => setActiveTab('account')}
            className="flex items-center gap-3 border-b border-slate-800/70 px-4 py-4 text-left transition hover:bg-slate-800/35"
          >
            <span className="keep-white grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-teal-500 text-xs font-bold text-white shadow-xs">
              {initials(displayName)}
            </span>
            <div className="min-w-0 leading-tight">
              <p className="truncate text-[13px] font-bold text-slate-100">{displayName}</p>
              <p className="mt-0.5 truncate text-[11px] text-slate-500">{displayEmail || 'Verified Admin'}</p>
            </div>
          </button>

          {/* Grouped Navigation */}
          <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4" aria-label="Settings sections">
            <div>
              <p className="mb-1.5 px-2.5 text-[10.5px] font-bold tracking-wider text-slate-500 uppercase">Account</p>
              <div className="space-y-0.5">
                {ACCOUNT_TABS.map((id) => {
                  const item = TAB_META[id];
                  const Icon = item.icon;
                  const active = activeTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setActiveTab(id)}
                      className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-[13px] transition ${
                        active
                          ? 'bg-slate-800/80 font-semibold text-slate-100 shadow-xs'
                          : 'font-medium text-slate-400 hover:bg-slate-800/40 hover:text-slate-200'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className={`size-4 ${active ? 'text-brand-400' : 'text-slate-500'}`} />
                        <span>{item.label}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="mb-1.5 px-2.5 text-[10.5px] font-bold tracking-wider text-slate-500 uppercase">
                Workspace
              </p>
              <div className="space-y-0.5">
                {WORKSPACE_TABS.map((id) => {
                  const item = TAB_META[id];
                  const Icon = item.icon;
                  const active = activeTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setActiveTab(id)}
                      className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-[13px] transition ${
                        active
                          ? 'bg-slate-800/80 font-semibold text-slate-100 shadow-xs'
                          : 'font-medium text-slate-400 hover:bg-slate-800/40 hover:text-slate-200'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className={`size-4 ${active ? 'text-brand-400' : 'text-slate-500'}`} />
                        <span>{item.label}</span>
                      </span>
                      {id === 'ai-engine' && (
                        <span
                          className={`size-2 rounded-full ${
                            loadingAiStatus
                              ? 'animate-pulse bg-amber-400'
                              : aiReady
                                ? 'bg-brand-400'
                                : 'bg-amber-400'
                          }`}
                          title={aiReady ? 'Gemini Gateway Online' : 'Action needed'}
                        />
                      )}
                      {id === 'data' && (
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                            mode === 'live'
                              ? 'bg-brand-500/15 text-brand-400'
                              : 'bg-amber-500/15 text-amber-400'
                          }`}
                        >
                          {mode}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </nav>

          {/* Bottom Brand Version Pill */}
          <div className="border-t border-slate-800/70 px-4 py-3">
            <div className="flex items-center gap-2.5">
              <KhemLogo className="h-4 shrink-0" />
              <div className="min-w-0 leading-tight">
                <p
                  className="inline-block truncate text-[11px] font-normal tracking-[0.06em] uppercase skew-x-[7deg]"
                  style={{ fontFamily: 'var(--font-display)', color: 'var(--logo-fg)' }}
                >
                  KHEM
                </p>
                <p className="truncate text-[10px] text-slate-500">Press Ctrl+, anytime</p>
              </div>
            </div>
          </div>
        </aside>

        {/* ================= Mobile Top Tab Strip ================= */}
        <div className="flex items-center justify-between border-b border-slate-800/80 bg-[var(--app-surface-elevated)] px-4 py-3 md:hidden">
          <div className="flex items-center gap-2">
            <KhemLogo className="h-4 w-auto" />
            <span className="text-sm font-bold text-slate-100">Settings</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
            aria-label="Close settings"
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="flex gap-1.5 overflow-x-auto border-b border-slate-800/80 bg-[var(--app-surface-elevated)] px-3 py-2 md:hidden">
          {[...ACCOUNT_TABS, ...WORKSPACE_TABS].map((id) => {
            const item = TAB_META[id];
            const Icon = item.icon;
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'bg-brand-500/15 text-brand-400 ring-1 ring-brand-500/30'
                    : 'text-slate-400 hover:bg-slate-800/40 hover:text-slate-200'
                }`}
              >
                <Icon className="size-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* ================= Right Scrollable Content Pane ================= */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Desktop Section Header */}
          <header className="hidden shrink-0 items-start justify-between gap-4 border-b border-slate-800/80 px-7 py-5 md:flex">
            <div>
              <h2 className="text-lg font-bold tracking-tight text-slate-100">{currentMeta.label}</h2>
              <p className="mt-0.5 text-xs text-slate-400">{currentMeta.subtitle}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-800/70 hover:text-slate-100"
              aria-label="Close settings"
              title="Close (Esc)"
            >
              <X className="size-4" />
            </button>
          </header>

          {/* Body Content */}
          <div className="flex-1 overflow-y-auto px-5 py-5 md:px-7 md:py-6">
            {/* ==================== TAB 1: MY ACCOUNT ==================== */}
            {activeTab === 'account' && (
              <div className="space-y-6">
                {/* Identity Summary Banner */}
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-[var(--app-surface-elevated)] p-4">
                  <div className="flex items-center gap-3.5">
                    <span className="keep-white grid size-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-500 to-teal-500 text-base font-bold text-white shadow-sm">
                      {initials(displayName)}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-slate-100">{displayName}</p>
                      <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-slate-400">
                        <Lock className="size-3 text-slate-500" />
                        <span>{displayEmail || 'No email assigned'}</span>
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-500/10 px-3 py-1 text-xs font-semibold text-brand-400 ring-1 ring-brand-500/25">
                    <ShieldCheck className="size-3.5" />
                    {admin?.role ? `Verified ${titleCase(admin.role)}` : 'Verified Admin'}
                  </span>
                </div>

                {/* Telegram Display Name Form */}
                <form onSubmit={handleSaveName} className="space-y-3 border-b border-slate-800/70 pb-6">
                  <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <label htmlFor="settings-display-name" className="text-sm font-semibold text-slate-100">
                        Telegram Chat Display Name
                      </label>
                      <p className="text-xs text-slate-400">
                        Shown to customers &amp; the Restaurant Owner when you reply from the dashboard. Your login
                        email stays unchanged.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      id="settings-display-name"
                      type="text"
                      maxLength={60}
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                      placeholder="e.g. Mohamed (KHEM Manager)"
                      className="input flex-1 py-2 text-sm"
                    />
                    <button
                      type="submit"
                      disabled={savingName || !nameChanged}
                      className="btn-primary shrink-0 px-4 py-2 text-xs"
                    >
                      {savingName ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
                      <span>{savingName ? 'Saving...' : 'Save Name'}</span>
                    </button>
                  </div>
                </form>

                {/* Security & Password */}
                <div className="space-y-4 border-b border-slate-800/70 pb-6">
                  <SettingRow
                    title="Password"
                    description={
                      mode === 'live'
                        ? 'Update the password used to sign in to your Supabase admin account.'
                        : 'Password changes are available when signed in to Live DB mode.'
                    }
                    control={
                      <button
                        type="button"
                        disabled={mode !== 'live'}
                        onClick={() => setShowPwdForm((v) => !v)}
                        className="btn-secondary px-3.5 py-1.5 text-xs"
                      >
                        {showPwdForm ? 'Cancel' : 'Change password'}
                      </button>
                    }
                  />

                  {showPwdForm && mode === 'live' && (
                    <form
                      onSubmit={handleUpdatePassword}
                      className="rounded-2xl border border-slate-800 bg-[var(--app-surface-elevated)] p-4 space-y-3"
                    >
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-slate-400">New Password</label>
                          <div className="relative">
                            <input
                              type={showPwdChars ? 'text' : 'password'}
                              value={newPassword}
                              onChange={(e) => setNewPassword(e.target.value)}
                              placeholder="Min. 8 characters"
                              className="input py-2 pr-9 text-xs"
                              minLength={8}
                              required
                            />
                            <button
                              type="button"
                              onClick={() => setShowPwdChars((v) => !v)}
                              className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-500 hover:text-slate-300"
                              aria-label="Toggle password visibility"
                            >
                              {showPwdChars ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                            </button>
                          </div>
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-slate-400">
                            Confirm New Password
                          </label>
                          <input
                            type={showPwdChars ? 'text' : 'password'}
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            placeholder="Re-enter password"
                            className="input py-2 text-xs"
                            minLength={8}
                            required
                          />
                        </div>
                      </div>
                      <div className="flex justify-end">
                        <button type="submit" disabled={savingPwd} className="btn-primary px-4 py-1.5 text-xs">
                          {savingPwd ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
                          <span>{savingPwd ? 'Updating...' : 'Update Password'}</span>
                        </button>
                      </div>
                    </form>
                  )}
                </div>

                {/* Sign Out */}
                <SettingRow
                  title="Sign out of session"
                  description="Ends your current dashboard session on this browser."
                  control={
                    <button
                      type="button"
                      onClick={handleSignOut}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-1.5 text-xs font-semibold text-rose-400 transition hover:bg-rose-500/20"
                    >
                      <LogOut className="size-3.5" />
                      <span>Sign out</span>
                    </button>
                  }
                />
              </div>
            )}

            {/* ==================== TAB 2: APPEARANCE ==================== */}
            {activeTab === 'appearance' && (
              <div className="space-y-6">
                {/* Theme Style Palette Picker (5 Curated Themes) */}
                <div className="border-b border-slate-800/70 pb-6">
                  <p className="text-sm font-semibold text-slate-100">Theme Style</p>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Choose a curated color palette. Every theme supports both Light and Dark mode with matching logo and button styling.
                  </p>
                  <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {(
                      [
                        {
                          id: 'monochrome',
                          name: 'Monochrome',
                          tag: 'Default',
                          desc: 'Flat Black & White · Zero glow',
                          bg: '#09090b',
                          card: '#141418',
                          border: '#27272a',
                          accent: '#ffffff',
                          accentBar: '#27272a',
                        },
                        {
                          id: 'emerald',
                          name: 'KHEM Emerald',
                          tag: 'Classic',
                          desc: 'Original mint-emerald & glow',
                          bg: '#090a0d',
                          card: '#111318',
                          border: '#1d212b',
                          accent: '#34d399',
                          accentBar: 'linear-gradient(90deg,#059669,#14b8a6)',
                        },
                        {
                          id: 'cobalt',
                          name: 'Cobalt Studio',
                          tag: 'Crisp',
                          desc: 'Deep slate & flat royal blue',
                          bg: '#080b12',
                          card: '#0e131f',
                          border: '#1e273d',
                          accent: '#60a5fa',
                          accentBar: '#2563eb',
                        },
                        {
                          id: 'terracotta',
                          name: 'Warm Espresso',
                          tag: 'Bistro',
                          desc: 'Hospitality stone & burnt copper',
                          bg: '#0e0b09',
                          card: '#16120f',
                          border: '#2c241e',
                          accent: '#f08c4b',
                          accentBar: '#e07232',
                        },
                        {
                          id: 'crimson',
                          name: 'Midnight Crimson',
                          tag: 'Bold',
                          desc: 'Obsidian & flat ruby red',
                          bg: '#0a090b',
                          card: '#110f13',
                          border: '#26212b',
                          accent: '#fb7185',
                          accentBar: '#e11d48',
                        },
                      ] as Array<{
                        id: ThemePalette;
                        name: string;
                        tag: string;
                        desc: string;
                        bg: string;
                        card: string;
                        border: string;
                        accent: string;
                        accentBar: string;
                      }>
                    ).map((t) => {
                      const active = palette === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            setPalette(t.id);
                            toast.info('Theme updated', `Switched to ${t.name}.`);
                          }}
                          className={`group flex flex-col gap-2.5 rounded-2xl border p-3.5 text-left transition ${
                            active
                              ? 'border-brand-500 bg-brand-500/[0.06] ring-2 ring-brand-500/20'
                              : 'border-slate-800 bg-[var(--app-surface-elevated)] hover:border-slate-700'
                          }`}
                        >
                          <div
                            className="flex h-14 w-full flex-col justify-between rounded-xl border p-2.5"
                            style={{ backgroundColor: t.bg, borderColor: t.border }}
                          >
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-1.5">
                                <span className="size-2 rounded-full" style={{ backgroundColor: t.accent }} />
                                <span className="h-1.5 w-14 rounded-full" style={{ backgroundColor: t.border }} />
                              </div>
                              <span className="h-3 w-7 rounded" style={{ backgroundColor: t.accent }} />
                            </div>
                            <div className="grid grid-cols-3 gap-1.5">
                              <span
                                className="h-4 rounded border"
                                style={{ backgroundColor: t.card, borderColor: t.border }}
                              />
                              <span
                                className="h-4 rounded border"
                                style={{ backgroundColor: t.card, borderColor: t.border }}
                              />
                              <span className="h-4 rounded" style={{ background: t.accentBar }} />
                            </div>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-xs font-bold text-slate-100">{t.name}</span>
                                <span className="rounded-md bg-slate-800 px-1.5 py-0.5 text-[9.5px] font-bold text-slate-300">
                                  {t.tag}
                                </span>
                              </div>
                              <p className="mt-0.5 text-[11px] text-slate-400">{t.desc}</p>
                            </div>
                            {active && (
                              <span className="grid size-5 shrink-0 place-items-center rounded-full bg-brand-500 text-white keep-white">
                                <Check className="size-3" />
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Color Mode Cards (Light / Dark) */}
                <div className="border-b border-slate-800/70 pb-6">
                  <p className="text-sm font-semibold text-slate-100">Color Mode</p>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Choose Light or Dark appearance for your active theme style.
                  </p>
                  <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => setTheme('light')}
                      className={`group flex flex-col gap-2.5 rounded-2xl border p-3.5 text-left transition ${
                        theme === 'light'
                          ? 'border-brand-500 bg-brand-500/[0.06] ring-2 ring-brand-500/20'
                          : 'border-slate-800 bg-[var(--app-surface-elevated)] hover:border-slate-700'
                      }`}
                    >
                      <div className="flex h-14 w-full flex-col justify-between rounded-xl border border-[#e4e4e7] bg-[#fafafa] p-2.5">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="size-2 rounded-full"
                            style={{
                              backgroundColor:
                                palette === 'emerald'
                                  ? '#059669'
                                  : palette === 'cobalt'
                                    ? '#2563eb'
                                    : palette === 'terracotta'
                                      ? '#c2571a'
                                      : palette === 'crimson'
                                        ? '#e11d48'
                                        : '#09090b',
                            }}
                          />
                          <span className="h-1.5 w-14 rounded-full bg-[#d4d4d8]" />
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          <span className="h-4 rounded border border-[#e4e4e7] bg-white" />
                          <span className="h-4 rounded border border-[#e4e4e7] bg-white" />
                          <span
                            className="h-4 rounded"
                            style={{
                              backgroundColor:
                                palette === 'emerald'
                                  ? '#10b981'
                                  : palette === 'cobalt'
                                    ? '#2563eb'
                                    : palette === 'terracotta'
                                      ? '#c2571a'
                                      : palette === 'crimson'
                                        ? '#e11d48'
                                        : '#09090b',
                            }}
                          />
                        </div>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1.5 text-xs font-bold text-slate-100">
                          <Sun className="size-3.5 text-amber-400" />
                          Light Mode
                        </span>
                        {theme === 'light' && (
                          <span className="grid size-5 place-items-center rounded-full bg-brand-500 text-white keep-white">
                            <Check className="size-3" />
                          </span>
                        )}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setTheme('dark')}
                      className={`group flex flex-col gap-2.5 rounded-2xl border p-3.5 text-left transition ${
                        theme === 'dark'
                          ? 'border-brand-500 bg-brand-500/[0.06] ring-2 ring-brand-500/20'
                          : 'border-slate-800 bg-[var(--app-surface-elevated)] hover:border-slate-700'
                      }`}
                    >
                      <div className="flex h-14 w-full flex-col justify-between rounded-xl border border-[#222226] bg-[#09090b] p-2.5">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="size-2 rounded-full"
                            style={{
                              backgroundColor:
                                palette === 'emerald'
                                  ? '#34d399'
                                  : palette === 'cobalt'
                                    ? '#60a5fa'
                                    : palette === 'terracotta'
                                      ? '#f08c4b'
                                      : palette === 'crimson'
                                        ? '#fb7185'
                                        : '#ffffff',
                            }}
                          />
                          <span className="h-1.5 w-14 rounded-full bg-[#303036]" />
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          <span className="h-4 rounded border border-[#222226] bg-[#141418]" />
                          <span className="h-4 rounded border border-[#222226] bg-[#141418]" />
                          <span
                            className="h-4 rounded"
                            style={{
                              backgroundColor:
                                palette === 'emerald'
                                  ? '#10b981'
                                  : palette === 'cobalt'
                                    ? '#3b82f6'
                                    : palette === 'terracotta'
                                      ? '#e07232'
                                      : palette === 'crimson'
                                        ? '#e11d48'
                                        : '#ffffff',
                            }}
                          />
                        </div>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1.5 text-xs font-bold text-slate-100">
                          <Moon className="size-3.5 text-brand-400" />
                          Dark Mode
                        </span>
                        {theme === 'dark' && (
                          <span className="grid size-5 place-items-center rounded-full bg-brand-500 text-white keep-white">
                            <Check className="size-3" />
                          </span>
                        )}
                      </div>
                    </button>
                  </div>
                </div>

                {/* Display Controls */}
                <div className="divide-y divide-slate-800/70">
                  <div className="pb-4">
                    <SettingRow
                      title="Font size"
                      description="Adjust interface text scale for high-density monitors or kitchen tablets."
                      control={
                        <div className="w-44">
                          <CustomSelect
                            id="settings-font-scale"
                            variant="sm"
                            searchable={false}
                            value={prefs.fontSize}
                            onChange={(val) => updatePrefs({ fontSize: val as FontScale })}
                            options={[
                              { value: 'compact', label: 'Compact', description: 'More rows on screen' },
                              { value: 'default', label: 'Default', description: 'Balanced readability' },
                              { value: 'comfortable', label: 'Comfortable', description: 'Larger touch text' },
                            ]}
                          />
                        </div>
                      }
                    />
                  </div>

                  <div className="py-4">
                    <SettingRow
                      title="Collapse navigation sidebar"
                      description="Maximize workspace width. You can also toggle anytime with Ctrl+B."
                      control={
                        <ToggleSwitch
                          checked={sidebarCollapsed}
                          onChange={onToggleSidebarCollapsed}
                          label="Collapse sidebar"
                        />
                      }
                    />
                  </div>

                  <div className="py-4">
                    <SettingRow
                      title="Reduced motion"
                      description="Minimize animations and transitions across drawers, modals, and badges."
                      control={
                        <ToggleSwitch
                          checked={prefs.reduceMotion}
                          onChange={(checked) => updatePrefs({ reduceMotion: checked })}
                          label="Reduced motion"
                        />
                      }
                    />
                  </div>

                  <div className="pt-4">
                    <SettingRow
                      title="Reset display preferences"
                      description="Restore default font scale, motion, and notification sound settings."
                      control={
                        <button
                          type="button"
                          onClick={() => {
                            appPreferences.reset();
                            toast.info('Preferences restored to defaults');
                          }}
                          className="btn-secondary px-3 py-1.5 text-xs"
                        >
                          <RotateCcw className="size-3.5" />
                          <span>Reset</span>
                        </button>
                      }
                    />
                  </div>
                </div>
              </div>
            )}

            {/* ==================== TAB 3: NOTIFICATIONS ==================== */}
            {activeTab === 'notifications' && (
              <div className="space-y-5">
                <div className="flex items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-[var(--app-surface-elevated)] p-4">
                  <div className="flex items-center gap-3">
                    <span
                      className={`grid size-10 shrink-0 place-items-center rounded-xl ${
                        prefs.soundEnabled
                          ? 'bg-brand-500/15 text-brand-400 ring-1 ring-brand-500/25'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {prefs.soundEnabled ? <Volume2 className="size-5" /> : <VolumeX className="size-5" />}
                    </span>
                    <div>
                      <p className="text-sm font-bold text-slate-100">Master Audio Alerts</p>
                      <p className="text-xs text-slate-400">
                        {prefs.soundEnabled
                          ? 'Real-time notification chimes are active.'
                          : 'All dashboard audio alerts are muted (visual toasts remain active).'}
                      </p>
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={prefs.soundEnabled}
                    onChange={(checked) => updatePrefs({ soundEnabled: checked })}
                    label="Enable sound alerts"
                  />
                </div>

                <div className="divide-y divide-slate-800/70">
                  <div className="py-4">
                    <SettingRow
                      title="New incoming orders"
                      description="Play a two-tone chime whenever a customer confirms a new Telegram or POS order."
                      control={
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => playOrderChime('test')}
                            className="btn-ghost px-2.5 py-1 text-xs"
                          >
                            Test
                          </button>
                          <ToggleSwitch
                            checked={prefs.soundEnabled && prefs.soundNewOrders}
                            disabled={!prefs.soundEnabled}
                            onChange={(checked) => updatePrefs({ soundNewOrders: checked })}
                            label="New order sound"
                          />
                        </div>
                      }
                    />
                  </div>

                  <div className="py-4">
                    <SettingRow
                      title="Kitchen SLA late order alarm"
                      description="Play an urgent kitchen bell when an active order exceeds its prep ETA."
                      control={
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => playLateOrderAlert(true)}
                            className="btn-ghost px-2.5 py-1 text-xs"
                          >
                            Test
                          </button>
                          <ToggleSwitch
                            checked={prefs.soundEnabled && prefs.soundLateSla}
                            disabled={!prefs.soundEnabled}
                            onChange={(checked) => updatePrefs({ soundLateSla: checked })}
                            label="Kitchen SLA sound"
                          />
                        </div>
                      }
                    />
                  </div>

                  <div className="py-4">
                    <SettingRow
                      title="Human takeover & Owner escalations"
                      description="Chime when a customer requests a human manager or the Restaurant Owner messages you."
                      control={
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => playOrderChime('test')}
                            className="btn-ghost px-2.5 py-1 text-xs"
                          >
                            Test
                          </button>
                          <ToggleSwitch
                            checked={prefs.soundEnabled && prefs.soundEscalations}
                            disabled={!prefs.soundEnabled}
                            onChange={(checked) => updatePrefs({ soundEscalations: checked })}
                            label="Escalation sound"
                          />
                        </div>
                      }
                    />
                  </div>

                  <div className="py-4">
                    <SettingRow
                      title="System workflow error alerts"
                      description="Sound an urgent tone whenever the Global n8n Error Monitor catches a crash or fallback."
                      control={
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => playSystemErrorAlert(true)}
                            className="btn-ghost px-2.5 py-1 text-xs"
                          >
                            Test
                          </button>
                          <ToggleSwitch
                            checked={prefs.soundEnabled && prefs.soundSystemErrors}
                            disabled={!prefs.soundEnabled}
                            onChange={(checked) => updatePrefs({ soundSystemErrors: checked })}
                            label="System error sound"
                            tone="rose"
                          />
                        </div>
                      }
                    />
                  </div>
                </div>

                <div className="rounded-2xl border border-brand-500/20 bg-brand-500/[0.06] px-4 py-3 text-xs leading-relaxed text-slate-300">
                  <strong className="text-brand-400">Quiet-by-default AI chats:</strong> Routine Customer ↔ KHEM AI
                  conversations never trigger alarms so your front-of-house stays distraction-free.
                </div>
              </div>
            )}

            {/* ==================== TAB 4: SHORTCUTS ==================== */}
            {activeTab === 'shortcuts' && (
              <div className="divide-y divide-slate-800/70">
                {[
                  {
                    title: 'Open Global Command Palette',
                    desc: 'Search orders (#1045), dishes, ingredients, customers, or quick actions instantly.',
                    keys: ['Ctrl', 'K'],
                  },
                  {
                    title: 'Open Settings',
                    desc: 'Jump to account, appearance, AI gateway, and system settings.',
                    keys: ['Ctrl', ','],
                  },
                  {
                    title: 'Toggle Ask KHEM Copilot',
                    desc: 'Open or close the natural-language business copilot drawer (EN/AR).',
                    keys: ['Alt', 'K'],
                  },
                  {
                    title: 'Toggle Navigation Sidebar',
                    desc: 'Collapse or expand the left sidebar for wider table & KDS views.',
                    keys: ['Ctrl', 'B'],
                  },
                  {
                    title: 'Close Active Window',
                    desc: 'Dismiss open modals, settings, or quick search popovers.',
                    keys: ['Esc'],
                  },
                ].map((sc) => (
                  <div key={sc.title} className="flex items-center justify-between gap-4 py-4 first:pt-0">
                    <div>
                      <p className="text-sm font-semibold text-slate-100">{sc.title}</p>
                      <p className="mt-0.5 text-xs text-slate-400">{sc.desc}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {sc.keys.map((k) => (
                        <kbd
                          key={k}
                          className="rounded-lg border border-slate-700 bg-[var(--app-surface-elevated)] px-2.5 py-1 font-mono text-[11px] font-bold text-slate-200 shadow-xs"
                        >
                          {k}
                        </kbd>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* ==================== TAB 5: AI ENGINE GATEWAY ==================== */}
            {activeTab === 'ai-engine' && (
              <div className="space-y-4">
                {/* Status Card */}
                <div className="rounded-2xl border border-slate-800 bg-[var(--app-surface-elevated)] p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      {loadingAiStatus ? (
                        <Loader2 className="size-4 animate-spin text-brand-400" />
                      ) : aiReady ? (
                        <CheckCircle2 className="size-4 text-brand-400" />
                      ) : (
                        <AlertTriangle className="size-4 text-amber-400" />
                      )}
                      <div>
                        <p className="text-sm font-semibold text-slate-100">
                          {loadingAiStatus
                            ? 'Checking Supabase Edge Function...'
                            : aiReady
                              ? 'Gemini API Key Configured & Ready'
                              : !aiStatus?.hasLiveSession
                                ? 'Live Admin Session Required'
                                : 'Waiting for GEMINI_API_KEY Secret'}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          Secured via Supabase Edge Function ·{' '}
                          <span className="font-mono text-brand-400">{selectedModel}</span>
                        </p>
                      </div>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        aiReady ? 'bg-brand-500/15 text-brand-400' : 'bg-amber-500/15 text-amber-400'
                      }`}
                    >
                      {aiReady ? 'Online' : 'Action Needed'}
                    </span>
                  </div>

                  {!loadingAiStatus && !aiStatus?.hasLiveSession && (
                    <p className="mt-3 text-xs leading-relaxed text-slate-400">
                      Sign in once with your Live admin account so your browser holds a verified Supabase JWT. After
                      that, live Gemini AI works in both <strong className="text-slate-200">Live</strong> and{' '}
                      <strong className="text-slate-200">Demo</strong> modes.
                    </p>
                  )}

                  {!loadingAiStatus && aiStatus?.hasLiveSession && !aiStatus.configured && (
                    <div className="mt-3 space-y-2.5 text-xs text-slate-400">
                      <p className="leading-relaxed">
                        Add your Google AI Studio key as a server-side secret so it is{' '}
                        <strong className="text-slate-200">never exposed in frontend code</strong>:
                      </p>
                      <ol className="list-decimal space-y-1 pl-4 text-slate-300">
                        <li>Open Supabase Edge Functions Secrets below.</li>
                        <li>
                          Add secret{' '}
                          <code className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-brand-400">
                            GEMINI_API_KEY
                          </code>{' '}
                          with your Google AI Studio key.
                        </li>
                        <li>
                          Return here and click <strong className="text-slate-100">Test Gemini Connection</strong>.
                        </li>
                      </ol>
                      <a
                        href={SUPABASE_SECRETS_URL}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-xl border border-brand-500/35 bg-brand-500/10 px-3 py-1.5 text-xs font-semibold text-brand-400 transition hover:bg-brand-500/20"
                      >
                        <KeyRound className="size-3.5" />
                        Open Supabase Secrets Dashboard
                        <ExternalLink className="size-3" />
                      </a>
                    </div>
                  )}
                </div>

                {/* Active Model & Auto-Fallback */}
                <div className="rounded-2xl border border-slate-800 bg-[var(--app-surface-elevated)] p-4 space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="settings-ai-model-select"
                      className="text-xs font-bold tracking-wide text-slate-200 uppercase"
                    >
                      Active Gemini Model
                    </label>
                    <span className="rounded-full bg-brand-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-brand-400">
                      {currentModelMeta.badge}
                    </span>
                  </div>
                  <CustomSelect
                    id="settings-ai-model-select"
                    variant="sm"
                    searchable={false}
                    value={selectedModel}
                    onChange={(v) => handleModelChange(v as AiModelId)}
                    options={AI_MODEL_OPTIONS.map((opt) => ({
                      value: opt.id,
                      label: `${opt.label} (${opt.badge})`,
                      description: opt.id,
                      badge: opt.badge,
                    }))}
                  />
                  <p className="text-[11.5px] leading-relaxed text-slate-400">
                    {currentModelMeta.description} All models receive identical live Supabase schemas and context.
                  </p>
                  <div className="border-t border-slate-800/80 pt-3.5">
                    <SettingRow
                      title="Auto-fallback on high demand (503 / 429)"
                      description="Automatically switches to backup model if the selected model is overloaded."
                      control={
                        <ToggleSwitch
                          checked={autoFallback}
                          onChange={handleFallbackToggle}
                          label="Auto-fallback on high demand"
                        />
                      }
                    />
                  </div>
                </div>

                {/* Connection Test Actions */}
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={refreshAiStatus}
                    disabled={loadingAiStatus}
                    className="btn-secondary rounded-xl px-3.5 py-2 text-xs"
                  >
                    <RefreshCw className={`size-3.5 ${loadingAiStatus ? 'animate-spin' : ''}`} />
                    Refresh Status
                  </button>
                  <button
                    type="button"
                    onClick={handleTestAiPing}
                    disabled={testingAi || !aiStatus?.hasLiveSession}
                    className="btn-primary rounded-xl px-4 py-2 text-xs"
                  >
                    {testingAi ? (
                      <>
                        <Loader2 className="size-3.5 animate-spin" />
                        Testing Gemini...
                      </>
                    ) : (
                      <>
                        <Zap className="size-3.5" />
                        Test Gemini Connection
                      </>
                    )}
                  </button>
                </div>

                {/* Live Ping Result */}
                {pingResult && (
                  <div className="rounded-2xl border border-brand-500/30 bg-brand-500/10 p-4">
                    <div className="flex items-center justify-between text-xs font-semibold text-brand-400">
                      <span className="flex items-center gap-1.5">
                        <Zap className="size-3.5" />
                        {pingResult.fallbackUsed ? 'Live Response (Auto-Fallback)' : 'Live Gemini Response'}
                      </span>
                      <span className="font-mono">
                        {pingResult.latencyMs}ms · {pingResult.model}
                      </span>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-200">{pingResult.reply}</p>
                  </div>
                )}

                {pingError && (
                  <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-300">
                    <p className="font-semibold text-rose-200">Connection Test Failed</p>
                    <p className="mt-1 leading-relaxed">{pingError}</p>
                  </div>
                )}

                {/* Unlocked Gateway Endpoints */}
                <div className="rounded-2xl border border-slate-800/80 bg-[var(--app-surface-elevated)] p-4">
                  <p className="mb-2.5 flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                    <ShieldCheck className="size-3.5 text-brand-400" />
                    Unlocked Gateway Endpoints (Admin-Only RLS)
                  </p>
                  <div className="grid grid-cols-1 gap-1.5 text-xs text-slate-300 sm:grid-cols-2">
                    {[
                      'Order Discrepancy Audit',
                      'Ask KHEM Copilot (EN/AR)',
                      'Vision Invoice OCR',
                      'Stock-Out Forecaster',
                      'VIP Churn Win-Back',
                      'Menu Profit Strategy',
                    ].map((ep) => (
                      <div
                        key={ep}
                        className="flex items-center gap-2 rounded-xl border border-slate-800/70 bg-[var(--app-surface)] px-3 py-2"
                      >
                        <span className="size-1.5 rounded-full bg-brand-400" />
                        <span>{ep}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* ==================== TAB 6: DATA & DEMO ==================== */}
            {activeTab === 'data' && (
              <div className="space-y-5">
                {/* Data Source Mode Switch */}
                <div className="border-b border-slate-800/70 pb-5">
                  <SettingRow
                    title="Active Data Source"
                    description="Switch between your live Supabase restaurant database and the local 35-day demo sandbox."
                    control={
                      <div className="inline-flex rounded-xl border border-slate-800 bg-[var(--app-surface-elevated)] p-0.5">
                        <button
                          type="button"
                          onClick={() => handleModeSwitch('live')}
                          className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                            mode === 'live'
                              ? 'bg-brand-500/15 text-brand-400 ring-1 ring-brand-500/30'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          <Database className="size-3.5" />
                          Live DB
                        </button>
                        <button
                          type="button"
                          onClick={() => handleModeSwitch('demo')}
                          className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                            mode === 'demo'
                              ? 'bg-amber-500/15 text-amber-400 ring-1 ring-amber-500/30'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          <FlaskConical className="size-3.5" />
                          Demo
                        </button>
                      </div>
                    }
                  />
                </div>

                {/* Connection Diagnostics Card */}
                <div className="rounded-2xl border border-slate-800 bg-[var(--app-surface-elevated)] p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className={`size-2.5 rounded-full ${connUi.dot}`} />
                      <p className="text-sm font-bold text-slate-100">Connection Diagnostics</p>
                    </div>
                    <button
                      type="button"
                      onClick={handleRecheckConnection}
                      disabled={checkingConn}
                      className="btn-secondary px-3 py-1 text-xs"
                    >
                      <RefreshCw className={`size-3 ${checkingConn ? 'animate-spin' : ''}`} />
                      <span>Re-check</span>
                    </button>
                  </div>

                  <dl className="mt-3.5 grid gap-2 text-xs sm:grid-cols-2">
                    <div className="flex items-center justify-between rounded-xl border border-slate-800/70 bg-[var(--app-surface)] px-3 py-2">
                      <dt className="text-slate-500">Status</dt>
                      <dd className={`font-semibold ${connUi.text}`}>{connUi.label}</dd>
                    </div>
                    <div className="flex items-center justify-between rounded-xl border border-slate-800/70 bg-[var(--app-surface)] px-3 py-2">
                      <dt className="text-slate-500">Latency</dt>
                      <dd className="font-mono font-semibold text-slate-200">
                        {connection.latencyMs !== null ? `${connection.latencyMs} ms` : '—'}
                      </dd>
                    </div>
                    {mode === 'live' && (
                      <div className="flex items-center justify-between rounded-xl border border-slate-800/70 bg-[var(--app-surface)] px-3 py-2 sm:col-span-2">
                        <dt className="text-slate-500">Supabase Host</dt>
                        <dd className="truncate font-mono text-slate-200">{supabaseHost}</dd>
                      </div>
                    )}
                    <div className="flex items-center justify-between rounded-xl border border-slate-800/70 bg-[var(--app-surface)] px-3 py-2 sm:col-span-2">
                      <dt className="text-slate-500">Last Checked</dt>
                      <dd className="text-slate-300">{formatRelativeTime(connection.checkedAt)}</dd>
                    </div>
                  </dl>
                  {connection.message && (
                    <p className="mt-2.5 rounded-xl bg-slate-950/60 px-3 py-2 text-xs text-slate-400">
                      {connection.message}
                    </p>
                  )}
                </div>

                {/* Demo Sandbox Controls */}
                {mode === 'demo' ? (
                  <div className="rounded-2xl border border-amber-500/25 bg-amber-500/[0.04] p-4 space-y-4">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-bold tracking-wider text-amber-400 uppercase">Demo Sandbox Controls</p>
                      <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-400">
                        Local only
                      </span>
                    </div>

                    <label className="block text-xs text-slate-300">
                      <span className="flex justify-between">
                        <span>Simulated network latency</span>
                        <span className="font-mono font-semibold text-slate-100">{demo.latencyMs}ms</span>
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={3000}
                        step={50}
                        value={demo.latencyMs}
                        onChange={(e) => updateDemo({ latencyMs: Number(e.target.value) })}
                        className="mt-2 w-full accent-amber-400"
                      />
                    </label>

                    <SettingRow
                      title="Simulate API errors"
                      description="Force random network failures to test error banners and retry buttons."
                      control={
                        <ToggleSwitch
                          checked={demo.simulateErrors}
                          onChange={(checked) => updateDemo({ simulateErrors: checked })}
                          label="Simulate API errors"
                          tone="rose"
                        />
                      }
                    />

                    <div className="flex flex-wrap gap-2 border-t border-slate-800/70 pt-3">
                      <button
                        type="button"
                        onClick={handleSimulateOrder}
                        disabled={simulatingOrder}
                        className="btn-primary flex-1 py-2 text-xs"
                      >
                        <Zap className={`size-3.5 ${simulatingOrder ? 'animate-pulse' : ''}`} />
                        <span>{simulatingOrder ? 'Simulating...' : 'Simulate Bot Order'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          resetDemoData();
                          toast.success('Demo dataset reset', 'Restored all mock orders, chats, and stock levels.');
                        }}
                        className="btn-secondary flex-1 py-2 text-xs"
                      >
                        <RotateCcw className="size-3.5" />
                        <span>Reset Demo Data</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-[var(--app-surface-elevated)] p-4">
                    <div>
                      <p className="text-xs font-semibold text-slate-200">Sandbox &amp; Order Simulator</p>
                      <p className="mt-0.5 text-[11.5px] text-slate-400">
                        Order simulation and fault injection are disabled in Live DB to keep production data clean.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleModeSwitch('demo')}
                      className="btn-secondary px-3 py-1.5 text-xs"
                    >
                      <FlaskConical className="size-3.5 text-amber-400" />
                      <span>Switch to Demo</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* ==================== TAB 7: INTEGRATIONS & ABOUT ==================== */}
            {activeTab === 'integrations' && (
              <div className="space-y-4">
                {[
                  {
                    icon: Bot,
                    color: 'bg-brand-500/15 text-brand-400 ring-brand-500/25',
                    title: 'Customer Telegram AI Bot & Guardrails',
                    status: 'Active',
                    desc: 'Live customer ordering, RAG menu lookup, escalation whisper notes, and editable bot knowledge rules.',
                    actionLabel: 'Open Bot Monitor',
                    path: '/bot-conversations',
                  },
                  {
                    icon: Crown,
                    color: 'bg-amber-500/15 text-amber-400 ring-amber-500/25',
                    title: 'Owner Executive Bridge',
                    status: 'Active',
                    desc: 'Private executive AI Chief-of-Staff with 3× daily stock briefs, live takeover, and session resets.',
                    actionLabel: 'Open Owner Bridge',
                    path: '/owner-chat',
                  },
                  {
                    icon: Flame,
                    color: 'bg-violet-500/15 text-violet-400 ring-violet-500/25',
                    title: 'Kitchen Display (KDS) & Rider Dispatch',
                    status: 'Realtime',
                    desc: 'Live prep SLA countdowns, automatic ingredient stock deduction, and Telegram dispatch notifications.',
                    actionLabel: 'Open Kitchen KDS',
                    path: '/kitchen',
                  },
                  {
                    icon: AlertTriangle,
                    color: 'bg-rose-500/15 text-rose-400 ring-rose-500/25',
                    title: 'Global Workflow Error & Incident Monitor',
                    status: 'Active',
                    desc: 'Shared n8n Error Trigger attached to all 4 production workflows — logs to the Topbar Notification Bell, alerts Admin on Telegram, and supports Email failover.',
                    actionLabel: 'Open Bot Monitor',
                    path: '/bot-conversations',
                  },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.title}
                      className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-800 bg-[var(--app-surface-elevated)] p-4 sm:flex-row sm:items-center"
                    >
                      <div className="flex items-start gap-3">
                        <span className={`grid size-10 shrink-0 place-items-center rounded-xl ring-1 ${item.color}`}>
                          <Icon className="size-5" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-bold text-slate-100">{item.title}</p>
                            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
                              {item.status}
                            </span>
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-slate-400">{item.desc}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => jumpToPage(item.path)}
                        className="btn-secondary shrink-0 px-3 py-1.5 text-xs"
                      >
                        <span>{item.actionLabel}</span>
                        <ArrowUpRight className="size-3.5" />
                      </button>
                    </div>
                  );
                })}

                <div className="rounded-2xl border border-slate-800/80 bg-[var(--app-surface-elevated)] p-4 text-xs text-slate-400">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-200">KHEM AI · Smart Restaurant OS</span>
                    <span className="font-mono text-[11px] text-slate-500">DEPI Graduation Project</span>
                  </div>
                  <p className="mt-1.5 leading-relaxed">
                    Powered by Supabase PostgreSQL + Realtime + Edge Functions, Google Gemini AI Gateway, and n8n
                    autonomous Telegram agents.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/* ==================== Shared Primitives ==================== */

function SettingRow({
  title,
  description,
  control,
}: {
  title: string;
  description: string;
  control: ReactNode;
}) {
  return (
    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
      <div className="min-w-0 pr-2">
        <p className="text-sm font-semibold text-slate-100">{title}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-slate-400">{description}</p>
      </div>
      <div className="shrink-0">{control}</div>
    </div>
  );
}

function ToggleSwitch({
  checked,
  onChange,
  label,
  disabled = false,
  tone = 'brand',
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
  tone?: 'brand' | 'rose';
}) {
  const activeBg = tone === 'rose' ? 'bg-rose-500' : 'bg-brand-500';
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
        checked ? activeBg : 'bg-slate-700'
      }`}
    >
      <span
        className={`inline-block size-4 rounded-full bg-white shadow-sm transition-transform ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  );
}
