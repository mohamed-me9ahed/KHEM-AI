import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { UUID } from '../types/database';

interface OrderDrawerContextValue {
  activeOrderId: UUID | null;
  isOpen: boolean;
  openOrder: (orderId: UUID) => void;
  closeOrder: () => void;
}

const OrderDrawerContext = createContext<OrderDrawerContextValue | null>(null);

export function OrderDrawerProvider({ children }: { children: ReactNode }) {
  const [activeOrderId, setActiveOrderId] = useState<UUID | null>(null);
  const [isOpen, setIsOpen] = useState(false);

  const openOrder = useCallback((orderId: UUID) => {
    setActiveOrderId(orderId);
    setIsOpen(true);
  }, []);

  const closeOrder = useCallback(() => {
    setIsOpen(false);
  }, []);

  const value = useMemo<OrderDrawerContextValue>(
    () => ({ activeOrderId, isOpen, openOrder, closeOrder }),
    [activeOrderId, isOpen, openOrder, closeOrder],
  );

  return <OrderDrawerContext.Provider value={value}>{children}</OrderDrawerContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useOrderDrawer(): OrderDrawerContextValue {
  const ctx = useContext(OrderDrawerContext);
  if (!ctx) throw new Error('useOrderDrawer must be used inside <OrderDrawerProvider>');
  return ctx;
}
