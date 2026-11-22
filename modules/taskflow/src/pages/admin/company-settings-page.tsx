import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useActor, useAuth } from '@/app/auth';
import { AttachmentAvatar } from '@/components/AttachmentAvatar';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  ErrorAlert,
  Modal,
  PageHeader,
  SelectInput,
  SwitchField,
  TextInput,
} from '@/components/ui';
import { Icon, type IconName } from '@/components/Icons';
import { listBranches, listBrands, updateCompany } from '@/services/org-service';
import { deleteAttachment, formatBytes, uploadOrganizationLogo } from '@/services/attachment-service';
import {
  DEFAULT_APPROVAL_POLICY,
  DEFAULT_COMPLETED_TASK_RETENTION,
  DEFAULT_NOTIFICATION_POLICY,
  DEFAULT_OPERATIONAL_FEATURES,
  DEFAULT_PERSONAL_TASK_POLICY,
  SETTING_KEYS,
  type ApprovalPolicy,
  type CompletedTaskRetentionPolicy,
  type NotificationPolicy,
  type OperationalFeaturesConfig,
  type PersonalTaskPolicy,
} from '@/domain/settings';
import type { Brand, Branch } from '@/domain/types';
import { loadAllSettings, resolveCompanySettings, saveSetting } from '@/services/settings-service';
import { purgeCompletedTasks } from '@/services/task-service';
import { useToast } from '@/app/toast';
import { CategoriesPage } from './categories-page';
import { ThemingPage } from './theming-page';

const TIME_ZONES = [
  'Asia/Riyadh',
  'Asia/Dubai',
  'Asia/Kuwait',
  'Asia/Qatar',
  'Africa/Cairo',
  'Europe/London',
  'UTC',
];

const CURRENCIES = ['SAR', 'AED', 'KWD', 'QAR', 'EGP', 'USD', 'EUR'];

type SettingsTabId = 'identity' | 'features' | 'policies' | 'categories' | 'theming';
type TargetOrgScope = 'company' | 'brand' | 'branch';

interface PendingSaveRequest {
  label: string;
  key: string;
  value: unknown;
  onSuccessMessage: string;
}

