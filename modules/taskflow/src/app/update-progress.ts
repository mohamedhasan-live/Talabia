/**
 * منطق مشترك لشاشة تقدم التحديث على كل المنصات (الويب، الويندوز، الأندرويد).
 *
 * - الأندرويد: التطبيق الأصلي يستدعي window.__onTaskflowUpdateProgress بتقدم حقيقي بالبايت.
 * - الويندوز (Electron): العملية الرئيسية ترسل تقدماً حقيقياً بعدد الملفات المُنزَّلة.
 * - الويب/PWA: خطوات مرحلية حقيقية (مزامنة ← تحديث عامل الخدمة ← تنظيف الذاكرة ← إعادة تحميل)،
 *   وليست تقدماً بالبايت.
 *
 * كل المصادر تمر عبر emitUpdateProgress حتى تعرضها نفس الشاشة.
 */

export type UpdateProgress = TaskflowAndroidUpdateProgress;

export const UPDATE_PROGRESS_EVENT = 'taskflow:update-progress';
export const UPDATE_RETRY_EVENT = 'taskflow:update-retry';
const NOTIFIED_BUILD_KEY = 'taskflow.notified_build_id';

export function emitUpdateProgress(progress: UpdateProgress): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<UpdateProgress>(UPDATE_PROGRESS_EVENT, { detail: progress }));
}

export function requestUpdateRetry(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(UPDATE_RETRY_EVENT));
}

export function formatMb(bytes: number): string {
  return (Math.max(0, bytes) / 1_048_576).toFixed(1);
}

export function formatEta(totalSeconds: number): string {
  const s = Math.max(0, Math.round(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, Math.round(value)));
}

/** نسبة مئوية من عدد العناصر المنجزة (‎-1 إن كان الإجمالي غير معروف). */
export function percentOf(done: number, total: number): number {
  if (!(total > 0)) return -1;
  return clampPercent((done / total) * 100);
}

/** هل النسخة البعيدة مختلفة عن الحالية (والحالية ليست نسخة تطوير)؟ */
export function isNewBuild(remoteBuildId: string | undefined | null, currentBuildId: string): boolean {
  return Boolean(remoteBuildId) && currentBuildId !== 'dev' && remoteBuildId !== currentBuildId;
}

/**
 * مقدّر الوقت المتبقي بمتوسط متحرك للسرعة.
 * يعمل بالبايت إن كان الإجمالي معروفاً، وإلا بالنسبة المئوية.
 */
export interface EtaSample {
  t: number;
  v: number;
  speed: number;
}

export function nextEta(
  prev: EtaSample | null,
  now: number,
  value: number,
  target: number,
): { sample: EtaSample; eta: number | null } {
  if (!prev || value < prev.v) {
    return { sample: { t: now, v: value, speed: 0 }, eta: null };
  }
  const dt = (now - prev.t) / 1000;
  if (dt < 0.3) return { sample: prev, eta: null };
  const instant = (value - prev.v) / dt;
  const speed = prev.speed > 0 ? prev.speed * 0.7 + instant * 0.3 : instant;
  const sample = { t: now, v: value, speed };
  return { sample, eta: speed > 0 ? Math.max(0, (target - value) / speed) : null };
}

/**
 * إشعار ويب (Web Notification) بوجود تحديث، مرة واحدة لكل نسخة،
 * وفقط إذا كان التبويب في الخلفية والإذن ممنوحاً مسبقاً. لا يطلب الإذن أبداً.
 */
export async function showWebUpdateNotification(buildId: string): Promise<boolean> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (!('Notification' in window) || Notification.permission !== 'granted') return false;
  if (document.visibilityState !== 'hidden') return false;
  try {
    if (localStorage.getItem(NOTIFIED_BUILD_KEY) === buildId) return false;
    localStorage.setItem(NOTIFIED_BUILD_KEY, buildId);
  } catch {
    // التخزين غير متاح: نكمل بدون منع التكرار
  }
  const title = 'يتوفر تحديث جديد لـ TaskFlow';
  const options: NotificationOptions = {
    body: 'اضغط للعودة إلى التطبيق وتثبيت التحديث.',
    tag: 'taskflow-update',
    icon: '/icons/icon-192.png',
  };
  try {
    const n = new Notification(title, options);
    n.onclick = () => {
      window.focus();
      n.close();
    };
    return true;
  } catch {
    // متصفحات الجوال (Chrome Android) تمنع new Notification وتتطلب عامل الخدمة
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      if (reg) {
        await reg.showNotification(title, options);
        return true;
      }
    } catch {
      // تجاهل
    }
  }
  return false;
}

/** يطلب إذن الإشعارات فقط استجابةً لضغطة المستخدم وإذا لم يُسأل من قبل. */
export function requestNotificationPermissionFromGesture(): void {
  try {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (window.taskflowAndroid || window.taskflowDesktop) return;
    if (Notification.permission === 'default') void Notification.requestPermission().catch(() => null);
  } catch {
    // تجاهل
  }
}
