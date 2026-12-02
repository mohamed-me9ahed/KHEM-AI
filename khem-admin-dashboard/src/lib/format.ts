const currencyFmt = new Intl.NumberFormat('en-EG', { style: 'currency', currency: 'EGP', maximumFractionDigits: 0 });
const numberFmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const relFmt = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
const dateFmt = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

export const formatCurrency = (n: number | null | undefined) =>
  currencyFmt.format(typeof n === 'number' && !isNaN(n) ? n : 0);

export const formatNumber = (n: number | null | undefined) =>
  numberFmt.format(typeof n === 'number' && !isNaN(n) ? n : 0);

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    return isNaN(d.getTime()) ? String(iso) : dateFmt.format(d);
  } catch {
    return String(iso);
  }
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    const diffSec = (d.getTime() - Date.now()) / 1000;
    const abs = Math.abs(diffSec);
    if (abs < 45) return 'just now';
    if (abs < 3600) return relFmt.format(Math.round(diffSec / 60), 'minute');
    if (abs < 86_400) return relFmt.format(Math.round(diffSec / 3600), 'hour');
    return relFmt.format(Math.round(diffSec / 86_400), 'day');
  } catch {
    return String(iso);
  }
}

export function initials(name: string | null | undefined): string {
  if (!name || typeof name !== 'string') return '?';
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('') || '?'
  );
}

export const titleCase = (s: string | null | undefined): string => {
  if (!s || typeof s !== 'string') return '';
  return s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
};
