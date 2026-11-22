import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '@/app/auth';
import { useToast } from '@/app/toast';
import { AuthShell } from '@/pages/auth-pages';
import { Button, Card, CardHeader, ErrorAlert, LoadingBlock, SelectInput, TextInput } from '@/components/ui';
import { Icon } from '@/components/Icons';
import { toUserMessage } from '@/domain/errors';
import type { AcceptCompanyInviteResult } from '@/data/types';
import {
  acceptCompanyInvite,
  clearPendingCompanyRegistration,
  createRequestId,
  readPendingCompanyRegistration,
  savePendingCompanyRegistration,
  selfRegisterCompany,
  type PendingCompanyRegistration,
} from '@/services/billing-service';

const TIME_ZONES = [
  ['Asia/Riyadh', 'الرياض (Asia/Riyadh)'],
  ['Asia/Dubai', 'دبي (Asia/Dubai)'],
  ['Asia/Kuwait', 'الكويت (Asia/Kuwait)'],
  ['Asia/Qatar', 'قطر (Asia/Qatar)'],
  ['Africa/Cairo', 'القاهرة (Africa/Cairo)'],
  ['Europe/London', 'لندن (Europe/London)'],
  ['America/New_York', 'نيويورك (America/New_York)'],
] as const;

const CURRENCIES = [
  ['SAR', 'ريال سعودي'],
  ['AED', 'درهم إماراتي'],
  ['KWD', 'دينار كويتي'],
  ['QAR', 'ريال قطري'],
  ['EGP', 'جنيه مصري'],
  ['USD', 'دولار'],
] as const;

function normalizeSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .slice(0, 40);
}

function RegistrationClosed() {
  return (
    <AuthShell
      title="التسجيل الذاتي غير متاح"
      lead="إدارة المنصة لا تستقبل تسجيل منشآت جديدة حاليًا."
      footer={<Link to="/login">العودة لتسجيل الدخول</Link>}
    >
      <div className="col" style={{ gap: 14, alignItems: 'center', textAlign: 'center', padding: 12 }}>
        <span style={{ color: 'var(--muted)' }}>
          <Icon name="lock" size={34} />
        </span>
        <p className="small muted" style={{ margin: 0, maxWidth: 360 }}>
          يمكنك تسجيل الدخول إذا كانت منشأتك مسجّلة مسبقًا، أو التواصل مع إدارة المنصة لإنشاء
          المنشأة ودعوتك.
        </p>
        <Link to="/login" className="btn btn-primary">
          تسجيل الدخول
        </Link>
      </div>
    </AuthShell>
  );
}

