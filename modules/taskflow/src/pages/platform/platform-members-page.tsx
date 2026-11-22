import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/app/auth';
import { useToast } from '@/app/toast';
import { Button, Card, CardHeader, ErrorAlert, PageHeader, TextInput } from '@/components/ui';
import { DELEGABLE_PLATFORM_PERMISSIONS, PERMISSION_MAP, type PermissionKey } from '@/domain/permissions';

type Member = {
  userId: string;
  email: string;
  fullName: string;
  roleName: string;
  status: 'active' | 'suspended';
  permissions: PermissionKey[];
};

type RolePreset = { name: string; permissions: PermissionKey[] };
const ROLE_PRESETS: RolePreset[] = [
  { name: 'مخصص', permissions: [] },
  { name: 'مسؤول المنشآت', permissions: ['platform.company.manage', 'platform.user.manage'] },
  { name: 'مسؤول الإعدادات', permissions: ['platform.settings.manage', 'platform.module.manage'] },
  { name: 'مراجع المنصة', permissions: ['platform.audit.view'] },
];

export function PlatformMembersPage() {
  const { gateway, snapshot } = useAuth();
  const toast = useToast();
  const [members, setMembers] = useState<Member[]>([]);
  const [mode, setMode] = useState<'create' | 'existing'>('create');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [roleName, setRoleName] = useState('مخصص');
  const [permissions, setPermissions] = useState<PermissionKey[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setMembers(await gateway.commands.listPlatformMembers());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر تحميل أعضاء فريق المنصة.');
    }
  }, [gateway]);
  useEffect(() => { void load(); }, [load]);

  if (!snapshot?.isPlatformOwner) {
    return <div className="page"><ErrorAlert message="إدارة فريق المنصة متاحة لمالك المنصة فقط." /></div>;
  }

  function selectRole(name: string) {
    setRoleName(name);
    const preset = ROLE_PRESETS.find((role) => role.name === name);
    if (preset) setPermissions([...preset.permissions]);
  }

  async function save() {
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('أدخل بريدًا إلكترونيًا صالحًا.');
      return;
    }
    if (mode === 'create' && fullName.trim().length < 2) {
      setError('أدخل الاسم الكامل للعضو.');
      return;
    }
    if (mode === 'create' && password.length < 8) {
      setError('يجب أن تكون كلمة المرور 8 أحرف على الأقل.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      if (mode === 'create') {
        const createMember = gateway.commands.createPlatformMember;
        if (!createMember) {
          throw new Error('إنشاء حساب دون تأكيد البريد يحتاج إلى نشر وظيفة create-platform-member في Supabase أولًا.');
        }
        await createMember({
          fullName: fullName.trim(),
          email: cleanEmail,
          password,
          roleName,
          permissions,
        });
        setFullName('');
        setEmail('');
        setPassword('');
        setRoleName('مخصص');
        setPermissions([]);
        toast.success('تم إنشاء الحساب وتفعيله دون تأكيد البريد، وإضافته إلى فريق المنصة.');
      } else {
        await gateway.commands.savePlatformMember({ email: cleanEmail, roleName, permissions });
        setEmail('');
        setRoleName('مخصص');
        setPermissions([]);
        toast.success('تم حفظ الدور والصلاحيات للحساب.');
      }
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر حفظ عضو فريق المنصة.');
    } finally {
      setBusy(false);
    }
  }

  async function remove(userId: string) {
    setBusy(true);
    try {
      await gateway.commands.removePlatformMember({ userId });
      toast.success('تمت إزالة صلاحيات المنصة.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّرت إزالة العضو.');
    } finally {
      setBusy(false);
    }
  }

  return <div className="page">
    <PageHeader title="فريق المنصة" subtitle="إنشاء حسابات تشغيلية أو تفويض حسابات قائمة. أعضاء الفريق لا يصبحون ملاكًا ولا يحصلون تلقائيًا على عضوية في منشأة." />
    {error ? <ErrorAlert message={error} /> : null}
    <Card>
      <CardHeader title={mode === 'create' ? 'إنشاء عضو جديد' : 'إضافة حساب موجود'} />
      <div className="card-body col" style={{ gap: 12 }}>
        <div className="row" role="group" aria-label="نوع إضافة العضو">
          <Button variant={mode === 'create' ? 'primary' : 'outline'} onClick={() => { setMode('create'); setError(null); }}>إنشاء حساب جديد</Button>
          <Button variant={mode === 'existing' ? 'primary' : 'outline'} onClick={() => { setMode('existing'); setError(null); }}>حساب موجود</Button>
        </div>
        {mode === 'create' ? <TextInput label="الاسم الكامل" value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name" /> : null}
        <TextInput label="البريد الإلكتروني" type="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="name@example.com" />
        {mode === 'create' ? <TextInput label="كلمة المرور" type="password" dir="ltr" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" /> : null}
        {mode === 'create' ? <p className="hint">سيُفعّل الحساب مباشرة دون إرسال رسالة تأكيد. أعطِ كلمة المرور للعضو بطريقة آمنة، ويمكنه تغييرها بعد تسجيل الدخول.</p> : null}
        <label className="col small" style={{ gap: 6 }}>
          <span className="strong">الدور</span>
          <select className="input" value={roleName} onChange={(e) => selectRole(e.target.value)}>
            {ROLE_PRESETS.map((role) => <option key={role.name} value={role.name}>{role.name}</option>)}
          </select>
        </label>
        <div className="grid-2">
          {DELEGABLE_PLATFORM_PERMISSIONS.map((key) => {
            const item = PERMISSION_MAP.get(key)!;
            return <label key={key} className="row" style={{ alignItems: 'flex-start', gap: 10, padding: 8 }}>
              <input
                type="checkbox"
                checked={permissions.includes(key)}
                onChange={(e) => {
                  setRoleName('مخصص');
                  setPermissions((current) => e.target.checked ? [...current, key] : current.filter((permission) => permission !== key));
                }}
              />
              <span><span className="strong small">{item.label}</span><span className="tiny muted" style={{ display: 'block' }}>{item.description}</span></span>
            </label>;
          })}
        </div>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button variant="primary" loading={busy} onClick={() => void save()}>{mode === 'create' ? 'إنشاء الحساب وإضافته' : 'حفظ الدور والصلاحيات'}</Button>
        </div>
      </div>
    </Card>
    <Card>
      <CardHeader title="أعضاء الفريق الحاليون" />
      <div className="card-body col">
        {members.length ? members.map((member) => <div className="meta-row" key={member.userId}>
          <span>
            <span className="strong">{member.fullName || member.email}</span>
            <span className="tiny muted" dir="ltr" style={{ display: 'block' }}>{member.email}</span>
            <span className="tiny muted" style={{ display: 'block' }}>الدور: {member.roleName || 'مخصص'}</span>
            <span className="tiny muted">{member.permissions.map((key) => PERMISSION_MAP.get(key)?.label ?? key).join('، ') || 'بلا صلاحيات تشغيلية'}</span>
          </span>
          <Button size="sm" variant="danger" loading={busy} onClick={() => void remove(member.userId)}>إزالة</Button>
        </div>) : <p className="muted small">لا يوجد أعضاء مفوضون حاليًا.</p>}
      </div>
    </Card>
  </div>;
}
