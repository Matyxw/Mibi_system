import React from 'react';

interface MibiWaveDividerProps {
  topColor?: string;
  bottomColor?: string;
  flip?: boolean;
  className?: string;
}

export function MibiWaveDivider({
  topColor = 'transparent',
  bottomColor = '#FFF4F8',
  flip = false,
  className = ''
}: MibiWaveDividerProps) {
  return (
    <div
      aria-hidden="true"
      className={`mibi-no-print w-full overflow-hidden leading-none select-none ${className}`}
      style={{ backgroundColor: topColor }}
    >
      <svg
        viewBox="0 0 1440 44"
        preserveAspectRatio="none"
        className={`w-full h-[28px] sm:h-[38px] block ${flip ? 'rotate-180' : ''}`}
      >
        <path
          d="M0,18 C240,42 480,2 720,22 C960,42 1200,6 1440,22 L1440,44 L0,44 Z"
          fill={bottomColor}
        />
      </svg>
    </div>
  );
}

interface MibiBlushPatternProps {
  idPrefix?: string;
  className?: string;
}

export function MibiBlushPattern({
  idPrefix = 'mibi-waves',
  className = ''
}: MibiBlushPatternProps) {
  const patternId = `${idPrefix}-pattern`;
  return (
    <svg
      aria-hidden="true"
      className={`pointer-events-none select-none ${className}`}
      width="100%"
      height="100%"
    >
      <defs>
        <pattern
          id={patternId}
          x="0"
          y="0"
          width="64"
          height="32"
          patternUnits="userSpaceOnUse"
        >
          <path
            d="M0 16 Q 16 6 32 16 T 64 16"
            fill="none"
            stroke="#EAB0C8"
            strokeWidth="1.5"
            strokeOpacity="0.45"
          />
          <circle cx="16" cy="24" r="1.5" fill="#EAB0C8" fillOpacity="0.35" />
          <circle cx="48" cy="8" r="1.5" fill="#EAB0C8" fillOpacity="0.35" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${patternId})`} />
    </svg>
  );
}