export function RegisterPage() {
  const { gateway, snapshot, refresh } = useAuth();
  const navigate = useNavigate();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [form, setForm] = useState({
    name: '',
    slug: '',
    timeZone: 'Asia/Riyadh',
    currency: 'SAR',
    fullName: '',
    email: '',
    password: '',
    confirm: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [awaitingConfirmation, setAwaitingConfirmation] = useState(false);

  useEffect(() => {
    let active = true;
    gateway.commands
      .bootstrapStatus()
      .then((status) => {
        if (active) setEnabled(status.selfRegistrationEnabled);
      })
      .catch(() => {
        if (active) setEnabled(false);
      });
    return () => {
      active = false;
    };
  }, [gateway]);

  if (snapshot?.activeCompanyId) return <Navigate to="/" replace />;
  if (enabled === null) return <LoadingBlock label="جارٍ التحقق من إتاحة التسجيل…" />;
  if (!enabled) return <RegistrationClosed />;

  const loggedIn = Boolean(snapshot);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const name = form.name.trim();
    const slug = normalizeSlug(form.slug || form.name);
    if (name.length < 2) return setError('اسم المنشأة مطلوب');
    if (!/^[a-z0-9-]{2,40}$/.test(slug)) {
      return setError('معرّف المنشأة يجب أن يكون أحرفًا إنجليزية صغيرة وأرقامًا وشرطات');
    }
    if (!loggedIn) {
      if (form.fullName.trim().length < 2) return setError('اسم المسؤول مطلوب');
      if (form.password.length < 10) return setError('كلمة المرور يجب أن تكون 10 أحرف على الأقل');
      if (form.password !== form.confirm) return setError('كلمتا المرور غير متطابقتين');
    }

    setBusy(true);
    const pending: PendingCompanyRegistration = {
      requestId: createRequestId(),
      name,
      slug,
      timeZone: form.timeZone,
      locale: 'ar',
      currency: form.currency,
      email: form.email.trim().toLowerCase(),
      createdAt: new Date().toISOString(),
    };
    savePendingCompanyRegistration(pending);
    try {
      if (!loggedIn) {
        const result = await gateway.auth.signUp({
          email: form.email.trim(),
          password: form.password,
          fullName: form.fullName.trim(),
        });
        if (result.requiresEmailConfirmation) {
          setAwaitingConfirmation(true);
          return;
        }
      }
      await selfRegisterCompany(gateway, {
        requestId: pending.requestId,
        name: pending.name,
        slug: pending.slug,
        timeZone: pending.timeZone,
        locale: pending.locale,
        currency: pending.currency,
      });
      clearPendingCompanyRegistration();
      await refresh();
      navigate('/', { replace: true });
    } catch (cause) {
      setError(toUserMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  if (awaitingConfirmation) {
    return (
      <AuthShell
        title="تحقق من بريدك الإلكتروني"
        lead="أنشأنا الحساب، وبقي تأكيد البريد قبل إنشاء المنشأة."
        footer={<Link to="/login" state={{ from: '/register/complete' }}>لدي حساب مؤكد — تسجيل الدخول</Link>}
      >
        <div className="col" style={{ gap: 14, textAlign: 'center', padding: 8 }}>
          <span style={{ color: 'var(--primary)' }}>
            <Icon name="mail" size={34} />
          </span>
          <p className="small" style={{ margin: 0 }}>
            أرسلنا رابط تأكيد إلى <strong dir="ltr">{form.email.trim()}</strong>. بعد التأكيد سجّل
            الدخول، وسنكمل إنشاء منشأة «{form.name.trim()}» تلقائيًا.
          </p>
          <Link to="/login" state={{ from: '/register/complete' }} className="btn btn-primary">
            الانتقال لتسجيل الدخول
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="تسجيل منشأة جديدة"
      lead="أنشئ مساحة منشأتك وحساب المسؤول. الحساب وحده لا يمنح وصولًا إلى منشآت أخرى."
      footer={
        <>
          لديك حساب؟ <Link to="/login">تسجيل الدخول</Link>
        </>
      }
    >
      <form onSubmit={submit} className="col" style={{ gap: 14 }} noValidate>
        {error ? <ErrorAlert message={error} /> : null}
        <TextInput
          label="اسم المنشأة"
          required
          value={form.name}
          onChange={(event) => {
            const name = event.target.value;
            setForm((current) => ({
              ...current,
              name,
              slug: current.slug || normalizeSlug(name),
            }));
          }}
          placeholder="مثال: مؤسسة الأفق"
        />
        <TextInput
          label="معرّف المنشأة (slug)"
          required
          value={form.slug}
          onChange={(event) =>
            setForm((current) => ({ ...current, slug: normalizeSlug(event.target.value) }))
          }
          dir="ltr"
          hint="أحرف إنجليزية صغيرة وأرقام وشرطات. لا يمكن تكراره."
        />
        <div className="form-grid">
          <SelectInput
            label="المنطقة الزمنية"
            value={form.timeZone}
            onChange={(event) => setForm((current) => ({ ...current, timeZone: event.target.value }))}
          >
            {TIME_ZONES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </SelectInput>
          <SelectInput
            label="العملة"
            value={form.currency}
            onChange={(event) => setForm((current) => ({ ...current, currency: event.target.value }))}
          >
            {CURRENCIES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </SelectInput>
        </div>

        {!loggedIn ? (
          <>
            <div className="divider" />
            <TextInput
              label="اسم مسؤول المنشأة"
              required
              value={form.fullName}
              onChange={(event) => setForm((current) => ({ ...current, fullName: event.target.value }))}
              autoComplete="name"
            />
            <TextInput
              label="البريد الإلكتروني"
              type="email"
              required
              value={form.email}
              onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))}
              placeholder="admin@example.com"
              dir="ltr"
              autoComplete="email"
            />
            <div className="form-grid">
              <TextInput
                label="كلمة المرور"
                type="password"
                required
                value={form.password}
                onChange={(event) => setForm((current) => ({ ...current, password: event.target.value }))}
                autoComplete="new-password"
                placeholder="10 أحرف على الأقل"
              />
              <TextInput
                label="تأكيد كلمة المرور"
                type="password"
                required
                value={form.confirm}
                onChange={(event) => setForm((current) => ({ ...current, confirm: event.target.value }))}
                autoComplete="new-password"
              />
            </div>
          </>
        ) : (
          <p className="hint" style={{ margin: 0 }}>
            أنت مسجّل الدخول باسم <span dir="ltr">{snapshot?.session.email}</span>. سيُربط هذا الحساب
            بمنشأة جديدة كمسؤول لها.
          </p>
        )}

        <Button type="submit" variant="primary" className="btn-block" loading={busy}>
          إنشاء المنشأة
        </Button>
        <p className="tiny muted" style={{ margin: 0, textAlign: 'center' }}>
          لا نُنشئ كلمة مرور افتراضية ولا نرسل بيانات دخول في سجلات الدعم.
        </p>
      </form>
    </AuthShell>
  );
}

export function RegisterCompletePage() {
  const { gateway, snapshot, refresh } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [pending, setPending] = useState<PendingCompanyRegistration | null>(() =>
    readPendingCompanyRegistration(),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!pending) {
    return (
      <AuthShell
        title="لا يوجد تسجيل معلّق"
        lead="لم نجد بيانات منشأة بانتظار الإكمال على هذا المتصفح."
        footer={<Link to="/workspace">العودة لمساحة العمل</Link>}
      >
        <div className="col" style={{ gap: 12, textAlign: 'center' }}>
          <p className="small muted" style={{ margin: 0 }}>
            إذا أكملت إنشاء المنشأة مسبقًا فستجدها في مساحة العمل. وإلا يمكنك بدء تسجيل جديد.
          </p>
          <Link to="/register" className="btn btn-outline">
            تسجيل منشأة جديدة
          </Link>
        </div>
      </AuthShell>
    );
  }

  async function complete(event: React.FormEvent) {
    event.preventDefault();
    if (!pending) return;
    setError(null);
    const name = pending.name.trim();
    const slug = normalizeSlug(pending.slug);
    if (name.length < 2) return setError('اسم المنشأة مطلوب');
    if (!/^[a-z0-9-]{2,40}$/.test(slug)) {
      return setError('معرّف المنشأة غير صالح');
    }
    setBusy(true);
    try {
      await selfRegisterCompany(gateway, {
        requestId: pending.requestId,
        name,
        slug,
        timeZone: pending.timeZone,
        locale: pending.locale,
        currency: pending.currency,
      });
      clearPendingCompanyRegistration();
      setPending(null);
      await refresh();
      toast.success('تم إنشاء المنشأة وربط حسابك كمسؤول لها.');
      navigate('/', { replace: true });
    } catch (cause) {
      setError(toUserMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title="أكمل إنشاء منشأتك"
      lead="تم تأكيد حسابك. راجع البيانات ثم أنشئ المنشأة واربطك كمسؤول لها."
      footer={<Link to="/workspace">العودة لمساحة العمل</Link>}
    >
      <form onSubmit={complete} className="col" style={{ gap: 14 }} noValidate>
        {error ? <ErrorAlert message={error} /> : null}
        <p className="hint" style={{ margin: 0 }}>
          الحساب: <span dir="ltr">{snapshot?.session.email ?? pending.email}</span>
        </p>
        <TextInput
          label="اسم المنشأة"
          required
          value={pending.name}
          onChange={(event) => {
            const next = { ...pending, name: event.target.value };
            setPending(next);
            savePendingCompanyRegistration(next);
          }}
        />
        <TextInput
          label="معرّف المنشأة (slug)"
          required
          value={pending.slug}
          onChange={(event) => {
            const next = { ...pending, slug: normalizeSlug(event.target.value) };
            setPending(next);
            savePendingCompanyRegistration(next);
          }}
          dir="ltr"
        />
        <Button type="submit" variant="primary" loading={busy} icon="building">
          إنشاء المنشأة وربط حسابي
        </Button>
      </form>
    </AuthShell>
  );
}

export function InviteAcceptPage() {
  const { token = '' } = useParams();
  const { gateway, snapshot, booting, refresh } = useAuth();
  const navigate = useNavigate();
  const started = useRef(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<AcceptCompanyInviteResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!snapshot || !token || started.current) return;
    started.current = true;
    setBusy(true);
    acceptCompanyInvite(gateway, token)
      .then(async (accepted) => {
        setResult(accepted);
        await refresh();
      })
      .catch((cause) => setError(toUserMessage(cause)))
      .finally(() => setBusy(false));
  }, [gateway, refresh, snapshot, token]);

  if (booting) return <LoadingBlock label="جارٍ التحقق من الدعوة…" />;

  if (!snapshot) {
    return (
      <AuthShell
        title="دعوة إلى منشأة"
        lead="سجّل الدخول بالبريد الذي وصلته الدعوة لقبولها وربط حسابك."
        footer={<Link to="/login" state={{ from: `/invite/${token}` }}>تسجيل الدخول</Link>}
      >
        <div className="col" style={{ gap: 14, alignItems: 'center', textAlign: 'center' }}>
          <span style={{ color: 'var(--primary)' }}>
            <Icon name="mail" size={34} />
          </span>
          <p className="small muted" style={{ margin: 0, maxWidth: 360 }}>
            الدعوة مرتبطة ببريد محدد. لا تُنشئ كلمة مرور افتراضية، ولا يمكن قبول الدعوة بحساب آخر.
          </p>
          <Button
            variant="primary"
            onClick={() => navigate('/login', { state: { from: `/invite/${token}` } })}
          >
            تسجيل الدخول لقبول الدعوة
          </Button>
        </div>
      </AuthShell>
    );
  }

  if (busy && !result) {
    return <LoadingBlock label="جارٍ قبول الدعوة وربط العضوية…" />;
  }

  if (error) {
    return (
      <AuthShell
        title="تعذّر قبول الدعوة"
        lead="تحقق من أنك سجّلت الدخول بالبريد المدعو، أو اطلب دعوة جديدة من مسؤول المنصة."
        footer={<Link to="/workspace">العودة لمساحة العمل</Link>}
      >
        <div className="col" style={{ gap: 12 }}>
          <ErrorAlert message={error} />
          <Link to="/workspace" className="btn btn-outline btn-block">
            مساحة العمل
          </Link>
        </div>
      </AuthShell>
    );
  }

  if (result) {
    return (
      <AuthShell
        title="تم قبول الدعوة"
        lead={`أصبح حسابك عضوًا في ${result.companyName}.`}
        footer={<Link to="/">الدخول إلى المنشأة</Link>}
      >
        <Card>
          <CardHeader title="العضوية جاهزة" />
          <div className="card-body col" style={{ gap: 12 }}>
            <p className="small" style={{ margin: 0 }}>
              تم ربط دورك بعضوية المنشأة. الصلاحيات الفعلية تظهر حسب الدور الذي منحه مسؤول
              المنصة.
            </p>
            <Button variant="primary" icon="home" onClick={() => navigate('/', { replace: true })}>
              الدخول إلى المنشأة
            </Button>
            <Link to="/workspace" className="small">
              اختيار مساحة أخرى
            </Link>
          </div>
        </Card>
      </AuthShell>
    );
  }

  return <LoadingBlock label="جارٍ تجهيز الدعوة…" />;
}
