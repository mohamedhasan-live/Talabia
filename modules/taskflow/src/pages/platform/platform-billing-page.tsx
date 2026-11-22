import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/app/auth';
import { useToast } from '@/app/toast';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorAlert,
  LoadingBlock,
  Modal,
  PageHeader,
  SelectInput,
  SwitchField,
  Tabs,
  TextArea,
  TextInput,
} from '@/components/ui';
import { Icon } from '@/components/Icons';
import { toUserMessage } from '@/domain/errors';
import {
  BILLING_INTERVAL_LABELS,
  PAYMENT_STATUS_LABELS,
  SUBSCRIPTION_STATUS_LABELS,
  type BillingInterval,
  type CompanySubscription,
  type PaymentStatus,
  type PlatformOperationsSettings,
  type SubscriptionEvent,
  type SubscriptionPayment,
  type SubscriptionPlan,
  type SubscriptionSource,
  type SubscriptionStatus,
} from '@/domain/billing';
import type { Company } from '@/domain/types';
import {
  createRequestId,
  dateInputToIso,
  formatMoney,
  isoToDateInput,
  listCompanySubscriptions,
  listSubscriptionEvents,
  listSubscriptionPayments,
  listSubscriptionPlans,
  loadPlatformOperationsSettings,
  recordSubscriptionPayment,
  saveCompanySubscription,
  saveSubscriptionPlan,
  updateSubscriptionPayment,
} from '@/services/billing-service';
import { DEFAULT_PLATFORM_OPERATIONS_SETTINGS } from '@/domain/billing';

type Tab = 'plans' | 'companies' | 'payments';

const EMPTY_SETTINGS: PlatformOperationsSettings = DEFAULT_PLATFORM_OPERATIONS_SETTINGS;

function subscriptionTone(status: SubscriptionStatus): 'primary' | 'success' | 'warning' | 'danger' | 'muted' | 'info' {
  switch (status) {
    case 'active':
      return 'success';
    case 'trialing':
      return 'info';
    case 'past_due':
      return 'warning';
    case 'canceled':
    case 'expired':
      return 'danger';
    default:
      return 'muted';
  }
}

function paymentTone(status: PaymentStatus): 'primary' | 'success' | 'warning' | 'danger' | 'muted' | 'info' {
  switch (status) {
    case 'paid':
      return 'success';
    case 'processing':
      return 'info';
    case 'pending':
      return 'warning';
    case 'failed':
      return 'danger';
    default:
      return 'muted';
  }
}

interface PlanEditor {
  open: boolean;
  planId: string | null;
  code: string;
  name: string;
  description: string;
  price: string;
  currency: string;
  billingInterval: BillingInterval;
  trialDays: number;
  isActive: boolean;
  sortOrder: number;
}

interface SubscriptionEditor {
  open: boolean;
  companyId: string;
  planId: string;
  status: SubscriptionStatus;
  startsAt: string;
  endsAt: string;
  trialEndsAt: string;
  cancelAtPeriodEnd: boolean;
  source: SubscriptionSource;
  notes: string;
}

interface PaymentEditor {
  open: boolean;
  paymentId: string | null;
  status: PaymentStatus;
  amount: string;
  currency: string;
  dueAt: string;
  paidAt: string;
  provider: string;
  providerRef: string;
  clientRef: string;
  notes: string;
}

const NEW_PLAN: PlanEditor = {
  open: false,
  planId: null,
  code: '',
  name: '',
  description: '',
  price: '0',
  currency: 'SAR',
  billingInterval: 'monthly',
  trialDays: 14,
  isActive: true,
  sortOrder: 0,
};

const NEW_SUBSCRIPTION: SubscriptionEditor = {
  open: false,
  companyId: '',
  planId: '',
  status: 'pending',
  startsAt: isoToDateInput(new Date().toISOString()),
  endsAt: '',
  trialEndsAt: '',
  cancelAtPeriodEnd: false,
  source: 'manual',
  notes: '',
};

const NEW_PAYMENT: PaymentEditor = {
  open: false,
  paymentId: null,
  status: 'pending',
  amount: '0',
  currency: 'SAR',
  dueAt: '',
  paidAt: '',
  provider: 'manual',
  providerRef: '',
  clientRef: '',
  notes: '',
};

