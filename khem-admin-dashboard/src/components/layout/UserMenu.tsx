import { useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, ChevronDown, Lock, LogOut, Pencil, Settings, ShieldCheck, Sparkles, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useClickOutside } from '../../hooks/useClickOutside';
import { initials, titleCase } from '../../lib/format';
import { getErrorMessage } from '../../services/khemApi';
import { useToast } from '../ui/Toast';
import type { SettingsTabId } from '../settings/SettingsModal';

interface UserMenuProps {
  onOpenSettings?: (tab?: SettingsTabId) => void;
}

export function UserMenu({ onOpenSettings }: UserMenuProps) {
  const { admin, user, updateDisplayName, signOut } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [savingName, setSavingName] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(
    ref,
    () => {
      setOpen(false);
      setEditingName(false);
    },
    open,
  );

  const displayEmail = admin?.email ?? user?.email ?? '';
  const name = admin?.full_name?.trim() || displayEmail || 'Admin';

  const startEditName = () => {
    setDraftName(admin?.full_name?.trim() || '');
    setEditingName(true);
  };

  const handleSaveName = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = draftName.trim();
    if (!cleaned) {
      toast.warning('Name required', 'Enter a display name to show in Telegram chats.');
      return;
    }
    setSavingName(true);
    try {
      await updateDisplayName(cleaned);
      setEditingName(false);
      toast.success(
        'Display Name Updated',
        `Telegram replies will now appear as "${cleaned}" (login email unchanged).`,
      );
    } catch (err) {
      toast.error('Could not update display name', getErrorMessage(err));
    } finally {
      setSavingName(false);
    }
  };

  const handleSignOut = async () => {
    setOpen(false);
    setEditingName(false);
    try {
      await signOut();
      toast.success('Signed out');
      navigate('/login', { replace: true });
    } catch (err) {
      toast.error('Sign-out failed', (err as Error).message);
    }
  };

  return (
    <div ref={ref} className="relative">
      <button
        id="user-menu-button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="flex items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950/60 py-1 pr-2.5 pl-1 transition hover:border-slate-700"
      >
        <span className="keep-white grid size-8 place-items-center rounded-lg bg-gradient-to-br from-brand-500 to-teal-500 text-xs font-bold text-white shadow-xs">
          {initials(name)}
        </span>
        <span className="hidden text-left leading-tight md:block">
          <span className="block max-w-[140px] truncate text-xs font-bold text-slate-100">{name}</span>
          <span className="block max-w-[150px] truncate text-[11px] text-slate-500">
            {displayEmail || (admin?.role ? titleCase(admin.role) : 'Admin')}
          </span>
        </span>
        <ChevronDown className={`hidden size-3.5 text-slate-500 transition-transform md:block ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          role="menu"
          className="animate-fade-up fixed inset-x-3 top-[4.5rem] z-50 overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/95 shadow-2xl shadow-black/50 backdrop-blur-xl sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:mt-2 sm:w-76"
        >
          <div className="border-b border-slate-800 p-4 space-y-2.5">
            {editingName ? (
              <form onSubmit={handleSaveName} className="space-y-2">
                <div className="flex items-center justify-between">
                  <label htmlFor="admin-display-name-input" className="text-[11px] font-semibold text-slate-300">
                    Telegram Chat Display Name
                  </label>
                  <button
                    type="button"
                    onClick={() => setEditingName(false)}
                    className="rounded p-0.5 text-slate-400 hover:text-slate-200"
                    aria-label="Cancel editing display name"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
                <input
                  id="admin-display-name-input"
                  type="text"
                  maxLength={60}
                  autoFocus
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  placeholder="e.g. Mohamed (KHEM Manager)"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-brand-500 focus:outline-none"
                />
                <p className="text-[10.5px] leading-snug text-slate-500">
                  Shown to customers &amp; the Owner when you reply on Telegram. Your login email stays unchanged.
                </p>
                <div className="flex items-center gap-1.5 pt-0.5">
                  <button
                    type="submit"
                    disabled={savingName || !draftName.trim()}
                    className="btn-primary flex-1 py-1.5 text-xs font-semibold"
                  >
                    <Check className="size-3.5" />
                    <span>{savingName ? 'Saving...' : 'Save Name'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingName(false)}
                    className="btn-secondary px-2.5 py-1.5 text-xs"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-100">{name}</p>
                    <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-slate-500" title="Login email (fixed)">
                      <Lock className="size-2.5 shrink-0 text-slate-600" />
                      <span className="truncate">{displayEmail}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={startEditName}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-800/70 px-2 py-1 text-[11px] font-medium text-slate-300 transition hover:border-brand-500/40 hover:text-brand-300"
                    title="Change the name shown in Telegram chats (keeps your email unchanged)"
                  >
                    <Pencil className="size-3" />
                    <span>Edit</span>
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 rounded-md bg-brand-500/10 px-2 py-0.5 text-[11px] font-medium text-brand-300 ring-1 ring-brand-500/20">
                    <ShieldCheck className="size-3" />
                    {admin?.role ? `Verified admin · ${titleCase(admin.role)}` : 'Verified admin'}
                  </span>
                </div>
              </>
            )}
          </div>
          <div className="p-1.5 space-y-0.5">
            {!editingName && (
              <button
                type="button"
                role="menuitem"
                onClick={startEditName}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-slate-300 transition hover:bg-slate-800/70 hover:text-slate-100"
              >
                <Pencil className="size-4 text-brand-400" />
                Change Telegram chat name
              </button>
            )}
            {onOpenSettings && (
              <>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    setEditingName(false);
                    onOpenSettings('ai-engine');
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-slate-300 transition hover:bg-slate-800/70 hover:text-slate-100"
                >
                  <Sparkles className="size-4 text-brand-400" />
                  KHEM AI Engine Gateway
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    setEditingName(false);
                    onOpenSettings('account');
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-slate-300 transition hover:bg-slate-800/70 hover:text-slate-100"
                >
                  <Settings className="size-4 text-slate-400" />
                  Workspace Settings
                </button>
              </>
            )}
            <div className="my-1 border-t border-slate-800/70" />
            <button
              id="sign-out-button"
              role="menuitem"
              onClick={handleSignOut}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-slate-300 transition hover:bg-rose-500/10 hover:text-rose-300"
            >
              <LogOut className="size-4" />
              Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
