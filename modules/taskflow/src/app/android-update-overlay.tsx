import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui';
import '@/styles/update-overlay.css';
import {
  UPDATE_PROGRESS_EVENT,
  clampPercent,
  formatEta,
  formatMb,
  nextEta,
  requestUpdateRetry,
  type EtaSample,
  type UpdateProgress,
} from './update-progress';

type Progress = UpdateProgress;

const ACTIVE_STATES: Progress['state'][] = ['starting', 'pending', 'downloading', 'verifying'];

function titleFor(state: Progress['state'], isAndroid: boolean): string {
  switch (state) {
    case 'starting':
      return 'جاري تجهيز التحديث';
    case 'pending':
      return 'بانتظار بدء التنزيل';
    case 'downloading':
      return 'جاري تحديث TaskFlow';
    case 'verifying':
      return 'جاري التحقق من التحديث';
    case 'ready':
      return 'التحديث جاهز للتثبيت';
    case 'installing':
      return isAndroid ? 'جاري فتح شاشة التثبيت' : 'جاري تثبيت التحديث';
    case 'permission':
      return 'مطلوب إذن التثبيت';
    case 'failed':
    default:
      return 'تعذر إكمال التحديث';
  }
}

/**
 * شاشة تقدم التحديث (مشتركة بين الأندرويد والويندوز والويب):
 * شريط تحميل بنسبة مئوية، حجم/عدد المُنزَّل، وعد تنازلي تقريبي للوقت المتبقي.
 *
 * - الأندرويد: يستقبل التقدم من التطبيق الأصلي عبر window.__onTaskflowUpdateProgress.
 * - الويندوز والويب: يستقبل التقدم عبر الحدث taskflow:update-progress (emitUpdateProgress).
 */
