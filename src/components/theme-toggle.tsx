'use client';

import React, { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from './theme-provider';

export function ThemeToggle({ className = '' }: { className?: string }): React.JSX.Element {
  const { resolvedTheme, toggleTheme } = useTheme();
  const [mounted, setMounted] = useState<boolean>(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const isDark = mounted ? resolvedTheme === 'dark' : false;
  const label = isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={label}
      title={label}
      className={`p-1.5 rounded-[10px] text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-black/[0.05] dark:text-zinc-300 dark:hover:text-[#F5F5F7] dark:hover:bg-white/[0.08] transition-colors ${className}`}
    >
      <Moon className="w-4 h-4 block dark:hidden" strokeWidth={1.5} />
      <Sun className="w-4 h-4 hidden dark:block" strokeWidth={1.5} />
    </button>
  );
}