export function PlatformBillingPage() {
  const { gateway, snapshot, refresh } = useAuth();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('companies');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [settings, setSettings] = useState<PlatformOperationsSettings>(EMPTY_SETTINGS);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [subscriptions, setSubscriptions] = useState<CompanySubscription[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [selectedCompanyId, setSelectedCompanyId] = useState('');
  const [events, setEvents] = useState<SubscriptionEvent[]>([]);
  const [payments, setPayments] = useState<SubscriptionPayment[]>([]);
  const [detailsBusy, setDetailsBusy] = useState(false);
  const [planEditor, setPlanEditor] = useState<PlanEditor>(NEW_PLAN);
  const [subEditor, setSubEditor] = useState<SubscriptionEditor>(NEW_SUBSCRIPTION);
  const [paymentEditor, setPaymentEditor] = useState<PaymentEditor>(NEW_PAYMENT);
  const [saving, setSaving] = useState(false);
  const isOwner = Boolean(snapshot?.isPlatformOwner);

  const activePlans = useMemo(() => plans.filter((plan) => plan.isActive), [plans]);
  const selectedCompany = companies.find((company) => company.id === selectedCompanyId) ?? null;
  const selectedSubscription =
    subscriptions.find((subscription) => subscription.companyId === selectedCompanyId) ?? null;

  const load = useCallback(async () => {
    if (!isOwner) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [operations, planRows, subscriptionRows, companyRows] = await Promise.all([
        loadPlatformOperationsSettings(gateway),
        listSubscriptionPlans(gateway),
        listCompanySubscriptions(gateway),
        gateway.table('companies').list({ orderBy: [{ field: 'name', direction: 'asc' }] }),
      ]);
      setSettings(operations);
      setPlans(planRows);
      setSubscriptions(subscriptionRows);
      const visibleCompanies = companyRows.filter((company) => !company.deletedAt);
      setCompanies(visibleCompanies);
      setSelectedCompanyId((current) => {
        if (current && visibleCompanies.some((company) => company.id === current)) return current;
        return visibleCompanies[0]?.id ?? '';
      });
    } catch (cause) {
      setError(toUserMessage(cause));
    } finally {
      setLoading(false);
    }
  }, [gateway, isOwner]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadCompanyDetails = useCallback(
    async (companyId: string) => {
      if (!companyId) {
        setEvents([]);
        setPayments([]);
        return;
      }
      setDetailsBusy(true);
      try {
        const [eventRows, paymentRows] = await Promise.all([
          listSubscriptionEvents(gateway, companyId),
          listSubscriptionPayments(gateway, companyId),
        ]);
        setEvents(eventRows);
        setPayments(paymentRows);
      } catch (cause) {
        setError(toUserMessage(cause));
      } finally {
        setDetailsBusy(false);
      }
    },
    [gateway],
  );

  useEffect(() => {
    void loadCompanyDetails(selectedCompanyId);
  }, [loadCompanyDetails, selectedCompanyId]);

  if (!isOwner) {
    return (
      <div className="page">
        <ErrorAlert message="الاشتراكات والمدفوعات متاحة لمالك المنصة فقط." />
        <Link to="/platform" className="btn btn-outline">
          العودة إلى لوحة المنصة
        </Link>
      </div>
    );
  }

  if (loading) return <LoadingBlock label="جارٍ تحميل الباقات والاشتراكات…" />;

  function openNewPlan() {
    setPlanEditor({ ...NEW_PLAN, open: true, currency: selectedCompany?.currency ?? 'SAR' });
  }

  function openPlan(plan: SubscriptionPlan) {
    setPlanEditor({
      open: true,
      planId: plan.id,
      code: plan.code,
      name: plan.name,
      description: plan.description ?? '',
      price: (plan.priceCents / 100).toString(),
      currency: plan.currency,
      billingInterval: plan.billingInterval,
      trialDays: plan.trialDays,
      isActive: plan.isActive,
      sortOrder: plan.sortOrder,
    });
  }

  async function savePlan() {
    setSaving(true);
    setError(null);
    try {
      const price = Number(planEditor.price);
      if (!Number.isFinite(price) || price < 0) throw new Error('سعر الباقة غير صالح');
      const plan = await saveSubscriptionPlan(gateway, {
        planId: planEditor.planId,
        code: planEditor.code.trim().toLowerCase(),
        name: planEditor.name.trim(),
        description: planEditor.description.trim() || null,
        priceCents: Math.round(price * 100),
        currency: planEditor.currency,
        billingInterval: planEditor.billingInterval,
        trialDays: planEditor.trialDays,
        features:
          plans.find((candidate) => candidate.id === planEditor.planId)?.features ?? {},
        isActive: planEditor.isActive,
        sortOrder: planEditor.sortOrder,
      });
      setPlans((current) => {
        const exists = current.some((candidate) => candidate.id === plan.id);
        return exists
          ? current.map((candidate) => (candidate.id === plan.id ? plan : candidate))
          : [...current, plan];
      });
      setPlanEditor(NEW_PLAN);
      toast.success('تم حفظ الباقة.');
    } catch (cause) {
      setError(toUserMessage(cause));
    } finally {
      setSaving(false);
    }
  }

  function openSubscription(company: Company) {
    const subscription = subscriptions.find((candidate) => candidate.companyId === company.id);
    setSubEditor({
      open: true,
      companyId: company.id,
      planId: subscription?.planId ?? settings.defaultPlanId ?? activePlans[0]?.id ?? '',
      status: subscription?.status ?? (activePlans[0]?.trialDays ? 'trialing' : 'pending'),
      startsAt: isoToDateInput(subscription?.startsAt ?? new Date().toISOString()),
      endsAt: isoToDateInput(subscription?.endsAt),
      trialEndsAt: isoToDateInput(subscription?.trialEndsAt),
      cancelAtPeriodEnd: subscription?.cancelAtPeriodEnd ?? false,
      source: subscription?.source ?? 'manual',
      notes: subscription?.notes ?? '',
    });
  }

  async function saveSubscription() {
    setSaving(true);
    setError(null);
    try {
      const subscription = await saveCompanySubscription(gateway, {
        companyId: subEditor.companyId,
        planId: subEditor.planId || null,
        status: subEditor.status,
        startsAt: dateInputToIso(subEditor.startsAt),
        endsAt: dateInputToIso(subEditor.endsAt),
        trialEndsAt: dateInputToIso(subEditor.trialEndsAt),
        cancelAtPeriodEnd: subEditor.cancelAtPeriodEnd,
        source: subEditor.source,
        notes: subEditor.notes.trim() || null,
      });
      setSubscriptions((current) => [
        ...current.filter((candidate) => candidate.companyId !== subscription.companyId),
        subscription,
      ]);
      setSubEditor(NEW_SUBSCRIPTION);
      await loadCompanyDetails(subscription.companyId);
      await refresh();
      toast.success('تم حفظ الاشتراك. حالة المنشأة لم تتغير تلقائيًا.');
    } catch (cause) {
      setError(toUserMessage(cause));
    } finally {
      setSaving(false);
    }
  }

  function openNewPayment() {
    setPaymentEditor({
      ...NEW_PAYMENT,
      open: true,
      currency: selectedCompany?.currency ?? 'SAR',
      clientRef: createRequestId(),
      provider: 'manual',
      amount: selectedSubscription
        ? (plans.find((plan) => plan.id === selectedSubscription.planId)?.priceCents ?? 0) / 100 + ''
        : '0',
    });
  }

  function openPayment(payment: SubscriptionPayment) {
    setPaymentEditor({
      open: true,
      paymentId: payment.id,
      status: payment.status,
      amount: (payment.amountCents / 100).toString(),
      currency: payment.currency,
      dueAt: isoToDateInput(payment.dueAt),
      paidAt: isoToDateInput(payment.paidAt),
      provider: payment.provider ?? '',
      providerRef: payment.providerRef ?? '',
      clientRef: payment.clientRef ?? '',
      notes: payment.notes ?? '',
    });
  }

  async function savePayment() {
    if (!selectedCompany) return;
    setSaving(true);
    setError(null);
    try {
      if (paymentEditor.paymentId) {
        const payment = await updateSubscriptionPayment(gateway, {
          paymentId: paymentEditor.paymentId,
          status: paymentEditor.status,
          paidAt: dateInputToIso(paymentEditor.paidAt),
          notes: paymentEditor.notes.trim() || null,
        });
        setPayments((current) =>
          current.map((candidate) => (candidate.id === payment.id ? payment : candidate)),
        );
        toast.success('تم تحديث سجل الدفع. الاشتراك والمنشأة لم يتغيرا تلقائيًا.');
      } else {
        const amount = Number(paymentEditor.amount);
        if (!Number.isFinite(amount) || amount < 0) throw new Error('مبلغ الدفع غير صالح');
        const payment = await recordSubscriptionPayment(gateway, {
          companyId: selectedCompany.id,
          subscriptionId: selectedSubscription?.id ?? null,
          status: paymentEditor.status,
          amountCents: Math.round(amount * 100),
          currency: paymentEditor.currency,
          dueAt: dateInputToIso(paymentEditor.dueAt),
          paidAt: dateInputToIso(paymentEditor.paidAt),
          provider: paymentEditor.provider.trim() || null,
          providerRef: paymentEditor.providerRef.trim() || null,
          clientRef: paymentEditor.clientRef.trim() || null,
          notes: paymentEditor.notes.trim() || null,
        });
        setPayments((current) => [payment, ...current]);
        toast.success('تم تسجيل الدفعة إداريًا. لا توجد بوابة دفع ولا تغيير تلقائي للحالة.');
      }
      setPaymentEditor(NEW_PAYMENT);
      await loadCompanyDetails(selectedCompany.id);
    } catch (cause) {
      setError(toUserMessage(cause));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page">
      <PageHeader
        title="الاشتراكات والمدفوعات"
        subtitle="الباقات والاشتراكات وسجل المدفوعات إدارة مستقلة. حالة الاشتراك وحالة الدفع لا تغيّران حالة المنشأة."
        actions={
          <div className="row wrap" style={{ gap: 8 }}>
            <Button icon="refresh" onClick={() => void load()}>
              إعادة التحميل
            </Button>
            <Button variant="primary" icon="plus" onClick={openNewPlan}>
              باقة جديدة
            </Button>
          </div>
        }
      />

      {error ? <ErrorAlert message={error} /> : null}

      <Card>
        <div className="card-body row wrap" style={{ gap: 16 }}>
          <span className="row small" style={{ gap: 6 }}>
            <Icon name={settings.selfRegistrationEnabled ? 'check-circle' : 'lock'} size={16} />
            التسجيل الذاتي: {settings.selfRegistrationEnabled ? 'مفعّل' : 'معطّل'}
          </span>
          <span className="row small" style={{ gap: 6 }}>
            <Icon name={settings.subscriptionsEnabled ? 'check-circle' : 'lock'} size={16} />
            الاشتراكات: {settings.subscriptionsEnabled ? 'مفعّلة' : 'معطّلة'}
          </span>
          <span className="row small" style={{ gap: 6 }}>
            <Icon name={settings.paymentsEnabled ? 'check-circle' : 'lock'} size={16} />
            المدفوعات: {settings.paymentsEnabled ? 'مفعّلة' : 'معطّلة'}
          </span>
          <Link to="/platform/settings" className="small" style={{ marginInlineStart: 'auto' }}>
            تعديل الإعدادات
          </Link>
        </div>
      </Card>

      <Tabs
        tabs={[
          { key: 'companies', label: 'اشتراكات المنشآت', count: companies.length },
          { key: 'plans', label: 'الباقات', count: plans.length },
          { key: 'payments', label: 'المدفوعات والسجل', count: payments.length },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'plans' ? (
        <Card>
          <CardHeader title="باقات الاشتراك" />
          {plans.length === 0 ? (
            <EmptyState
              icon="layers"
              title="لا توجد باقات"
              description="أنشئ باقة أولًا ثم اربطها بالمنشآت أو اجعلها الباقة الافتراضية للتسجيل الذاتي."
            />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>الباقة</th>
                    <th>السعر</th>
                    <th>الفوترة</th>
                    <th>تجربة</th>
                    <th>الحالة</th>
                    <th>الإجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {plans.map((plan) => (
                    <tr key={plan.id}>
                      <td>
                        <div className="strong">{plan.name}</div>
                        <div className="tiny muted mono" dir="ltr">{plan.code}</div>
                        {plan.description ? <div className="tiny muted">{plan.description}</div> : null}
                      </td>
                      <td className="small">{formatMoney(plan.priceCents, plan.currency)}</td>
                      <td className="small">{BILLING_INTERVAL_LABELS[plan.billingInterval]}</td>
                      <td className="small">{plan.trialDays} يوم</td>
                      <td>
                        <Badge tone={plan.isActive ? 'success' : 'muted'}>
                          {plan.isActive ? 'مفعّلة' : 'معطّلة'}
                        </Badge>
                        {settings.defaultPlanId === plan.id ? (
                          <div className="tiny muted">الافتراضية للتسجيل</div>
                        ) : null}
                      </td>
                      <td>
                        <Button size="sm" variant="ghost" icon="edit" onClick={() => openPlan(plan)}>
                          تعديل
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}

      {tab === 'companies' ? (
        <Card>
          <CardHeader
            title="اشتراك كل منشأة"
            actions={
              <span className="tiny muted">
                تغيير حالة الاشتراك لا يوقف المنشأة أو يفعّلها.
              </span>
            }
          />
          {companies.length === 0 ? (
            <EmptyState icon="building" title="لا توجد منشآت" description="أنشئ منشأة أولًا." />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>المنشأة</th>
                    <th>حالة المنشأة</th>
                    <th>الباقة</th>
                    <th>حالة الاشتراك</th>
                    <th>الفترة</th>
                    <th>الإجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {companies.map((company) => {
                    const subscription = subscriptions.find(
                      (candidate) => candidate.companyId === company.id,
                    );
                    const plan = plans.find((candidate) => candidate.id === subscription?.planId);
                    return (
                      <tr key={company.id}>
                        <td>
                          <div className="strong">{company.name}</div>
                          <div className="tiny muted mono" dir="ltr">{company.slug}</div>
                        </td>
                        <td>
                          <Badge tone={company.status === 'active' ? 'success' : 'warning'}>
                            {company.status === 'active'
                              ? 'نشطة'
                              : company.status === 'disabled'
                                ? 'موقوفة'
                                : 'مؤرشفة'}
                          </Badge>
                        </td>
                        <td className="small">{plan?.name ?? '—'}</td>
                        <td>
                          {subscription ? (
                            <Badge tone={subscriptionTone(subscription.status)}>
                              {SUBSCRIPTION_STATUS_LABELS[subscription.status]}
                            </Badge>
                          ) : (
                            <Badge tone="muted">بلا اشتراك</Badge>
                          )}
                        </td>
                        <td className="small">
                          {subscription?.startsAt
                            ? `${isoToDateInput(subscription.startsAt)} → ${subscription.endsAt ? isoToDateInput(subscription.endsAt) : 'مفتوح'}`
                            : '—'}
                        </td>
                        <td>
                          <Button
                            size="sm"
                            variant="ghost"
                            icon="edit"
                            onClick={() => openSubscription(company)}
                          >
                            إدارة الاشتراك
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}

      {tab === 'payments' ? (
        <div className="col" style={{ gap: 16 }}>
          <Card>
            <CardHeader
              title="اختيار المنشأة"
              actions={
                <Button
                  variant="primary"
                  size="sm"
                  icon="plus"
                  disabled={!selectedCompany || !settings.paymentsEnabled}
                  onClick={openNewPayment}
                >
                  تسجيل دفعة
                </Button>
              }
            />
            <div className="card-body col" style={{ gap: 10 }}>
              <SelectInput
                label="المنشأة"
                value={selectedCompanyId}
                onChange={(event) => setSelectedCompanyId(event.target.value)}
              >
                {companies.map((company) => (
                  <option key={company.id} value={company.id}>
                    {company.name}
                  </option>
                ))}
              </SelectInput>
              {!settings.paymentsEnabled ? (
                <p className="hint" style={{ margin: 0 }}>
                  تحصيل المدفوعات معطّل من إعدادات المنصة. السجلات السابقة تبقى ظاهرة، ولا يمكن
                  تسجيل دفعة جديدة أو تغيير حالتها.
                </p>
              ) : (
                <p className="hint" style={{ margin: 0 }}>
                  السجلات إدارية فقط؛ لا تُنفّذ أي عملية دفع. تسجيل «مدفوع» لا يفعّل المنشأة ولا
                  يغيّر الاشتراك.
                </p>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="سجل المدفوعات" />
            {detailsBusy ? (
              <LoadingBlock label="جارٍ تحميل السجل…" />
            ) : payments.length === 0 ? (
              <EmptyState
                icon="chart"
                title="لا توجد مدفوعات"
                description="لم يُسجَّل أي التزام دفع لهذه المنشأة بعد."
              />
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>الحالة</th>
                      <th>المبلغ</th>
                      <th>الاستحقاق</th>
                      <th>الدفع</th>
                      <th>المرجع</th>
                      <th>الإجراءات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payments.map((payment) => (
                      <tr key={payment.id}>
                        <td>
                          <Badge tone={paymentTone(payment.status)}>
                            {PAYMENT_STATUS_LABELS[payment.status]}
                          </Badge>
                        </td>
                        <td className="small">{formatMoney(payment.amountCents, payment.currency)}</td>
                        <td className="small">{isoToDateInput(payment.dueAt) || '—'}</td>
                        <td className="small">{isoToDateInput(payment.paidAt) || '—'}</td>
                        <td className="tiny muted mono" dir="ltr">
                          {payment.providerRef ?? payment.clientRef ?? payment.id.slice(0, 8)}
                        </td>
                        <td>
                          <Button
                            size="sm"
                            variant="ghost"
                            icon="edit"
                            disabled={!settings.paymentsEnabled}
                            onClick={() => openPayment(payment)}
                          >
                            تحديث
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card>
            <CardHeader title="سجل تغييرات الاشتراك" />
            {events.length === 0 ? (
              <EmptyState
                icon="clock"
                title="لا يوجد سجل"
                description="ستظهر هنا تغييرات حالة الاشتراك وتسجيل المدفوعات."
              />
            ) : (
              <div className="card-body col" style={{ gap: 10 }}>
                {events.map((event) => (
                  <div key={event.id} className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
                    <Icon name="clock" size={15} />
                    <div className="col" style={{ gap: 2 }}>
                      <span className="small strong">
                        {event.action === 'created'
                          ? 'إنشاء الاشتراك'
                          : event.action === 'status_changed'
                            ? `تغيير الحالة إلى ${event.toStatus ? SUBSCRIPTION_STATUS_LABELS[event.toStatus] : '—'}`
                            : event.action === 'payment_recorded'
                              ? 'تسجيل دفعة'
                              : event.action === 'payment_updated'
                                ? 'تحديث دفعة'
                                : 'تحديث الاشتراك'}
                      </span>
                      <span className="tiny muted">
                        {new Intl.DateTimeFormat('ar', { dateStyle: 'medium', timeStyle: 'short' }).format(
                          new Date(event.createdAt),
                        )}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      ) : null}

      <Modal
        open={planEditor.open}
        title={planEditor.planId ? 'تعديل باقة' : 'باقة جديدة'}
        onClose={() => setPlanEditor(NEW_PLAN)}
        wide
        footer={
          <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
            <Button onClick={() => setPlanEditor(NEW_PLAN)}>إلغاء</Button>
            <Button variant="primary" loading={saving} onClick={() => void savePlan()}>
              حفظ الباقة
            </Button>
          </div>
        }
      >
        <div className="form-grid">
          <TextInput
            label="اسم الباقة"
            value={planEditor.name}
            onChange={(event) => setPlanEditor((current) => ({ ...current, name: event.target.value }))}
          />
          <TextInput
            label="رمز الباقة"
            value={planEditor.code}
            dir="ltr"
            hint="أحرف إنجليزية صغيرة وأرقام وشرطات."
            onChange={(event) =>
              setPlanEditor((current) => ({
                ...current,
                code: event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''),
              }))
            }
          />
          <TextInput
            label="السعر"
            type="number"
            min={0}
            step="0.01"
            value={planEditor.price}
            onChange={(event) => setPlanEditor((current) => ({ ...current, price: event.target.value }))}
          />
          <TextInput
            label="العملة"
            value={planEditor.currency}
            dir="ltr"
            onChange={(event) =>
              setPlanEditor((current) => ({ ...current, currency: event.target.value.toUpperCase() }))
            }
          />
          <SelectInput
            label="دورة الفوترة"
            value={planEditor.billingInterval}
            onChange={(event) =>
              setPlanEditor((current) => ({
                ...current,
                billingInterval: event.target.value as BillingInterval,
              }))
            }
          >
            <option value="monthly">شهري</option>
            <option value="yearly">سنوي</option>
            <option value="custom">مخصص</option>
          </SelectInput>
          <TextInput
            label="أيام التجربة"
            type="number"
            min={0}
            max={365}
            value={String(planEditor.trialDays)}
            onChange={(event) =>
              setPlanEditor((current) => ({
                ...current,
                trialDays: Math.max(0, Math.min(365, Number(event.target.value) || 0)),
              }))
            }
          />
          <TextInput
            label="ترتيب العرض"
            type="number"
            value={String(planEditor.sortOrder)}
            onChange={(event) =>
              setPlanEditor((current) => ({
                ...current,
                sortOrder: Number(event.target.value) || 0,
              }))
            }
          />
          <div className="full">
            <TextArea
              label="الوصف"
              value={planEditor.description}
              onChange={(event) =>
                setPlanEditor((current) => ({ ...current, description: event.target.value }))
              }
            />
          </div>
          <div className="full">
            <SwitchField
              label="الباقة مفعّلة"
              hint="الباقة المعطّلة لا تُعرض كخيار جديد، وتبقى الاشتراكات المرتبطة بها محفوظة."
              checked={planEditor.isActive}
              onChange={(checked) =>
                setPlanEditor((current) => ({ ...current, isActive: checked }))
              }
            />
          </div>
        </div>
      </Modal>

      <Modal
        open={subEditor.open}
        title="إدارة اشتراك المنشأة"
        onClose={() => setSubEditor(NEW_SUBSCRIPTION)}
        wide
        footer={
          <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
            <Button onClick={() => setSubEditor(NEW_SUBSCRIPTION)}>إلغاء</Button>
            <Button variant="primary" loading={saving} onClick={() => void saveSubscription()}>
              حفظ الاشتراك
            </Button>
          </div>
        }
      >
        <div className="form-grid">
          <p className="hint full" style={{ margin: 0 }}>
            المنشأة: <strong>{companies.find((company) => company.id === subEditor.companyId)?.name}</strong>.
            تغيير حالة الاشتراك لا يغيّر حالة المنشأة.
          </p>
          <SelectInput
            label="الباقة"
            value={subEditor.planId}
            onChange={(event) =>
              setSubEditor((current) => ({ ...current, planId: event.target.value }))
            }
          >
            <option value="">بلا باقة</option>
            {activePlans.map((plan) => (
              <option key={plan.id} value={plan.id}>
                {plan.name}
              </option>
            ))}
          </SelectInput>
          <SelectInput
            label="حالة الاشتراك"
            value={subEditor.status}
            onChange={(event) =>
              setSubEditor((current) => ({
                ...current,
                status: event.target.value as SubscriptionStatus,
              }))
            }
          >
            {Object.entries(SUBSCRIPTION_STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </SelectInput>
          <TextInput
            label="تاريخ البداية"
            type="date"
            value={subEditor.startsAt}
            onChange={(event) =>
              setSubEditor((current) => ({ ...current, startsAt: event.target.value }))
            }
          />
          <TextInput
            label="تاريخ النهاية"
            type="date"
            value={subEditor.endsAt}
            onChange={(event) =>
              setSubEditor((current) => ({ ...current, endsAt: event.target.value }))
            }
          />
          <TextInput
            label="نهاية التجربة"
            type="date"
            value={subEditor.trialEndsAt}
            onChange={(event) =>
              setSubEditor((current) => ({ ...current, trialEndsAt: event.target.value }))
            }
          />
          <SelectInput
            label="المصدر"
            value={subEditor.source}
            onChange={(event) =>
              setSubEditor((current) => ({
                ...current,
                source: event.target.value as SubscriptionSource,
              }))
            }
          >
            <option value="manual">إداري</option>
            <option value="self_service">تسجيل ذاتي</option>
          </SelectInput>
          <div className="full">
            <SwitchField
              label="الإلغاء في نهاية الفترة"
              hint="علامة إدارية فقط؛ لا تغيّر حالة المنشأة."
              checked={subEditor.cancelAtPeriodEnd}
              onChange={(checked) =>
                setSubEditor((current) => ({ ...current, cancelAtPeriodEnd: checked }))
              }
            />
          </div>
          <div className="full">
            <TextArea
              label="ملاحظات"
              value={subEditor.notes}
              onChange={(event) =>
                setSubEditor((current) => ({ ...current, notes: event.target.value }))
              }
            />
          </div>
        </div>
      </Modal>

      <Modal
        open={paymentEditor.open}
        title={paymentEditor.paymentId ? 'تحديث سجل دفع' : 'تسجيل دفعة إدارية'}
        onClose={() => setPaymentEditor(NEW_PAYMENT)}
        wide
        footer={
          <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
            <Button onClick={() => setPaymentEditor(NEW_PAYMENT)}>إلغاء</Button>
            <Button variant="primary" loading={saving} onClick={() => void savePayment()}>
              حفظ
            </Button>
          </div>
        }
      >
        <div className="form-grid">
          <p className="hint full" style={{ margin: 0 }}>
            لا توجد بوابة دفع. هذا سجل إداري فقط، ولن يفعّل المنشأة أو يغيّر الاشتراك تلقائيًا.
          </p>
          <SelectInput
            label="حالة الدفع"
            value={paymentEditor.status}
            onChange={(event) =>
              setPaymentEditor((current) => ({
                ...current,
                status: event.target.value as PaymentStatus,
              }))
            }
          >
            {Object.entries(PAYMENT_STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </SelectInput>
          <TextInput
            label="المبلغ"
            type="number"
            min={0}
            step="0.01"
            value={paymentEditor.amount}
            disabled={Boolean(paymentEditor.paymentId)}
            onChange={(event) =>
              setPaymentEditor((current) => ({ ...current, amount: event.target.value }))
            }
          />
          <TextInput
            label="العملة"
            value={paymentEditor.currency}
            dir="ltr"
            disabled={Boolean(paymentEditor.paymentId)}
            onChange={(event) =>
              setPaymentEditor((current) => ({ ...current, currency: event.target.value.toUpperCase() }))
            }
          />
          <TextInput
            label="تاريخ الاستحقاق"
            type="date"
            value={paymentEditor.dueAt}
            disabled={Boolean(paymentEditor.paymentId)}
            onChange={(event) =>
              setPaymentEditor((current) => ({ ...current, dueAt: event.target.value }))
            }
          />
          <TextInput
            label="تاريخ الدفع"
            type="date"
            value={paymentEditor.paidAt}
            onChange={(event) =>
              setPaymentEditor((current) => ({ ...current, paidAt: event.target.value }))
            }
          />
          {!paymentEditor.paymentId ? (
            <>
              <TextInput
                label="المزوّد"
                value={paymentEditor.provider}
                onChange={(event) =>
                  setPaymentEditor((current) => ({ ...current, provider: event.target.value }))
                }
              />
              <TextInput
                label="مرجع المزوّد"
                value={paymentEditor.providerRef}
                dir="ltr"
                onChange={(event) =>
                  setPaymentEditor((current) => ({ ...current, providerRef: event.target.value }))
                }
              />
              <TextInput
                label="مفتاح منع التكرار"
                value={paymentEditor.clientRef}
                dir="ltr"
                onChange={(event) =>
                  setPaymentEditor((current) => ({ ...current, clientRef: event.target.value }))
                }
                hint="يبقى ثابتًا عند إعادة المحاولة لمنع تسجيل الدفعة مرتين."
              />
            </>
          ) : null}
          <div className="full">
            <TextArea
              label="ملاحظات"
              value={paymentEditor.notes}
              onChange={(event) =>
                setPaymentEditor((current) => ({ ...current, notes: event.target.value }))
              }
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
