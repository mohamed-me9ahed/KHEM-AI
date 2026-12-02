import type { LucideIcon } from 'lucide-react';
import { BarChart3, BookOpen, ChefHat, Crown, Flame, LayoutDashboard, MessageSquareText, Package, ReceiptText, Users, Wallet } from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  description: string;
}

export const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, description: 'Live snapshot of today’s operations' },
  { to: '/orders', label: 'Orders', icon: ReceiptText, description: 'Track and progress customer orders' },
  { to: '/kitchen', label: 'Kitchen KDS', icon: Flame, description: 'Full-screen kitchen ticket board & batch cook aggregator' },
  { to: '/bot-conversations', label: 'Bot Monitor', icon: MessageSquareText, description: 'Live Telegram customer chats, human takeover & AI guardrails' },
  { to: '/owner-chat', label: 'Owner Bridge', icon: Crown, description: 'Live Owner Executive AI chat & direct Admin takeover' },
  { to: '/earnings', label: 'Earnings & P&L', icon: Wallet, description: 'True profit waterfall, operating expenses, sales goals & printable shift Z-reports' },
  { to: '/analytics', label: 'Analytics', icon: BarChart3, description: 'Menu engineering, COGS & peak hours' },
  { to: '/menu', label: 'Menu', icon: BookOpen, description: 'Dishes, pricing and availability' },
  { to: '/inventory', label: 'Inventory', icon: Package, description: 'Ingredient stock and movements' },
  { to: '/recipes', label: 'Recipes', icon: ChefHat, description: 'Ingredient bill of materials per dish' },
  { to: '/customers', label: 'Customers', icon: Users, description: 'People ordering through KHEM AI' },
];

export function findNavItem(pathname: string): NavItem | undefined {
  return NAV_ITEMS.find((n) => (n.to === '/' ? pathname === '/' : pathname.startsWith(n.to)));
}
