import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
  /** Optional secondary line or muted hint shown inside the dropdown menu. */
  description?: string;
  /** Optional pill badge shown on the right side of the option row. */
  badge?: string;
  disabled?: boolean;
}

export interface CustomSelectProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  /** Show inline search box when options list is long (defaults to auto for >= 8 options). */
  searchable?: boolean;
  /** Visual size/shape preset to match surrounding inputs & toolbars. */
  variant?: 'default' | 'sm' | 'pill';
  /** Optional leading icon rendered inside the trigger button. */
  icon?: ReactNode;
  /** Extra classes applied to the trigger button. */
  className?: string;
  /** Optional minimum width for the floating menu panel. */
  menuClassName?: string;
  'aria-label'?: string;
}

interface MenuPosition {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  openUpward: boolean;
}

export function CustomSelect({
  id,
  value,
  onChange,
  options,
  placeholder = 'Select an option...',
  disabled = false,
  searchable,
  variant = 'default',
  icon,
  className = '',
  menuClassName = '',
  'aria-label': ariaLabel,
}: CustomSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [pos, setPos] = useState<MenuPosition | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const shouldSearch = searchable ?? options.length >= 8;

  const selectedOption = useMemo(
    () => options.find((o) => o.value === value) ?? null,
    [options, value],
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.description ?? '').toLowerCase().includes(q) ||
        (o.badge ?? '').toLowerCase().includes(q),
    );
  }, [options, query]);

  const computePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const gap = 6;
    const viewportH = window.innerHeight;
    const viewportW = window.innerWidth;
    const spaceBelow = viewportH - rect.bottom - gap - 12;
    const spaceAbove = rect.top - gap - 12;
    const desiredH = Math.min(310, Math.max(140, options.length * 40 + (shouldSearch ? 52 : 16)));
    const openUpward = spaceBelow < Math.min(desiredH, 210) && spaceAbove > spaceBelow;
    const maxHeight = Math.max(140, Math.min(310, openUpward ? spaceAbove : spaceBelow));
    const width = Math.max(rect.width, variant === 'pill' ? 190 : rect.width);
    const clampedLeft = Math.min(Math.max(8, rect.left), Math.max(8, viewportW - width - 8));

    setPos({
      top: openUpward ? rect.top - gap : rect.bottom + gap,
      left: clampedLeft,
      width,
      maxHeight,
      openUpward,
    });
  };

  useLayoutEffect(() => {
    if (!open) return;
    computePosition();
    const onScrollOrResize = () => computePosition();
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, options.length]);

  useEffect(() => {
    if (!open) return;
    const activeIdx = Math.max(
      0,
      filteredOptions.findIndex((o) => o.value === value && !o.disabled),
    );
    setHighlightIdx(activeIdx);
    if (shouldSearch) {
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
      setQuery('');
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        setQuery('');
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const handleSelect = (opt: SelectOption) => {
    if (opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
    setQuery('');
    triggerRef.current?.focus();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (disabled) return;
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIdx((idx) => (filteredOptions.length > 0 ? (idx + 1) % filteredOptions.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx((idx) =>
        filteredOptions.length > 0 ? (idx - 1 + filteredOptions.length) % filteredOptions.length : 0,
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filteredOptions[highlightIdx];
      if (target) handleSelect(target);
    } else if (e.key === 'Tab') {
      setOpen(false);
      setQuery('');
    }
  };

  const variantClasses =
    variant === 'pill'
      ? 'rounded-full border border-slate-800 bg-slate-950/75 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-slate-700'
      : variant === 'sm'
        ? 'rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-2 text-xs font-medium text-slate-100 hover:border-slate-700'
        : 'rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-sm font-medium text-slate-100 hover:border-slate-700';

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        onKeyDown={handleKeyDown}
        className={`group flex w-full items-center justify-between gap-2 text-left transition-all focus:outline-none disabled:cursor-not-allowed disabled:opacity-55 ${variantClasses} ${
          open ? 'border-brand-500 ring-2 ring-brand-500/20' : ''
        } ${className}`}
      >
        <span className="flex min-w-0 flex-1 items-center gap-2">
          {icon && <span className="shrink-0 text-slate-400 group-hover:text-brand-400 transition-colors">{icon}</span>}
          <span className={`truncate ${selectedOption ? 'text-slate-100' : 'text-slate-500'}`}>
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <ChevronDown
          className={`size-4 shrink-0 text-slate-400 transition-transform duration-200 ${
            open ? 'rotate-180 text-brand-400' : 'group-hover:text-slate-200'
          }`}
        />
      </button>

      {open &&
        pos &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            onKeyDown={handleKeyDown}
            style={{
              position: 'fixed',
              top: pos.openUpward ? undefined : pos.top,
              bottom: pos.openUpward ? window.innerHeight - pos.top : undefined,
              left: pos.left,
              width: pos.width,
              zIndex: 9999,
            }}
            className={`animate-fade-up overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/98 shadow-2xl shadow-black/40 backdrop-blur-xl ${menuClassName}`}
          >
            {shouldSearch && (
              <div className="border-b border-slate-800/80 p-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-slate-500" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setHighlightIdx(0);
                    }}
                    placeholder="Filter options..."
                    className="w-full rounded-xl border border-slate-800 bg-slate-950/90 py-1.5 pr-2.5 pl-8 text-xs text-slate-100 placeholder:text-slate-500 focus:border-brand-500 focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div
              style={{ maxHeight: pos.maxHeight - (shouldSearch ? 52 : 8) }}
              className="overflow-y-auto p-1.5 space-y-0.5 scrollbar-thin"
            >
              {filteredOptions.length === 0 ? (
                <div className="px-3 py-4 text-center text-xs text-slate-500">No matching options</div>
              ) : (
                filteredOptions.map((opt, idx) => {
                  const isSelected = opt.value === value;
                  const isHighlighted = idx === highlightIdx;

                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      disabled={opt.disabled}
                      onMouseEnter={() => setHighlightIdx(idx)}
                      onClick={() => handleSelect(opt)}
                      className={`flex w-full items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-left text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                        isSelected
                          ? 'bg-brand-500/15 font-semibold text-brand-300 ring-1 ring-inset ring-brand-500/30'
                          : isHighlighted
                            ? 'bg-slate-800/80 text-slate-100'
                            : 'text-slate-200 hover:bg-slate-800/60 hover:text-slate-100'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate leading-snug">{opt.label}</p>
                        {opt.description && (
                          <p className="mt-0.5 truncate text-[10.5px] font-normal text-slate-400">{opt.description}</p>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {opt.badge && (
                          <span
                            className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                              isSelected
                                ? 'bg-brand-500/20 text-brand-300'
                                : 'bg-slate-800 text-slate-400'
                            }`}
                          >
                            {opt.badge}
                          </span>
                        )}
                        {isSelected && <Check className="size-3.5 text-brand-400" />}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
