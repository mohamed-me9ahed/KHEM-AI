import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Bot,
  Check,
  CheckCheck,
  Clock3,
  Crown,
  ExternalLink,
  Flame,
  Package,
  ReceiptText,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
  TrendingUp,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { useClickOutside } from '../../hooks/useClickOutside';
import { useDataMode } from '../../context/DataModeContext';
import { useOrderDrawer } from '../../context/OrderDrawerContext';
import { useKitchenSla } from '../../context/KitchenSlaContext';
import { useToast } from '../ui/Toast';
import { khemApi, getErrorMessage, resolveStockStatus } from '../../services/khemApi';
import { formatCurrency, formatNumber, formatRelativeTime, titleCase } from '../../lib/format';
import { playOrderChime, playSystemErrorAlert } from '../../lib/sound';
import {
  describeProposedAction,
  executeProposedAction,
  extractProposedAction,
  extractSourceAgent,
} from '../../lib/agentActions';
import type {
  AiInsight,
  InventoryMovementWithIngredient,
  InventoryStatus,
  OrderWithCustomer,
  ProposedAction,
} from '../../types/database';

type FilterTab = 'all' | 'actions' | 'errors' | 'orders' | 'ops';

interface UnifiedActivityItem {
  id: string;
  kind: 'insight' | 'order' | 'late_sla' | 'low_stock' | 'waste';
  category: Exclude<FilterTab, 'all'>;
  severity: 'critical' | 'warning' | 'info' | 'opportunity';
  title: string;
  summary: string;
  timestamp: string;
  isResolved: boolean;
  resolvedLabel?: string;
  insight?: AiInsight;
  proposedAction?: ProposedAction | null;
  sourceAgentLabel?: string;
  orderId?: string;
  ingredientId?: string;
  ingredientName?: string;
  execUrl?: string | null;
  editorUrl?: string | null;
  failedNode?: string | null;
  occCount?: number;
  isFallback?: boolean;
  dest?: { label: string; path: string } | null;
}

const N8N_ERROR_MONITOR_URL = 'https://khemkhem.app.n8n.cloud/workflow/6kCnXt8NHOAI7VER';
const ACTIVITY_READ_STORAGE_KEY = 'khem.activityReadIds.v1';

