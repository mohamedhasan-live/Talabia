import { useEffect, useState, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/app/auth';
import { usePlatformBranding } from '@/app/platform-branding';
import { isValidOtp, sanitizeOtpInput } from '@/app/otp';
import type { BootstrapStatus } from '@/data/types';
import { Button, ErrorAlert, Field, TextInput } from '@/components/ui';
import { BrandIcon } from '@/components/BrandIcon';
import { Icon } from '@/components/Icons';
import { hasLocalBootstrapToken, setLocalBootstrapToken } from '@/data/local/commands';
import { DeveloperCredit } from '@/components/DeveloperCredit';

function AuthAside() {
  const { branding, theme } = usePlatformBranding();
  return (
    <aside className="auth-aside">
      {/* 1. شعار وهوية المنصة */}
      <div className="auth-brand">
        {theme?.logoDataUrl ? (
          <span className="auth-brand-custom-logo">
            <img src={theme.logoDataUrl} alt="" />
          </span>
        ) : (
          <BrandIcon size={68} className="auth-brand-icon" />
        )}
        <div className="auth-brand-copy">
          <div className="auth-brand-name">{branding.productName}</div>
          <div className="auth-brand-eyebrow">
            المنظومة السحابية الموحدة لإدارة وتشغيل الفروع والمهام
          </div>
        </div>
      </div>

      {/* 2. هدف المنصة ورؤيتها التشغيلية */}
      <div className="auth-hero">
        <h2 style={{ fontSize: 'clamp(26px, 2.5vw, 36px)', lineHeight: 1.35 }}>
          منظومة متكاملة لإدارة المهام الميدانية، ومتابعة تشغيل الفروع بدقة وكفاءة
        </h2>
        <p style={{ marginTop: 12, fontSize: 14.5, lineHeight: 1.6, opacity: 0.9 }}>
          صُممت <strong>TaskFlow</strong> لتمكين المنشآت وسلاسل الفروع من تنظيم وتوزيع المهام اليومية، جدولة الورديات، ومتابعة إنجاز فرق العمل خطوة بخطوة مع الاعتماد الإداري الموثق.
        </p>
      </div>

      {/* 3. بطاقات ركائز إدارة المهام */}
      <div className="auth-points">
        <div className="auth-feature-card">
          <span
            className="auth-feature-icon"
            style={{ backgroundColor: 'rgba(59, 130, 246, 0.25)', color: '#93c5fd' }}
          >
            <Icon name="check-circle" size={20} />
          </span>
          <div>
            <div className="auth-feature-title">تنظيم وتوزيع المهام اليومية</div>
            <div className="auth-feature-desc">
              إسناد المهام للموظفين والفروع، تحديد المواعيد والأولويات، ومتابعة حالة التنفيذ خطوة بخطوة.
            </div>
          </div>
        </div>

        <div className="auth-feature-card">
          <span
            className="auth-feature-icon"
            style={{ backgroundColor: 'rgba(16, 185, 129, 0.25)', color: '#6ee7b7' }}
          >
            <Icon name="repeat" size={20} />
          </span>
          <div>
            <div className="auth-feature-title">قوالب المهام المجدولة والمتكررة</div>
            <div className="auth-feature-desc">
              توليد آلي للمهام الدورية وفق الورديات والأوقات المحددة، لضمان استمرارية التشغيل دون نسيان.
            </div>
          </div>
        </div>

        <div className="auth-feature-card">
          <span
            className="auth-feature-icon"
            style={{ backgroundColor: 'rgba(245, 158, 11, 0.25)', color: '#fde68a' }}
          >
            <Icon name="shield" size={20} />
          </span>
          <div>
            <div className="auth-feature-title">توثيق الإنجاز بالصور والاعتماد الميداني</div>
            <div className="auth-feature-desc">
              إلزام الموظف برفع إثبات مصور عند إكمال المهمة، مع نظام اعتماد فوري للمشرفين والمديرين.
            </div>
          </div>
        </div>

        <div className="auth-feature-card">
          <span
            className="auth-feature-icon"
            style={{ backgroundColor: 'rgba(168, 85, 247, 0.25)', color: '#d8b4fe' }}
          >
            <Icon name="chart" size={20} />
          </span>
          <div>
            <div className="auth-feature-title">مؤشرات أداء الفروع وتقارير الإنجاز</div>
            <div className="auth-feature-desc">
              لوحة تحكم حية لمتابعة التزام الفروع، قياس إنتاجية الموظفين، وسرعة الاستجابة للمهام التشغيلية.
            </div>
          </div>
        </div>
      </div>

      {/* 4. شريط مؤشرات الثقة والأثر */}
      <div className="auth-stats-strip">
        <div className="auth-stat-item">
          <div className="auth-stat-val">
            <span style={{ color: '#60a5fa' }}>⚡</span> متابعة فورية
          </div>
          <div className="auth-stat-lbl">لكل مهمة ووردية</div>
        </div>
        <div className="auth-stat-item">
          <div className="auth-stat-val">
            <span style={{ color: '#34d399' }}>📸</span> إثبات مصوّر
          </div>
          <div className="auth-stat-lbl">واعتماد إداري مباشر</div>
        </div>
        <div className="auth-stat-item">
          <div className="auth-stat-val">
            <span style={{ color: '#fbbf24' }}>🏬</span> فروع متصلة
          </div>
          <div className="auth-stat-lbl">ربط الفرق بالإدارة</div>
        </div>
      </div>

      {/* 5. زر انتقال مباشر لنموذج الدخول في شاشات الجوال */}
      <div className="auth-mobile-cta">
        <button
          type="button"
          className="auth-mobile-jump-btn"
          onClick={() => {
            document.getElementById('auth-form')?.scrollIntoView({ behavior: 'smooth' });
          }}
        >
          <span>الانتقال لتسجيل الدخول</span>
          <Icon name="chevron-down" size={16} />
        </button>
      </div>

      <span className="auth-aside-orbit" aria-hidden="true" />
    </aside>
  );
}

export function AuthShell({
  title,
  lead,
  children,
  footer,
  showMobileHighlights: _showMobileHighlights = true,
}: {
  title: string;
  lead: string;
  children: ReactNode;
  footer?: ReactNode;
  showMobileHighlights?: boolean;
}) {
  const { branding } = usePlatformBranding();
  useEffect(() => {
    if (typeof (window as any).__dismissTaskFlowIntro === 'function') {
      (window as any).__dismissTaskFlowIntro();
    }
  }, []);
  return (
    <div className="auth-shell">
      <AuthAside />
      <div className="auth-main" id="auth-form">
        <div className="auth-card">
          <div>
            <h1>{title}</h1>
            <p className="lead" style={{ marginTop: 6 }}>
              {lead}
            </p>
          </div>
          <div className="card" style={{ boxShadow: 'var(--shadow-sm)', borderRadius: 14 }}>
            <div className="card-body">{children}</div>
          </div>
          {footer ? <div className="auth-footer">{footer}</div> : null}
          <div className="auth-footer">
            <span className="row" style={{ justifyContent: 'center' }}>
              <Icon name="lock" size={13} /> {branding.footer}
            </span>
          </div>
          <DeveloperCredit className="developer-credit-auth" />
        </div>
      </div>
    </div>
  );
}

export function LoginPage() {
  const { snapshot, signIn, loading, gateway } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showBootstrapLink, setShowBootstrapLink] = useState(true);
  const [selfRegistrationEnabled, setSelfRegistrationEnabled] = useState(false);

  useEffect(() => {
    let active = true;
    gateway.commands
      .bootstrapStatus()
      .then((status) => {
        if (active) {
          setShowBootstrapLink(status.showBootstrapLink);
          setSelfRegistrationEnabled(status.selfRegistrationEnabled);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [gateway]);

  if (snapshot) return <Navigate to="/" replace />;

  const from = (location.state as { from?: string } | null)?.from ?? '/';

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await signIn(email.trim(), password);
      navigate(from, { replace: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر تسجيل الدخول');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title="تسجيل الدخول"
      lead="مرحباً بك مجدداً! سجّل الدخول لإدارة ومتابعة مهام الفروع، الورديات، وتقارير الإنجاز."
      footer={
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
          <div>
            ليس لديك حساب بعد؟ <Link to="/signup" style={{ fontWeight: 700 }}>إنشاء حساب جديد</Link>
          </div>
          {selfRegistrationEnabled ? (
            <div>
              لديك منشأة أو متجر؟{' '}
              <Link to="/register" style={{ fontWeight: 700 }}>
                تسجيل منشأة جديدة وتجربتها مجاناً
              </Link>
            </div>
          ) : null}
          {showBootstrapLink ? (
            <div style={{ opacity: 0.85, fontSize: 12 }}>
              أول مرة على هذا الخادم؟ <Link to="/bootstrap">تهيئة المنصة الأولية</Link>
            </div>
          ) : null}
        </div>
      }
    >
      <form onSubmit={submit} className="col" style={{ gap: 14 }} noValidate>
        {error ? <ErrorAlert message={error} /> : null}
        <TextInput
          label="البريد الإلكتروني"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="name@company.com"
          dir="ltr"
        />

        <Field label="كلمة المرور" required>
          <div className="password-input-wrapper">
            <input
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="••••••••••"
              className="input"
              dir="ltr"
            />
            <button
              type="button"
              className="password-toggle-btn"
              onClick={() => setShowPassword((prev) => !prev)}
              title={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
              tabIndex={-1}
            >
              <Icon name={showPassword ? 'close' : 'eye'} size={18} />
            </button>
          </div>
        </Field>

        <div className="spread" style={{ alignItems: 'center' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 13 }}>
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
            />
            <span className="muted">تذكرني في هذا الجهاز</span>
          </label>
          <Link to="/forgot-password" className="small">
            نسيت كلمة المرور؟
          </Link>
        </div>

        <Button
          type="submit"
          variant="primary"
          className="btn-block"
          loading={busy || loading}
          style={{ height: 42, fontSize: 15, fontWeight: 700 }}
        >
          <Icon name="check" size={16} /> تسجيل الدخول إلى المنظومة
        </Button>
      </form>
    </AuthShell>
  );
}

export function SignUpPage() {
  const { snapshot, gateway } = useAuth();
  const navigate = useNavigate();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (snapshot) return <Navigate to="/" replace />;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (fullName.trim().length < 2) return setError('الاسم مطلوب');
    if (password.length < 10) return setError('كلمة المرور يجب أن تكون 10 أحرف على الأقل');
    if (password !== confirm) return setError('كلمتا المرور غير متطابقتين');
    setBusy(true);
    try {
      await gateway.auth.signUp({ email: email.trim(), password, fullName: fullName.trim() });
      navigate('/workspace', { replace: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر إنشاء الحساب');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title="إنشاء حساب"
      lead="الحساب وحده لا يمنح وصولًا لأي منشأة. بعد التسجيل يربطك مسؤول المنشأة بعضوية ودور."
      footer={
        <>
          لديك حساب؟ <Link to="/login">تسجيل الدخول</Link>
        </>
      }
    >
      <form onSubmit={submit} className="col" style={{ gap: 14 }} noValidate>
        {error ? <ErrorAlert message={error} /> : null}
        <TextInput
          label="الاسم الكامل"
          required
          value={fullName}
          onChange={(event) => setFullName(event.target.value)}
          autoComplete="name"
        />
        <TextInput
          label="البريد الإلكتروني"
          type="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          autoComplete="email"
          dir="ltr"
        />
        <TextInput
          label="كلمة المرور"
          type="password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete="new-password"
          hint="10 أحرف على الأقل. لا تُخزَّن كلمة المرور نصًا صريحًا."
        />
        <TextInput
          label="تأكيد كلمة المرور"
          type="password"
          required
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          autoComplete="new-password"
        />
        <Button type="submit" variant="primary" className="btn-block" loading={busy}>
          إنشاء الحساب
        </Button>
      </form>
    </AuthShell>
  );
}

export function ForgotPasswordPage() {
  const { gateway } = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function sendCode(event: React.FormEvent) {
    event.preventDefault();
    setMessage(null);
    setError(null);
    setBusy(true);
    try {
      await gateway.auth.requestPasswordResetCode(email.trim());
      setStep('code');
      setMessage('إن كان البريد مسجّلًا فسيصلك كود خلال دقائق. تحقّق من البريد المزعج أيضًا.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر إرسال الكود');
    } finally {
      setBusy(false);
    }
  }

  async function resendCode() {
    setError(null);
    setBusy(true);
    try {
      await gateway.auth.requestPasswordResetCode(email.trim());
      setMessage('أُرسل كود جديد. تحقّق من بريدك.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر إرسال الكود');
    } finally {
      setBusy(false);
    }
  }

  async function resetPassword(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (password.length < 10) return setError('كلمة المرور يجب أن تكون 10 أحرف على الأقل.');
    if (password !== confirm) return setError('كلمتا المرور غير متطابقتين.');
    if (!isValidOtp(code)) return setError('أدخل الكود المكوّن من 6 إلى 10 أرقام كما وصل في البريد.');
    setBusy(true);
    try {
      await gateway.auth.verifyPasswordResetCode(email.trim(), code.trim());
      await gateway.auth.completePasswordReset(password);
      setMessage('تم تغيير كلمة المرور. جارٍ تحويلك إلى التطبيق…');
      navigate('/', { replace: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر تغيير كلمة المرور');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title="استعادة كلمة المرور"
      lead="أدخل بريدك لنرسل كود تحقق، ثم عيّن كلمة مرور جديدة."
      footer={
        <>
          <Link to="/login">العودة لتسجيل الدخول</Link>
        </>
      }
    >
      {message ? (
        <div
          role="status"
          style={{
            background: 'var(--success-soft)',
            color: 'var(--success)',
            padding: '10px 12px',
            borderRadius: 'var(--radius-sm)',
            fontSize: 13,
            marginBottom: 12,
          }}
        >
          {message}
        </div>
      ) : null}
      {error ? <ErrorAlert message={error} /> : null}

      {step === 'email' ? (
        <form onSubmit={sendCode} className="col" style={{ gap: 14 }} noValidate>
          <TextInput
            label="البريد الإلكتروني"
            type="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
            dir="ltr"
          />
          <Button type="submit" variant="primary" className="btn-block" loading={busy}>
            إرسال كود الاستعادة
          </Button>
          <p className="hint">
            يصل الكود إلى بريدك إن كان مسجّلًا. لا نكشف وجود البريد من عدمه. يتطلب ذلك خدمة بريد
            مضبوطة في Supabase.
          </p>
        </form>
      ) : (
        <form onSubmit={resetPassword} className="col" style={{ gap: 14 }} noValidate>
          <TextInput
            label="كود التحقق"
            hint="انسخ الكود من رسالة البريد (6 إلى 10 أرقام)."
            required
            inputMode="numeric"
            dir="ltr"
            value={code}
            onChange={(event) => setCode(sanitizeOtpInput(event.target.value))}
            autoComplete="one-time-code"
            placeholder="123456"
          />
          <TextInput
            label="كلمة المرور الجديدة"
            type="password"
            required
            autoComplete="new-password"
            hint="10 أحرف على الأقل، وتتضمن حرفًا ورقمًا."
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          <TextInput
            label="تأكيد كلمة المرور الجديدة"
            type="password"
            required
            autoComplete="new-password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
          />
          <Button type="submit" variant="primary" className="btn-block" loading={busy}>
            تعيين كلمة المرور
          </Button>
          <div className="row spread">
            <button
              type="button"
              className="small"
              style={{ background: 'none', border: 0, color: 'var(--primary)', cursor: 'pointer' }}
              onClick={() => {
                setStep('email');
                setCode('');
              }}
            >
              تغيير البريد
            </button>
            <button
              type="button"
              className="small"
              style={{ background: 'none', border: 0, color: 'var(--primary)', cursor: 'pointer' }}
              disabled={busy}
              onClick={() => void resendCode()}
            >
              إعادة إرسال الكود
            </button>
          </div>
        </form>
      )}
    </AuthShell>
  );
}

export function AuthCallbackPage() {
  const { snapshot, booting } = useAuth();
  const navigate = useNavigate();
  const [timedOut, setTimedOut] = useState(false);

  const urlError =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('error_description') ??
        new URLSearchParams(window.location.search).get('error')
      : null;

  useEffect(() => {
    const timer = window.setTimeout(() => setTimedOut(true), 6000);
    return () => window.clearTimeout(timer);
  }, []);

  const done = Boolean(snapshot);

  useEffect(() => {
    if (!done) return;
    const timer = window.setTimeout(() => navigate('/', { replace: true }), 1500);
    return () => window.clearTimeout(timer);
  }, [done, navigate]);

  return (
    <AuthShell
      title="تأكيد الرابط"
      lead="جارٍ التحقق من رابط البريد."
      footer={<Link to="/login">العودة لتسجيل الدخول</Link>}
    >
      {done ? (
        <div className="col" style={{ gap: 12, alignItems: 'flex-start' }}>
          <strong>تم تأكيد البريد بنجاح. جارٍ تحويلك إلى التطبيق…</strong>
          <Button variant="primary" onClick={() => navigate('/', { replace: true })}>
            متابعة
          </Button>
        </div>
      ) : urlError || (timedOut && !booting) ? (
        <div className="col" style={{ gap: 12 }}>
          <ErrorAlert message="الرابط غير صالح أو انتهت صلاحيته. اطلب رابطًا جديدًا أو سجّل الدخول." />
          <Link to="/login" className="btn btn-primary">
            تسجيل الدخول
          </Link>
        </div>
      ) : (
        <p className="small muted">لحظات…</p>
      )}
    </AuthShell>
  );
}

export function BootstrapPage() {
  const { snapshot, gateway } = useAuth();
  const navigate = useNavigate();
  const [status, setStatus] = useState<BootstrapStatus | null>(null);
  const [hasToken, setHasToken] = useState(false);
  const [operatorToken, setOperatorToken] = useState('');
  const [operatorConfirm, setOperatorConfirm] = useState('');
  const [token, setToken] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const next = await gateway.commands.bootstrapStatus();
        if (!active) return;
        setStatus(next);
        if (gateway.kind === 'local') {
          setHasToken(await hasLocalBootstrapToken());
        } else {
          setHasToken(true);
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'تعذّر قراءة حالة التهيئة');
      }
    })();
    return () => {
      active = false;
    };
  }, [gateway]);

  if (snapshot && status?.initialized) return <Navigate to="/" replace />;

  async function createToken(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (operatorToken.length < 16) return setError('رمز التهيئة يجب أن يكون 16 حرفًا على الأقل');
    if (operatorToken !== operatorConfirm) return setError('الرمزان غير متطابقين');
    setBusy(true);
    try {
      await setLocalBootstrapToken(operatorToken);
      setHasToken(true);
      setMessage('تم حفظ رمز التهيئة مشفّرًا على هذا الجهاز. احتفظ به في مكان آمن ثم أكمل بيانات المالك.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر حفظ الرمز');
    } finally {
      setBusy(false);
    }
  }

  async function bootstrap(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (fullName.trim().length < 2) return setError('اسم المالك مطلوب');
    if (password.length < 10) return setError('كلمة المرور يجب أن تكون 10 أحرف على الأقل');
    if (password !== confirm) return setError('كلمتا المرور غير متطابقتين');
    setBusy(true);
    try {
      await gateway.commands.bootstrapPlatformOwner({
        bootstrapToken: token,
        email: email.trim(),
        fullName: fullName.trim(),
        password,
      });
      navigate('/workspace', { replace: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّرت التهيئة');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title="تهيئة المنصة"
      lead="لن يصبح أي مستخدم مالكًا للمنصة تلقائيًا. التهيئة تحتاج رمزًا يضعه مشغّل النظام، ثم بيانات حساب المالك."
      footer={
        <>
          تمت التهيئة؟ <Link to="/login">تسجيل الدخول</Link>
        </>
      }
    >
      {error ? <ErrorAlert message={error} /> : null}
      {message ? (
        <div
          role="status"
          style={{
            background: 'var(--success-soft)',
            color: 'var(--success)',
            padding: '10px 12px',
            borderRadius: 'var(--radius-sm)',
            fontSize: 13,
            marginBottom: 12,
          }}
        >
          {message}
        </div>
      ) : null}

      {!status ? (
        <p className="muted small">جارٍ التحقق من حالة المنصة…</p>
      ) : !status.canBootstrap ? (
        <div className="col">
          <p className="small">{status.reason}</p>
          <Link to="/login" className="btn btn-primary">
            الانتقال لتسجيل الدخول
          </Link>
        </div>
      ) : (
        <div className="col" style={{ gap: 18 }}>
          <div className="tiny muted">
            الطريقة: {status.method === 'local_token' ? 'رمز جهاز محلي' : 'دالة خادم آمنة'}
          </div>

          {gateway.kind === 'local' && !hasToken ? (
            <form onSubmit={createToken} className="col" style={{ gap: 12 }}>
              <h3 className="strong">الخطوة 1 — يضعها مشغّل النظام</h3>
              <p className="hint">
                هذا الجهاز لم يُعرَّف عليه رمز تهيئة بعد. حدّد رمزًا قويًا (16 حرفًا على الأقل).
                يُخزَّن مشفّرًا بـ PBKDF2 ولا يُعرض مرة أخرى.
              </p>
              <TextInput
                label="رمز التهيئة"
                type="password"
                required
                value={operatorToken}
                onChange={(event) => setOperatorToken(event.target.value)}
                autoComplete="new-password"
              />
              <TextInput
                label="تأكيد الرمز"
                type="password"
                required
                value={operatorConfirm}
                onChange={(event) => setOperatorConfirm(event.target.value)}
                autoComplete="new-password"
              />
              <Button type="submit" variant="primary" loading={busy}>
                حفظ الرمز والمتابعة
              </Button>
            </form>
          ) : (
            <form onSubmit={bootstrap} className="col" style={{ gap: 12 }}>
              <h3 className="strong">
                {gateway.kind === 'local' ? 'الخطوة 2 — حساب مالك المنصة' : 'حساب مالك المنصة'}
              </h3>
              <TextInput
                label="رمز التهيئة"
                type="password"
                required
                value={token}
                onChange={(event) => setToken(event.target.value)}
                autoComplete="off"
              />
              <TextInput
                label="الاسم الكامل"
                required
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
                autoComplete="name"
              />
              <TextInput
                label="البريد الإلكتروني"
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="email"
                dir="ltr"
              />
              <TextInput
                label="كلمة المرور"
                type="password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="new-password"
                hint="10 أحرف على الأقل."
              />
              <TextInput
                label="تأكيد كلمة المرور"
                type="password"
                required
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                autoComplete="new-password"
              />
              <Button type="submit" variant="primary" loading={busy}>
                إنشاء مالك المنصة
              </Button>
            </form>
          )}

          <div className="hint" style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
            <Icon name="info" size={13} /> في وضع Supabase تُنفَّذ التهيئة عبر دالة خادم تتحقق من
            بصمة الرمز؛ لا يُرسل رمز الخدمة إلى الواجهة. راجع SECURITY.md.
          </div>
        </div>
      )}
    </AuthShell>
  );
}
