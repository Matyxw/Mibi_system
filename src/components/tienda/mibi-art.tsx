import React from 'react';

interface MibiShowroomStampProps {
  label?: string;
  className?: string;
}

export function MibiShowroomStamp({
  label = 'SHOWROOM B2B · BELGRANO',
  className = ''
}: MibiShowroomStampProps) {
  return (
    <div
      className={`inline-flex items-center gap-2 border border-[#EAE7E3] bg-white px-2.5 py-1 rounded-[3px] ${className}`}
    >
      <span aria-hidden="true" className="w-2 h-2 bg-[#F4B6CE] shrink-0" />
      <span className="sr-mono text-[10px] font-medium uppercase tracking-[0.08em] text-[#111113]">
        {label}
      </span>
    </div>
  );
}

export function MibiSwissHairlineRule({ className = '' }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`h-px w-full bg-[#EAE7E3] relative ${className}`}
    >
      <span className="absolute left-0 top-0 h-px w-12 bg-[#F4B6CE]" />
    </div>
  );
}
