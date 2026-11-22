/**
 * قفل تمرير الخلفية أثناء فتح القوائم السفلية والنوافذ (Bottom sheets / Modals).
 *
 * لا نغيّر أي أنماط على html/body (لا position:fixed ولا overflow:hidden): على آيفون
 * (Safari وتطبيق الويب المثبت) يؤدي ذلك لقفز الصفحة لأعلى وظهور مساحة فارغة أسفل
 * الشريط السفلي بمقدار منطقة مؤشر الشاشة الرئيسية.
 * بدلاً من ذلك نمنع فقط حركات اللمس والعجلة التي لا تقع داخل منطقة قابلة للتمرير
 * في النافذة المفتوحة، أو التي تتجاوز حدّها (لمنع انتقال التمرير للخلفية).
 *
 * - عدّاد مرجعي: النوافذ المتداخلة لا تفك القفل قبل إغلاق آخرها.
 * - lockScroll تعيد دالة فك قفل آمنة الاستدعاء أكثر من مرة.
 */

/** الحاويات التي يُسمح بالتمرير داخلها أثناء القفل. */
const OVERLAY_ROOTS = '.mobile-bottom-sheet, .modal-backdrop, [data-scroll-lock-allow]';

let count = 0;
let startY = 0;
let startX = 0;

function isScrollableY(el: HTMLElement): boolean {
  const style = getComputedStyle(el);
  return /(auto|scroll|overlay)/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 1;
}

/** أقرب عنصر قابل للتمرير عمودياً داخل نافذة مفتوحة، أو null. */
function scrollableInOverlay(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const root = target.closest<HTMLElement>(OVERLAY_ROOTS);
  if (!root) return null;
  let el: HTMLElement | null = target instanceof HTMLElement ? target : target.parentElement;
  while (el) {
    if (isScrollableY(el)) return el;
    if (el === root) break;
    el = el.parentElement;
  }
  return null;
}

/** هل يمكن للعنصر التمرير بمقدار deltaY (موجب = للأسفل) دون تجاوز حده؟ */
export function canScrollBy(el: HTMLElement, deltaY: number): boolean {
  if (deltaY < 0) return el.scrollTop > 0;
  if (deltaY > 0) return el.scrollTop + el.clientHeight < el.scrollHeight - 1;
  return true;
}

function onTouchStart(event: TouchEvent) {
  const t = event.touches[0];
  if (!t) return;
  startY = t.clientY;
  startX = t.clientX;
}

function onTouchMove(event: TouchEvent) {
  if (event.touches.length > 1) return; // السماح بالتكبير بإصبعين
  const t = event.touches[0];
  if (!t) return;
  const dy = startY - t.clientY; // موجب = سحب لأعلى = تمرير المحتوى للأسفل
  const dx = startX - t.clientX;
  if (Math.abs(dx) > Math.abs(dy)) return; // السحب الأفقي (مثل الجداول) مسموح
  const scroller = scrollableInOverlay(event.target);
  if (!scroller || !canScrollBy(scroller, dy)) {
    if (event.cancelable) event.preventDefault();
  }
}

function onWheel(event: WheelEvent) {
  if (event.ctrlKey) return; // تكبير المتصفح
  if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
  const scroller = scrollableInOverlay(event.target);
  if (!scroller || !canScrollBy(scroller, event.deltaY)) {
    if (event.cancelable) event.preventDefault();
  }
}

function applyLock() {
  document.addEventListener('touchstart', onTouchStart, { passive: true });
  document.addEventListener('touchmove', onTouchMove, { passive: false });
  document.addEventListener('wheel', onWheel, { passive: false });
  document.body.classList.add('scroll-locked');
}

function releaseLock() {
  document.removeEventListener('touchstart', onTouchStart);
  document.removeEventListener('touchmove', onTouchMove);
  document.removeEventListener('wheel', onWheel);
  document.body.classList.remove('scroll-locked');
}

export function lockScroll(): () => void {
  if (typeof document === 'undefined') return () => undefined;
  count += 1;
  if (count === 1) applyLock();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    count = Math.max(0, count - 1);
    if (count === 0) releaseLock();
  };
}

/** عدد الأقفال النشطة (للاختبارات). */
export function activeScrollLocks(): number {
  return count;
}
