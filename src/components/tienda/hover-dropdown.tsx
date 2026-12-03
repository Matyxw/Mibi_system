'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';

export interface HoverDropdownOption {
  value: string;
  label: string;
}

export type HoverDropdownActionItem =
  | {
      type: 'info';
      key: string;
      label: string;
      badge?: string;
    }
  | {
      type: 'link';
      key: string;
      label: string;
      href: string;
      onClick?: () => void;
    }
  | {
      type: 'button';
      key: string;
      label: string;
      disabled?: boolean;
      danger?: boolean;
      onClick: () => void;
    };

interface HoverDropdownProps {
  ariaLabel: string;
  prefix?: string;
  triggerLabel?: string;
  options?: ReadonlyArray<HoverDropdownOption>;
  value?: string;
  onSelect?: (value: string) => void;
  items?: ReadonlyArray<HoverDropdownActionItem>;
  align?: 'left' | 'right';
  variant?: 'pill' | 'inline' | 'field';
  panelWidthClass?: string;
  graceMs?: number;
}

export function HoverDropdown({
  ariaLabel,
  prefix,
  triggerLabel,
  options,
  value,
  onSelect,
  items,
  align = 'right',
  variant = 'pill',
  panelWidthClass = 'min-w-[196px]',
  graceMs = 160
}: HoverDropdownProps) {
  const [open, setOpen] = useState(false);
  const [focusedIdx, setFocusedIdx] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const menuId = useId();

  const clearTimer = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const openMenu = () => {
    clearTimer();
    if (options && value !== undefined) {
      const idx = options.findIndex((o) => o.value === value);
      setFocusedIdx(idx >= 0 ? idx : 0);
    } else {
      setFocusedIdx(0);
    }
    setOpen(true);
  };

  const scheduleClose = () => {
    clearTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
    }, graceMs);
  };

  useEffect(() => {
    if (!open) return;
    const onDocDown = (ev: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    };
    const onEsc = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onEsc);
    };
  }, [open]);

  useEffect(() => () => clearTimer(), []);

  const selectedOption = options?.find((o) => o.value === value);
  const resolvedLabel = triggerLabel ?? selectedOption?.label ?? '';

  const handleKeyDown = (ev: React.KeyboardEvent<HTMLButtonElement>) => {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      if (open && options && options[focusedIdx] && onSelect) {
        onSelect(options[focusedIdx]!.value);
        setOpen(false);
      } else {
        setOpen((prev) => !prev);
      }
      return;
    }
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      if (!open) {
        openMenu();
      } else if (options && options.length > 0) {
        setFocusedIdx((prev) => (prev + 1) % options.length);
      }
      return;
    }
    if (ev.key === 'ArrowUp' && options && options.length > 0) {
      ev.preventDefault();
      if (!open) {
        openMenu();
      } else {
        setFocusedIdx((prev) => (prev - 1 + options.length) % options.length);
      }
    }
  };

  const triggerClass =
    variant === 'field'
      ? 'w-full h-10 px-3.5 rounded-[10px] bg-[#FFFDFE] border border-[#E5C8D6] hover:border-[#1B1718] text-[13px] text-[#1B1718] flex items-center justify-between gap-2 transition-colors duration-200'
      : variant === 'inline'
        ? 'inline-flex items-center gap-1.5 py-1 text-[13px] font-medium text-[#1B1718] hover:text-[#4E4348] transition-colors duration-200'
        : 'h-9 px-3.5 rounded-full border border-[#E9C1D3] bg-[#FFFDFE] hover:bg-[#FFF4F8] text-[12.5px] sm:text-[13px] font-medium text-[#1B1718] inline-flex items-center gap-2 transition-colors duration-200';

  return (
    <div
      ref={rootRef}
      onMouseEnter={openMenu}
      onMouseLeave={scheduleClose}
      className={`relative ${variant === 'field' ? 'w-full' : 'inline-block'}`}
    >
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={handleKeyDown}
        className={triggerClass}
      >
        <span className="truncate flex items-center gap-1.5">
          {prefix && <span className="text-[#76686F] font-normal">{prefix}</span>}
          <span className="font-semibold text-[#1B1718]">{resolvedLabel}</span>
        </span>
        <svg
          width="12"
          height="12"
          viewBox="0 0 12 12"
          fill="none"
          aria-hidden="true"
          className={`shrink-0 text-[#4E4348] transition-transform duration-[220ms] ease-[var(--ease-editorial)] ${
            open ? 'rotate-180' : 'rotate-0'
          }`}
        >
          <path
            d="M2.5 4.5L6 8L9.5 4.5"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label={ariaLabel}
          onMouseEnter={clearTimer}
          onMouseLeave={scheduleClose}
          className={`absolute top-full z-50 pt-2 ${
            align === 'left' ? 'left-0' : 'right-0'
          } ${variant === 'field' ? 'w-full' : ''}`}
        >
          <div
            className={`mibi-menu-unfold mibi-rose-popover bg-[#FFFDFE] border border-[#F0D6E1] rounded-[12px] p-1.5 ${panelWidthClass}`}
          >
            {options?.map((opt, idx) => {
              const selected = opt.value === value;
              const isFocused = idx === focusedIdx;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  onMouseEnter={() => setFocusedIdx(idx)}
                  onClick={() => {
                    onSelect?.(opt.value);
                    setOpen(false);
                  }}
                  className={`w-full h-9 px-3 rounded-[8px] flex items-center justify-between gap-3 text-left text-[13px] transition-colors duration-150 ${
                    selected
                      ? 'bg-[#FFF4F8] font-semibold text-[#1B1718]'
                      : isFocused
                        ? 'bg-[#FFF4F8]/70 font-medium text-[#1B1718]'
                        : 'font-medium text-[#4E4348] hover:bg-[#FFF4F8] hover:text-[#1B1718]'
                  }`}
                >
                  <span className="truncate">{opt.label}</span>
                  {selected && (
                    <span
                      aria-hidden="true"
                      className="w-2 h-2 rounded-full bg-[#F4B6CE] shrink-0"
                    />
                  )}
                </button>
              );
            })}

            {items?.map((item) => {
              if (item.type === 'info') {
                return (
                  <div
                    key={item.key}
                    className="px-3 py-2 mb-1 border-b border-[#F2DCE6] flex items-center justify-between gap-2 text-[12px]"
                  >
                    <span className="font-semibold text-[#1B1718] truncate">{item.label}</span>
                    {item.badge && (
                      <span className="shrink-0 rounded-full bg-[#F4B6CE] text-[#1B1718] px-2 py-0.5 text-[11px] font-semibold mibi-tabular">
                        {item.badge}
                      </span>
                    )}
                  </div>
                );
              }
              if (item.type === 'link') {
                return (
                  <Link
                    key={item.key}
                    href={item.href}
                    role="menuitem"
                    prefetch={true}
                    onClick={() => {
                      item.onClick?.();
                      setOpen(false);
                    }}
                    className="w-full h-9 px-3 rounded-[8px] flex items-center text-[13px] font-medium text-[#1B1718] hover:bg-[#FFF4F8] transition-colors duration-150"
                  >
                    {item.label}
                  </Link>
                );
              }
              return (
                <button
                  key={item.key}
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  onClick={() => {
                    item.onClick();
                    setOpen(false);
                  }}
                  className={`w-full h-9 px-3 rounded-[8px] flex items-center text-left text-[13px] font-medium transition-colors duration-150 disabled:opacity-50 ${
                    item.danger
                      ? 'text-[#991B1B] hover:bg-[#FDF5F5]'
                      : 'text-[#1B1718] hover:bg-[#FFF4F8]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
