import { useState } from 'react';
import { useAuth } from '@/app/auth';
import { Icon } from '@/components/Icons';
import { Avatar, Button, Card, CardHeader, ErrorAlert, PageHeader, TextInput } from '@/components/ui';
import { registerEntityTranslation, getEntityTranslation } from '@/app/i18n';
import { useToast } from '@/app/toast';
import { fileToAvatarDataUrl } from '@/lib/avatar';

export function CompanyProfilePage() {
  const { snapshot, gateway, refresh } = useAuth();
  const toast = useToast();
  const membership = snapshot?.memberships.find((entry) => entry.id === snapshot.access?.membershipId);
  const profile = snapshot?.membershipProfile;
  const [fullName, setFullName] = useState(profile?.fullName ?? '');
  const [fullNameEn, setFullNameEn] = useState((profile as any)?.fullNameEn ?? getEntityTranslation(membership?.id) ?? '');
  const [phone, setPhone] = useState(profile?.phone ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!snapshot || !membership) return <div className="page"><ErrorAlert message="لا توجد عضوية نشطة في هذه المنشأة." /></div>;

  async function save(patch: { fullName?: string; fullNameEn?: string | null; phone?: string | null; avatarDataUrl?: string | null }) {
    if (!profile) { setError('ملف المنشأة غير مهيأ بعد. أعد تحميل الصفحة أو اطلب من مسؤول النظام تطبيق التحديث.'); return; }
    setBusy(true); setError(null);
    try {
      const { fullNameEn: _fne, ...dbPatch } = patch;
      await gateway.table('membership_profiles').update(membership!.id, { ...dbPatch, updatedAt: new Date().toISOString() });
      if (patch.fullNameEn !== undefined) {
        registerEntityTranslation(membership!.id, patch.fullNameEn || '', patch.fullName || fullName);
        if (snapshot.session.userId) {
          registerEntityTranslation(snapshot.session.userId, patch.fullNameEn || '', patch.fullName || fullName);
        }
      }
      await refresh();
      toast.success('تم تحديث ملفك داخل المنشأة فقط.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'تعذّر حفظ الملف.'); }
    finally { setBusy(false); }
  }

  return <div className="page">
    <PageHeader title="ملفي في المنشأة" subtitle="هذا الملف منفصل عن ملف حسابك العام؛ تعديله لا يغيّر بيانات حسابك أو ملفاتك في منشآت أخرى." />
      <Card><CardHeader title="بياناتك كعضو في هذه المنشأة" /><form className="card-body col" style={{ gap: 14 }} onSubmit={(event) => { event.preventDefault(); void save({ fullName: fullName.trim(), fullNameEn: fullNameEn.trim() || null, phone: phone.trim() || null }); }}>
      {error ? <ErrorAlert message={error} /> : null}
      <div className="row wrap" style={{ gap: 14, alignItems: 'center' }}>
        <Avatar name={fullName || snapshot.session.email} src={profile?.avatarDataUrl} large />
        <div className="row wrap" style={{ gap: 8, alignItems: 'center' }}>
          <label className="btn btn-outline" style={{ cursor: busy ? 'not-allowed' : 'pointer' }}>
            <Icon name="upload" size={14} /> تغيير صورتي داخل المنشأة
            <input
              hidden
              type="file"
              accept="image/*"
              disabled={busy}
              onChange={async (event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (!file) return;
                try {
                  await save({ avatarDataUrl: await fileToAvatarDataUrl(file) });
                } catch {
                  setError('تعذّر معالجة الصورة.');
                }
              }}
            />
          </label>
          {profile?.avatarDataUrl ? (
            <Button
              type="button"
              variant="danger"
              size="sm"
              icon="trash"
              disabled={busy}
              onClick={() => void save({ avatarDataUrl: null })}
            >
              حذف الصورة
            </Button>
          ) : null}
        </div>
      </div>
      <TextInput label="الاسم الظاهر كعضو" required value={fullName} onChange={(event) => setFullName(event.target.value)} />
      <TextInput
        label="الاسم بالإنجليزية (اختياري / English Name)"
        dir="ltr"
        placeholder="e.g. Mohamed Hasan"
        value={fullNameEn}
        onChange={(event) => setFullNameEn(event.target.value)}
      />
      <TextInput label="رقم الهاتف في هذه المنشأة" value={phone} onChange={(event) => setPhone(event.target.value)} dir="ltr" />
      <div className="row" style={{ justifyContent: 'flex-end' }}><Button type="submit" variant="primary" loading={busy}>حفظ الملف</Button></div>
    </form></Card>
  </div>;
}
