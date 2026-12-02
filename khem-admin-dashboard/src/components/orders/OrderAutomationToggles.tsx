import { useCallback, useEffect, useState } from 'react';
import { Zap } from 'lucide-react';
import { khemApi, getErrorMessage } from '../../services/khemApi';
import { useRealtimeSync } from '../../hooks/useRealtimeSync';
import { useDataMode } from '../../context/DataModeContext';
import { useToast } from '../ui/Toast';

interface OrderAutomationTogglesProps {
  compact?: boolean;
}

export function OrderAutomationToggles({ compact = false }: OrderAutomationTogglesProps) {
  const { mode } = useDataMode();
  const toast = useToast();

  const [autoConfirmEnabled, setAutoConfirmEnabled] = useState(false);
  const [autoConfirmThreshold, setAutoConfirmThreshold] = useState(95);
  const [busy, setBusy] = useState(false);

  const loadSettings = useCallback(async () => {
    try {
      const s = await khemApi.getBotSettings();
      if (s) {
        setAutoConfirmEnabled(Boolean(s.auto_confirm_enabled));
        setAutoConfirmThreshold(Number(s.auto_confirm_threshold ?? 95));
      }
    } catch {
      /* non-fatal */
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings, mode]);

  useRealtimeSync(['bot_settings'], () => {
    void loadSettings();
  });

  const handleToggleAutoConfirm = async () => {
    setBusy(true);
    const next = !autoConfirmEnabled;
    try {
      await khemApi.updateBotSettings({
        auto_confirm_enabled: next,
        auto_confirm_threshold: autoConfirmThreshold,
      });
      setAutoConfirmEnabled(next);
      toast.success(
        next ? `Auto-Confirm (>${autoConfirmThreshold}%) Enabled` : 'Auto-Confirm Paused',
        next
          ? `Orders scoring >${autoConfirmThreshold}% will silently apply any AI fixes and move from Pending → Confirmed. Orders ≤${autoConfirmThreshold}% will notify you to check.`
          : 'AI will still verify every incoming order automatically and offer 1-Click Apply Fixes & Confirm when needed.',
      );
    } catch (err) {
      toast.error('Could not update Auto-Confirm', getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const pad = compact ? 'px-2.5 py-1.5 text-[11.5px]' : 'px-3 py-2 text-xs';

  return (
    <button
      type="button"
      onClick={() => void handleToggleAutoConfirm()}
      disabled={busy}
      className={`inline-flex items-center gap-1.5 rounded-xl border font-semibold transition disabled:opacity-60 ${pad} ${
        autoConfirmEnabled
          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/20'
          : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-slate-200'
      }`}
      title={`When ON, incoming orders scoring >${autoConfirmThreshold}% AI confidence silently apply any AI fixes and move from Pending → Confirmed. Orders ≤${autoConfirmThreshold}% notify you to review.`}
    >
      <Zap className="size-3.5 shrink-0" />
      <span>
        Auto-Confirm:{' '}
        <strong className="font-mono tabular-nums">
          {autoConfirmEnabled ? `ON >${autoConfirmThreshold}%` : 'OFF'}
        </strong>
      </span>
    </button>
  );
}
