import React from 'react';

interface MibiFlowWaveProps {
  topColor?: string;
  bottomColor?: string;
  backColor?: string;
  heightClass?: string;
  className?: string;
}

export function MibiFlowWave({
  topColor = 'transparent',
  bottomColor = '#FFFFFF',
  backColor = 'rgba(234, 176, 200, 0.32)',
  heightClass = 'h-[34px] sm:h-[46px]',
  className = ''
}: MibiFlowWaveProps) {
  return (
    <div
      aria-hidden="true"
      className={`mibi-no-print relative w-full overflow-hidden leading-none select-none ${heightClass} ${className}`}
      style={{ backgroundColor: topColor }}
    >
      {/* Capa trasera lenta en sentido contrario */}
      <svg
        viewBox="0 0 2880 56"
        preserveAspectRatio="none"
        className="mibi-wave-track-b absolute bottom-0 left-0 h-full block"
      >
        <path
          d="M0,26 C360,4 720,46 1080,26 C1260,16 1350,22 1440,26 C1800,4 2160,46 2520,26 C2700,16 2790,22 2880,26 L2880,56 L0,56 Z"
          fill={backColor}
        />
      </svg>

      {/* Capa frontal principal */}
      <svg
        viewBox="0 0 2880 56"
        preserveAspectRatio="none"
        className="mibi-wave-track-a relative h-full block"
      >
        <path
          d="M0,30 C320,52 680,10 1080,30 C1280,40 1360,34 1440,30 C1760,52 2120,10 2520,30 C2720,40 2800,34 2880,30 L2880,56 L0,56 Z"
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
          width="72"
          height="36"
          patternUnits="userSpaceOnUse"
        >
          <path
            d="M0 18 Q 18 7 36 18 T 72 18"
            fill="none"
            stroke="#EAB0C8"
            strokeWidth="1.5"
            strokeOpacity="0.45"
          />
          <circle cx="18" cy="27" r="1.8" fill="#F4B6CE" fillOpacity="0.45" />
          <circle cx="54" cy="9" r="1.8" fill="#F4B6CE" fillOpacity="0.45" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${patternId})`} />
    </svg>
  );
}
