import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { getDeviceSetting, setDeviceSetting } from '@/services/settings-service';
import { COMPREHENSIVE_TRANSLATIONS } from './translations-data';

export type Language = 'ar' | 'en';
export type Direction = 'rtl' | 'ltr';

const STORAGE_KEY = 'taskflow.device.language';

/** قاموس الترجمة الشامل للنظام */
const TRANSLATIONS: Record<string, string> = {
  ...COMPREHENSIVE_TRANSLATIONS,
};

// تطبيع النصوص العربية لمطابقة الكلمات بصرف النظر عن الهمزات أو التشكيل أو الشدة
function cleanArabic(text: string): string {
  return text
    .replace(/[\u0617-\u061A\u064B-\u065F\u0670]/g, '') // إزالة كل علامات التشكيل والشدة والتنوين
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/[ة]/g, 'ه')
    .replace(/[يى]/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const NORMALIZED_TRANSLATIONS: Record<string, string> = {};
for (const [ar, en] of Object.entries(TRANSLATIONS)) {
  NORMALIZED_TRANSLATIONS[cleanArabic(ar)] = en;
}

// قاموس عكسي للترجمة إلى العربية إذا كان المفتاح بالإنجليزية
const AR_TRANSLATIONS: Record<string, string> = {};
for (const [ar, en] of Object.entries(TRANSLATIONS)) {
  AR_TRANSLATIONS[en.toLowerCase()] = ar;
}

const ARABIC_PATTERN = /[\u0600-\u06FF]/;

const ARABIC_TO_LATIN: Record<string, string> = {
  'ا': 'a', 'أ': 'a', 'إ': 'i', 'آ': 'aa', 'ب': 'b', 'ت': 't', 'ث': 'th',
  'ج': 'j', 'ح': 'h', 'خ': 'kh', 'د': 'd', 'ذ': 'dh', 'ر': 'r', 'ز': 'z',
  'س': 's', 'ش': 'sh', 'ص': 's', 'ض': 'd', 'ط': 't', 'ظ': 'z', 'ع': 'a',
  'غ': 'gh', 'ف': 'f', 'ق': 'q', 'ك': 'k', 'ل': 'l', 'م': 'm', 'ن': 'n',
  'ه': 'h', 'و': 'w', 'ي': 'y', 'ى': 'a', 'ة': 'a', 'ء': "'", 'ئ': 'y', 'ؤ': 'w',
  '؟': '?', '،': ',', '؛': ';', '٪': '%',
};

/** محول صوتي للحروف لضمان عدم بقاء أي حرف عربي في وضع اللغة الإنجليزية */
function transliterateArabic(text: string): string {
  let out = '';
  for (const ch of text) {
    if (ARABIC_TO_LATIN[ch] !== undefined) {
      out += ARABIC_TO_LATIN[ch];
    } else if (/[\u064B-\u065F\u0670]/.test(ch)) {
      // إهمال التشكيل
    } else {
      out += ch;
    }
  }
  return out;
}

function readStoredLanguage(): Language {
  if (typeof window === 'undefined') return 'ar';
  try {
    const direct = localStorage.getItem(STORAGE_KEY);
    if (direct === 'ar' || direct === 'en') return direct;
    const device = getDeviceSetting<Language>(STORAGE_KEY, 'ar');
    if (device === 'ar' || device === 'en') return device;
  } catch {
    // fallback
  }
  return 'ar';
}

let globalLanguage: Language = readStoredLanguage();

export function getActiveLanguage(): Language {
  return globalLanguage;
}

// User-defined / Entity-defined translations registry
const USER_TRANSLATIONS: Record<string, string> = (() => {
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem('taskflow_user_translations') : null;
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
})();

const ENTITY_TRANSLATIONS: Record<string, string> = (() => {
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem('taskflow_entity_translations') : null;
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
})();

export function registerUserTranslation(arText: string, enText: string) {
  if (!arText || !enText) return;
  const arClean = arText.trim();
  const enClean = enText.trim();
  if (!arClean || !enClean) return;
  USER_TRANSLATIONS[arClean] = enClean;
  try {
    if (typeof window !== 'undefined') {
      localStorage.setItem('taskflow_user_translations', JSON.stringify(USER_TRANSLATIONS));
    }
  } catch {}
}

export function registerEntityTranslation(id: string, enText: string, arText?: string) {
  if (!id || !enText) return;
  const enClean = enText.trim();
  if (!enClean) return;
  ENTITY_TRANSLATIONS[id] = enClean;
  try {
    if (typeof window !== 'undefined') {
      localStorage.setItem('taskflow_entity_translations', JSON.stringify(ENTITY_TRANSLATIONS));
    }
  } catch {}
  if (arText) {
    registerUserTranslation(arText, enClean);
  }
}

export function getEntityTranslation(id: string | null | undefined): string | undefined {
  if (!id) return undefined;
  return ENTITY_TRANSLATIONS[id];
}

/** يختار النص المعروض بناءً على لغة النظام الحالية ووجود ترجمة مخصصة */
export function getLocalizedText(
  arText: string | null | undefined,
  enText: string | null | undefined,
  lang?: Language,
  entityId?: string | null
): string {
  const activeLang = lang || globalLanguage;
  if (activeLang === 'en') {
    if (enText && enText.trim()) return enText.trim();
    if (entityId && ENTITY_TRANSLATIONS[entityId]) return ENTITY_TRANSLATIONS[entityId];
    if (arText) {
      const trimmed = arText.trim();
      if (USER_TRANSLATIONS[trimmed]) return USER_TRANSLATIONS[trimmed];
      return translate(arText);
    }
    return '';
  }
  return arText || '';
}

export function translate(key: string, fallback?: string): string {
  if (!key) return '';
  const trimmed = key.trim();

  if (globalLanguage === 'en') {
    // 0. الترجمات المدخلة مسبقًا من قبل المستخدم (ترجمات الكيانات المخصصة)
    if (USER_TRANSLATIONS[trimmed]) return USER_TRANSLATIONS[trimmed];
    const normalized = trimmed.replace(/\s+/g, ' ');
    if (USER_TRANSLATIONS[normalized]) return USER_TRANSLATIONS[normalized];

    // 1. تطابق مباشر دقيق
    if (TRANSLATIONS[trimmed]) return TRANSLATIONS[trimmed];
    if (TRANSLATIONS[normalized]) return TRANSLATIONS[normalized];
    const cleaned = cleanArabic(trimmed);
    if (NORMALIZED_TRANSLATIONS[cleaned]) return NORMALIZED_TRANSLATIONS[cleaned];

    // 2. معالجة النصوص المحاطة بأقواس أو علامات ترقيم: (نص) أو «نص» أو "نص"
    const punctMatch = trimmed.match(/^([(\[«"'·•\s]*)(.+?)([)\]»"'·•\s]*)$/);
    if (punctMatch && punctMatch[2] && (punctMatch[1] || punctMatch[3])) {
      const inner = punctMatch[2];
      const innerClean = cleanArabic(inner);
      const innerTrans = TRANSLATIONS[inner] || NORMALIZED_TRANSLATIONS[innerClean];
      if (innerTrans) {
        return punctMatch[1] + innerTrans + punctMatch[3];
      }
    }

    // 3. قوالب شائعة متكررة
    const permMatch = trimmed.match(/^صلاحي[ةه]\s+(\d+)$/);
    if (permMatch) {
      return `${permMatch[1]} Permissions`;
    }
    const permMatchRev = trimmed.match(/^(\d+)\s+صلاحي[ةه]$/);
    if (permMatchRev) {
      return `${permMatchRev[1]} Permissions`;
    }
    const agoMatch = trimmed.match(/^قبل\s+(.+)$/);
    if (agoMatch) {
      return `${translate(agoMatch[1]!)} ago`;
    }
    const sinceMatch = trimmed.match(/^منذ\s+(.+)$/);
    if (sinceMatch) {
      return `${translate(sinceMatch[1]!)} ago`;
    }
    const pageMatch = trimmed.match(/^صفحة\s+(\d+)\s+من\s+(\d+)(.*)$/);
    if (pageMatch) {
      return `Page ${pageMatch[1]} of ${pageMatch[2]}${pageMatch[3] ? ' ' + translate(pageMatch[3]) : ''}`;
    }
    const recordsMatch = trimmed.match(/^(\d+)\s+سجل(ات)?$/);
    if (recordsMatch) {
      return `${recordsMatch[1]} records`;
    }
    const roundsMatch = trimmed.match(/^(\d+)\s+جول[ةه]$/);
    if (roundsMatch) {
      return `${roundsMatch[1]} rounds`;
    }
    const overdueMatch = trimmed.match(/^(\d+)\s+متأخر[ةه]$/);
    if (overdueMatch) {
      return `${overdueMatch[1]} overdue`;
    }
    const dueMatch = trimmed.match(/^المهلة حتى\s+(.+)$/);
    if (dueMatch) {
      return `Due by ${translate(dueMatch[1]!)}`;
    }
    const snoozeMatch = trimmed.match(/^مؤجل[ةه] حتى\s+(.+)$/);
    if (snoozeMatch) {
      return `Snoozed until ${translate(snoozeMatch[1]!)}`;
    }
    const timesMatch = trimmed.match(/^مواعيد اليوم\s*(\(\d+\))$/);
    if (timesMatch) {
      return `Today's Times ${timesMatch[1]}`;
    }
    const allRoundsMatch = trimmed.match(/^عرض كل الجولات\s*(.*)$/);
    if (allRoundsMatch) {
      return `View all rounds ${allRoundsMatch[1] ? translate(allRoundsMatch[1]) : ''}`;
    }
    const deleteMatch = trimmed.match(/^هل تريد حذف\s+(.+)\؟?$/);
    if (deleteMatch) {
      return `Do you want to delete ${translate(deleteMatch[1]!)}?`;
    }

    // 4. ترجمة الجمل والتراكيب كلمة بكلمة
    if (ARABIC_PATTERN.test(trimmed)) {
      const parts = trimmed.split(/(\s+|[،,:؛.!?()«»—–\/-])/);
      const translatedParts = parts.map((part) => {
        if (!part || !ARABIC_PATTERN.test(part)) return part;
        const partClean = cleanArabic(part);
        const match = TRANSLATIONS[part] || NORMALIZED_TRANSLATIONS[partClean];
        if (match) {
          return match;
        }
        // إذا كانت الكلمة غير موجودة في القاموس، يتم تحويل حروفها للاتينية لضمان عدم بقاء أي حرف عربي
        return transliterateArabic(part);
      });
      const result = translatedParts.join('');
      // تحقق نهائي: إذا تبقى أي حرف عربي، يُحوّل فوراً إلى اللاتينية
      return ARABIC_PATTERN.test(result) ? transliterateArabic(result) : result;
    }

    return fallback !== undefined ? fallback : key;
  }

  if (AR_TRANSLATIONS[trimmed.toLowerCase()]) {
    return AR_TRANSLATIONS[trimmed.toLowerCase()];
  }
  return key;
}

function applyLanguageToDocument(lang: Language): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const dir: Direction = lang === 'ar' ? 'rtl' : 'ltr';

  root.lang = lang;
  root.dir = dir;
  root.setAttribute('lang', lang);
  root.setAttribute('dir', dir);

  if (document.body) {
    document.body.classList.toggle('lang-ar', lang === 'ar');
    document.body.classList.toggle('lang-en', lang === 'en');
    document.body.setAttribute('dir', dir);
  }
}

interface I18nContextValue {
  language: Language;
  dir: Direction;
  isRTL: boolean;
  isLTR: boolean;
  setLanguage: (lang: Language) => void;
  toggleLanguage: () => void;
  t: (key: string, fallback?: string) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<Language>(() => {
    const initial = readStoredLanguage();
    globalLanguage = initial;
    applyLanguageToDocument(initial);
    return initial;
  });

  const dir: Direction = language === 'ar' ? 'rtl' : 'ltr';
  const isRTL = dir === 'rtl';
  const isLTR = dir === 'ltr';

  const setLanguage = useCallback((nextLang: Language) => {
    setLanguageState(nextLang);
    globalLanguage = nextLang;
    try {
      localStorage.setItem(STORAGE_KEY, nextLang);
      setDeviceSetting(STORAGE_KEY, nextLang);
    } catch {
      // ignore
    }
    applyLanguageToDocument(nextLang);
  }, []);

  const toggleLanguage = useCallback(() => {
    setLanguage(language === 'ar' ? 'en' : 'ar');
  }, [language, setLanguage]);

  // الترجمة التلقائية اللحظية لكافة عناصر وشاشات وتبويبات الواجهة في وضع اللغة الإنجليزية
  useEffect(() => {
    applyLanguageToDocument(language);

    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    if (language !== 'en') {
      return;
    }

    const translateNode = (node: Node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const val = node.nodeValue;
        if (!val || !ARABIC_PATTERN.test(val)) return;
        const parent = node.parentElement;
        if (parent && (parent.tagName === 'SCRIPT' || parent.tagName === 'STYLE' || parent.tagName === 'CODE')) return;

        const trimmed = val.trim();
        if (!trimmed) return;

        const leading = val.match(/^\s*/)?.[0] || '';
        const trailing = val.match(/\s*$/)?.[0] || '';

        const translated = translate(trimmed);
        if (translated && translated !== trimmed) {
          node.nodeValue = leading + translated + trailing;
        }
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as HTMLElement;
        if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE') return;

        // ترجمة الخصائص النصية الظاهرة (placeholders, tooltips, accessibility labels)
        const placeholder = el.getAttribute('placeholder');
        if (placeholder && ARABIC_PATTERN.test(placeholder)) {
          const tPl = translate(placeholder);
          if (tPl !== placeholder) el.setAttribute('placeholder', tPl);
        }
        const title = el.getAttribute('title');
        if (title && ARABIC_PATTERN.test(title)) {
          const tTitle = translate(title);
          if (tTitle !== title) el.setAttribute('title', tTitle);
        }
        const ariaLabel = el.getAttribute('aria-label');
        if (ariaLabel && ARABIC_PATTERN.test(ariaLabel)) {
          const tAria = translate(ariaLabel);
          if (tAria !== ariaLabel) el.setAttribute('aria-label', tAria);
        }

        node.childNodes.forEach(translateNode);
      }
    };

    // ترجمة فورية للشجرة الحالية
    translateNode(document.body);

    // مراقبة حية ومستمرة لأي تبديل للشاشات، فتح نوافذ، أو تبويبات ديناميكية
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === 'childList') {
          mutation.addedNodes.forEach(translateNode);
        } else if (mutation.type === 'characterData') {
          translateNode(mutation.target);
        }
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });

    return () => {
      observer.disconnect();
    };
  }, [language]);

  const t = useCallback(
    (key: string, fallback?: string): string => {
      return translate(key, fallback);
    },
    [],
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      language,
      dir,
      isRTL,
      isLTR,
      setLanguage,
      toggleLanguage,
      t,
    }),
    [language, dir, isRTL, isLTR, setLanguage, toggleLanguage, t],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const context = useContext(I18nContext);
  if (!context) {
    const fallbackLang = readStoredLanguage();
    return {
      language: fallbackLang,
      dir: fallbackLang === 'ar' ? 'rtl' : 'ltr',
      isRTL: fallbackLang === 'ar',
      isLTR: fallbackLang === 'en',
      setLanguage: () => {},
      toggleLanguage: () => {},
      t: (key: string, fallback?: string) => translate(key, fallback),
    };
  }
  return context;
}

