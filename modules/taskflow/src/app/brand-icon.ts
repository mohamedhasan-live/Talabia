/**
 * أيقونة المنصة: علامة صح زرقاء وسهم أخضر على خلفية كحلية.
 * تُبنى كـSVG حتى تتبع ألوان الثيم الحالي بدل الاعتماد على صورة ثابتة.
 */

export interface BrandIconColors {
  bg1?: string;
  bg2?: string;
  check?: string;
  checkLight?: string;
  arrow?: string;
  arrowLight?: string;
  glow?: string;
}

const DEFAULTS = {
  bg1: 'var(--brand-icon-bg-1)',
  bg2: 'var(--brand-icon-bg-2)',
  check: 'var(--brand-icon-check)',
  checkLight: 'var(--brand-icon-check-2)',
  arrow: 'var(--brand-icon-arrow)',
  arrowLight: 'var(--brand-icon-arrow-2)',
  glow: 'var(--brand-icon-glow)',
} as const;

/** يبني نفس الأيقونة بنسختين: متغيّرات CSS داخل الواجهة، أو ألوان ثابتة للأيقونة. */
export function buildBrandIconSvg(colors: BrandIconColors = {}, idPrefix = 'brand'): string {
  const bg1 = colors.bg1 ?? DEFAULTS.bg1;
  const bg2 = colors.bg2 ?? DEFAULTS.bg2;
  const check = colors.check ?? DEFAULTS.check;
  const checkLight = colors.checkLight ?? DEFAULTS.checkLight;
  const arrow = colors.arrow ?? DEFAULTS.arrow;
  const arrowLight = colors.arrowLight ?? DEFAULTS.arrowLight;
  const glow = colors.glow ?? DEFAULTS.glow;
  const bgId = `${idPrefix}-bg`;
  const glowId = `${idPrefix}-glow`;
  const checkId = `${idPrefix}-check`;
  const arrowId = `${idPrefix}-arrow`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" focusable="false" aria-hidden="true">
  <defs>
    <linearGradient id="${bgId}" x1="8" y1="4" x2="56" y2="60" gradientUnits="userSpaceOnUse">
      <stop stop-color="${bg1}" />
      <stop offset="1" stop-color="${bg2}" />
    </linearGradient>
    <radialGradient id="${glowId}" cx="0" cy="0" r="1" gradientTransform="translate(17 13) rotate(42) scale(38 29)" gradientUnits="userSpaceOnUse">
      <stop stop-color="${glow}" />
      <stop offset="1" stop-color="${glow}" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="${checkId}" x1="13" y1="34" x2="40" y2="25" gradientUnits="userSpaceOnUse">
      <stop stop-color="${checkLight}" />
      <stop offset="1" stop-color="${check}" />
    </linearGradient>
    <linearGradient id="${arrowId}" x1="28" y1="47" x2="50" y2="23" gradientUnits="userSpaceOnUse">
      <stop stop-color="${arrow}" />
      <stop offset="1" stop-color="${arrowLight}" />
    </linearGradient>
  </defs>
  <rect width="64" height="64" rx="15" fill="url(#${bgId})" />
  <rect width="64" height="64" rx="15" fill="url(#${glowId})" />
  <path d="M9 22c0-7.2 5.8-13 13-13h12" fill="none" stroke="rgba(255,255,255,.16)" stroke-width="1.5" stroke-linecap="round" />
  <path d="M12 32 22 44 33 22" fill="none" stroke="${check}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" opacity=".22" />
  <path d="M12 32 22 44 33 22" fill="none" stroke="url(#${checkId})" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" />
  <path d="M12.4 31.2 21.8 42.8 32.6 21.5" fill="none" stroke="rgba(255,255,255,.38)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
  <path d="M37 45 50 27" fill="none" stroke="${arrow}" stroke-width="10" stroke-linecap="round" opacity=".2" />
  <path d="M37 45 50 27" fill="none" stroke="url(#${arrowId})" stroke-width="7" stroke-linecap="round" />
  <path d="M37.5 44.2 49.5 26.5" fill="none" stroke="rgba(255,255,255,.32)" stroke-width="1.7" stroke-linecap="round" />
  <path d="M54 22 42 26 51 36Z" fill="url(#${arrowId})" stroke="url(#${arrowId})" stroke-width="1.2" stroke-linejoin="round" />
  <path d="M53 23 43.5 26.5" fill="none" stroke="rgba(255,255,255,.34)" stroke-width="1.5" stroke-linecap="round" />
  <rect x=".75" y=".75" width="62.5" height="62.5" rx="14.5" fill="none" stroke="rgba(255,255,255,.13)" stroke-width="1.5" />
</svg>`;
}

/** أيقونة المتصفح الديناميكية: نفس الرسم بألوان ثابتة لأن favicon لا يقرأ متغيّرات الصفحة. */
export function brandFaviconDataUri(colors: BrandIconColors): string {
  return `data:image/svg+xml,${encodeURIComponent(buildBrandIconSvg(colors, 'taskflow-favicon'))}`;
}
