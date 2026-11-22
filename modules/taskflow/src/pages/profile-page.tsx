import { useState } from 'react';
import { useAuth } from '@/app/auth';
import { Button, Card, CardHeader, ErrorAlert, PageHeader, TextInput } from '@/components/ui';
import { Avatar } from '@/components/ui';
import { Icon } from '@/components/Icons';
import { useToast } from '@/app/toast';
import { registerEntityTranslation, getEntityTranslation } from '@/app/i18n';
import { fileToAvatarDataUrl } from '@/lib/avatar';
import { changePasswordSchema } from '@/domain/validation';

export function ProfilePage() {
  const { snapshot, gateway, refresh } = useAuth();
  const toast = useToast();
  const profile = snapshot?.profile;
  const [fullName, setFullName] = useState(profile?.fullName ?? '');
  const [fullNameEn, setFullNameEn] = useState((profile as any)?.fullNameEn ?? getEntityTranslation(profile?.id) ?? '');
  const [phone, setPhone] = useState(profile?.phone ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwdBusy, setPwdBusy] = useState(false);
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [newEmail, setNewEmail] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);

  if (!snapshot) return null;

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!profile || fullName.trim().length < 2) {
      setError('الاسم مطلوب');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await gateway.table('profiles').update(profile.id, {
        fullName: fullName.trim(),
        phone: phone.trim() || null,
        updatedAt: new Date().toISOString(),
      });
      registerEntityTranslation(profile.id, fullNameEn.trim(), fullName.trim());
      if (snapshot.session.userId) {
        registerEntityTranslation(snapshot.session.userId, fullNameEn.trim(), fullName.trim());
      }
      await refresh();
      toast.success('تم حفظ الملف الشخصي.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر حفظ الملف');
    } finally {
      setBusy(false);
    }
  }

  async function changePassword(event: React.FormEvent) {
    event.preventDefault();
    setPwdError(null);
    if (newPassword !== confirmPassword) {
      setPwdError('تأكيد كلمة المرور غير مطابق.');
      return;
    }
    const parsed = changePasswordSchema.safeParse({ currentPassword, newPassword });
    if (!parsed.success) {
      setPwdError(parsed.error.issues[0]?.message ?? 'بيانات غير صالحة.');
      return;
    }
    setPwdBusy(true);
    try {
      await gateway.auth.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast.success('تم تغيير كلمة المرور وإبطال الجلسات الأخرى.');
    } catch (cause) {
      setPwdError(cause instanceof Error ? cause.message : 'تعذّر تغيير كلمة المرور.');
    } finally {
      setPwdBusy(false);
    }
  }

  async function changeEmail(event: React.FormEvent) {
    event.preventDefault();
    setEmailError(null);
    const next = newEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next)) {
      setEmailError('البريد الجديد غير صالح.');
      return;
    }
    setEmailBusy(true);
    try {
      await gateway.auth.requestEmailChange(next);
      setNewEmail('');
      toast.success(
        'أُرسل طلب التأكيد. افتح الرسالة في بريدك الحالي والجديد لتأكيد التغيير (حسب إعداد Supabase).',
      );
    } catch (cause) {
      setEmailError(cause instanceof Error ? cause.message : 'تعذّر طلب تغيير البريد.');
    } finally {
      setEmailBusy(false);
    }
  }

  async function changeAvatar(file: File | undefined) {
    if (!file || !profile) return;
    setAvatarBusy(true);
    setAvatarError(null);
    try {
      const dataUrl = await fileToAvatarDataUrl(file);
      await gateway.table('profiles').update(profile.id, {
        avatarDataUrl: dataUrl,
        updatedAt: new Date().toISOString(),
      });
      await refresh();
      toast.success('تم تحديث الصورة الشخصية.');
    } catch (cause) {
      setAvatarError(cause instanceof Error ? cause.message : 'تعذّر تحديث الصورة.');
    } finally {
      setAvatarBusy(false);
    }
  }

  async function removeAvatar() {
    if (!profile) return;
    setAvatarBusy(true);
    setAvatarError(null);
    try {
      await gateway.table('profiles').update(profile.id, {
        avatarDataUrl: null,
        updatedAt: new Date().toISOString(),
      });
      await refresh();
      toast.success('أُزيلت الصورة الشخصية.');
    } catch (cause) {
      setAvatarError(cause instanceof Error ? cause.message : 'تعذّر إزالة الصورة.');
    } finally {
      setAvatarBusy(false);
    }
  }

  return (
    <div className="page">
      <PageHeader title="الملف الشخصي" subtitle="بيانات حسابك العامة في المنصة. ملف العضوية وبيانات المنشأة يُداران بشكل منفصل." />

      {error ? <ErrorAlert message={error} /> : null}

      <div className="detail-grid">
        <Card>
          <CardHeader title="البيانات الشخصية" />
          <form className="card-body col" style={{ gap: 14 }} onSubmit={save}>
            {avatarError ? <ErrorAlert message={avatarError} /> : null}
            <div className="row" style={{ gap: 14 }}>
              <Avatar name={fullName || snapshot.session.email} src={profile?.avatarDataUrl} large />
              <div className="col" style={{ gap: 6 }}>
                <div className="strong">{fullName || '—'}</div>
                <div className="small muted" dir="ltr">
                  {snapshot.session.email}
                </div>
                <div className="row wrap" style={{ gap: 6 }}>
                  <label className="btn btn-sm btn-outline" style={{ cursor: 'pointer' }}>
                    <Icon name="upload" size={14} /> صورة شخصية
                    <input
                      type="file"
                      accept="image/*"
                      hidden
                      disabled={avatarBusy}
                      onChange={(event) => {
                        void changeAvatar(event.target.files?.[0]);
                        event.target.value = '';
                      }}
                    />
                  </label>
                  {profile?.avatarDataUrl ? (
                    <Button
                      size="sm"
                      variant="danger"
                      icon="trash"
                      loading={avatarBusy}
                      onClick={() => void removeAvatar()}
                    >
                      حذف الصورة
                    </Button>
                  ) : null}
                </div>
                <span className="tiny muted">
                  تُضغط تلقائيًا (256×256) وتظهر لأعضاء شركتك في القوائم والمهام.
                </span>
              </div>
            </div>
            <TextInput
              label="الاسم الكامل"
              required
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
            />
            <TextInput
              label="الاسم بالإنجليزية (اختياري / English Name)"
              dir="ltr"
              placeholder="e.g. Mohamed Hasan"
              value={fullNameEn}
              onChange={(event) => setFullNameEn(event.target.value)}
            />
            <TextInput
              label="رقم الهاتف"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              dir="ltr"
              placeholder="+9665…"
            />
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <Button type="submit" variant="primary" loading={busy} icon="check">
                حفظ
              </Button>
            </div>
          </form>
        </Card>

        <Card>
          <CardHeader title="العضويات" />
          <div className="card-body col">
            {snapshot.memberships.map((membership) => {
              const company = snapshot.companies.find((entry) => entry.id === membership.companyId);
              return (
                <div key={membership.id} className="meta-row">
                  <span>
                    <div className="strong small">{company?.name ?? membership.companyId}</div>
                    <div className="tiny muted">
                      {membership.jobTitle ?? 'بدون مسمى وظيفي'}
                      {membership.isCompanyOwner ? ' · مسؤول المنشأة' : ''}
                    </div>
                  </span>
                  <span className={`badge ${membership.status === 'active' ? 'badge-success' : 'badge-muted'}`}>
                    {membership.status === 'active' ? 'نشطة' : membership.status}
                  </span>
                </div>
              );
            })}
            {snapshot.memberships.length === 0 ? (
              <p className="small muted">لا عضوية في أي منشأة بعد. تواصل مع مسؤول المنشأة لدعوتك.</p>
            ) : null}
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader title="الأمان" />
        <div className="card-body col">
          <div className="row">
            <Icon name="shield" size={18} />
            <div className="grow small">
              الجلسة تنتهي تلقائيًا بعد فترة الخمول. لا تُخزَّن كلمة المرور نصًا صريحًا.
            </div>
          </div>
          <div className="row">
            <Icon name="mail" size={18} />
            <div className="grow small">
              استعادة كلمة المرور تتم بكود تحقق يصل إلى بريدك من شاشة الدخول. في الوضع المحلي
              لا توجد خدمة بريد، لذا استخدم النموذج أدناه.
            </div>
          </div>
          <form className="col" style={{ gap: 12 }} onSubmit={(event) => void changeEmail(event)}>
            <div className="strong">تغيير البريد الإلكتروني</div>
            <p className="hint">
              يُرسل رابط تأكيد إلى بريدك الحالي والجديد. لا يكتمل التغيير إلا بعد التأكيد. يتطلب
              خدمة بريد مضبوطة في Supabase.
            </p>
            {emailError ? <ErrorAlert message={emailError} /> : null}
            <TextInput
              label="البريد الإلكتروني الجديد"
              type="email"
              required
              dir="ltr"
              autoComplete="email"
              value={newEmail}
              onChange={(event) => setNewEmail(event.target.value)}
              placeholder="name@company.com"
            />
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <Button type="submit" variant="outline" icon="mail" loading={emailBusy}>
                إرسال رابط التأكيد
              </Button>
            </div>
          </form>
          <form className="col" style={{ gap: 12 }} onSubmit={(event) => void changePassword(event)}>
            <div className="strong">تغيير كلمة المرور</div>
            {pwdError ? <ErrorAlert message={pwdError} /> : null}
            <TextInput
              label="كلمة المرور الحالية"
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
            />
            <TextInput
              label="كلمة المرور الجديدة"
              type="password"
              required
              autoComplete="new-password"
              hint="10 أحرف على الأقل، وتتضمن حرفًا ورقمًا."
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
            />
            <TextInput
              label="تأكيد كلمة المرور الجديدة"
              type="password"
              required
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
            />
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <Button type="submit" variant="primary" icon="key" loading={pwdBusy}>
                تغيير كلمة المرور
              </Button>
            </div>
          </form>
          {snapshot.isPlatformOwner ? (
            <div className="row">
              <Icon name="key" size={18} />
              <div className="grow small">
                هذا الحساب مالك منصة. الصلاحية لا تُمنح من الواجهة، وتُدار عبر قاعدة البيانات
                ودوال محمية.
              </div>
            </div>
          ) : null}
        </div>
      </Card>
    </div>
  );
}