function readAckIds(): Set<string> {
  try {
    const raw = localStorage.getItem(ACTIVITY_READ_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.filter((x): x is string => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function saveAckIds(ids: Set<string>): void {
  try {
    // Keep the most recent 250 acknowledged synthetic IDs to prevent unbounded growth
    const arr = Array.from(ids).slice(-250);
    localStorage.setItem(ACTIVITY_READ_STORAGE_KEY, JSON.stringify(arr));
  } catch {
    /* ignore storage error */
  }
}

export function NotificationBell() {
  const { mode } = useDataMode();
  const { activeOrderId, isOpen: isOrderDrawerOpen, openOrder } = useOrderDrawer();
  const { queue: slaQueue } = useKitchenSla();
  const toast = useToast();
  const navigate = useNavigate();

  const openOrderRef = useRef<{ id: string | null; open: boolean }>({ id: activeOrderId, open: isOrderDrawerOpen });
  useEffect(() => {
    openOrderRef.current = { id: activeOrderId, open: isOrderDrawerOpen };
  }, [activeOrderId, isOrderDrawerOpen]);

  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<FilterTab>('all');
  const [showResolved, setShowResolved] = useState(false);
  const [insights, setInsights] = useState<AiInsight[]>([]);
  const [recentOrders, setRecentOrders] = useState<OrderWithCustomer[]>([]);
  const [inventory, setInventory] = useState<InventoryStatus[]>([]);
  const [wasteMovements, setWasteMovements] = useState<InventoryMovementWithIngredient[]>([]);
  const [ackIds, setAckIds] = useState<Set<string>>(() => readAckIds());
  const [loading, setLoading] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const seenInsightIdsRef = useRef<Set<string>>(new Set());

  useClickOutside(containerRef, () => setOpen(false), open);

  const loadAllActivity = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [insightList, orderList, invList, movList] = await Promise.all([
        khemApi.listAiInsights().catch(() => [] as AiInsight[]),
        khemApi.listOrders({ limit: 15 }).catch(() => [] as OrderWithCustomer[]),
        khemApi.getInventoryStatus().catch(() => [] as InventoryStatus[]),
        khemApi.listInventoryMovements(50).catch(() => [] as InventoryMovementWithIngredient[]),
      ]);
      setInsights(insightList);
      for (const item of insightList) seenInsightIdsRef.current.add(item.id);
      setRecentOrders(orderList);
      setInventory(invList);
      setWasteMovements(movList.filter((m) => m.movement_type === 'waste').slice(0, 8));
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  // Suppress notifications for the order whose drawer is currently open
  useEffect(() => {
    if (!isOrderDrawerOpen || !activeOrderId) return;
    setAckIds((prev) => {
      const orderSynId = `order:${mode}:${activeOrderId}`;
      const next = new Set(prev);
      let changed = false;
      if (!next.has(orderSynId)) {
        next.add(orderSynId);
        changed = true;
      }
      for (const snap of slaQueue) {
        if (snap.order.id === activeOrderId) {
          const lateSynId = `late:${mode}:${snap.order.id}:${snap.order.status}`;
          if (!next.has(lateSynId)) {
            next.add(lateSynId);
            changed = true;
          }
        }
      }
      if (changed) {
        saveAckIds(next);
        return next;
      }
      return prev;
    });
  }, [isOrderDrawerOpen, activeOrderId, mode, slaQueue]);

  useEffect(() => {
    seenInsightIdsRef.current.clear();
    void loadAllActivity();

    const unsubTables = khemApi.subscribeToTables(
      ['ai_insights_log', 'inventory_movements', 'ingredients'],
      (event) => {
        void loadAllActivity(true);

        if (event.table === 'ai_insights_log' && event.eventType === 'INSERT' && event.record) {
          const rec = event.record as Partial<AiInsight>;
          if (!rec.id || seenInsightIdsRef.current.has(rec.id)) return;
          seenInsightIdsRef.current.add(rec.id);

          if (rec.insight_type === 'system_error') {
            playSystemErrorAlert();
            const isFallback = rec.payload?.source === 'fallback_reply';
            toast.show({
              variant: isFallback ? 'warning' : 'error',
              duration: 10000,
              title: rec.title || 'n8n Workflow Error Detected',
              description: rec.summary || 'Open the Notification Bell to inspect the failed node and execution log.',
              action: {
                label: 'Inspect Error →',
                onClick: () => {
                  setTab('errors');
                  setOpen(true);
                },
              },
            });
          } else if (rec.insight_type === 'action_proposal') {
            const proposed = extractProposedAction(rec as AiInsight);
            // Suppress alert if this action targets the order whose drawer is already open
            if (proposed?.order_id && openOrderRef.current.open && openOrderRef.current.id === proposed.order_id) {
              return;
            }
            const pres = proposed ? describeProposedAction(proposed, extractSourceAgent(rec as AiInsight)) : null;
            playOrderChime('order');
            toast.show({
              variant: rec.severity === 'warning' ? 'warning' : 'info',
              duration: 10000,
              title: rec.title || '1-Click AI Action Ready',
              description: pres ? `${pres.sourceLabel} · ${pres.preview}` : (rec.summary || 'Open Notifications to apply in 1 click.'),
              action:
                proposed && pres?.canExecute && rec.id
                  ? {
                      label: `⚡ ${pres.buttonLabel}`,
                      onClick: () => {
                        void (async () => {
                          try {
                            const res = await executeProposedAction(proposed);
                            await khemApi.updateAiInsightStatus(rec.id!, 'actioned');
                            toast.success(res.title, res.detail);
                            await loadAllActivity(true);
                          } catch (err) {
                            toast.error('Could not apply action', getErrorMessage(err));
                          }
                        })();
                      },
                    }
                  : {
                      label: 'Review Action →',
                      onClick: () => {
                        setTab('actions');
                        setOpen(true);
                      },
                    },
            });
          }
        }
      },
    );

    const unsubOrders = khemApi.subscribeToOrders(() => {
      void loadAllActivity(true);
    });

    return () => {
      unsubTables();
      unsubOrders();
    };
  }, [mode, loadAllActivity, toast]);

  const unifiedItems = useMemo<UnifiedActivityItem[]>(() => {
    const out: UnifiedActivityItem[] = [];
    const nowMs = Date.now();
    const twentyFourHoursAgo = nowMs - 24 * 60 * 60 * 1000;

    // 1. Persisted AI Insights, 1-Click Agent Action Proposals & Workflow System Errors (`ai_insights_log`)
    for (const item of insights) {
      const isError = item.insight_type === 'system_error';
      const proposedAction = extractProposedAction(item);
      const isActionProposal = item.insight_type === 'action_proposal' || Boolean(proposedAction);
      const payload = (item.payload ?? {}) as Record<string, unknown>;
      const failedNode = typeof payload.failed_node === 'string' ? payload.failed_node : null;
      const execUrl =
        typeof payload.last_execution_url === 'string'
          ? payload.last_execution_url
          : typeof payload.execution_url === 'string'
            ? payload.execution_url
            : null;
      const editorUrl = typeof payload.editor_url === 'string' ? payload.editor_url : null;
      const occCount = Number(payload.occurrence_count ?? 1);
      const isFallback = payload.source === 'fallback_reply';

      let dest: { label: string; path: string } | null = null;
      if (item.insight_type === 'copilot_note') {
        dest = item.title.toLowerCase().includes('owner')
          ? { label: 'Open Owner Bridge', path: '/owner-chat' }
          : { label: 'Open Bot Monitor', path: '/bot-conversations' };
      } else if (item.insight_type === 'auto_86' || item.insight_type === 'stock_forecast') {
        dest = { label: 'Open Inventory', path: '/inventory' };
      } else if (item.insight_type === 'churn_alert') {
        dest = { label: 'Open Customers', path: '/customers' };
      } else if (item.insight_type === 'margin_tip') {
        dest = { label: 'Open Analytics', path: '/analytics' };
      } else if (item.insight_type === 'order_discrepancy') {
        dest = { label: 'Open Orders', path: '/orders' };
      }

      const targetOrderId = proposedAction?.order_id ? String(proposedAction.order_id) : undefined;
      const isCurrentlyOpenOrder = Boolean(isOrderDrawerOpen && activeOrderId && targetOrderId === activeOrderId);

      out.push({
        id: `insight:${item.id}`,
        kind: 'insight',
        category: isError ? 'errors' : isActionProposal ? 'actions' : 'ops',
        severity: item.severity,
        title: item.title,
        summary: item.summary,
        timestamp: item.created_at,
        isResolved: item.status !== 'active' || (isCurrentlyOpenOrder && item.status === 'active' && !proposedAction),
        resolvedLabel: item.status,
        insight: item,
        proposedAction,
        sourceAgentLabel: isActionProposal ? extractSourceAgent(item) : undefined,
        orderId: targetOrderId,
        execUrl,
        editorUrl,
        failedNode,
        occCount,
        isFallback,
        dest,
      });
    }

    // 2. Live Overdue Kitchen SLA Orders (suppressed if order drawer is open)
    for (const snap of slaQueue) {
      if (!snap.isLate) continue;
      const synId = `late:${mode}:${snap.order.id}:${snap.order.status}`;
      const isOpenNow = isOrderDrawerOpen && activeOrderId === snap.order.id;
      const customerFirst = (snap.order.customer?.full_name ?? 'Guest').split(' ')[0];
      out.push({
        id: synId,
        kind: 'late_sla',
        category: 'orders',
        severity: 'critical',
        title: `Kitchen SLA Overdue — Order #${snap.order.order_number}`,
        summary: `${customerFirst}'s order (${titleCase(snap.order.status.replace(/_/g, ' '))}) is +${snap.overdueMinutes}m past its ${snap.estimate.expectedPrepMinutes}m ETA.`,
        timestamp: snap.order.updated_at || snap.order.created_at,
        isResolved: ackIds.has(synId) || isOpenNow,
        resolvedLabel: 'acknowledged',
        orderId: snap.order.id,
      });
    }

    // 3. Recent Incoming Orders (last 24h, up to 6 latest; suppressed if drawer is open)
    const recent24hOrders = recentOrders
      .filter((o) => new Date(o.created_at).getTime() >= twentyFourHoursAgo)
      .slice(0, 6);

    for (const o of recent24hOrders) {
      const synId = `order:${mode}:${o.id}`;
      const isOpenNow = isOrderDrawerOpen && activeOrderId === o.id;
      const srcLabel = o.is_complimentary
        ? '🎁 Complimentary Gift'
        : o.source === 'telegram'
          ? 'Telegram AI Bot'
          : titleCase(o.source.replace(/_/g, ' '));
      out.push({
        id: synId,
        kind: 'order',
        category: 'orders',
        severity: o.status === 'pending' ? 'warning' : 'info',
        title: `${o.is_complimentary ? '🎁 Gift Order' : 'New Order'} #${o.order_number} · ${o.customer?.full_name ?? 'Guest'}`,
        summary: `${srcLabel} · ${formatCurrency(o.total_amount)} · Status: ${titleCase(o.status.replace(/_/g, ' '))}`,
        timestamp: o.created_at,
        isResolved: ackIds.has(synId) || isOpenNow || o.status === 'delivered' || o.status === 'cancelled',
        resolvedLabel: o.status === 'delivered' ? 'delivered' : 'seen',
        orderId: o.id,
      });
    }

    // 4. Low-Stock & Out-of-Stock Triggers
    for (const ing of inventory) {
      const minStock = Number(ing.minimum_stock ?? ing.reorder_level ?? 0);
      const st = resolveStockStatus(ing.current_stock, minStock);
      if (st === 'in_stock') continue;
      const synId = `stock:${mode}:${ing.ingredient_id}:${st}`;
      out.push({
        id: synId,
        kind: 'low_stock',
        category: 'ops',
        severity: st === 'out_of_stock' ? 'critical' : 'warning',
        title:
          st === 'out_of_stock'
            ? `Out of Stock — ${ing.name}`
            : `Low Stock Trigger — ${ing.name}`,
        summary: `Only ${formatNumber(ing.current_stock)} ${ing.unit} remaining (minimum threshold: ${formatNumber(minStock)} ${ing.unit}). Click to restock immediately.`,
        timestamp: ing.last_movement_at || new Date(nowMs - 5 * 60_000).toISOString(),
        isResolved: ackIds.has(synId),
        resolvedLabel: 'seen',
        ingredientId: ing.ingredient_id,
        ingredientName: ing.name,
      });
    }

    // 5. High-Waste Anomalies (recent waste movements in last 7 days)
    const sevenDaysAgo = nowMs - 7 * 24 * 60 * 60 * 1000;
    for (const mov of wasteMovements) {
      if (new Date(mov.created_at).getTime() < sevenDaysAgo) continue;
      const synId = `waste:${mode}:${mov.id}`;
      const qty = Math.abs(Number(mov.quantity ?? 0));
      const unit = mov.ingredient?.unit ?? 'units';
      const ingName = mov.ingredient?.name ?? 'Ingredient';
      out.push({
        id: synId,
        kind: 'waste',
        category: 'ops',
        severity: 'warning',
        title: `Waste Logged — ${ingName} (-${formatNumber(qty)} ${unit})`,
        summary: mov.note?.trim() || 'Logged as kitchen waste. Review inventory waste ledger to prevent margin leakage.',
        timestamp: mov.created_at,
        isResolved: ackIds.has(synId),
        resolvedLabel: 'reviewed',
        dest: { label: 'View Waste Log', path: '/inventory?tab=movements&type=waste' },
      });
    }

    // Sort: active system errors & 1-click action proposals first, then active items newest first, then resolved newest first
    return out.sort((a, b) => {
      if (a.isResolved !== b.isResolved) return a.isResolved ? 1 : -1;
      if (!a.isResolved && a.category === 'errors' && b.category !== 'errors') return -1;
      if (!b.isResolved && b.category === 'errors' && a.category !== 'errors') return 1;
      if (!a.isResolved && a.category === 'actions' && b.category !== 'actions') return -1;
      if (!b.isResolved && b.category === 'actions' && a.category !== 'actions') return 1;
      return b.timestamp.localeCompare(a.timestamp);
    });
  }, [insights, slaQueue, recentOrders, inventory, wasteMovements, ackIds, mode, activeOrderId, isOrderDrawerOpen]);

  const activeItems = useMemo(() => unifiedItems.filter((i) => !i.isResolved), [unifiedItems]);
  const activeActionCount = useMemo(() => activeItems.filter((i) => i.category === 'actions').length, [activeItems]);
  const activeErrorCount = useMemo(() => activeItems.filter((i) => i.category === 'errors').length, [activeItems]);
  const activeOrderCount = useMemo(() => activeItems.filter((i) => i.category === 'orders').length, [activeItems]);
  const activeOpsCount = useMemo(() => activeItems.filter((i) => i.category === 'ops').length, [activeItems]);
  const activeCriticalCount = useMemo(
    () => activeItems.filter((i) => i.severity === 'critical' || i.category === 'errors').length,
    [activeItems],
  );

  const visibleItems = useMemo(() => {
    return unifiedItems.filter((item) => {
      if (!showResolved && item.isResolved) return false;
      if (tab === 'all') return true;
      return item.category === tab;
    });
  }, [unifiedItems, tab, showResolved]);

  const acknowledgeSynthetic = (synId: string) => {
    setAckIds((prev) => {
      const next = new Set(prev);
      next.add(synId);
      saveAckIds(next);
      return next;
    });
  };

  const handleResolveItem = async (item: UnifiedActivityItem, modeAction: 'actioned' | 'dismissed') => {
    if (item.kind === 'insight' && item.insight) {
      setBusyId(item.id);
      try {
        await khemApi.updateAiInsightStatus(item.insight.id, modeAction);
        setInsights((prev) =>
          prev.map((it) =>
            it.id === item.insight!.id
              ? { ...it, status: modeAction, actioned_at: modeAction === 'actioned' ? new Date().toISOString() : null }
              : it,
          ),
        );
      } catch (err) {
        toast.error('Could not update notification', getErrorMessage(err));
      } finally {
        setBusyId(null);
      }
      return;
    }
    acknowledgeSynthetic(item.id);
  };

  const handleMarkAllRead = async () => {
    if (activeItems.length === 0) return;
    setMarkingAll(true);
    try {
      const hasActiveInsights = insights.some((i) => i.status === 'active');
      if (hasActiveInsights) {
        await khemApi.markAllAiInsightsRead();
        const nowIso = new Date().toISOString();
        setInsights((prev) =>
          prev.map((it) => (it.status === 'active' ? { ...it, status: 'actioned', actioned_at: nowIso } : it)),
        );
      }
      setAckIds((prev) => {
        const next = new Set(prev);
        for (const it of activeItems) {
          if (it.kind !== 'insight') next.add(it.id);
        }
        saveAckIds(next);
        return next;
      });
      toast.success('All notifications marked as read');
    } catch (err) {
      toast.error('Action failed', getErrorMessage(err));
    } finally {
      setMarkingAll(false);
    }
  };

  const handleApplyProposedAction = async (item: UnifiedActivityItem) => {
    if (!item.proposedAction || !item.insight) return;
    setBusyId(item.id);
    try {
      const result = await executeProposedAction(item.proposedAction);
      await khemApi.updateAiInsightStatus(item.insight.id, 'actioned');
      setInsights((prev) =>
        prev.map((it) =>
          it.id === item.insight!.id
            ? { ...it, status: 'actioned', actioned_at: new Date().toISOString() }
            : it,
        ),
      );
      toast.success(result.title, result.detail);
      void loadAllActivity(true);
    } catch (err) {
      toast.error('Action failed', getErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleSimulateDemoAction = async () => {
    try {
      const menu = await khemApi.listMenuItems();
      const target = menu.find((m) => m.name.toLowerCase().includes('burger')) ?? menu[0];
      if (!target) return;
      const nextPrice = target.price + 15;
      await khemApi.createAiInsight({
        insight_type: 'action_proposal',
        severity: 'opportunity',
        title: `Owner Request: Raise ${target.name} Price`,
        summary: `Owner asked via Telegram Executive AI to update ${target.name} from ${formatCurrency(target.price)} to ${formatCurrency(nextPrice)}.`,
        payload: {
          source_agent: 'owner_bot',
          proposed_action: {
            type: 'update_menu_price',
            menu_item_id: target.id,
            item_name: target.name,
            old_price: target.price,
            new_price: nextPrice,
          },
        },
      });
    } catch (err) {
      toast.error('Simulation failed', getErrorMessage(err));
    }
  };

  const handleSimulateDemoError = async () => {
    try {
      await khemApi.createAiInsight({
        insight_type: 'system_error',
        severity: 'critical',
        title: 'Workflow Error — KHEM Owner Executive AI & Stock Guardian',
        summary: 'Node "Run Auto-86 & Stock Brief RPC" failed: Simulated timeout (504 Gateway Timeout).',
        payload: {
          workflow_id: 'McZ4MG2k3qI9yr2W',
          workflow_name: 'KHEM Owner Executive AI & Stock Guardian',
          failed_node: 'Run Auto-86 & Stock Brief RPC',
          error_message: 'Simulated timeout (504 Gateway Timeout) while executing stock check.',
          execution_url: 'https://khemkhem.app.n8n.cloud/workflow/McZ4MG2k3qI9yr2W/executions',
          editor_url: 'https://khemkhem.app.n8n.cloud/workflow/McZ4MG2k3qI9yr2W',
          source: 'error_trigger',
          occurrence_count: 1,
        },
      });
    } catch (err) {
      toast.error('Simulation failed', getErrorMessage(err));
    }
  };

  const hasUnread = activeItems.length > 0;
  const hasSystemErrors = activeErrorCount > 0;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        id="topbar-notifications-btn"
        onClick={() => {
          setOpen((o) => !o);
          if (!open) void loadAllActivity(true);
        }}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`Notifications & Live Activity (${activeItems.length} unread)`}
        title={
          hasSystemErrors
            ? `${activeErrorCount} active workflow error${activeErrorCount === 1 ? '' : 's'} — click to inspect`
            : `${activeItems.length} active alert${activeItems.length === 1 ? '' : 's'} & live activity`
        }
        className={`relative grid size-9 place-items-center rounded-full border transition ${
          hasSystemErrors
            ? 'border-rose-500/45 bg-rose-500/12 text-rose-400 hover:bg-rose-500/20'
            : open
              ? 'border-brand-500/45 bg-brand-500/12 text-brand-400'
              : 'border-slate-800 bg-slate-950/70 text-slate-400 hover:border-slate-700 hover:bg-slate-900 hover:text-slate-100'
        }`}
      >
        <Bell className={`size-4 ${hasSystemErrors ? 'animate-pulse' : ''}`} />
        {hasUnread && (
          <span
            className={`keep-white absolute -top-1 -right-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-bold text-white shadow-sm tabular-nums ${
              hasSystemErrors
                ? 'bg-rose-500 ring-2 ring-slate-900'
                : activeCriticalCount > 0
                  ? 'bg-amber-500 ring-2 ring-slate-900'
                  : 'bg-brand-500 ring-2 ring-slate-900'
            }`}
          >
            {activeItems.length > 99 ? '99+' : activeItems.length}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Live Activity & Notifications Center"
          className="animate-fade-up fixed inset-x-3 top-[4.5rem] z-50 flex max-h-[min(80dvh,600px)] flex-col overflow-hidden rounded-2xl border border-slate-800 bg-[var(--app-surface)] shadow-2xl shadow-black/50 backdrop-blur-xl sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:mt-2.5 sm:w-[440px]"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 border-b border-slate-800/80 px-4 py-3.5">
            <div className="flex items-center gap-2">
              <p className="text-sm font-bold text-slate-100">Activity &amp; Alerts</p>
              {activeItems.length > 0 && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold tabular-nums ${
                    hasSystemErrors
                      ? 'bg-rose-500/15 text-rose-400 ring-1 ring-rose-500/30'
                      : 'bg-brand-500/15 text-brand-400 ring-1 ring-brand-500/25'
                  }`}
                >
                  {activeItems.length} unread
                </span>
              )}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void loadAllActivity()}
                disabled={loading}
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800/60 hover:text-slate-100"
                title="Refresh activity feed"
                aria-label="Refresh activity feed"
              >
                <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
              {activeItems.length > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  disabled={markingAll}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-brand-400 transition hover:bg-brand-500/10 disabled:opacity-50"
                >
                  <CheckCheck className="size-3.5" />
                  <span>{markingAll ? 'Clearing...' : 'Mark all read'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Filter Tabs + Show History */}
          <div className="flex items-center justify-between gap-2 border-b border-slate-800/70 bg-[var(--app-surface-elevated)] px-3 py-2">
            <div className="flex items-center gap-1 overflow-x-auto">
              {(
                [
                  { id: 'all', label: 'All', count: activeItems.length },
                  { id: 'actions', label: '1-Click', count: activeActionCount },
                  { id: 'errors', label: 'Errors', count: activeErrorCount, danger: true },
                  { id: 'orders', label: 'Orders', count: activeOrderCount },
                  { id: 'ops', label: 'Ops', count: activeOpsCount },
                ] as Array<{ id: FilterTab; label: string; count: number; danger?: boolean }>
              ).map((pill) => {
                const active = tab === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setTab(pill.id)}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] font-semibold transition ${
                      active
                        ? pill.danger
                          ? 'bg-rose-500/15 text-rose-400 ring-1 ring-rose-500/30'
                          : 'bg-slate-800 text-slate-100'
                        : 'text-slate-400 hover:bg-slate-800/40 hover:text-slate-200'
                    }`}
                  >
                    <span>{pill.label}</span>
                    {pill.count > 0 && (
                      <span
                        className={`rounded-md px-1.5 text-[10px] font-bold tabular-nums ${
                          pill.danger ? 'bg-rose-500/20 text-rose-300' : 'bg-slate-700/70 text-slate-300'
                        }`}
                      >
                        {pill.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setShowResolved((v) => !v)}
              className={`shrink-0 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                showResolved
                  ? 'bg-brand-500/15 text-brand-400'
                  : 'text-slate-500 hover:bg-slate-800/40 hover:text-slate-300'
              }`}
            >
              {showResolved ? 'History' : 'History'}
            </button>
          </div>

          {/* Unified Live Feed */}
          <div className="flex-1 divide-y divide-slate-800/70 overflow-y-auto">
            {visibleItems.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                <span className="grid size-11 place-items-center rounded-2xl bg-brand-500/10 text-brand-400 ring-1 ring-brand-500/20">
                  <CheckCheck className="size-5" />
                </span>
                <p className="mt-3 text-sm font-semibold text-slate-100">
                  {tab === 'errors' ? 'Zero active workflow errors' : 'All caught up!'}
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  {tab === 'errors'
                    ? 'All 4 KHEM AI production workflows are running smoothly.'
                    : 'New orders, low-stock triggers, waste logs, workflow errors, and escalations appear here live.'}
                </p>
              </div>
            ) : (
              visibleItems.map((item) => {
                const isError = item.category === 'errors';
                const iconMeta = getActivityIcon(item);
                const Icon = iconMeta.icon;

                return (
                  <div
                    key={item.id}
                    className={`relative px-4 py-3.5 transition ${
                      item.isResolved
                        ? 'opacity-60 hover:opacity-85'
                        : isError
                          ? 'bg-rose-500/[0.04] hover:bg-rose-500/[0.07]'
                          : 'hover:bg-slate-800/25'
                    }`}
                  >
                    {!item.isResolved && (
                      <span
                        className={`absolute top-3 bottom-3 left-0 w-0.5 rounded-r-full ${
                          item.severity === 'critical'
                            ? 'bg-rose-500'
                            : item.severity === 'warning'
                              ? 'bg-amber-400'
                              : 'bg-brand-400'
                        }`}
                      />
                    )}

                    <div className="flex items-start gap-3">
                      <span
                        className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl ring-1 ${iconMeta.badgeClass}`}
                      >
                        <Icon className="size-4" />
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-[12.5px] font-bold leading-snug text-slate-100">{item.title}</p>
                          <span className="shrink-0 text-[10.5px] text-slate-500">
                            {formatRelativeTime(item.timestamp)}
                          </span>
                        </div>

                        {isError && (item.failedNode || (item.occCount ?? 1) > 1 || item.isFallback) && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <span
                              className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                item.isFallback
                                  ? 'bg-amber-500/15 text-amber-400'
                                  : 'bg-rose-500/15 text-rose-400'
                              }`}
                            >
                              {item.isFallback ? 'Fallback' : 'Crash'}
                            </span>
                            {item.failedNode && (
                              <code className="max-w-[200px] truncate rounded-md border border-slate-800 bg-slate-950/70 px-1.5 py-0.5 font-mono text-[10.5px] text-amber-300">
                                {item.failedNode}
                              </code>
                            )}
                            {(item.occCount ?? 1) > 1 && (
                              <span className="rounded-md bg-rose-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-rose-300">
                                ×{item.occCount}
                              </span>
                            )}
                          </div>
                        )}

                        <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-slate-400">{item.summary}</p>

                        {/* 1-Click Proposed Action Preview & Execute Bar */}
                        {item.proposedAction && (() => {
                          const pres = describeProposedAction(item.proposedAction, item.sourceAgentLabel);
                          return (
                            <div className="mt-2 rounded-xl border border-brand-500/25 bg-brand-500/[0.06] p-2.5 space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10.5px]">
                                <span className="inline-flex items-center gap-1 font-bold text-brand-400">
                                  <Zap className="size-3" />
                                  <span>{pres.sourceLabel}</span>
                                </span>
                                <span className="rounded bg-slate-900/80 px-1.5 py-0.5 font-semibold text-slate-300">
                                  {pres.badgeLabel}
                                </span>
                              </div>
                              <p className="font-mono text-[11px] font-semibold text-slate-200">{pres.preview}</p>
                              {!item.isResolved && pres.canExecute && (
                                <button
                                  type="button"
                                  disabled={busyId === item.id}
                                  onClick={() => void handleApplyProposedAction(item)}
                                  className="btn-primary w-full py-1.5 text-[11px]"
                                >
                                  <Zap className="size-3.5" />
                                  <span>{busyId === item.id ? 'Applying...' : `1-Click: ${pres.buttonLabel}`}</span>
                                </button>
                              )}
                            </div>
                          );
                        })()}

                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {isError && item.execUrl && (
                              <a
                                href={item.execUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] font-semibold text-rose-300 transition hover:bg-rose-500/20"
                              >
                                <span>Execution</span>
                                <ExternalLink className="size-3" />
                              </a>
                            )}
                            {isError && item.editorUrl && (
                              <a
                                href={item.editorUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-800/60 px-2 py-1 text-[11px] font-semibold text-slate-300 transition hover:text-slate-100"
                              >
                                <span>Editor</span>
                                <ExternalLink className="size-3" />
                              </a>
                            )}
                            {item.orderId && (
                              <button
                                type="button"
                                onClick={() => {
                                  acknowledgeSynthetic(item.id);
                                  setOpen(false);
                                  openOrder(item.orderId!);
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-brand-500/30 bg-brand-500/10 px-2 py-1 text-[11px] font-semibold text-brand-400 transition hover:bg-brand-500/20"
                              >
                                <span>Inspect Order</span>
                                <ArrowUpRight className="size-3" />
                              </button>
                            )}
                            {item.ingredientId && (
                              <button
                                type="button"
                                onClick={() => {
                                  acknowledgeSynthetic(item.id);
                                  setOpen(false);
                                  navigate(
                                    `/inventory?restock=${encodeURIComponent(item.ingredientId!)}&q=${encodeURIComponent(item.ingredientName ?? '')}`,
                                  );
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[11px] font-semibold text-amber-400 transition hover:bg-amber-500/20"
                              >
                                <span>Restock Now</span>
                                <ArrowUpRight className="size-3" />
                              </button>
                            )}
                            {!isError && !item.orderId && !item.ingredientId && item.dest && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (item.kind !== 'insight') acknowledgeSynthetic(item.id);
                                  setOpen(false);
                                  navigate(item.dest!.path);
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-brand-500/30 bg-brand-500/10 px-2 py-1 text-[11px] font-semibold text-brand-400 transition hover:bg-brand-500/20"
                              >
                                <span>{item.dest.label}</span>
                                <ArrowUpRight className="size-3" />
                              </button>
                            )}
                          </div>

                          {!item.isResolved ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={busyId === item.id}
                                onClick={() => void handleResolveItem(item, 'actioned')}
                                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-emerald-400 transition hover:bg-emerald-500/10 disabled:opacity-50"
                                title="Mark as resolved"
                              >
                                <Check className="size-3" />
                                <span>Resolve</span>
                              </button>
                              <button
                                type="button"
                                disabled={busyId === item.id}
                                onClick={() => void handleResolveItem(item, 'dismissed')}
                                className="rounded-lg p-1 text-slate-500 transition hover:bg-slate-800 hover:text-slate-300 disabled:opacity-50"
                                title="Dismiss"
                                aria-label="Dismiss notification"
                              >
                                <X className="size-3.5" />
                              </button>
                            </div>
                          ) : (
                            <span className="text-[10.5px] font-medium text-slate-500 capitalize">
                              {item.resolvedLabel || 'resolved'}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-between gap-2 border-t border-slate-800/80 bg-[var(--app-surface-elevated)] px-4 py-2.5 text-[11px]">
            {mode === 'demo' ? (
              <>
                <button
                  type="button"
                  onClick={handleSimulateDemoAction}
                  className="inline-flex items-center gap-1 rounded-lg border border-brand-500/30 bg-brand-500/10 px-2.5 py-1 font-semibold text-brand-400 transition hover:bg-brand-500/20"
                >
                  <Zap className="size-3" />
                  <span>Simulate 1-Click Action</span>
                </button>
                <button
                  type="button"
                  onClick={handleSimulateDemoError}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 font-semibold text-rose-400 transition hover:bg-rose-500/20"
                >
                  <ShieldAlert className="size-3" />
                  <span>Simulate Error</span>
                </button>
              </>
            ) : (
              <>
                <span className="flex items-center gap-1.5 text-slate-500">
                  <span className="size-1.5 rounded-full bg-emerald-400" />
                  <span>Global Monitor &amp; Live Activity</span>
                </span>
                <a
                  href={N8N_ERROR_MONITOR_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-brand-400 hover:underline"
                >
                  <span>n8n Monitor</span>
                  <ExternalLink className="size-3" />
                </a>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function getActivityIcon(item: UnifiedActivityItem): { icon: typeof Bell; badgeClass: string } {
  if (item.kind === 'order') {
    return { icon: ReceiptText, badgeClass: 'bg-sky-500/15 text-sky-400 ring-sky-500/30' };
  }
  if (item.kind === 'late_sla') {
    return { icon: Clock3, badgeClass: 'bg-rose-500/15 text-rose-400 ring-rose-500/30' };
  }
  if (item.kind === 'low_stock') {
    return item.severity === 'critical'
      ? { icon: AlertTriangle, badgeClass: 'bg-rose-500/15 text-rose-400 ring-rose-500/30' }
      : { icon: Package, badgeClass: 'bg-amber-500/15 text-amber-400 ring-amber-500/30' };
  }
  if (item.kind === 'waste') {
    return { icon: Trash2, badgeClass: 'bg-amber-500/15 text-amber-400 ring-amber-500/30' };
  }
  const ins = item.insight;
  if (ins?.insight_type === 'action_proposal' || item.proposedAction) {
    return { icon: Zap, badgeClass: 'bg-brand-500/15 text-brand-400 ring-brand-500/30' };
  }
  if (ins?.insight_type === 'system_error') {
    return item.isFallback
      ? { icon: AlertTriangle, badgeClass: 'bg-amber-500/15 text-amber-400 ring-amber-500/30' }
      : { icon: AlertOctagon, badgeClass: 'bg-rose-500/15 text-rose-400 ring-rose-500/30' };
  }
  if (ins?.insight_type === 'copilot_note') {
    return ins.title.toLowerCase().includes('owner')
      ? { icon: Crown, badgeClass: 'bg-amber-500/15 text-amber-400 ring-amber-500/30' }
      : { icon: Bot, badgeClass: 'bg-amber-500/15 text-amber-400 ring-amber-500/30' };
  }
  if (ins?.insight_type === 'auto_86' || ins?.insight_type === 'stock_forecast') {
    return { icon: Package, badgeClass: 'bg-violet-500/15 text-violet-400 ring-violet-500/30' };
  }
  if (ins?.insight_type === 'churn_alert') {
    return { icon: Users, badgeClass: 'bg-sky-500/15 text-sky-400 ring-sky-500/30' };
  }
  if (ins?.insight_type === 'margin_tip') {
    return { icon: TrendingUp, badgeClass: 'bg-brand-500/15 text-brand-400 ring-brand-500/30' };
  }
  if (ins?.insight_type === 'order_discrepancy') {
    return { icon: Flame, badgeClass: 'bg-rose-500/15 text-rose-400 ring-rose-500/30' };
  }
  return { icon: Sparkles, badgeClass: 'bg-brand-500/15 text-brand-400 ring-brand-500/30' };
}
