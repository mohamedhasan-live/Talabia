/**
 * خدمات التسجيل التجاري: إعدادات المنصة، الباقات، الاشتراكات، المدفوعات،
 * ودعوات مسؤول المنشأة.
 *
 * لا تُغيّر هذه الخدمات حالة المنشأة أو حالة الاشتراك بسبب دفعة. كل انتقال
 * حالة يجب أن يكون قرارًا إداريًا صريحًا، لتظل الحالات منفصلة وقابلة للتدقيق.
 */

import type {
  AcceptCompanyInviteResult,
  CreateCompanyInviteInput,
  CreateCompanyInviteResult,
  DataGateway,
  RecordSubscriptionPaymentInput,
  SaveCompanySubscriptionInput,
  SaveSubscriptionPlanInput,
  SelfRegistrationInput,
  UpdateSubscriptionPaymentInput,
} from '@/data/types';
import type {
  CompanySubscription,
  PlatformOperationsSettings,
  SubscriptionEvent,
  SubscriptionPayment,
  SubscriptionPlan,
} from '@/domain/billing';
import type { Company } from '@/domain/types';

const PENDING_REGISTRATION_KEY = 'taskflow.pendingCompanyRegistration.v1';

export interface PendingCompanyRegistration {
  requestId: string;
  name: string;
  slug: string;
  timeZone: string;
  locale: string;
  currency: string;
  email: string;
  createdAt: string;
}

export function createRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req-${Date.now()}-${Math.random().toString(36).slice(2, 14)}`;
}

export function savePendingCompanyRegistration(input: PendingCompanyRegistration): void {
  try {
    localStorage.setItem(PENDING_REGISTRATION_KEY, JSON.stringify(input));
  } catch {
    // التخزين المحلي قد يكون معطّلًا؛ لا نُفشل التسجيل بسببه.
  }
}

export function readPendingCompanyRegistration(): PendingCompanyRegistration | null {
  try {
    const raw = localStorage.getItem(PENDING_REGISTRATION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingCompanyRegistration>;
    if (
      typeof parsed.requestId !== 'string' ||
      typeof parsed.name !== 'string' ||
      typeof parsed.slug !== 'string'
    ) {
      return null;
    }
    return {
      requestId: parsed.requestId,
      name: parsed.name,
      slug: parsed.slug,
      timeZone: typeof parsed.timeZone === 'string' ? parsed.timeZone : 'Asia/Riyadh',
      locale: typeof parsed.locale === 'string' ? parsed.locale : 'ar',
      currency: typeof parsed.currency === 'string' ? parsed.currency : 'SAR',
      email: typeof parsed.email === 'string' ? parsed.email : '',
      createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function clearPendingCompanyRegistration(): void {
  try {
    localStorage.removeItem(PENDING_REGISTRATION_KEY);
  } catch {
    // تجاهل
  }
}

export async function selfRegisterCompany(
  gateway: DataGateway,
  input: SelfRegistrationInput,
): Promise<Company> {
  return gateway.commands.selfRegisterCompany(input);
}

export async function loadPlatformOperationsSettings(
  gateway: DataGateway,
): Promise<PlatformOperationsSettings> {
  return gateway.commands.getPlatformOperationsSettings();
}

export async function savePlatformOperationsSettings(
  gateway: DataGateway,
  input: Omit<PlatformOperationsSettings, 'id' | 'updatedAt' | 'updatedBy'>,
): Promise<PlatformOperationsSettings> {
  return gateway.commands.setPlatformOperationsSettings(input);
}

export async function listSubscriptionPlans(gateway: DataGateway): Promise<SubscriptionPlan[]> {
  const plans = await gateway.table('subscription_plans').list({
    orderBy: [
      { field: 'sortOrder', direction: 'asc' },
      { field: 'createdAt', direction: 'asc' },
    ],
  });
  return plans;
}

export async function saveSubscriptionPlan(
  gateway: DataGateway,
  input: SaveSubscriptionPlanInput,
): Promise<SubscriptionPlan> {
  return gateway.commands.saveSubscriptionPlan(input);
}

export async function getCompanySubscription(
  gateway: DataGateway,
  companyId: string,
): Promise<CompanySubscription | null> {
  const rows = await gateway.table('company_subscriptions').list({
    filter: { companyId: { op: 'eq', value: companyId } },
    limit: 1,
  });
  return rows[0] ?? null;
}

export async function listCompanySubscriptions(
  gateway: DataGateway,
): Promise<CompanySubscription[]> {
  return gateway.table('company_subscriptions').list({
    orderBy: [{ field: 'updatedAt', direction: 'desc' }],
  });
}

export async function saveCompanySubscription(
  gateway: DataGateway,
  input: SaveCompanySubscriptionInput,
): Promise<CompanySubscription> {
  return gateway.commands.saveCompanySubscription(input);
}

export async function listSubscriptionEvents(
  gateway: DataGateway,
  companyId: string,
): Promise<SubscriptionEvent[]> {
  return gateway.table('subscription_events').list({
    filter: { companyId: { op: 'eq', value: companyId } },
    orderBy: [{ field: 'createdAt', direction: 'desc' }],
    limit: 50,
  });
}

export async function listSubscriptionPayments(
  gateway: DataGateway,
  companyId: string,
): Promise<SubscriptionPayment[]> {
  return gateway.table('subscription_payments').list({
    filter: { companyId: { op: 'eq', value: companyId } },
    orderBy: [{ field: 'createdAt', direction: 'desc' }],
    limit: 100,
  });
}

export async function recordSubscriptionPayment(
  gateway: DataGateway,
  input: RecordSubscriptionPaymentInput,
): Promise<SubscriptionPayment> {
  return gateway.commands.recordSubscriptionPayment(input);
}

export async function updateSubscriptionPayment(
  gateway: DataGateway,
  input: UpdateSubscriptionPaymentInput,
): Promise<SubscriptionPayment> {
  return gateway.commands.updateSubscriptionPayment(input);
}

export async function createCompanyInvite(
  gateway: DataGateway,
  input: CreateCompanyInviteInput,
): Promise<CreateCompanyInviteResult> {
  return gateway.commands.createCompanyInvite(input);
}

export async function acceptCompanyInvite(
  gateway: DataGateway,
  token: string,
): Promise<AcceptCompanyInviteResult> {
  return gateway.commands.acceptCompanyInvite({ token });
}

export function inviteUrl(token: string): string {
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  return `${origin}/invite/${encodeURIComponent(token)}`;
}

export function formatMoney(amountCents: number, currency: string): string {
  try {
    return new Intl.NumberFormat('ar', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(amountCents / 100);
  } catch {
    return `${(amountCents / 100).toFixed(2)} ${currency}`;
  }
}

/** تحويل تاريخ محلي من حقل date إلى ISO، أو null عند الفراغ. */
export function dateInputToIso(value: string): string | null {
  if (!value) return null;
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** تحويل ISO إلى قيمة حقل date محلية. */
export function isoToDateInput(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
}
