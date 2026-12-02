import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';

export function ThemeToggle({ className = '' }: { className?: string }) {
  const { theme, setTheme } = useTheme();

  return (
    <div
      role="radiogroup"
      aria-label="Color theme"
      className={`relative inline-flex items-center rounded-xl border border-slate-800 bg-slate-900 p-0.5 shadow-xs transition-colors ${className}`}
    >
      <button
        id="theme-toggle-light"
        type="button"
        role="radio"
        aria-checked={theme === 'light'}
        onClick={() => setTheme('light')}
        title="Switch to Light Mode"
        className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-all ${
          theme === 'light'
            ? 'keep-white bg-brand-500 text-white shadow-xs'
            : 'text-slate-400 hover:text-slate-200'
        }`}
      >
        <Sun className="size-3.5" />
        <span className="hidden sm:inline">Light</span>
      </button>

      <button
        id="theme-toggle-dark"
        type="button"
        role="radio"
        aria-checked={theme === 'dark'}
        onClick={() => setTheme('dark')}
        title="Switch to Dark Mode"
        className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-all ${
          theme === 'dark'
            ? 'keep-white bg-brand-500 text-white shadow-xs'
            : 'text-slate-400 hover:text-slate-200'
        }`}
      >
        <Moon className="size-3.5" />
        <span className="hidden sm:inline">Dark</span>
      </button>
    </div>
  );
}
