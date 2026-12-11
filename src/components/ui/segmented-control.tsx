'use client';

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  count?: number;
  icon?: ReactNode;
  disabled?: boolean;
  ariaLabel?: string;
}

export interface SegmentedControlProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  options: readonly SegmentedOption<T>[];
  ariaLabel: string;
  size?: 'xs' | 'sm' | 'md';
  fullWidth?: boolean;
  hideCountsOnMobile?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<'xs' | 'sm' | 'md', string> = {
  xs: 'h-7 px-2.5 text-[11px] gap-1',
  sm: 'h-8 px-3 text-[12px] gap-1.5',
  md: 'h-9 px-3.5 text-[12.5px] gap-1.5'
};

export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  ariaLabel,
  size = 'sm',
  fullWidth = false,
  hideCountsOnMobile = false,
  className = ''
}: SegmentedControlProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null);

  const updateThumb = useCallback(() => {
    const idx = options.findIndex((o) => o.value === value);
    const btn = idx >= 0 ? buttonRefs.current[idx] : null;
    if (!btn) {
      setThumb(null);
      return;
    }
    const left = btn.offsetLeft;
    const width = btn.offsetWidth;
    if (width <= 0) {
      setThumb(null);
      return;
    }
    setThumb((prev) =>
      prev && prev.left === left && prev.width === width ? prev : { left, width }
    );
  }, [options, value]);

  useEffect(() => {
    updateThumb();
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      updateThumb();
    });
    observer.observe(container);
    return () => {
      observer.disconnect();
    };
  }, [updateThumb]);

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>, currentIdx: number) => {
    const enabledIndices = options
      .map((opt, idx) => (opt.disabled ? -1 : idx))
      .filter((idx) => idx >= 0);
    if (enabledIndices.length === 0) return;

    let targetIdx: number | undefined;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      const pos = enabledIndices.indexOf(currentIdx);
      targetIdx = enabledIndices[(pos + 1) % enabledIndices.length];
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      const pos = enabledIndices.indexOf(currentIdx);
      targetIdx = enabledIndices[(pos - 1 + enabledIndices.length) % enabledIndices.length];
    } else if (e.key === 'Home') {
      targetIdx = enabledIndices[0];
    } else if (e.key === 'End') {
      targetIdx = enabledIndices[enabledIndices.length - 1];
    }

    if (targetIdx === undefined) return;
    e.preventDefault();
    const targetOpt = options[targetIdx];
    if (!targetOpt) return;
    onChange(targetOpt.value);
    buttonRefs.current[targetIdx]?.focus();
  };

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`relative inline-flex items-center rounded-[10px] p-[3px] bg-black/[0.045] dark:bg-white/[0.06] border border-black/[0.05] dark:border-white/[0.07] ${
        fullWidth ? 'w-full' : ''
      } ${className}`}
    >
      {thumb && (
        <span
          aria-hidden="true"
          className="erp-segmented-thumb pointer-events-none absolute top-[3px] bottom-[3px] left-0 rounded-[7px] bg-white dark:bg-[#232329] shadow-[0_1px_2px_rgba(0,0,0,0.08)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_1px_2px_rgba(0,0,0,0.4)] transition-[transform,width] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{
            width: `${thumb.width}px`,
            transform: `translateX(${thumb.left}px)`
          }}
        />
      )}

      {options.map((option, idx) => {
        const isActive = option.value === value;
        return (
          <button
            key={option.value}
            ref={(el) => {
              buttonRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-label={option.ariaLabel ?? option.label}
            tabIndex={isActive ? 0 : -1}
            disabled={option.disabled}
            onClick={() => {
              if (!option.disabled) onChange(option.value);
            }}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={`relative z-[1] inline-flex items-center justify-center rounded-[7px] font-medium whitespace-nowrap transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B6CE] disabled:opacity-45 disabled:cursor-not-allowed ${
              SIZE_CLASSES[size]
            } ${fullWidth ? 'flex-1' : ''} ${
              isActive
                ? `text-[#1D1D1F] dark:text-[#F5F5F7] ${
                    !thumb
                      ? 'bg-white dark:bg-[#232329] shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
                      : ''
                  }`
                : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]'
            }`}
          >
            {option.icon}
            <span>{option.label}</span>
            {option.count !== undefined && (
              <span
                className={`erp-num rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none ${
                  hideCountsOnMobile ? 'hidden sm:inline-flex' : 'inline-flex'
                } ${
                  isActive
                    ? 'bg-black/[0.06] dark:bg-white/[0.1] text-[#1D1D1F] dark:text-[#F5F5F7]'
                    : 'bg-black/[0.04] dark:bg-white/[0.06] text-[#6E6E73] dark:text-[#A1A1AA]'
                }`}
              >
                {option.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
