export const TIMEZONE_AR = 'America/Argentina/Buenos_Aires' as const;
export const LOCALE_AR = 'es-AR' as const;
export const UTC_OFFSET_AR_MINUTES = -180 as const;

export interface DatePartsAR {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const AR_PARTS_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIMEZONE_AR,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23'
});

export const toValidDate = (input?: Date | number | string | null): Date => {
  if (input instanceof Date) {
    return Number.isFinite(input.getTime()) ? input : new Date();
  }
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return new Date();
    const d = new Date(input);
    return Number.isFinite(d.getTime()) ? d : new Date();
  }
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) return new Date();
    if (ISO_DATE_RE.test(trimmed)) {
      const anchored = new Date(`${trimmed}T12:00:00.000Z`);
      return Number.isFinite(anchored.getTime()) ? anchored : new Date();
    }
    const parsed = new Date(trimmed);
    return Number.isFinite(parsed.getTime()) ? parsed : new Date();
  }
  return new Date();
};

export const getDatePartsAR = (input?: Date | number | string | null): DatePartsAR => {
  const date = toValidDate(input);
  const parts = AR_PARTS_FORMATTER.formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }
  const year = Number(map.year ?? 1970);
  const month = Number(map.month ?? 1);
  const day = Number(map.day ?? 1);
  const rawHour = Number(map.hour ?? 0);
  const hour = Number.isFinite(rawHour) ? rawHour % 24 : 0;
  const minute = Number(map.minute ?? 0);
  const second = Number(map.second ?? 0);

  return { year, month, day, hour, minute, second };
};

const pad2 = (n: number): string => String(Math.trunc(n)).padStart(2, '0');
const pad4 = (n: number): string => String(Math.trunc(n)).padStart(4, '0');

export const getTodayARISO = (nowInput?: Date | number): string => {
  const p = getDatePartsAR(nowInput ?? Date.now());
  return `${pad4(p.year)}-${pad2(p.month)}-${pad2(p.day)}`;
};

export const formatDateTimeAR = (input?: Date | number | string | null): string => {
  const p = getDatePartsAR(input ?? Date.now());
  return `${pad2(p.day)}/${pad2(p.month)}/${pad4(p.year)} ${pad2(p.hour)}:${pad2(p.minute)}`;
};

export const formatDateAR = (input?: Date | number | string | null): string => {
  if (typeof input === 'string' && ISO_DATE_RE.test(input.trim())) {
    const [y, m, d] = input.trim().split('-');
    if (y && m && d) return `${d}/${m}/${y}`;
  }
  const p = getDatePartsAR(input ?? Date.now());
  return `${pad2(p.day)}/${pad2(p.month)}/${pad4(p.year)}`;
};

export const formatShortDateAR = (isoOrDate: Date | number | string | null | undefined): string => {
  if (typeof isoOrDate === 'string') {
    const trimmed = isoOrDate.trim();
    if (!trimmed) return '—';
    if (ISO_DATE_RE.test(trimmed)) {
      const parts = trimmed.split('-');
      const m = parts[1] ?? '';
      const d = parts[2] ?? '';
      return `${d}/${m}`;
    }
    const parsed = new Date(trimmed);
    if (!Number.isFinite(parsed.getTime())) {
      return isoOrDate;
    }
    const p = getDatePartsAR(parsed);
    return `${pad2(p.day)}/${pad2(p.month)}`;
  }
  if (isoOrDate === null || isoOrDate === undefined) {
    return '—';
  }
  const p = getDatePartsAR(isoOrDate);
  return `${pad2(p.day)}/${pad2(p.month)}`;
};

export const formatTimeAR = (input?: Date | number | string | null): string => {
  if (input === null || input === undefined) return '';
  if (typeof input === 'number' && !Number.isFinite(input)) return '';
  const p = getDatePartsAR(input);
  return `${pad2(p.hour)}:${pad2(p.minute)}`;
};

const parseIsoDateStrict = (isoDate: string): { year: number; month: number; day: number } | null => {
  const trimmed = isoDate.trim();
  if (!ISO_DATE_RE.test(trimmed)) return null;
  const parts = trimmed.split('-').map(Number);
  const year = parts[0];
  const month = parts[1];
  const day = parts[2];
  if (!year || !month || !day) return null;
  return { year, month, day };
};

export const sumarDiasISO = (
  isoDate: string,
  days: number,
  fallbackTodayISO?: string
): string => {
  const parsed = parseIsoDateStrict(isoDate) ?? parseIsoDateStrict(fallbackTodayISO ?? getTodayARISO());
  if (!parsed) return getTodayARISO();
  const safeDays = Number.isFinite(days) ? Math.trunc(days) : 0;
  const utc = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day + safeDays));
  return `${pad4(utc.getUTCFullYear())}-${pad2(utc.getUTCMonth() + 1)}-${pad2(utc.getUTCDate())}`;
};

export const diferenciaDiasCalendarioISO = (targetISO: string, baseISO: string): number | null => {
  const target = parseIsoDateStrict(targetISO);
  const base = parseIsoDateStrict(baseISO);
  if (!target || !base) return null;
  const targetMs = Date.UTC(target.year, target.month - 1, target.day);
  const baseMs = Date.UTC(base.year, base.month - 1, base.day);
  return Math.round((targetMs - baseMs) / 86400000);
};

export const startOfDayARMs = (isoDate?: string): number => {
  const iso = isoDate && ISO_DATE_RE.test(isoDate.trim()) ? isoDate.trim() : getTodayARISO();
  const parsed = parseIsoDateStrict(iso)!;
  return Date.UTC(parsed.year, parsed.month - 1, parsed.day, 0, 0, 0, 0) - UTC_OFFSET_AR_MINUTES * 60_000;
};

export const endOfDayARMs = (isoDate?: string): number => {
  const iso = isoDate && ISO_DATE_RE.test(isoDate.trim()) ? isoDate.trim() : getTodayARISO();
  const parsed = parseIsoDateStrict(iso)!;
  return Date.UTC(parsed.year, parsed.month - 1, parsed.day, 23, 59, 59, 999) - UTC_OFFSET_AR_MINUTES * 60_000;
};
