import { getActiveLanguage } from '@/app/i18n';

/** تنسيق التواريخ والأرقام بحسب اللغة المختارة (العربية أو الإنجليزية) مع مراعاة المنطقة الزمنية للشركة. */

function getLocale(): string {
  return getActiveLanguage() === 'en' ? 'en-US' : 'ar-SA-u-ca-gregory-nu-latn';
}

// تخزين مثيلات التنسيق لتفادي إعادة الإنشاء المكلفة على الهواتف والأجهزة المحمولة
const dateFormatters = new Map<string, Intl.DateTimeFormat>();
const dateTimeFormatters = new Map<string, Intl.DateTimeFormat>();
const timeFormatters = new Map<string, Intl.DateTimeFormat>();

function getDateFormat(timeZone: string): Intl.DateTimeFormat {
  const loc = getLocale();
  const key = `${loc}:${timeZone}`;
  let f = dateFormatters.get(key);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat(loc, {
        timeZone,
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });
    } catch {
      f = new Intl.DateTimeFormat(loc, { year: 'numeric', month: 'short', day: 'numeric' });
    }
    dateFormatters.set(key, f);
  }
  return f;
}

function getDateTimeFormat(timeZone: string): Intl.DateTimeFormat {
  const loc = getLocale();
  const key = `${loc}:${timeZone}`;
  let f = dateTimeFormatters.get(key);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat(loc, {
        timeZone,
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      f = new Intl.DateTimeFormat(loc, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    }
    dateTimeFormatters.set(key, f);
  }
  return f;
}

function getTimeFormat(timeZone: string): Intl.DateTimeFormat {
  const loc = getLocale();
  const key = `${loc}:${timeZone}`;
  let f = timeFormatters.get(key);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat(loc, {
        timeZone,
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      f = new Intl.DateTimeFormat(loc, { hour: '2-digit', minute: '2-digit' });
    }
    timeFormatters.set(key, f);
  }
  return f;
}

export function formatDate(value: string | Date | null | undefined, timeZone = 'Asia/Riyadh'): string {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return getDateFormat(timeZone).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function formatDateTime(value: string | Date | null | undefined, timeZone = 'Asia/Riyadh'): string {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return getDateTimeFormat(timeZone).format(date);
  } catch {
    return date.toISOString();
  }
}

export function formatTime(value: string | Date | null | undefined, timeZone = 'Asia/Riyadh'): string {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return getTimeFormat(timeZone).format(date);
  } catch {
    return date.toISOString().slice(11, 16);
  }
}

/** تنسيق وقت الجولة (سواء كان HH:mm أو ISO) بحسب نظام 12 ساعة أو 24 ساعة */
export function formatSlotTime(
  raw: string | null | undefined,
  timeFormat: '12h' | '24h' = '12h',
  timeZone = 'Asia/Riyadh',
): string {
  if (!raw) return '—';
  const trimmed = raw.trim();
  const match = /^([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(trimmed);
  if (match) {
    const hh = parseInt(match[1]!, 10);
    const mm = match[2]!;
    if (timeFormat === '24h') {
      return `${String(hh).padStart(2, '0')}:${mm}`;
    }
    const isEn = getActiveLanguage() === 'en';
    const period = isEn ? (hh >= 12 ? 'PM' : 'AM') : (hh >= 12 ? 'م' : 'ص');
    const h12 = hh % 12 === 0 ? 12 : hh % 12;
    return `${String(h12).padStart(2, '0')}:${mm} ${period}`;
  }
  const date = new Date(trimmed);
  if (!Number.isNaN(date.getTime())) {
    if (timeFormat === '24h') {
      try {
        const f = new Intl.DateTimeFormat('en-GB', {
          timeZone,
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23',
        });
        return f.format(date);
      } catch {
        return date.toISOString().slice(11, 16);
      }
    }
    return formatTime(date, timeZone);
  }
  return trimmed;
}

export function formatNumber(value: number): string {
  try {
    return new Intl.NumberFormat(getLocale()).format(value);
  } catch {
    return String(value);
  }
}

export function formatPercent(value: number): string {
  try {
    return new Intl.NumberFormat(getLocale(), { style: 'percent', maximumFractionDigits: 1 }).format(value);
  } catch {
    return `${Math.round(value * 100)}%`;
  }
}

export function relativeTime(value: string | null | undefined, now = Date.now()): string {
  if (!value) return '—';
  const target = new Date(value).getTime();
  if (Number.isNaN(target)) return '—';
  const diff = target - now;
  const abs = Math.abs(diff);
  const minute = 60_000;
  const hour = 3_600_000;
  const day = 86_400_000;
  const rtf = new Intl.RelativeTimeFormat('ar', { numeric: 'auto' });
  if (abs < minute) return 'الآن';
  if (abs < hour) return rtf.format(Math.round(diff / minute), 'minute');
  if (abs < day) return rtf.format(Math.round(diff / hour), 'hour');
  if (abs < day * 30) return rtf.format(Math.round(diff / day), 'day');
  return formatDate(value);
}

/** تاريخ اليوم بصيغة YYYY-MM-DD في منطقة زمنية محددة. */
export function todayInZone(timeZone = 'Asia/Riyadh'): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(new Date());
}

export function addDaysLocal(date: string, days: number): string {
  const parsed = new Date(`${date}T12:00:00Z`);
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return parsed.toISOString().slice(0, 10);
}

export function timeAgo(value: string | null | undefined): string {
  return relativeTime(value);
}

/** للاستخدام في مدخلات التاريخ المحلية. */
export function dateToInput(value: string | Date | null | undefined): string {
  if (!value) return '';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
}

export function truncate(value: string, length: number): string {
  return value.length > length ? `${value.slice(0, length - 1)}…` : value;
}
