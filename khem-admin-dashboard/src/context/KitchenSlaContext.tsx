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
import { khemApi } from '../services/khemApi';
import { ACTIVE_ORDER_STATUSES, type OrderDetails, type UUID } from '../types/database';
import { buildKitchenQueue, type OrderSlaSnapshot } from '../lib/kitchenSla';
import { useDataMode } from './DataModeContext';
import { useOrderDrawer } from './OrderDrawerContext';
import { useToast } from '../components/ui/Toast';
import { playLateOrderAlert } from '../lib/sound';

interface KitchenSlaContextValue {
  /** Active orders sorted by urgency (overdue first, then due soon, then active queue). */
  queue: OrderSlaSnapshot[];
  /** Quick lookup map by order ID. */
  byOrderId: Map<UUID, OrderSlaSnapshot>;
  /** Count of active orders currently past their ETA / SLA. */
  overdueCount: number;
  /** Count of active orders approaching their ETA (<= 25% / <= 3m remaining). */
  dueSoonCount: number;
  /** Count of orders actively cooking in the kitchen (`preparing`). */
  preparingCount: number;
  /** Current reactive clock timestamp (ticks every second while active orders exist). */
  nowMs: number;
  /** Initial load flag. */
  loading: boolean;
  /** Manually refresh the live kitchen queue from Supabase/Demo DB. */
  refreshQueue: () => Promise<void>;
  /** Adds extra prep minutes (e.g. +5m rush buffer) to an active order and persists it. */
  extendOrderPrep: (orderId: UUID, addMinutes: number) => Promise<void>;
}

const KitchenSlaContext = createContext<KitchenSlaContextValue | null>(null);

const REALERT_INTERVAL_MS = 5 * 60_000; // Re-notify after 5 min if still overdue

