import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '@/app/auth';
import { AuthShell } from '@/pages/auth-pages';
import { Button, Card, CardHeader, ErrorAlert, SelectInput, TextInput } from '@/components/ui';
import { Icon } from '@/components/Icons';
import { readPendingCompanyRegistration } from '@/services/billing-service';

export function WorkspacePage() {
  const { snapshot, gateway, refresh, signOut } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [timeZone, setTimeZone] = useState('Asia/Riyadh');
  const [currency, setCurrency] = useState('SAR');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (snapshot?.isPlatformOwner) {
    return <Navigate to="/platform" replace />;
  }

  if (snapshot?.activeCompanyId) {
    return <Navigate to="/" replace />;
  }

  if (!snapshot) return null;

  // من أكمل تأكيد البريد يعود غالبًا إلى الجذر دون صفحة الإكمال؛ نوجّهه تلقائيًا
  // فقط إذا كان البريد المعلّق يطابق الحساب الحالي.
  const pending = readPendingCompanyRegistration();
  if (
    pending &&
    pending.email &&
    pending.email.toLowerCase() === snapshot.session.email.trim().toLowerCase()
  ) {
    return <Navigate to="/register/complete" replace />;
  }

  if (!snapshot.isPlatformOwner) {
    return (
      <AuthShell
        title="بانتظار ربط الحساب بمنشأة"
        lead="تم إنشاء حسابك بنجاح. لا يمنح الحساب أي وصول تلقائي؛ يحتاج مسؤول المنشأة إلى إضافة بريدك كعضوية وتحديد دورك."
      >
        <div className="col" style={{ gap: 12 }}>
          <div className="row">
            <Icon name="mail" size={18} />
            <div className="small grow" dir="auto">
              أرسل هذا البريد إلى مسؤول المنشأة: <strong dir="ltr">{snapshot.session.email}</strong>
            </div>
          </div>
          <p className="hint">
            عندما يضيفك المسؤول، ستظهر المنشأة في قائمة السياق بعد إعادة تحميل الجلسة. لا تشارك كلمة
            المرور مع أي شخص.
          </p>
          <div className="row">
            <Button icon="refresh" onClick={() => void refresh()}>
              تحديث الحالة
            </Button>
            <Button
              icon="logout"
              onClick={async () => {
                await signOut();
                navigate('/login');
              }}
            >
              تسجيل الخروج
            </Button>
          </div>
        </div>
      </AuthShell>
    );
  }

  async function createCompany(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (name.trim().length < 2) return setError('اسم المنشأة مطلوب');
    if (!/^[a-z0-9-]{2,40}$/.test(slug)) return setError('المعرّف يجب أن يكون أحرفًا إنجليزية صغيرة وأرقامًا وشرطات');
    setBusy(true);
    try {
      await gateway.commands.createCompany({
        company: {
          name: name.trim(),
          slug,
          status: 'active',
          timeZone,
          locale: 'ar',
          currency,
          phone: null,
          logoAttachmentId: null,
          settings: {},
          limits: { maxBrands: null, maxBranches: null, maxMembers: null, maxStorageBytes: null },
          createdBy: snapshot!.session.userId,
        },
        seedDefaults: true,
        actorUserId: snapshot!.session.userId,
      });
      await refresh();
      navigate('/', { replace: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر إنشاء المنشأة');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>ابدأ أول منشأة</h1>
          <p className="subtitle">
            أنت مالك المنصة. إنشاء المنشأة يهيّئ فئات وأدوارًا افتراضية وعضوية مسؤول المنشأة لك.
          </p>
        </div>
      </div>

      {error ? <ErrorAlert message={error} /> : null}

      <div className="detail-grid">
        <Card>
          <CardHeader title="بيانات المنشأة" />
          <form className="card-body form-grid" onSubmit={createCompany}>
            <TextInput
              className="full"
              label="اسم المنشأة"
              required
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (!slug) {
                  setSlug(
                    event.target.value
                      .toLowerCase()
                      .replace(/[^a-z0-9]+/g, '-')
                      .replace(/^-|-$/g, ''),
                  );
                }
              }}
              placeholder="منشأة المثال"
            />
            <TextInput
              className="full"
              label="المعرّف (slug)"
              required
              value={slug}
              onChange={(event) => setSlug(event.target.value.toLowerCase())}
              dir="ltr"
              hint="أحرف إنجليزية صغيرة وأرقام وشرطات؛ يُستخدم في الروابط والتقارير."
            />
            <SelectInput label="المنطقة الزمنية" value={timeZone} onChange={(event) => setTimeZone(event.target.value)}>
              <option value="Asia/Riyadh">الرياض (Asia/Riyadh)</option>
              <option value="Asia/Dubai">دبي (Asia/Dubai)</option>
              <option value="Asia/Kuwait">الكويت (Asia/Kuwait)</option>
              <option value="Asia/Qatar">قطر (Asia/Qatar)</option>
              <option value="Africa/Cairo">القاهرة (Africa/Cairo)</option>
              <option value="Europe/London">لندن (Europe/London)</option>
              <option value="America/New_York">نيويورك (America/New_York)</option>
            </SelectInput>
            <SelectInput label="العملة" value={currency} onChange={(event) => setCurrency(event.target.value)}>
              <option value="SAR">ريال سعودي</option>
              <option value="AED">درهم إماراتي</option>
              <option value="KWD">دينار كويتي</option>
              <option value="QAR">ريال قطري</option>
              <option value="EGP">جنيه مصري</option>
              <option value="USD">دولار</option>
            </SelectInput>
            <div className="full row" style={{ justifyContent: 'flex-end' }}>
              <Button type="submit" variant="primary" loading={busy} icon="building">
                إنشاء المنشأة
              </Button>
            </div>
          </form>
        </Card>

        <Card>
          <CardHeader title="ماذا يحدث بعد الإنشاء؟" />
          <div className="card-body col small" style={{ gap: 12 }}>
            <div className="row">
              <Icon name="layers" size={18} />
              <span>ثلاث فئات افتراضية: عمل، شخصية، مهام أخرى — قابلة للتعديل.</span>
            </div>
            <div className="row">
              <Icon name="shield" size={18} />
              <span>أدوار نظامية بصلاحيات محددة، منها مسؤول المنشأة الذي يُربط بحسابك.</span>
            </div>
            <div className="row">
              <Icon name="users" size={18} />
              <span>يمكنك بعدها إضافة الفروع والعلامات والأعضاء من لوحة الإدارة.</span>
            </div>
            <div className="row">
              <Icon name="lock" size={18} />
              <span>صلاحية مالك المنصة منفصلة عن مسؤول المنشأة ولا تُمنح تلقائيًا لأي عضو.</span>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
