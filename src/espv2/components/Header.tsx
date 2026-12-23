import { User } from 'firebase/auth';
import { LogIn, LogOut } from 'lucide-react';
import { AppTab } from '../types/beacon';

interface HeaderProps {
  tab: AppTab;
  onTabChange: (tab: AppTab) => void;
  user: User | null;
  authReady: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
}

const TABS: Array<{ id: AppTab; label: string }> = [
  { id: 'map', label: 'Мапа' },
  { id: 'beacon', label: 'Маяк' },
  { id: 'route', label: 'Маршрут' },
];

export function Header({
  tab,
  onTabChange,
  user,
  authReady,
  onSignIn,
  onSignOut,
}: HeaderProps) {
  return (
    <header className="relative h-14 w-full border-b border-[var(--border)] bg-[var(--bg)]">
      <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-4 sm:gap-8 px-4 sm:px-6">
        {/* Zone 1: Single wordmark */}
        <button
          type="button"
          onClick={() => onTabChange('map')}
          className="font-display text-sm sm:text-base font-bold tracking-tight text-[var(--ink)] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
        >
          ESP V2
        </button>

        {/* Zone 2: Clean text tabs */}
        <nav className="flex items-center gap-5 sm:gap-8" aria-label="Основна навігація">
          {TABS.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onTabChange(item.id)}
                className={`relative h-14 inline-flex items-center text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'text-[var(--ink)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {item.label}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--accent)]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center shrink-0">
          {!authReady ? (
            <span className="text-xs text-[var(--ink-muted)] whitespace-nowrap">...</span>
          ) : user ? (
            <button
              type="button"
              onClick={onSignOut}
              title={user.email || user.displayName || 'Вийти'}
              className="inline-flex h-9 items-center gap-2 px-3 rounded-lg border border-[var(--border-strong)] text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline max-w-[120px] truncate">
                {user.displayName?.split(' ')[0] || 'Вийти'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              className="inline-flex h-9 items-center gap-1.5 px-3.5 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-xs font-bold hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>Увійти</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