export function KitchenSlaProvider({ children }: { children: ReactNode }) {
  const { mode } = useDataMode();
  const { activeOrderId, isOpen: isOrderDrawerOpen, openOrder } = useOrderDrawer();
  const toast = useToast();

  const openOrderRef = useRef<{ id: string | null; open: boolean }>({
    id: activeOrderId,
    open: isOrderDrawerOpen,
  });
  useEffect(() => {
    openOrderRef.current = { id: activeOrderId, open: isOrderDrawerOpen };
  }, [activeOrderId, isOrderDrawerOpen]);

  const [activeOrders, setActiveOrders] = useState<OrderDetails[]>([]);
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Track last alert timestamp per `${orderId}:${status}:${extraPrepMinutes}` to prevent toast spam
  const alertedMapRef = useRef<Map<string, number>>(new Map());
  // Suppress audio burst on the very first hydration if there are already overdue tickets in demo/DB,
  // still show a single clean summary alert instead of 5 simultaneous chimes!
  const initialHydratedRef = useRef(false);

  const refreshQueue = useCallback(async () => {
    try {
      const list = await khemApi.listOrdersWithItems({
        status: [...ACTIVE_ORDER_STATUSES],
        limit: 40,
      });
      setActiveOrders(list);
    } catch {
      /* non-fatal background poll */
    } finally {
      setLoading(false);
    }
  }, []);

  // Reset hydration state whenever mode switches (live <-> demo)
  useEffect(() => {
    initialHydratedRef.current = false;
    alertedMapRef.current.clear();
    void refreshQueue();

    const unsubTables = khemApi.subscribeToTables(['orders', 'order_items', 'menu_items'], () => {
      void refreshQueue();
    });
    const unsubOrders = khemApi.subscribeToOrders(() => {
      void refreshQueue();
    });

    // Periodic safety resync every 30s in case a realtime event was missed
    const resyncTimer = setInterval(() => {
      void refreshQueue();
    }, 30_000);

    return () => {
      unsubTables();
      unsubOrders();
      clearInterval(resyncTimer);
    };
  }, [mode, refreshQueue]);

  // 1-second live countdown ticker (only runs while there are active orders)
  useEffect(() => {
    if (activeOrders.length === 0) return;
    const id = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(id);
  }, [activeOrders.length]);

  const queue = useMemo(() => buildKitchenQueue(activeOrders, nowMs), [activeOrders, nowMs]);

  const byOrderId = useMemo(() => {
    const map = new Map<UUID, OrderSlaSnapshot>();
    for (const snap of queue) map.set(snap.order.id, snap);
    return map;
  }, [queue]);

  const overdueSnapshots = useMemo(() => queue.filter((s) => s.isLate), [queue]);
  const overdueCount = overdueSnapshots.length;
  const dueSoonCount = useMemo(() => queue.filter((s) => s.urgency === 'due_soon').length, [queue]);
  const preparingCount = useMemo(() => queue.filter((s) => s.order.status === 'preparing').length, [queue]);

  // Real-time Late Order Notification Engine
  useEffect(() => {
    if (loading) return;

    const now = Date.now();

    // First load after mount / mode switch: mark already-overdue orders & show at most ONE concise alert
    if (!initialHydratedRef.current) {
      initialHydratedRef.current = true;
      const visibleOverdue = overdueSnapshots.filter(
        (s) => !(openOrderRef.current.open && openOrderRef.current.id === s.order.id),
      );
      if (visibleOverdue.length > 0) {
        const primary = visibleOverdue[0];
        for (const snap of overdueSnapshots) {
          const key = `${snap.order.id}:${snap.order.status}:${snap.estimate.extraPrepMinutes}`;
          alertedMapRef.current.set(key, now);
        }
        const custName = (primary.order.customer?.full_name ?? 'Guest').split(' ')[0];
        toast.show({
          variant: 'warning',
          duration: 7000,
          title:
            visibleOverdue.length === 1
              ? `Order #${primary.order.order_number} (${custName}) is Late!`
              : `${visibleOverdue.length} Active Orders Past Kitchen ETA`,
          description:
            primary.order.status === 'preparing'
              ? `Preparing ticket exceeded its ${primary.estimate.expectedPrepMinutes}m prep target (+${primary.overdueMinutes}m overdue).`
              : primary.subLabel,
          action: {
            label: `Inspect #${primary.order.order_number} →`,
            onClick: () => openOrder(primary.order.id),
          },
        });
      }
      return;
    }

    // Live crossing detection: alert immediately when an order turns late (suppressed if its drawer is already open)
    for (const snap of overdueSnapshots) {
      const key = `${snap.order.id}:${snap.order.status}:${snap.estimate.extraPrepMinutes}`;
      if (openOrderRef.current.open && openOrderRef.current.id === snap.order.id) {
        alertedMapRef.current.set(key, now);
        continue;
      }
      const lastAlerted = alertedMapRef.current.get(key) ?? 0;
      if (now - lastAlerted >= REALERT_INTERVAL_MS) {
        alertedMapRef.current.set(key, now);
        playLateOrderAlert();
        const custName = (snap.order.customer?.full_name ?? 'Guest').split(' ')[0];
        toast.show({
          variant: 'error',
          duration: 9000,
          title: `Kitchen SLA Alert: Order #${snap.order.order_number} is LATE!`,
          description:
            snap.order.status === 'preparing'
              ? `${custName}'s order exceeded its ${snap.estimate.expectedPrepMinutes}m prep ETA${
                  snap.estimate.bottleneckDishName ? ` (${snap.estimate.bottleneckDishName})` : ''
                }.`
              : `${custName}'s order — ${snap.subLabel}`,
          action: {
            label: `Open Order #${snap.order.order_number} →`,
            onClick: () => openOrder(snap.order.id),
          },
        });
      }
    }
  }, [loading, overdueSnapshots, openOrder, toast]);

  const extendOrderPrep = useCallback(
    async (orderId: UUID, addMinutes: number) => {
      const current = activeOrders.find((o) => o.id === orderId);
      const nextExtra = Math.max(0, Number(current?.extra_prep_minutes ?? 0) + addMinutes);
      await khemApi.updateOrderInfo(orderId, { extra_prep_minutes: nextExtra });
      await refreshQueue();
      // Suppress toast when the admin is already viewing this exact order's drawer
      if (!(openOrderRef.current.open && openOrderRef.current.id === orderId)) {
        toast.info(
          `Prep ETA Extended (+${addMinutes} min)`,
          current ? `Order #${current.order_number} now has +${nextExtra}m total kitchen buffer.` : undefined,
        );
      }
    },
    [activeOrders, refreshQueue, toast],
  );

  const value = useMemo<KitchenSlaContextValue>(
    () => ({
      queue,
      byOrderId,
      overdueCount,
      dueSoonCount,
      preparingCount,
      nowMs,
      loading,
      refreshQueue,
      extendOrderPrep,
    }),
    [queue, byOrderId, overdueCount, dueSoonCount, preparingCount, nowMs, loading, refreshQueue, extendOrderPrep],
  );

  return <KitchenSlaContext.Provider value={value}>{children}</KitchenSlaContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useKitchenSla(): KitchenSlaContextValue {
  const ctx = useContext(KitchenSlaContext);
  if (!ctx) throw new Error('useKitchenSla must be used inside <KitchenSlaProvider>');
  return ctx;
}