export const useTranslation = useI18n;
export const useLanguage = useI18n;

/** بطاقة اختيار اللغة لاستخدامها في صفحة الإعدادات */
export function LanguageSelector() {
  const { language, setLanguage } = useI18n();

  const handleSelect = (lang: Language) => {
    if (lang === language) return;
    setLanguage(lang);
    setTimeout(() => {
      window.location.reload();
    }, 100);
  };

  return (
    <div className="language-selector-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', marginTop: '10px' }}>
      <button
        type="button"
        className={`card-btn ${language === 'ar' ? 'is-selected' : ''}`}
        onClick={() => handleSelect('ar')}
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          gap: '6px',
          padding: '16px',
          borderRadius: '12px',
          border: language === 'ar' ? '2px solid var(--primary)' : '1px solid var(--border)',
          background: language === 'ar' ? 'var(--primary-soft, rgba(37,99,235,0.08))' : 'var(--surface-1)',
          cursor: 'pointer',
          textAlign: 'start',
          transition: 'all 0.2s ease',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
          <span style={{ fontWeight: 700, fontSize: '1.05rem', color: 'var(--text)' }}>العربية</span>
          {language === 'ar' ? <span style={{ color: 'var(--primary)', fontWeight: 800 }}>✓</span> : null}
        </div>
        <span className="tiny muted">واجهة عربية أصيلة مع محاذاة من اليمين إلى اليسار (RTL).</span>
      </button>

      <button
        type="button"
        className={`card-btn ${language === 'en' ? 'is-selected' : ''}`}
        onClick={() => handleSelect('en')}
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          gap: '6px',
          padding: '16px',
          borderRadius: '12px',
          border: language === 'en' ? '2px solid var(--primary)' : '1px solid var(--border)',
          background: language === 'en' ? 'var(--primary-soft, rgba(37,99,235,0.08))' : 'var(--surface-1)',
          cursor: 'pointer',
          textAlign: 'start',
          transition: 'all 0.2s ease',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
          <span style={{ fontWeight: 700, fontSize: '1.05rem', color: 'var(--text)' }}>English</span>
          {language === 'en' ? <span style={{ color: 'var(--primary)', fontWeight: 800 }}>✓</span> : null}
        </div>
        <span className="tiny muted">English interface with Left-to-Right layout (LTR).</span>
      </button>
    </div>
  );
}
