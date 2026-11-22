/**
 * كود التحقق المرسل بالبريد (Supabase Email OTP).
 * الطول قابل للضبط في Supabase (Email OTP Length) بين 6 و10 أرقام،
 * لذلك لا نفترض 6 أرقام فقط.
 */

export const MIN_OTP_DIGITS = 6;
export const MAX_OTP_DIGITS = 10;

/** يزيل أي حرف غير رقمي ويقصّ الطول الأقصى المدعوم. */
export function sanitizeOtpInput(value: string): string {
  return value.replace(/\D/g, '').slice(0, MAX_OTP_DIGITS);
}

export function isValidOtp(code: string): boolean {
  return /^\d{6,10}$/.test(code.trim());
}