export function AndroidUpdateOverlay() {
  const [progress, setProgress] = useState<Progress | null>(null);
  const [minimized, setMinimized] = useState(false);
  const [eta, setEta] = useState<number | null>(null);
  const speedRef = useRef<EtaSample | null>(null);
  const isAndroid = typeof window !== 'undefined' && Boolean(window.taskflowAndroid);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handler = (data: Progress) => {
      if (!data || !data.state) return;

      if (data.state === 'starting') {
        speedRef.current = null;
        setEta(null);
        setMinimized(false);
      }

      if (data.state === 'downloading') {
        // بالبايت إن كان الإجمالي معروفاً، وإلا بالنسبة المئوية
        const byBytes = data.total > 0;
        const value = byBytes ? data.downloaded : data.percent;
        const target = byBytes ? data.total : 100;
        if (byBytes || data.percent >= 0) {
          const next = nextEta(speedRef.current, performance.now(), value, target);
          speedRef.current = next.sample;
          if (next.eta !== null) setEta(next.eta);
        }
      } else if (data.state !== 'pending') {
        setEta(null);
      }

      if (data.state === 'ready' || data.state === 'failed' || data.state === 'permission') {
        setMinimized(false);
      }
      setProgress(data);
    };

    const onEvent = (event: Event) => handler((event as CustomEvent<Progress>).detail);
    window.addEventListener(UPDATE_PROGRESS_EVENT, onEvent);

    if (window.taskflowAndroid) {
      window.__onTaskflowUpdateProgress = handler;

      // استعادة الحالة إذا أُعيد تحميل الواجهة أثناء التنزيل
      try {
        const saved = window.taskflowAndroid.getUpdateState?.();
        if (saved) handler(JSON.parse(saved) as Progress);
      } catch {
        // تجاهل
      }
    }

    return () => {
      window.removeEventListener(UPDATE_PROGRESS_EVENT, onEvent);
      if (window.__onTaskflowUpdateProgress === handler) {
        delete window.__onTaskflowUpdateProgress;
      }
    };
  }, []);

  if (!progress) return null;

  const { state } = progress;
  const active = ACTIVE_STATES.includes(state);
  const known = progress.percent >= 0;
  const percent = known ? clampPercent(progress.percent) : 0;
  const showBar = state !== 'failed' && state !== 'permission';
  const indeterminate = showBar && (!known || state === 'starting' || state === 'pending');
  // شاشة التثبيت النهائية للويب/الويندوز تُغلق تلقائياً بإعادة التحميل، فلا داعي لأزرار
  const autoClosing = !isAndroid && state === 'installing';

  if (minimized && active) {
    return (
      <button
        type="button"
        className="tf-update-pill"
        onClick={() => setMinimized(false)}
        aria-label="عرض تقدم التحديث"
      >
        <span className="tf-update-pill-dot" />
        <span>جاري التحديث {known ? `${percent}%` : '...'}</span>
      </button>
    );
  }

  const retry = () => {
    speedRef.current = null;
    setEta(null);
    if (isAndroid) window.taskflowAndroid?.downloadAndInstallApk?.('');
    else requestUpdateRetry();
  };

  let stats = '';
  if (progress.total > 0) {
    stats = `${formatMb(progress.downloaded)} / ${formatMb(progress.total)} ميجابايت`;
  } else if (progress.filesTotal && progress.filesTotal > 0) {
    stats = `${progress.filesDone ?? 0} / ${progress.filesTotal} ملف`;
  } else if (progress.downloaded > 0) {
    stats = `${formatMb(progress.downloaded)} ميجابايت`;
  }

  return (
    <div className="tf-update-overlay" role="dialog" aria-modal="true" aria-live="polite">
      <div className={`tf-update-card tf-update-${state}`}>
        <div className="tf-update-icon" aria-hidden="true">
          {state === 'failed' ? (
            <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7.5v5.5M12 16.5h.01" />
            </svg>
          ) : state === 'ready' || state === 'installing' ? (
            <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="tf-update-bounce">
              <path d="M12 4v11M7 10.5l5 5 5-5M5 20h14" />
            </svg>
          )}
        </div>

        <div className="tf-update-title">{titleFor(state, isAndroid)}</div>
        {progress.versionName ? (
          <div className="tf-update-version">الإصدار {progress.versionName}</div>
        ) : null}

        {showBar ? (
          <>
            <div className="tf-update-percent" data-testid="update-percent">
              {indeterminate ? '...' : `${percent}%`}
            </div>
            <div
              className={`tf-update-track${indeterminate ? ' is-indeterminate' : ''}`}
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={indeterminate ? undefined : percent}
            >
              <div className="tf-update-fill" style={{ width: indeterminate ? undefined : `${percent}%` }} />
            </div>
            <div className="tf-update-stats">
              <span>{stats}</span>
              <span className="tf-update-eta">
                {state === 'downloading' && eta !== null ? `متبقي تقريباً ${formatEta(eta)}` : ''}
              </span>
            </div>
          </>
        ) : null}

        <div className="tf-update-message">
          {progress.message ||
            (active
              ? 'يتم التنزيل في الخلفية مع الحفاظ على كامل بياناتك. يمكنك متابعة العمل.'
              : '')}
        </div>

        {autoClosing ? null : (
          <div className="tf-update-actions">
            {active && isAndroid ? (
              <Button size="sm" variant="ghost" onClick={() => setMinimized(true)}>
                متابعة في الخلفية
              </Button>
            ) : null}
            {isAndroid && (state === 'ready' || state === 'permission') ? (
              <Button size="sm" variant="primary" onClick={() => window.taskflowAndroid?.installDownloadedUpdate?.()}>
                تثبيت الآن
              </Button>
            ) : null}
            {state === 'failed' ? (
              <Button size="sm" variant="primary" onClick={retry}>
                إعادة المحاولة
              </Button>
            ) : null}
            {!active ? (
              <Button size="sm" variant="ghost" onClick={() => setProgress(null)}>
                إغلاق
              </Button>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