export function CompanySettingsPage() {
  const { snapshot, gateway, refresh, can, settings } = useAuth();
  const actor = useActor();
  const navigate = useNavigate();
  const toast = useToast();
  const company = snapshot?.companies.find((entry) => entry.id === snapshot.activeCompanyId) ?? null;

  const [activeTab, setActiveTab] = useState<SettingsTabId>('identity');
  const [brands, setBrands] = useState<Brand[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);

  // نطاق معاينة وفحص الإعدادات الحالي
  const [inspectScopeType, setInspectScopeType] = useState<TargetOrgScope>('company');
  const [inspectBrandId, setInspectBrandId] = useState<string>('');
  const [inspectBranchId, setInspectBranchId] = useState<string>('');

  // نافذة السؤال عن نطاق التطبيق قبل الحفظ (منشأة / براند / فرع)
  const [pendingSave, setPendingSave] = useState<PendingSaveRequest | null>(null);
  const [saveTargetScope, setSaveTargetScope] = useState<TargetOrgScope>('company');
  const [saveTargetBrandId, setSaveTargetBrandId] = useState<string>('');
  const [saveTargetBranchId, setSaveTargetBranchId] = useState<string>('');

  // هوية المنشأة
  const [name, setName] = useState(company?.name ?? '');
  const [phone, setPhone] = useState(company?.phone ?? '');
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoRemoved, setLogoRemoved] = useState(false);
  const [timeZone, setTimeZone] = useState(company?.timeZone ?? 'Asia/Riyadh');
  const [currency, setCurrency] = useState(company?.currency ?? 'SAR');
  const [timeFormat, setTimeFormat] = useState<'12h' | '24h'>(settings?.timeFormat ?? '12h');

  // الإعدادات التشغيلية والسياسات
  const [features, setFeatures] = useState<OperationalFeaturesConfig>(
    settings?.operationalFeatures ?? DEFAULT_OPERATIONAL_FEATURES,
  );
  const [autoGenerateRecurring, setAutoGenerateRecurring] = useState(
    settings?.autoGenerateRecurring ?? false,
  );
  const [completedRetention, setCompletedRetention] = useState<CompletedTaskRetentionPolicy>(
    settings?.completedTaskRetention ?? DEFAULT_COMPLETED_TASK_RETENTION,
  );
  const [approvalPolicy, setApprovalPolicy] = useState<ApprovalPolicy>(
    settings?.approval ?? DEFAULT_APPROVAL_POLICY,
  );
  const [personalPolicy, setPersonalPolicy] = useState<PersonalTaskPolicy>(
    settings?.personal ?? DEFAULT_PERSONAL_TASK_POLICY,
  );
  const [notificationPolicy, setNotificationPolicy] = useState<NotificationPolicy>(
    settings?.notifications ?? DEFAULT_NOTIFICATION_POLICY,
  );

  const [saving, setSaving] = useState(false);
  const [purgingCompleted, setPurgingCompleted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!company) return;
    setName(company.name);
    setPhone(company.phone ?? '');
    setTimeZone(company.timeZone);
    setCurrency(company.currency ?? 'SAR');
    setTimeFormat(settings?.timeFormat ?? '12h');
    setLogoFile(null);
    setLogoRemoved(false);
  }, [company?.id, company?.name, company?.phone, company?.timeZone, company?.currency, settings?.timeFormat]);

  // تحميل الفروع والبراندات
  useEffect(() => {
    if (!company) return;
    let active = true;
    void Promise.all([
      listBrands(gateway, company.id).catch(() => [] as Brand[]),
      listBranches(gateway, company.id).catch(() => [] as Branch[]),
    ]).then(([brandRows, branchRows]) => {
      if (!active) return;
      const activeBrands = brandRows.filter((b) => !b.deletedAt && b.status === 'active');
      const activeBranches = branchRows.filter((b) => !b.deletedAt && b.status === 'active');
      setBrands(activeBrands);
      setBranches(activeBranches);
      if (activeBrands[0] && !inspectBrandId) setInspectBrandId(activeBrands[0].id);
      if (activeBranches[0] && !inspectBranchId) setInspectBranchId(activeBranches[0].id);
      if (activeBrands[0] && !saveTargetBrandId) setSaveTargetBrandId(activeBrands[0].id);
      if (activeBranches[0] && !saveTargetBranchId) setSaveTargetBranchId(activeBranches[0].id);
    });
    return () => {
      active = false;
    };
  }, [company?.id, gateway]);

  // تحميل الإعدادات الفعّالة للنطاق المختار في شريط الفحص
  const loadScopedSettings = useCallback(async () => {
    if (!company) return;
    try {
      const records = await loadAllSettings(gateway);
      const selectedBranchObj =
        inspectScopeType === 'branch'
          ? branches.find((b) => b.id === inspectBranchId) ?? null
          : null;
      const resolved = resolveCompanySettings(records, company.id, {
        brandId:
          inspectScopeType === 'brand'
            ? inspectBrandId || null
            : selectedBranchObj?.brandId ?? null,
        branchId: inspectScopeType === 'branch' ? inspectBranchId || null : null,
      });
      setFeatures(resolved.operationalFeatures);
      setAutoGenerateRecurring(resolved.autoGenerateRecurring);
      setCompletedRetention(resolved.completedTaskRetention);
      setApprovalPolicy(resolved.approval);
      setPersonalPolicy(resolved.personal);
      setNotificationPolicy(resolved.notifications);
    } catch {
      // نبقي القيم المحمّلة
    }
  }, [branches, company, gateway, inspectBranchId, inspectBrandId, inspectScopeType]);

  useEffect(() => {
    void loadScopedSettings();
  }, [loadScopedSettings]);

  if (!company) return <ErrorAlert message="لم يتم تحديد منشأة نشطة." />;

  const canEdit = can('company.manage') || Boolean(snapshot?.isPlatformOwner);
  const canManageSettings = can('company.settings.manage') || canEdit;

  const currentScopeBadgeLabel = useMemo(() => {
    if (inspectScopeType === 'brand') {
      const b = brands.find((item) => item.id === inspectBrandId);
      return `براند: ${b?.name ?? 'محدد'} (وفروعه)`;
    }
    if (inspectScopeType === 'branch') {
      const b = branches.find((item) => item.id === inspectBranchId);
      return `فرع: ${b?.name ?? 'محدد'}`;
    }
    return `المنشأة كلها (${company.name})`;
  }, [branches, brands, company.name, inspectBranchId, inspectBrandId, inspectScopeType]);

  /**
   * فتح نافذة سؤال المستخدم: هل التعديل على فرع واحد أم فروع البراند كله أم المنشأة كلها؟
   */
  function requestScopedSave(req: PendingSaveRequest) {
    setSaveTargetScope(inspectScopeType);
    if (inspectBrandId) setSaveTargetBrandId(inspectBrandId);
    else if (brands[0]) setSaveTargetBrandId(brands[0].id);
    if (inspectBranchId) setSaveTargetBranchId(inspectBranchId);
    else if (branches[0]) setSaveTargetBranchId(branches[0].id);
    setPendingSave(req);
  }

  async function confirmAndExecuteScopedSave() {
    if (!actor || !company || !pendingSave) return;
    setSaving(true);
    setError(null);
    try {
      let scopeType: 'company' | 'brand' | 'branch' = 'company';
      let scopeId = company.id;
      let scopeDescription = `المنشأة كلها (${company.name})`;

      if (saveTargetScope === 'brand') {
        if (!saveTargetBrandId) {
          throw new Error('يرجى اختيار البراند أولًا.');
        }
        scopeType = 'brand';
        scopeId = saveTargetBrandId;
        const brandObj = brands.find((b) => b.id === saveTargetBrandId);
        scopeDescription = `براند «${brandObj?.name ?? ''}» وجميع فروعه`;
      } else if (saveTargetScope === 'branch') {
        if (!saveTargetBranchId) {
          throw new Error('يرجى اختيار الفرع أولًا.');
        }
        scopeType = 'branch';
        scopeId = saveTargetBranchId;
        const branchObj = branches.find((b) => b.id === saveTargetBranchId);
        scopeDescription = `فرع «${branchObj?.name ?? ''}» فقط`;
      }

      await saveSetting(gateway, actor, {
        scopeType,
        scopeId,
        key: pendingSave.key,
        value: pendingSave.value,
      });

      setPendingSave(null);
      await refresh();
      await loadScopedSettings();
      toast.success(`${pendingSave.onSuccessMessage} — طُبّق على: ${scopeDescription}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر حفظ الإعدادات.');
    } finally {
      setSaving(false);
    }
  }

  async function saveIdentity(event: React.FormEvent) {
    event.preventDefault();
    if (!actor || !company) return;
    if (name.trim().length < 2) {
      setError('اسم المنشأة يجب أن يكون حرفين على الأقل.');
      return;
    }
    setSaving(true);
    setError(null);
    let uploadedLogoId: string | null = null;
    let companyUpdateSaved = false;
    try {
      let logoAttachmentId = logoRemoved ? null : company.logoAttachmentId;
      if (logoFile) {
        const uploaded = await uploadOrganizationLogo(gateway, actor, company.id, logoFile);
        logoAttachmentId = uploaded.id;
        uploadedLogoId = uploaded.id;
      }
      await updateCompany(gateway, actor, company.id, {
        name: name.trim(),
        phone: phone.trim() || null,
        logoAttachmentId,
        timeZone,
        currency: currency || null,
        updatedAt: new Date().toISOString(),
      });
      await saveSetting(gateway, actor, {
        scopeType: 'company',
        scopeId: company.id,
        key: SETTING_KEYS.timeFormat,
        value: timeFormat,
      });
      companyUpdateSaved = true;
      if (company.logoAttachmentId && company.logoAttachmentId !== logoAttachmentId) {
        await deleteAttachment(gateway, actor, company.logoAttachmentId).catch(() => undefined);
      }
      await refresh();
      toast.success('تم حفظ هوية المنشأة وبياناتها الأساسية.');
    } catch (cause) {
      if (uploadedLogoId && !companyUpdateSaved) {
        await deleteAttachment(gateway, actor, uploadedLogoId).catch(() => undefined);
      }
      setError(cause instanceof Error ? cause.message : 'تعذّر حفظ إعدادات المنشأة');
    } finally {
      setSaving(false);
    }
  }

  async function runPurgeCompletedNow() {
    if (!actor || !company) return;
    setPurgingCompleted(true);
    setError(null);
    try {
      const days = Math.max(0, Math.floor(Number(completedRetention.autoDeleteAfterDays) || 0));
      const result = await purgeCompletedTasks(
        gateway,
        { companyId: company.id, userId: actor.userId },
        { olderThanDays: days, dryRun: false },
      );
      await refresh();
      if (result.tasksCount === 0) {
        toast.info(`لا توجد مهام مكتملة مضى عليها ${days} يوم للحذف.`);
      } else {
        toast.success(
          `تم حذف ${result.tasksCount} مهمة مكتملة وتوفير ${formatBytes(result.bytesFreed)} مع الاحتفاظ بالعدّاد.`,
        );
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر تنظيف المهام المكتملة.');
    } finally {
      setPurgingCompleted(false);
    }
  }

  const tabs: Array<{ id: SettingsTabId; label: string; icon: IconName }> = [
    { id: 'identity', label: 'هوية المنشأة والبيانات', icon: 'building' },
    { id: 'features', label: 'الميزات والأقسام التشغيلية', icon: 'sparkles' },
    { id: 'policies', label: 'سياسات المهام والأتمتة', icon: 'settings' },
    { id: 'categories', label: 'فئات المهام', icon: 'flag' },
    { id: 'theming', label: 'المظهر والهوية البصرية', icon: 'theme' },
  ];

  return (
    <div className="page">
      <PageHeader
        title="الإعدادات"
        subtitle={`مركز الإعدادات الموحّد لمنشأة «${company.name}» — مقسّم إلى تبويبات واضحة مع إمكانية تخصيص أي إعداد للمنشأة كلها أو لبراند كامل أو لفرع واحد.`}
        actions={
          <div className="row wrap" style={{ gap: 8 }}>
            <Button icon="database" onClick={() => navigate('/admin/retention')}>
              التخزين والبيانات والنسخ الاحتياطي
            </Button>
            <Button icon="branch" onClick={() => navigate('/admin/branches')}>
              الفروع ({branches.length})
            </Button>
          </div>
        }
      />

      {error ? <ErrorAlert message={error} /> : null}

      {/* شريط تحديد النطاق الحالي لمعاينة وفصل إعدادات المنشأة / البراند / الفرع */}
      <Card style={{ marginBottom: 16 }}>
        <div className="card-body row spread wrap" style={{ gap: 12 }}>
          <div className="col" style={{ gap: 4 }}>
            <div className="row wrap" style={{ gap: 8 }}>
              <Icon name="layers" size={18} />
              <span className="strong">نطاق عرض وتخصيص الإعدادات الحالي:</span>
              <Badge tone="primary">{currentScopeBadgeLabel}</Badge>
            </div>
            <span className="tiny muted">
              عند حفظ أي تعديل في التبويبات أدناه، سيسألك النظام أولًا: هل تريد تطبيقه على فرع واحد، أم فروع البراند كله، أم المنشأة كلها.
            </span>
          </div>

          <div className="row wrap" style={{ gap: 8 }}>
            <SelectInput
              label="مستوى النطاق"
              value={inspectScopeType}
              onChange={(e) => setInspectScopeType(e.target.value as TargetOrgScope)}
            >
              <option value="company">🏢 المنشأة كلها</option>
              {brands.length > 0 ? <option value="brand">🏷️ براند محدد وفروعه</option> : null}
              {branches.length > 0 ? <option value="branch">📍 فرع واحد محدد</option> : null}
            </SelectInput>

            {inspectScopeType === 'brand' && brands.length > 0 ? (
              <SelectInput
                label="اختر البراند"
                value={inspectBrandId}
                onChange={(e) => setInspectBrandId(e.target.value)}
              >
                {brands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </SelectInput>
            ) : null}

            {inspectScopeType === 'branch' && branches.length > 0 ? (
              <SelectInput
                label="اختر الفرع"
                value={inspectBranchId}
                onChange={(e) => setInspectBranchId(e.target.value)}
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </SelectInput>
            ) : null}
          </div>
        </div>
      </Card>

      {/* شريط التبويبات الموحّد */}
      <div
        className="row wrap"
        role="tablist"
        aria-label="أقسام الإعدادات"
        style={{
          gap: 8,
          marginBottom: 18,
          padding: 6,
          background: 'var(--surface)',
          border: '1px solid var(--border)',
          borderRadius: 14,
        }}
      >
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`btn ${isActive ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => setActiveTab(tab.id)}
            >
              <Icon name={tab.icon} size={16} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* التبويب الأول: هوية المنشأة والبيانات الأساسية */}
      {activeTab === 'identity' ? (
        <div className="detail-grid">
          <Card>
            <CardHeader title="هوية المنشأة وبيانات التواصل" />
            <form className="card-body form-grid" onSubmit={saveIdentity}>
              <div className="full row wrap" style={{ alignItems: 'center', gap: 14 }}>
                <AttachmentAvatar
                  name={name || company.name}
                  attachmentId={logoRemoved ? null : company.logoAttachmentId}
                  file={logoFile}
                />
                <div className="col" style={{ gap: 6 }}>
                  <label
                    className="btn btn-sm btn-outline"
                    style={{ cursor: canEdit ? 'pointer' : 'not-allowed', width: 'fit-content' }}
                  >
                    <Icon name="upload" size={14} /> شعار المنشأة
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      hidden
                      disabled={!canEdit || saving}
                      onChange={(event) => {
                        setLogoFile(event.target.files?.[0] ?? null);
                        setLogoRemoved(false);
                        event.target.value = '';
                      }}
                    />
                  </label>
                  <span className="tiny muted">PNG أو JPG أو WebP، بحد أقصى 10 ميجابايت.</span>
                  {(logoFile || (company.logoAttachmentId && !logoRemoved)) ? (
                    <Button
                      size="sm"
                      variant="danger"
                      icon="trash"
                      disabled={!canEdit || saving}
                      onClick={() => {
                        setLogoFile(null);
                        setLogoRemoved(true);
                      }}
                    >
                      حذف شعار المنشأة
                    </Button>
                  ) : null}
                </div>
              </div>
              <TextInput
                label="اسم المنشأة"
                required
                value={name}
                disabled={!canEdit}
                onChange={(event) => setName(event.target.value)}
              />
              <TextInput
                label="رقم التواصل الخاص بالمنشأة"
                value={phone}
                disabled={!canEdit}
                onChange={(event) => setPhone(event.target.value)}
                dir="ltr"
                placeholder="+9665…"
                hint="هذا الرقم مستقل عن رقمك في الملف الشخصي أو العضوية."
              />
              <TextInput
                label="المعرّف"
                value={company.slug}
                dir="ltr"
                readOnly
                hint="المعرّف ثابت ويُستخدم في الروابط والتكاملات."
              />
              <SelectInput
                label="المنطقة الزمنية"
                value={timeZone}
                disabled={!canEdit}
                onChange={(event) => setTimeZone(event.target.value)}
              >
                {TIME_ZONES.map((zone) => (
                  <option key={zone} value={zone}>
                    {zone}
                  </option>
                ))}
              </SelectInput>
              <SelectInput
                label="صيغة عرض الوقت"
                value={timeFormat}
                disabled={!canEdit}
                onChange={(event) => setTimeFormat(event.target.value as '12h' | '24h')}
                hint="التبديل بين نظام 12 ساعة (01:00 م) ونظام 24 ساعة (13:00) في لوحة المهام وجدول الجولات."
              >
                <option value="12h">نظام 12 ساعة (مثال: 01:00 م / 09:00 ص)</option>
                <option value="24h">نظام 24 ساعة (مثال: 13:00 / 09:00)</option>
              </SelectInput>
              <SelectInput
                label="العملة"
                value={currency}
                disabled={!canEdit}
                onChange={(event) => setCurrency(event.target.value)}
              >
                {CURRENCIES.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </SelectInput>
              <div className="full row wrap" style={{ justifyContent: 'space-between', gap: 10 }}>
                <Badge tone={company.status === 'active' ? 'success' : 'muted'}>
                  {company.status === 'active' ? 'منشأة نشطة' : company.status}
                </Badge>
                <Button type="submit" variant="primary" icon="check" loading={saving} disabled={!canEdit}>
                  حفظ بيانات المنشأة
                </Button>
              </div>
            </form>
          </Card>

          <div className="col" style={{ gap: 18 }}>
            <Card>
              <CardHeader title="الهيكل التنظيمي (البراندات والفروع)" />
              <div className="card-body col" style={{ gap: 12 }}>
                <div className="row spread">
                  <div>
                    <div className="strong">{brands.length} علامة تجارية (براند)</div>
                    <div className="tiny muted">يمكن فصل إعدادات ومظهر كل براند وفروعه</div>
                  </div>
                  <Button size="sm" icon="layers" onClick={() => navigate('/admin/brands')}>
                    إدارة البراندات
                  </Button>
                </div>
                <div className="dropdown-sep" />
                <div className="row spread">
                  <div>
                    <div className="strong">{branches.length} فرع نشط</div>
                    <div className="tiny muted">يمكن تخصيص إعدادات وقوالب كل فرع باستقلالية</div>
                  </div>
                  <Button size="sm" variant="primary" icon="branch" onClick={() => navigate('/admin/branches')}>
                    إدارة الفروع
                  </Button>
                </div>
              </div>
            </Card>
          </div>
        </div>
      ) : null}

      {/* التبويب الثاني: الميزات والأقسام التشغيلية (التفعيل والإيقاف الحر) */}
      {activeTab === 'features' ? (
        <Card>
          <CardHeader
            title="التحكم في الميزات والأقسام التشغيلية (تفعيل / إيقاف)"
            actions={
              <div className="row" style={{ gap: 8 }}>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setFeatures({
                      ...DEFAULT_OPERATIONAL_FEATURES,
                    })
                  }
                >
                  تفعيل الافتراضي
                </Button>
              </div>
            }
          />
          <div className="card-body col" style={{ gap: 16 }}>
            <p className="small muted" style={{ margin: 0 }}>
              تحكّم بحرية تامة في الميزات والأقسام النشطة. أي قسم توقفه يختفي فورًا من الشريط الجانبي ومن شاشات الموظفين في النطاق الذي تختاره.
            </p>

            <div className="detail-grid">
              <div
                className="col"
                style={{
                  gap: 12,
                  padding: 14,
                  borderRadius: 12,
                  background: 'var(--surface-2)',
                  border: '1px solid var(--border)',
                }}
              >
                <div className="small strong">📌 الأقسام والتبويبات الرئيسية في القائمة الجانبية:</div>
                <SwitchField
                  label="💬 قسم شات الموظفين والمشرفين"
                  checked={features.staffChatEnabled}
                  disabled={!canManageSettings}
                  onChange={(v) => setFeatures((f) => ({ ...f, staffChatEnabled: v }))}
                  hint="محادثات خاصة بين الموظفين والمشرفين + قنوات الفروع + ملاحظات صوتية وملفات."
                />
                <SwitchField
                  label="📋 تبويبة التعليمات والبيانات الإدارية"
                  checked={features.bulletinsEnabled}
                  disabled={!canManageSettings}
                  onChange={(v) => setFeatures((f) => ({ ...f, bulletinsEnabled: v }))}
                  hint="نشر القرارات والتعاميم الإدارية مع زر «قرأت وألتزم بالتعليمات ✓» وكشف المطلعين."
                />
                <SwitchField
                  label="🗂️ قسم الملفات والوسائط الشامل"
                  checked={features.mediaHubEnabled}
                  disabled={!canManageSettings}
                  onChange={(v) => setFeatures((f) => ({ ...f, mediaHubEnabled: v }))}
                  hint="استعراض وحذف ملفات المهام ووسائط الشات يدويًا أو تلقائيًا لتوفير المساحة."
                />
                <SwitchField
                  label="🔄 تبويبة تقارير تسليم الوردية"
                  checked={features.shiftHandoverEnabled}
                  disabled={!canManageSettings}
                  onChange={(v) => setFeatures((f) => ({ ...f, shiftHandoverEnabled: v }))}
                  hint="توثيق استلام وتسليم الورديات بين المشرفين مع ملخص المكتمل والمتأخر."
                />
                <SwitchField
                  label="📖 تبويبتا الدليل التشغيلي و«دور كل موظف»"
                  checked={features.manualEnabled}
                  disabled={!canManageSettings}
                  onChange={(v) => setFeatures((f) => ({ ...f, manualEnabled: v }))}
                  hint="دليل تشغيلي لمعايير ووصفات البراندات والتشغيل المشترك، وتوثيق مسؤوليات ومهام كل وظيفة."
                />
              </div>

              {/* قسم التحكم في ظهور التبويبات للأدوار والعمال */}
              <div
                className="col"
                style={{
                  gap: 12,
                  padding: 14,
                  borderRadius: 12,
                  background: 'var(--surface-2)',
                  border: '1px solid var(--border)',
                }}
              >
                <div className="small strong">🎛️ صلاحيات وظهور التبويبات للعمال والموظفين الميدانيين:</div>
                <SwitchField
                  label="🎯 وضع المهام المباشر للعمال (إظهار المهام فقط وتصفية التبويبات الثانوية)"
                  checked={features.workerOnlyTasksMode !== false}
                  disabled={!canManageSettings}
                  onChange={(v) => setFeatures((f) => ({ ...f, workerOnlyTasksMode: v }))}
                  hint="يخفي الأقسام الثانوية والأدوات الإدارية عن حسابات العمال ليبقى تركيزهم منصباً بنسبة 100% على قائمة المهام والجولات اليومية والمسندة إليهم."
                />

                {features.workerOnlyTasksMode !== false ? (
                  <div
                    className="col"
                    style={{
                      gap: 10,
                      padding: 12,
                      marginInlineStart: 8,
                      borderRadius: 8,
                      background: 'var(--surface)',
                      border: '1px dashed var(--border)',
                    }}
                  >
                    <div className="tiny muted strong">اختر التبويبات المسموح للعمال برؤيتها استثناءً:</div>
                    <SwitchField
                      label="📥 إظهار تبويب «المسندة إليّ» في القائمة الجانبية للعمال"
                      checked={Boolean(features.workerShowAssignedTab)}
                      disabled={!canManageSettings}
                      onChange={(v) => setFeatures((f) => ({ ...f, workerShowAssignedTab: v }))}
                      hint="افتراضياً مخفي؛ لأن شاشة «لوحة المهام» الرئيسية تحصر تركيز الموظف في مهامه المسندة وجولاته المجدولة اليومية دون حاجة لتبويب مكرر."
                    />
                    <SwitchField
                      label="💬 السماح برؤية الشات والرسائل"
                      checked={Boolean(features.workerShowChat)}
                      disabled={!canManageSettings}
                      onChange={(v) => setFeatures((f) => ({ ...f, workerShowChat: v }))}
                    />
                    <SwitchField
                      label="📢 السماح برؤية التعليمات والبيانات الإدارية"
                      checked={Boolean(features.workerShowBulletins)}
                      disabled={!canManageSettings}
                      onChange={(v) => setFeatures((f) => ({ ...f, workerShowBulletins: v }))}
                    />
                    <SwitchField
                      label="📖 السماح برؤية الدليل التشغيلي ودور كل موظف"
                      checked={Boolean(features.workerShowManual)}
                      disabled={!canManageSettings}
                      onChange={(v) => setFeatures((f) => ({ ...f, workerShowManual: v }))}
                    />
                    <SwitchField
                      label="🔄 السماح برؤية تسليم الوردية"
                      checked={Boolean(features.workerShowHandover)}
                      disabled={!canManageSettings}
                      onChange={(v) => setFeatures((f) => ({ ...f, workerShowHandover: v }))}
                    />
                    <SwitchField
                      label="🏆 السماح برؤية لوحة الصدارة والتنافسية"
                      checked={Boolean(features.workerShowLeaderboard)}
                      disabled={!canManageSettings}
                      onChange={(v) => setFeatures((f) => ({ ...f, workerShowLeaderboard: v }))}
                    />
                    <SwitchField
                      label="📎 السماح برؤية مكتبة الوسائط والملفات"
                      checked={Boolean(features.workerShowMediaHub)}
                      disabled={!canManageSettings}
                      onChange={(v) => setFeatures((f) => ({ ...f, workerShowMediaHub: v }))}
                    />
                  </div>
                ) : null}
              </div>

              <div
                className="col"
                style={{
                  gap: 12,
                  padding: 14,
                  borderRadius: 12,
                  background: 'var(--surface-2)',
                  border: '1px solid var(--border)',
                }}
              >
                <div className="small strong">🛡️ ميزات الرقابة الميدانية والجولات واللوحة:</div>
                <SwitchField
                  label="📷 إلزام التصوير المباشر من الكاميرا فقط عند رفع الإثبات"
                  checked={features.cameraOnlyProof}
                  disabled={!canManageSettings}
                  onChange={(v) => setFeatures((f) => ({ ...f, cameraOnlyProof: v }))}
                  hint="يفتح كاميرا الهاتف مباشرة لمنع رفع صور قديمة من المعرض."
                />
                <SwitchField
                  label="🏷️ الختم المائي التلقائي على صور الإثبات (Watermark)"
                  checked={features.photoWatermarkEnabled}
                  disabled={!canManageSettings}
                  onChange={(v) => setFeatures((f) => ({ ...f, photoWatermarkEnabled: v }))}
                  hint="يطبع التاريخ والوقت الفعلي واسم الفرع واسم الموظف أسفل الصورة مع ضغط حجمها."
                />
                <SwitchField
                  label="⚡ زر الإنجاز السريع (إنجاز سريع ✓) من اللوحة"
                  checked={features.quickCompleteEnabled}
                  disabled={!canManageSettings}
                  onChange={(v) => setFeatures((f) => ({ ...f, quickCompleteEnabled: v }))}
                  hint="إتمام المهمة أو الجولة الساعية ورفع صورة الإثبات من اللوحة مباشرة دون مغادرتها."
                />
                <SwitchField
                  label="☑️ قوائم الفحص (Checklist) داخل قوالب التكرار"
                  checked={features.templateChecklistsEnabled}
                  disabled={!canManageSettings}
                  onChange={(v) => setFeatures((f) => ({ ...f, templateChecklistsEnabled: v }))}
                  hint="تحديد خطوات فحص ثابتة داخل القالب تنزل تلقائيًا في كل مهمة مولّدة."
                />
                <SwitchField
                  label="⏱️ الإغلاق التلقائي للجولات الساعية الفائتة وتصفية المتأخرات"
                  checked={features.autoExpireHourlyRounds}
                  disabled={!canManageSettings}
                  onChange={(v) => setFeatures((f) => ({ ...f, autoExpireHourlyRounds: v }))}
                  hint="إغلاق الجولة الساعية المنتهية تلقائيًا عند دخول وقت الجولة التالية لمنع تراكم الجولات الفائتة."
                />
                <SwitchField
                  label="🌈 الشريط الزمني التفاعلي الملون لمسار جولات اليوم"
                  checked={features.roundsTimelineEnabled !== false}
                  disabled={!canManageSettings}
                  onChange={(v) => setFeatures((f) => ({ ...f, roundsTimelineEnabled: v }))}
                  hint="عرض مسار اليوم بألوان ذكية: أخضر للمنجز، أحمر للفائت، أزرق نابض للجولة الحالية، ورمادي للقادم."
                />
                <SwitchField
                  label="🎯 مؤشر ونسبة الالتزام والانضباط اليومي بالجولات (Compliance Score %)"
                  checked={features.roundsComplianceScoreEnabled !== false}
                  disabled={!canManageSettings}
                  onChange={(v) => setFeatures((f) => ({ ...f, roundsComplianceScoreEnabled: v }))}
                  hint="عرض عداد نسبة الانضباط المئوية في كارت الجولات لتحفيز التنافس الإيجابي بالفرع."
                />
                <SwitchField
                  label="⏰ زر تجميد وتأجيل موعد الجولة (Round Snooze)"
                  checked={features.roundsRushHourSnoozeEnabled !== false}
                  disabled={!canManageSettings}
                  onChange={(v) => setFeatures((f) => ({ ...f, roundsRushHourSnoozeEnabled: v }))}
                  hint="يتيح للموظف تأجيل الجولة 45 دقيقة عند زحام الفرع مع توثيق السبب رسميًا دون اعتباره إهمالاً."
                />
                <SwitchField
                  label="🔒 إلزامية إتمام مهام وقوائم الفحص (Checklist) قبل الإنجاز"
                  checked={Boolean(features.roundsChecklistRequired)}
                  disabled={!canManageSettings}
                  onChange={(v) => setFeatures((f) => ({ ...f, roundsChecklistRequired: v }))}
                  hint="منع إتمام الجولة إلا بعد التأشير على جميع بنود الفحص المحددة داخلها (مثل نظافة الحمام والطاولات)."
                />
                <SwitchField
                  label="📱 رموز QR لنقاط الفحص في الفروع"
                  checked={features.qrCheckpointsEnabled}
                  disabled={!canManageSettings}
                  onChange={(v) => setFeatures((f) => ({ ...f, qrCheckpointsEnabled: v }))}
                  hint="توليد رمز QR قابل للطباعة لكل قالب يفتح الجولة الحالية فور مسحه."
                />
                <SwitchField
                  label="🎙️ التعليقات والملاحظات الصوتية داخل المهمة"
                  checked={features.taskCommentsEnabled}
                  disabled={!canManageSettings}
                  onChange={(v) => setFeatures((f) => ({ ...f, taskCommentsEnabled: v }))}
                  hint="صندوق تعليقات نصية وتسجيلات صوتية داخل صفحة تفاصيل كل مهمة."
                />
                <SwitchField
                  label="🏆 لوحة ترتيب التزام الفروع وبطاقة تقييم الموظفين"
                  checked={features.branchLeaderboardEnabled}
                  disabled={!canManageSettings}
                  onChange={(v) => setFeatures((f) => ({ ...f, branchLeaderboardEnabled: v }))}
                  hint="مؤشرات ترتيب الفروع وتقييم سرعة وجودة الموظفين داخل صفحة التقارير."
                />
              </div>
            </div>

            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <Button
                variant="primary"
                icon="check"
                loading={saving}
                disabled={!canManageSettings}
                onClick={() =>
                  requestScopedSave({
                    label: 'الميزات والأقسام التشغيلية',
                    key: SETTING_KEYS.operationalFeatures,
                    value: features,
                    onSuccessMessage: 'تم حفظ إعدادات الميزات والأقسام التشغيلية',
                  })
                }
              >
                حفظ الميزات التشغيلية…
              </Button>
            </div>
          </div>
        </Card>
      ) : null}

      {/* التبويب الثالث: سياسات المهام والأتمتة والإشعارات */}
      {activeTab === 'policies' ? (
        <div className="detail-grid">
          <div className="col" style={{ gap: 18 }}>
            <Card>
              <CardHeader title="التوليد التلقائي اليومي للقوالب (اليوم بيومه)" />
              <div className="card-body col" style={{ gap: 12 }}>
                <SwitchField
                  label="تفعيل التوليد التلقائي اليومي للقوالب"
                  checked={autoGenerateRecurring}
                  disabled={!canManageSettings}
                  onChange={setAutoGenerateRecurring}
                  hint="عند تفعيله، تتجدد مهام وجولات اليوم الحالي فقط تلقائيًا يومًا بيوم. وعند إيقافه، يكون التوليد يدويًا فقط."
                />
                <div className="row" style={{ justifyContent: 'flex-end' }}>
                  <Button
                    variant="primary"
                    icon="check"
                    disabled={!canManageSettings}
                    onClick={() =>
                      requestScopedSave({
                        label: 'التوليد التلقائي اليومي للقوالب',
                        key: SETTING_KEYS.autoGenerateRecurring,
                        value: autoGenerateRecurring,
                        onSuccessMessage: 'تم حفظ إعداد التوليد التلقائي اليومي',
                      })
                    }
                  >
                    حفظ خيار التوليد…
                  </Button>
                </div>
              </div>
            </Card>

            <Card>
              <CardHeader title="سياسة اعتماد المهام والمهام الشخصية" />
              <div className="card-body col" style={{ gap: 12 }}>
                <SwitchField
                  label="طلب اعتماد المشرف افتراضيًا للمهام الجديدة"
                  checked={approvalPolicy.defaultRequiresApproval}
                  disabled={!canManageSettings}
                  onChange={(v) =>
                    setApprovalPolicy((p) => ({ ...p, defaultRequiresApproval: v }))
                  }
                />
                <SwitchField
                  label="السماح للمنفّذ باعتماد إنجازه بنفسه"
                  checked={approvalPolicy.allowSelfApproval}
                  disabled={!canManageSettings}
                  onChange={(v) => setApprovalPolicy((p) => ({ ...p, allowSelfApproval: v }))}
                />
                <div className="dropdown-sep" />
                <SwitchField
                  label="السماح للأعضاء بإنشاء مهام شخصية خاصة"
                  checked={personalPolicy.enabledForAllMembers}
                  disabled={!canManageSettings}
                  onChange={(v) => setPersonalPolicy((p) => ({ ...p, enabledForAllMembers: v }))}
                />
                <div className="row wrap" style={{ justifyContent: 'flex-end', gap: 8 }}>
                  <Button
                    variant="outline"
                    icon="check"
                    disabled={!canManageSettings}
                    onClick={() =>
                      requestScopedSave({
                        label: 'سياسة المهام الشخصية',
                        key: SETTING_KEYS.personalTaskPolicy,
                        value: personalPolicy,
                        onSuccessMessage: 'تم حفظ سياسة المهام الشخصية',
                      })
                    }
                  >
                    حفظ سياسة المهام الشخصية…
                  </Button>
                  <Button
                    variant="primary"
                    icon="check"
                    disabled={!canManageSettings}
                    onClick={() =>
                      requestScopedSave({
                        label: 'سياسة اعتماد المهام',
                        key: SETTING_KEYS.approvalPolicy,
                        value: approvalPolicy,
                        onSuccessMessage: 'تم حفظ سياسة الاعتماد',
                      })
                    }
                  >
                    حفظ سياسة الاعتماد…
                  </Button>
                </div>
              </div>
            </Card>
          </div>

          <div className="col" style={{ gap: 18 }}>
            <Card>
              <CardHeader title="الحذف التلقائي للمهام المكتملة وعدّاد الإنجاز" />
              <div className="card-body col" style={{ gap: 12 }}>
                <SwitchField
                  label="الاحتفاظ برقم المهام المكتملة في البطاقة حتى بعد حذفها"
                  checked={completedRetention.preserveCompletedCount}
                  disabled={!canManageSettings}
                  onChange={(checked) =>
                    setCompletedRetention((c) => ({ ...c, preserveCompletedCount: checked }))
                  }
                  hint={`المحفوظ حاليًا في العدّاد التراكمي: ${completedRetention.archivedCompletedCount} مهمة مكتملة.`}
                />
                <SwitchField
                  label="تفعيل الحذف التلقائي للمهام المكتملة"
                  checked={completedRetention.autoDeleteEnabled}
                  disabled={!canManageSettings}
                  onChange={(checked) =>
                    setCompletedRetention((c) => ({ ...c, autoDeleteEnabled: checked }))
                  }
                />
                <TextInput
                  label="حذف المهام المكتملة بعد مرور (أيام)"
                  type="number"
                  min={1}
                  max={3650}
                  disabled={!canManageSettings}
                  value={completedRetention.autoDeleteAfterDays}
                  onChange={(e) =>
                    setCompletedRetention((c) => ({
                      ...c,
                      autoDeleteAfterDays: Math.max(1, Number(e.target.value) || 1),
                    }))
                  }
                />
                <div className="row wrap" style={{ justifyContent: 'space-between', gap: 8 }}>
                  <Button
                    variant="outline"
                    icon="trash"
                    loading={purgingCompleted}
                    disabled={!canManageSettings}
                    onClick={() => void runPurgeCompletedNow()}
                  >
                    حذف المكتملة الأقدم من {completedRetention.autoDeleteAfterDays} يوم الآن
                  </Button>
                  <Button
                    variant="primary"
                    icon="check"
                    disabled={!canManageSettings}
                    onClick={() =>
                      requestScopedSave({
                        label: 'الحذف التلقائي للمهام المكتملة وعدّاد الإنجاز',
                        key: SETTING_KEYS.completedTaskRetention,
                        value: completedRetention,
                        onSuccessMessage: 'تم حفظ سياسة المهام المكتملة',
                      })
                    }
                  >
                    حفظ إعدادات المكتملة…
                  </Button>
                </div>
              </div>
            </Card>

            <Card>
              <CardHeader title="سياسة الإشعارات والتذكير والتصعيد" />
              <div className="card-body col" style={{ gap: 12 }}>
                <TextInput
                  label="التذكير قبل الموعد النهائي بـ (دقائق)"
                  type="number"
                  min={5}
                  max={1440}
                  disabled={!canManageSettings}
                  value={notificationPolicy.dueSoonLeadMinutes}
                  onChange={(e) =>
                    setNotificationPolicy((p) => ({
                      ...p,
                      dueSoonLeadMinutes: Math.max(5, Number(e.target.value) || 60),
                    }))
                  }
                />
                <SwitchField
                  label="تفعيل إشعارات المهام المتأخرة"
                  checked={notificationPolicy.overdueEnabled}
                  disabled={!canManageSettings}
                  onChange={(v) => setNotificationPolicy((p) => ({ ...p, overdueEnabled: v }))}
                />
                <SwitchField
                  label="تصعيد المهام المتأخرة إلى المشرف"
                  checked={notificationPolicy.escalateToSupervisor}
                  disabled={!canManageSettings}
                  onChange={(v) =>
                    setNotificationPolicy((p) => ({ ...p, escalateToSupervisor: v }))
                  }
                />
                <div className="row" style={{ justifyContent: 'flex-end' }}>
                  <Button
                    variant="primary"
                    icon="check"
                    disabled={!canManageSettings}
                    onClick={() =>
                      requestScopedSave({
                        label: 'سياسة الإشعارات والتصعيد',
                        key: SETTING_KEYS.notificationPolicy,
                        value: notificationPolicy,
                        onSuccessMessage: 'تم حفظ سياسة الإشعارات والتصعيد',
                      })
                    }
                  >
                    حفظ سياسة الإشعارات…
                  </Button>
                </div>
              </div>
            </Card>
          </div>
        </div>
      ) : null}

      {/* التبويب الرابع: فئات المهام */}
      {activeTab === 'categories' ? <CategoriesPage /> : null}

      {/* التبويب الخامس: المظهر والهوية البصرية */}
      {activeTab === 'theming' ? <ThemingPage /> : null}

      {/* نافذة سؤال المستخدم قبل الحفظ: فرع واحد أم فروع البراند كله أم المنشأة كلها */}
      <Modal
        open={Boolean(pendingSave)}
        title="تحديد نطاق تطبيق التعديل"
        onClose={() => setPendingSave(null)}
      >
        {pendingSave ? (
          <div className="col" style={{ gap: 14 }}>
            <p className="small" style={{ margin: 0 }}>
              أنت على وشك حفظ تعديلات <strong>«{pendingSave.label}»</strong>. اختر أين تريد تطبيق هذا التعديل:
            </p>

            <div className="col" style={{ gap: 10 }}>
              <label
                className="row"
                style={{
                  gap: 10,
                  padding: 12,
                  borderRadius: 12,
                  border:
                    saveTargetScope === 'company'
                      ? '2px solid var(--primary)'
                      : '1px solid var(--border)',
                  background:
                    saveTargetScope === 'company'
                      ? 'var(--primary-soft, rgba(29,111,214,0.08))'
                      : 'var(--surface-2)',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="radio"
                  name="targetScope"
                  checked={saveTargetScope === 'company'}
                  onChange={() => setSaveTargetScope('company')}
                />
                <div className="col" style={{ gap: 2 }}>
                  <span className="strong">🏢 على المنشأة كلها ({company.name})</span>
                  <span className="tiny muted">
                    يُطبّق كإعداد افتراضي عام على جميع البراندات وكافة الفروع التابعة للمنشأة.
                  </span>
                </div>
              </label>

              <label
                className="row"
                style={{
                  gap: 10,
                  padding: 12,
                  borderRadius: 12,
                  border:
                    saveTargetScope === 'brand'
                      ? '2px solid var(--primary)'
                      : '1px solid var(--border)',
                  background:
                    saveTargetScope === 'brand'
                      ? 'var(--primary-soft, rgba(29,111,214,0.08))'
                      : 'var(--surface-2)',
                  cursor: brands.length > 0 ? 'pointer' : 'not-allowed',
                  opacity: brands.length > 0 ? 1 : 0.6,
                }}
              >
                <input
                  type="radio"
                  name="targetScope"
                  disabled={brands.length === 0}
                  checked={saveTargetScope === 'brand'}
                  onChange={() => setSaveTargetScope('brand')}
                />
                <div className="col grow" style={{ gap: 6 }}>
                  <span className="strong">🏷️ على فروع براند (علامة تجارية) كله</span>
                  <span className="tiny muted">
                    يفصل هذا البراند وجميع فروعه بإعدادات مستقلة عن بقية البراندات.
                  </span>
                  {saveTargetScope === 'brand' && brands.length > 0 ? (
                    <select
                      className="input"
                      value={saveTargetBrandId}
                      onChange={(e) => setSaveTargetBrandId(e.target.value)}
                    >
                      {brands.map((b) => (
                        <option key={b.id} value={b.id}>
                          براند: {b.name}
                        </option>
                      ))}
                    </select>
                  ) : null}
                </div>
              </label>

              <label
                className="row"
                style={{
                  gap: 10,
                  padding: 12,
                  borderRadius: 12,
                  border:
                    saveTargetScope === 'branch'
                      ? '2px solid var(--primary)'
                      : '1px solid var(--border)',
                  background:
                    saveTargetScope === 'branch'
                      ? 'var(--primary-soft, rgba(29,111,214,0.08))'
                      : 'var(--surface-2)',
                  cursor: branches.length > 0 ? 'pointer' : 'not-allowed',
                  opacity: branches.length > 0 ? 1 : 0.6,
                }}
              >
                <input
                  type="radio"
                  name="targetScope"
                  disabled={branches.length === 0}
                  checked={saveTargetScope === 'branch'}
                  onChange={() => setSaveTargetScope('branch')}
                />
                <div className="col grow" style={{ gap: 6 }}>
                  <span className="strong">📍 على فرع واحد محدد فقط</span>
                  <span className="tiny muted">
                    يُطبّق التعديل على هذا الفرع وحده دون التأثير على بقية الفروع.
                  </span>
                  {saveTargetScope === 'branch' && branches.length > 0 ? (
                    <select
                      className="input"
                      value={saveTargetBranchId}
                      onChange={(e) => setSaveTargetBranchId(e.target.value)}
                    >
                      {branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          فرع: {b.name}
                        </option>
                      ))}
                    </select>
                  ) : null}
                </div>
              </label>
            </div>

            <div className="row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
              <Button variant="ghost" onClick={() => setPendingSave(null)}>
                إلغاء
              </Button>
              <Button
                variant="primary"
                icon="check"
                loading={saving}
                onClick={() => void confirmAndExecuteScopedSave()}
              >
                تأكيد وحفظ التعديل
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
