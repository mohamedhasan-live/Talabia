import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth, useActor } from '@/app/auth';
import { useOrgLookups } from '@/app/lookups';
import { getCachedData, setCachedData, type UsersDirectoryCachedData } from '@/app/data-cache';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorAlert,
  LoadingBlock,
  Modal,
  PageHeader,
  SearchInput,
  SelectInput,
  Tabs,
  TextInput,
} from '@/components/ui';
import { Icon } from '@/components/Icons';
import {
  addMembershipByEmail,
  addMembershipPlacement,
  listMembershipDirectory,
  listOrgArchive,
  listRoles,
  manageOrgEntity,
  setMembershipRoles,
  updateMemberAccountAuth,
  updateMemberProfile,
  type MembershipDirectoryEntry,
} from '@/services/org-service';
import { OrgLifecycleDialog, type OrgLifecycleRequest } from '@/components/org-lifecycle';
import { toUserMessage } from '@/domain/errors';
import { useToast } from '@/app/toast';
import type { ArchivedOrgRecord } from '@/data/types';
import type { MembershipPlacement, Role } from '@/domain/types';
import {
  availabilityLabel,
  availabilityTone,
  membershipAvailability,
  membershipStatusLabel,
} from '@/domain/org-status';

type Tab = 'all' | 'suspended' | 'deleted';
type ArchiveScope = { type: 'company' | 'brand' | 'branch'; id: string | null };

export function UsersPage() {
  const { gateway, can, snapshot, access } = useAuth();
  const actor = useActor();
  const lookups = useOrgLookups();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('all');

  const activeCompanyId = actor?.companyId;
  const cacheKey = activeCompanyId ? `users-directory:${activeCompanyId}` : '';
  const cached = cacheKey ? getCachedData<UsersDirectoryCachedData>(cacheKey) : undefined;

  const [entries, setEntries] = useState<MembershipDirectoryEntry[]>(() => cached?.directory ?? []);
  const [archivedMembers, setArchivedMembers] = useState<ArchivedOrgRecord[]>([]);
  const [archivedLinks, setArchivedLinks] = useState<ArchivedOrgRecord[]>([]);
  const [roles, setRoles] = useState<Role[]>(() => cached?.roles ?? []);
  const [loading, setLoading] = useState<boolean>(() => !cached);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState('');
  const [brandFilter, setBrandFilter] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<MembershipDirectoryEntry | null>(null);
  const [profileTarget, setProfileTarget] = useState<MembershipDirectoryEntry | null>(null);
  const [profileForm, setProfileForm] = useState({
    fullName: '', jobTitle: '', email: '', newPassword: '', confirmPassword: '', confirmAccountChange: false,
  });
  const [editRoleIds, setEditRoleIds] = useState<string[]>([]);
  const [placementTarget, setPlacementTarget] = useState<MembershipDirectoryEntry | null>(null);
  const [newPlacementType, setNewPlacementType] = useState<'branch' | 'brand'>('branch');
  const [newPlacementId, setNewPlacementId] = useState('');
  const [lifecycle, setLifecycle] = useState<OrgLifecycleRequest | null>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'existing' | 'new'>('new');
  const [password, setPassword] = useState('');
  const [createdCredentials, setCreatedCredentials] = useState<{ email: string; password: string } | null>(
    null,
  );
  const [form, setForm] = useState({
    email: '',
    fullName: '',
    jobTitle: '',
    branchIds: [] as string[],
    brandIds: [] as string[],
    roleIds: [] as string[],
  });

  const company = snapshot?.companies.find((entry) => entry.id === snapshot.activeCompanyId) ?? null;
  const companyWide = access?.companyWide ?? false;
  const archiveCompanyWide = companyWide || snapshot?.isPlatformOwner === true;
  const accessibleBranches = useMemo(
    () => lookups.branches.filter((branch) => companyWide || access?.branchIds.includes(branch.id)),
    [lookups.branches, companyWide, access],
  );
  const accessibleBrands = useMemo(
    () => lookups.brands.filter((brand) => companyWide || access?.brandIds.includes(brand.id)),
    [lookups.brands, companyWide, access],
  );
  // العلامة المكتسبة من نطاق فرع تُستخدم للسياق، لكنها لا تمنح أرشفة
  // محذوفات العلامة أو إدارة موظفي بقية فروعها.
  const archiveBrands = useMemo(
    () =>
      companyWide || can('brand.manage') || can('company.manage') ? accessibleBrands : [],
    [accessibleBrands, can, companyWide],
  );
  const [archiveScopeKey, setArchiveScopeKey] = useState('company');
  const archiveScope = useMemo<ArchiveScope>(() => {
    if (archiveScopeKey === 'company') return { type: 'company', id: actor?.companyId ?? null };
    const [type, id] = archiveScopeKey.split(':');
    return { type: type === 'branch' ? 'branch' : 'brand', id };
  }, [archiveScopeKey, actor?.companyId]);

  useEffect(() => {
    if (archiveScopeKey === '') {
      if (archiveCompanyWide) {
        setArchiveScopeKey('company');
        return;
      }
      const firstBrand = archiveBrands[0];
      if (firstBrand) setArchiveScopeKey(`brand:${firstBrand.id}`);
      else if (accessibleBranches[0]) setArchiveScopeKey(`branch:${accessibleBranches[0].id}`);
      return;
    }
    if (archiveScopeKey !== 'company' || archiveCompanyWide) return;
    const firstBrand = archiveBrands[0];
    if (firstBrand) setArchiveScopeKey(`brand:${firstBrand.id}`);
    else if (accessibleBranches[0]) setArchiveScopeKey(`branch:${accessibleBranches[0].id}`);
    else setArchiveScopeKey('');
  }, [archiveScopeKey, archiveCompanyWide, archiveBrands, accessibleBranches]);

  const load = useCallback(async (isSilent = false) => {
    if (!actor) return;
    const currentCached = cacheKey ? getCachedData<UsersDirectoryCachedData>(cacheKey) : undefined;
    if (!isSilent && !currentCached) {
      setLoading(true);
    }
    setError(null);
    try {
      const [directory, nextRoles] = await Promise.all([
        listMembershipDirectory(gateway, actor.companyId),
        listRoles(gateway, actor.companyId),
      ]);
      setEntries(directory);
      setRoles(nextRoles);
      if (cacheKey) {
        setCachedData(cacheKey, { directory, roles: nextRoles });
      }

      if (tab === 'deleted' && archiveScopeKey) {
        const scope =
          archiveScope.type === 'company'
            ? { scopeType: 'company' as const, scopeId: actor.companyId }
            : archiveScope.type === 'brand'
              ? { scopeType: 'brand' as const, scopeId: archiveScope.id }
              : { scopeType: 'branch' as const, scopeId: archiveScope.id };
        const [nextMembers, nextLinks] = await Promise.all([
          listOrgArchive(gateway, { entityType: 'membership', ...scope }),
          listOrgArchive(gateway, { entityType: 'placement', ...scope }),
        ]);
        setArchivedMembers(nextMembers);
        setArchivedLinks(nextLinks);
      }
    } catch (cause) {
      if (!currentCached) {
        setError(toUserMessage(cause));
      }
    } finally {
      setLoading(false);
    }
  }, [actor, archiveScope, archiveScopeKey, cacheKey, gateway, tab]);

  useEffect(() => {
    const existing = cacheKey ? getCachedData<UsersDirectoryCachedData>(cacheKey) : undefined;
    if (existing && tab !== 'deleted') {
      setEntries(existing.directory);
      setRoles(existing.roles);
      setLoading(false);
      void load(true);
    } else {
      void load(false);
    }
  }, [cacheKey, load, tab]);

  if (!can('user.view') && !can('membership.manage')) {
    return <ErrorAlert message="لا تملك صلاحية عرض الموظفين." />;
  }

  const canManage = can('membership.manage') || access?.isPlatformSupport === true;
  const canManageMemberAccounts = access?.isPlatformSupport === true || (can('membership.manage') && companyWide);
  const canPurge = can('company.manage');
  const filtered = entries.filter((entry) => {
    if (tab === 'suspended' && entry.membership.status !== 'suspended') return false;
    if (branchFilter) {
      const matchesPrimary = entry.membership.primaryBranchId === branchFilter;
      const matchesLink = entry.placements.some(
        (placement) => placement.scopeType === 'branch' && placement.scopeId === branchFilter,
      );
      if (!matchesPrimary && !matchesLink) return false;
    }
    if (brandFilter) {
      const branchIds = entry.placements
        .filter((placement) => placement.scopeType === 'branch')
        .map((placement) => placement.scopeId);
      const matchesLink = entry.placements.some(
        (placement) => placement.scopeType === 'brand' && placement.scopeId === brandFilter,
      );
      const matchesBranchBrand = lookups.branches.some(
        (branch) => branchIds.includes(branch.id) && branch.brandId === brandFilter,
      );
      if (!matchesLink && !matchesBranchBrand) return false;
    }
    const term = search.trim().toLowerCase();
    if (!term) return true;
    return (
      (entry.profile?.fullName ?? '').toLowerCase().includes(term) ||
      (entry.profile?.email ?? '').toLowerCase().includes(term) ||
      (entry.membership.jobTitle ?? '').toLowerCase().includes(term)
    );
  });

  function deleteScope(): { type: 'company' | 'brand' | 'branch'; id: string | null } {
    if (branchFilter) return { type: 'branch', id: branchFilter };
    if (brandFilter) return { type: 'brand', id: brandFilter };
    if (archiveCompanyWide) return { type: 'company', id: actor?.companyId ?? null };
    if (archiveBrands[0]) return { type: 'brand', id: archiveBrands[0].id };
    if (accessibleBranches[0]) return { type: 'branch', id: accessibleBranches[0].id };
    return { type: 'company', id: actor?.companyId ?? null };
  }

  async function addMember() {
    if (!actor) return;
    if (mode === 'new') {
      if (!form.fullName.trim()) return setError('الاسم مطلوب عند إنشاء حساب جديد.');
      if (password.length < 10) return setError('كلمة المرور يجب أن تكون 10 أحرف على الأقل.');
    }
    setBusy(true);
    setError(null);
    const email = form.email.trim().toLowerCase();
    try {
      const membership = await addMembershipByEmail(gateway, actor, {
        email: form.email,
        fullName: form.fullName || null,
        jobTitle: form.jobTitle || null,
        branchId: form.branchIds[0] || null,
        roleIds: form.roleIds,
        password: mode === 'new' ? password : null,
      });
      const placements = [
        ...form.branchIds.slice(1).map((scopeId) => ({ scopeType: 'branch' as const, scopeId })),
        ...form.brandIds.map((scopeId) => ({ scopeType: 'brand' as const, scopeId })),
      ];
      for (const placement of placements) {
        await addMembershipPlacement(gateway, actor, { membershipId: membership.id, ...placement });
      }
      toast.success(
        mode === 'new' ? 'تم إنشاء الحساب وإضافته إلى المنشأة.' : 'تمت إضافة العضوية وإشعار المستخدم.',
      );
      setAddOpen(false);
      setForm({ email: '', fullName: '', jobTitle: '', branchIds: [], brandIds: [], roleIds: [] });
      setPassword('');
      if (mode === 'new') setCreatedCredentials({ email, password });
      await load();
      await lookups.reload();
    } catch (cause) {
      setError(toUserMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  function generatePassword() {
    const alphabet = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const bytes = crypto.getRandomValues(new Uint8Array(14));
    let body = '';
    for (const byte of bytes) body += alphabet[byte % alphabet.length];
    setPassword(`Tf!${body}9`);
  }

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`تم نسخ ${label}.`);
    } catch {
      toast.error('تعذّر النسخ. حدّد النص يدويًا.');
    }
  }

  async function saveRoles() {
    if (!actor || !editTarget) return;
    setBusy(true);
    try {
      await setMembershipRoles(gateway, actor, editTarget.membership.id, editRoleIds);
      toast.success('تم تحديث أدوار العضوية. الصلاحيات تسري في الطلب التالي.');
      setEditTarget(null);
      await load();
    } catch (cause) {
      toast.error(toUserMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function saveMemberProfile() {
    if (!actor || !profileTarget) return;
    setBusy(true);
    try {
      await updateMemberProfile(gateway, actor, profileTarget.membership.id, profileForm);
      toast.success('تم تحديث اسم الموظف ومسمّاه داخل هذه المنشأة فقط.');
      setProfileTarget(null);
      setProfileForm((current) => ({ ...current, newPassword: '', confirmPassword: '', confirmAccountChange: false }));
      await load();
      await lookups.reload();
    } catch (cause) {
      toast.error(toUserMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function saveMemberAccountAuth() {
    if (!actor || !profileTarget) return;
    const currentEmail = (profileTarget.profile?.email ?? '').trim().toLowerCase();
    const email = profileForm.email.trim().toLowerCase();
    const emailChanged = email !== currentEmail;
    const newPassword = profileForm.newPassword;
    if (!emailChanged && !newPassword) {
      toast.error('أدخل بريدًا جديدًا أو كلمة مرور جديدة.');
      return;
    }
    if (emailChanged && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast.error('أدخل بريدًا إلكترونيًا صالحًا.');
      return;
    }
    if (newPassword && newPassword.length < 10) {
      toast.error('كلمة المرور الجديدة يجب ألا تقل عن 10 أحرف.');
      return;
    }
    if (newPassword && newPassword !== profileForm.confirmPassword) {
      toast.error('تأكيد كلمة المرور الجديدة غير مطابق.');
      return;
    }
    if (!profileForm.confirmAccountChange) {
      toast.error('أكّد مراجعتك لتغيير بيانات دخول العضو أولًا.');
      return;
    }
    setBusy(true);
    try {
      const result = await updateMemberAccountAuth(gateway, actor, profileTarget.membership.id, {
        ...(emailChanged ? { email } : {}),
        ...(newPassword ? { password: newPassword } : {}),
      });
      if (result.auditWarning) toast.error(result.auditWarning);
      else toast.success('تم تحديث بيانات دخول العضو وتسجيل الأثر دون حفظ كلمة المرور.');
      setProfileTarget(null);
      setProfileForm((current) => ({ ...current, newPassword: '', confirmPassword: '', confirmAccountChange: false }));
      await load();
    } catch (cause) {
      toast.error(toUserMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function sendMemberPasswordReset() {
    const email = profileTarget?.profile?.email;
    if (!email) {
      toast.error('لا يوجد بريد مسجل لإرسال رابط الاستعادة.');
      return;
    }
    setBusy(true);
    try {
      await gateway.auth.requestPasswordReset(email);
      toast.success('إذا كان البريد صالحًا، فقد أُرسل رابط إعادة التعيين إليه.');
    } catch (cause) {
      toast.error(toUserMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function addPlacement() {
    if (!actor || !placementTarget || !newPlacementId) return;
    setBusy(true);
    try {
      await addMembershipPlacement(gateway, actor, {
        membershipId: placementTarget.membership.id,
        scopeType: newPlacementType,
        scopeId: newPlacementId,
      });
      toast.success('تمت إضافة الارتباط دون المساس بالحساب أو بقية الارتباطات.');
      setNewPlacementId('');
      const refreshed = await listMembershipDirectory(gateway, actor.companyId);
      setEntries(refreshed);
      setPlacementTarget(refreshed.find((entry) => entry.membership.id === placementTarget.membership.id) ?? null);
      await lookups.reload();
    } catch (cause) {
      toast.error(toUserMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function runLifecycle(request: OrgLifecycleRequest, reason: string, confirmation: string) {
    const scope = deleteScope();
    await manageOrgEntity(gateway, {
      entityType: request.entityType,
      entityId: request.entityId,
      action: request.action,
      scopeType: request.scopeType ?? scope.type,
      scopeId: request.scopeId ?? scope.id,
      reason,
      confirmation,
    });
    toast.success(
      request.action === 'delete'
        ? request.entityType === 'placement'
          ? 'تم حذف الارتباط فقط. الحساب والعضوية وبقية الارتباطات لم تتأثر.'
          : 'تم حذف الموظف منطقيًا من النطاق المحدد مع الاحتفاظ ببياناته.'
        : request.action === 'restore'
          ? 'تمت الاستعادة مع الحفاظ على بقية الارتباطات والحالات المستقلة.'
          : request.action === 'purge'
            ? 'تم الحذف النهائي بعد التأكد من عدم وجود تاريخ تشغيلي.'
            : request.action === 'suspend'
              ? 'تم إيقاف الوصول. البيانات والارتباطات محفوظة.'
              : 'تم تنشيط العضوية.',
    );
    if (request.entityType === 'placement') setPlacementTarget(null);
    if (request.entityType === 'membership' && request.action === 'delete') {
      setPlacementTarget(null);
      setEditTarget(null);
    }
    await load();
    await lookups.reload();
  }

  function placementName(placement: MembershipPlacement): string {
    return placement.scopeType === 'branch'
      ? lookups.branchNames.get(placement.scopeId) ?? 'فرع'
      : lookups.brandNames.get(placement.scopeId) ?? 'علامة';
  }

  const scopeLabel =
    archiveScope.type === 'company'
      ? 'كل المنشأة'
      : archiveScope.type === 'brand'
        ? `العلامة: ${lookups.brandNames.get(archiveScope.id ?? '') ?? '—'}`
        : `الفرع: ${lookups.branchNames.get(archiveScope.id ?? '') ?? '—'}`;

  return (
    <div className="page">
      <PageHeader
        title="المستخدمون"
        subtitle="الموظف حساب واحد، وقد تكون له عضوية في أكثر من منشأة. داخل المنشأة يمكن ربطه بعدة فروع وعلامات؛ حذف ارتباط واحد لا يحذف حسابه ولا بقية ارتباطاته."
        actions={
          canManage ? (
            <Button
              variant="primary"
              icon="plus"
              onClick={() => {
                setMode('new');
                setAddOpen(true);
              }}
            >
              إضافة موظف
            </Button>
          ) : null
        }
      />

      {error ? <ErrorAlert message={error} /> : null}

      <Tabs
        tabs={[
          { key: 'all', label: 'الموظفون', count: entries.length },
          {
            key: 'suspended',
            label: 'الموقوفون',
            count: entries.filter((entry) => entry.membership.status === 'suspended').length,
          },
          {
            key: 'deleted',
            label: 'المحذوفات',
            count: archivedMembers.length + archivedLinks.length,
          },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab !== 'deleted' ? (
        <Card>
          <CardHeader
            title={`الموظفون (${filtered.length})`}
            actions={<SearchInput value={search} onChange={setSearch} placeholder="بحث بالاسم أو البريد…" />}
          />
          <div className="row wrap" style={{ gap: 12, padding: '0 16px 16px' }}>
            <div style={{ minWidth: 200, flex: 1 }}>
              <SelectInput label="تصفية بالفرع" value={branchFilter} onChange={(event) => setBranchFilter(event.target.value)}>
                <option value="">كل الفروع المتاحة</option>
                {accessibleBranches.map((branch) => (
                  <option key={branch.id} value={branch.id}>{branch.name}</option>
                ))}
              </SelectInput>
            </div>
            <div style={{ minWidth: 200, flex: 1 }}>
              <SelectInput label="تصفية بالعلامة" value={brandFilter} onChange={(event) => setBrandFilter(event.target.value)}>
                <option value="">كل العلامات المتاحة</option>
                {accessibleBrands.map((brand) => (
                  <option key={brand.id} value={brand.id}>{brand.name}</option>
                ))}
              </SelectInput>
            </div>
          </div>
          {loading && filtered.length === 0 ? (
            <LoadingBlock />
          ) : filtered.length === 0 ? (
            <EmptyState
              icon="users"
              title={tab === 'suspended' ? 'لا موظفين موقوفين' : 'لا موظفين'}
              description="أضف موظفًا بالبريد بعد أن ينشئ حسابه، أو أنشئ له حسابًا مؤقتًا."
            />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>الموظف</th>
                    <th>المسمى</th>
                    <th>الارتباطات</th>
                    <th>الأدوار</th>
                    <th>الحالة</th>
                    <th>الإجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((entry) => {
                    const name = entry.profile?.fullName ?? entry.profile?.email ?? 'موظف';
                    const availability = membershipAvailability(entry.membership, company);
                    const isSelf = entry.membership.userId === snapshot?.session.userId;
                    const scope = deleteScope();
                    return (
                      <tr key={entry.membership.id}>
                        <td>
                          <div className="row">
                            <Avatar name={name} src={entry.profile?.avatarDataUrl} />
                            <div>
                              <div className="strong small">{name}</div>
                              <div className="tiny muted" dir="ltr">{entry.profile?.email}</div>
                            </div>
                          </div>
                        </td>
                        <td className="small">{entry.membership.jobTitle ?? '—'}</td>
                        <td>
                          <div className="row wrap" style={{ gap: 4 }}>
                            {entry.placements.length === 0 ? (
                              <span className="muted small">
                                {entry.membership.primaryBranchId
                                  ? lookups.branchNames.get(entry.membership.primaryBranchId) ?? '—'
                                  : 'بدون ارتباط'}
                              </span>
                            ) : (
                              entry.placements.map((placement) => (
                                <Badge key={placement.id} tone={placement.scopeType === 'brand' ? 'info' : 'muted'}>
                                  {placementName(placement)}
                                </Badge>
                              ))
                            )}
                          </div>
                        </td>
                        <td>
                          <div className="row wrap" style={{ gap: 4 }}>
                            {entry.roleIds.length === 0 ? (
                              <span className="muted small">بدون دور</span>
                            ) : (
                              entry.roleIds.map((roleId) => (
                                <span key={roleId} className="badge badge-muted">
                                  {roles.find((role) => role.id === roleId)?.name ?? 'دور'}
                                </span>
                              ))
                            )}
                          </div>
                        </td>
                        <td>
                          <Badge tone={availabilityTone(availability)}>
                            {membershipStatusLabel(entry.membership)}
                          </Badge>
                          {availability === 'parent_unavailable' ? (
                            <div className="tiny muted">{availabilityLabel(availability)}</div>
                          ) : null}
                          {entry.membership.isCompanyOwner ? (
                            <span className="badge badge-primary" style={{ marginInlineStart: 4 }}>
                              مالك المنشأة
                            </span>
                          ) : null}
                        </td>
                        <td>
                          <div className="actions">
                            <Button
                              size="sm"
                              icon="link"
                              disabled={!canManage}
                              onClick={() => {
                                setPlacementTarget(entry);
                                setNewPlacementType('branch');
                                setNewPlacementId('');
                              }}
                            >
                              الارتباطات
                            </Button>
                            <Button
                              size="sm"
                              icon="edit"
                              disabled={!canManage}
                              onClick={() => {
                                setProfileTarget(entry);
                                setProfileForm({
                                  fullName: entry.profile?.fullName ?? '',
                                  jobTitle: entry.membership.jobTitle ?? '',
                                  email: entry.profile?.email ?? '',
                                  newPassword: '',
                                  confirmPassword: '',
                                  confirmAccountChange: false,
                                });
                              }}
                            >
                              تعديل البيانات
                            </Button>
                            <Button
                              size="sm"
                              icon="shield"
                              disabled={!canManage}
                              onClick={() => {
                                setEditTarget(entry);
                                setEditRoleIds(entry.roleIds);
                              }}
                            >
                              الأدوار
                            </Button>
                            {canManage ? (
                              entry.membership.status === 'active' ? (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  icon="pause"
                                  disabled={isSelf}
                                  onClick={() =>
                                    setLifecycle({
                                      entityType: 'membership',
                                      entityId: entry.membership.id,
                                      action: 'suspend',
                                      name,
                                    })
                                  }
                                >
                                  إيقاف
                                </Button>
                              ) : (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  icon="play"
                                  onClick={() =>
                                    setLifecycle({
                                      entityType: 'membership',
                                      entityId: entry.membership.id,
                                      action: 'activate',
                                      name,
                                    })
                                  }
                                >
                                  تنشيط
                                </Button>
                              )
                            ) : null}
                            {canManage ? (
                              <Button
                                size="sm"
                                variant="danger"
                                icon="trash"
                                disabled={isSelf}
                                onClick={() =>
                                  setLifecycle({
                                    entityType: 'membership',
                                    entityId: entry.membership.id,
                                    action: 'delete',
                                    name,
                                    scopeType: scope.type,
                                    scopeId: scope.id,
                                    description:
                                      'هذا حذف عضوية الموظف، وليس حذف حسابه. لحذف ارتباط فرع أو علامة فقط استخدم زر «الارتباطات».',
                                  })
                                }
                              >
                                حذف الموظف
                              </Button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : (
        <div className="stack" style={{ gap: 16 }}>
          <Card>
            <div className="row wrap" style={{ gap: 12, alignItems: 'flex-end' }}>
              <div style={{ minWidth: 260, flex: 1 }}>
                <SelectInput
                  label="نطاق المحذوفات"
                  value={archiveScopeKey}
                  onChange={(event) => setArchiveScopeKey(event.target.value)}
                >
                  {archiveCompanyWide ? <option value="company">كل المنشأة</option> : null}
                  {archiveBrands.map((brand) => (
                    <option key={brand.id} value={`brand:${brand.id}`}>العلامة: {brand.name}</option>
                  ))}
                  {accessibleBranches.map((branch) => (
                    <option key={branch.id} value={`branch:${branch.id}`}>الفرع: {branch.name}</option>
                  ))}
                </SelectInput>
              </div>
              <div className="tiny muted" style={{ paddingBottom: 8 }}>{scopeLabel}</div>
            </div>
          </Card>

          <Card>
            <CardHeader title={`الموظفون المحذوفون (${archivedMembers.length})`} />
            {loading ? (
              <LoadingBlock />
            ) : archivedMembers.length === 0 ? (
              <EmptyState icon="users" title="لا موظفين محذوفين في هذا النطاق" />
            ) : (
              <div className="stack">
                {archivedMembers.map((record) => (
                  <div key={record.id} className="list-row">
                    <div className="grow">
                      <div className="row wrap" style={{ gap: 8 }}>
                        <strong>{record.name}</strong>
                        <Badge tone="danger">محذوف</Badge>
                        {record.scopeType ? (
                          <Badge tone="muted">
                            {record.scopeType === 'branch' ? 'حذف من فرع' : record.scopeType === 'brand' ? 'حذف من علامة' : 'حذف من المنشأة'}
                          </Badge>
                        ) : null}
                      </div>
                      <div className="small muted" dir="auto">
                        {record.email ?? record.subtitle}
                        {record.deletedAt ? ` · ${new Date(record.deletedAt).toLocaleString('ar')}` : ''}
                        {record.deletedReason ? ` · السبب: ${record.deletedReason}` : ''}
                      </div>
                    </div>
                    <div className="actions">
                      <Button
                        size="sm"
                        icon="undo"
                        onClick={() =>
                          setLifecycle({
                            entityType: 'membership',
                            entityId: record.id,
                            action: 'restore',
                            name: record.name,
                          })
                        }
                      >
                        استعادة العضوية
                      </Button>
                      {canPurge ? (
                        <Button
                          size="sm"
                          variant="danger"
                          icon="trash"
                          onClick={() =>
                            setLifecycle({
                              entityType: 'membership',
                              entityId: record.id,
                              action: 'purge',
                              name: record.name,
                              description:
                                'الحذف النهائي يُرفض إذا كان للموظف مهام منشأة أو معتمدة أو إسنادات أو سجل حالات. حساب الدخول لا يُحذف.',
                            })
                          }
                        >
                          حذف نهائي
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card>
            <CardHeader title={`ارتباطات محذوفة (${archivedLinks.length})`} />
            {loading ? (
              <LoadingBlock />
            ) : archivedLinks.length === 0 ? (
              <EmptyState icon="link" title="لا ارتباطات محذوفة في هذا النطاق" />
            ) : (
              <div className="stack">
                {archivedLinks.map((record) => (
                  <div key={record.id} className="list-row">
                    <div className="grow">
                      <div className="row wrap" style={{ gap: 8 }}>
                        <strong>{record.name}</strong>
                        <Badge tone="danger">ارتباط محذوف</Badge>
                        <Badge tone="muted">
                          {record.scopeType === 'branch'
                            ? `فرع: ${lookups.branchNames.get(record.scopeId ?? '') ?? '—'}`
                            : `علامة: ${lookups.brandNames.get(record.scopeId ?? '') ?? '—'}`}
                        </Badge>
                      </div>
                      <div className="small muted">
                        {record.email ?? record.subtitle}
                        {record.deletedAt ? ` · ${new Date(record.deletedAt).toLocaleString('ar')}` : ''}
                        {record.deletedReason ? ` · السبب: ${record.deletedReason}` : ''}
                      </div>
                    </div>
                    <div className="actions">
                      <Button
                        size="sm"
                        icon="undo"
                        onClick={() =>
                          setLifecycle({
                            entityType: 'placement',
                            entityId: record.id,
                            action: 'restore',
                            name: record.name,
                          })
                        }
                      >
                        استعادة الارتباط
                      </Button>
                      {canPurge ? (
                        <Button
                          size="sm"
                          variant="danger"
                          icon="trash"
                          onClick={() =>
                            setLifecycle({
                              entityType: 'placement',
                              entityId: record.id,
                              action: 'purge',
                              name: record.name,
                            })
                          }
                        >
                          حذف نهائي
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      <div className="hint">
        <Icon name="info" size={13} /> حذف الموظف يخفي عضويته فقط، ولا يحذف حساب الدخول. حذف ارتباط
        فرع أو علامة مستقل، ويمكن استعادته دون التأثير على بقية الارتباطات أو المهام. يرى مدير
        الفرع محذوفات فرعه فقط، ويرى نطاق العلامة محذوفاتها دون بقية فروع المنشأة.
      </div>

      <Modal
        open={addOpen}
        title="إضافة موظف إلى المنشأة"
        onClose={() => setAddOpen(false)}
        footer={
          <>
            <Button onClick={() => setAddOpen(false)}>إلغاء</Button>
            <Button variant="primary" loading={busy} onClick={() => void addMember()} icon="plus">
              إضافة
            </Button>
          </>
        }
      >
        <div className="col" style={{ gap: 12 }}>
          <div className="field">
            <span className="label">طريقة الإضافة</span>
            <div className="row wrap" style={{ gap: 8 }}>
              <Button
                size="sm"
                variant={mode === 'existing' ? 'primary' : 'outline'}
                onClick={() => setMode('existing')}
              >
                عضوية لحساب موجود
              </Button>
              <Button
                size="sm"
                variant={mode === 'new' ? 'primary' : 'outline'}
                onClick={() => setMode('new')}
              >
                إنشاء حساب جديد
              </Button>
            </div>
            <span className="hint">
              {mode === 'existing'
                ? 'هذا الخيار يربط حسابًا موجودًا فقط ولا ينشئ حسابًا. إذا لم يكن لديه حساب، اختر «إنشاء حساب جديد».'
                : 'ينشئ حساب دخول جديدًا ويربطه بالمنشأة مباشرة دون انتظار تأكيد البريد. أرسل كلمة المرور المؤقتة للموظف.'}
            </span>
          </div>

          <TextInput
            label="البريد الإلكتروني"
            type="email"
            required
            dir="ltr"
            value={form.email}
            onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))}
            hint={
              mode === 'existing'
                ? 'يجب أن يكون المستخدم قد أنشأ حسابًا بهذا البريد.'
                : 'سيُنشأ حساب دخول جديد بهذا البريد.'
            }
          />
          <TextInput
            label={mode === 'new' ? 'الاسم الكامل' : 'الاسم (اختياري)'}
            required={mode === 'new'}
            value={form.fullName}
            onChange={(event) => setForm((current) => ({ ...current, fullName: event.target.value }))}
          />
          {mode === 'new' ? (
            <div className="field">
              <TextInput
                label="كلمة المرور المؤقتة"
                type="text"
                required
                dir="ltr"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                hint="10 أحرف على الأقل. تُعرض مرة واحدة بعد الإنشاء — أرسلها للموظف مباشرة."
              />
              <div className="row" style={{ gap: 8, marginTop: 6 }}>
                <Button size="sm" variant="soft" onClick={generatePassword}>
                  توليد كلمة مرور
                </Button>
                {password ? (
                  <Button size="sm" variant="ghost" onClick={() => void copyText(password, 'كلمة المرور')}>
                    نسخ
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}
          <TextInput
            label="المسمى الوظيفي"
            value={form.jobTitle}
            onChange={(event) => setForm((current) => ({ ...current, jobTitle: event.target.value }))}
          />
          <div className="field">
            <span className="label">الفروع (يمكن اختيار أكثر من فرع)</span>
            <div className="col" style={{ gap: 6, maxHeight: 150, overflow: 'auto' }}>
              {accessibleBranches.map((branch) => (
                <label key={branch.id} className="check">
                  <input
                    type="checkbox"
                    checked={form.branchIds.includes(branch.id)}
                    onChange={(event) => setForm((current) => ({
                      ...current,
                      branchIds: event.target.checked
                        ? [...current.branchIds, branch.id]
                        : current.branchIds.filter((id) => id !== branch.id),
                    }))}
                  />
                  <span>{branch.name}{form.branchIds[0] === branch.id ? ' (الأساسي)' : ''}</span>
                </label>
              ))}
            </div>
            <span className="hint">أول فرع تختاره يصبح الفرع الأساسي، والبقية تضاف كنطاقات إضافية.</span>
          </div>
          <div className="field">
            <span className="label">العلامات التجارية (يمكن اختيار أكثر من علامة)</span>
            <div className="col" style={{ gap: 6, maxHeight: 150, overflow: 'auto' }}>
              {accessibleBrands.map((brand) => (
                <label key={brand.id} className="check">
                  <input
                    type="checkbox"
                    checked={form.brandIds.includes(brand.id)}
                    onChange={(event) => setForm((current) => ({
                      ...current,
                      brandIds: event.target.checked
                        ? [...current.brandIds, brand.id]
                        : current.brandIds.filter((id) => id !== brand.id),
                    }))}
                  />
                  <span>{brand.name}</span>
                </label>
              ))}
            </div>
            <span className="hint">اترك الاختيارات فارغة إذا كان الدور سيمنح نطاق المنشأة بالكامل.</span>
          </div>
          <div className="field">
            <span className="label">الأدوار</span>
            <div className="col" style={{ gap: 6, maxHeight: 180, overflow: 'auto' }}>
              {roles.map((role) => (
                <label key={role.id} className="check">
                  <input
                    type="checkbox"
                    checked={form.roleIds.includes(role.id)}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        roleIds: event.target.checked
                          ? [...current.roleIds, role.id]
                          : current.roleIds.filter((id) => id !== role.id),
                      }))
                    }
                  />
                  <span>
                    {role.name}
                    {role.description ? <span className="hint" style={{ display: 'block' }}>{role.description}</span> : null}
                  </span>
                </label>
              ))}
            </div>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(profileTarget)}
        title={`تعديل بيانات ${profileTarget?.profile?.fullName ?? 'الموظف'}`}
        onClose={() => {
          setProfileTarget(null);
          setProfileForm((current) => ({ ...current, newPassword: '', confirmPassword: '', confirmAccountChange: false }));
        }}
        footer={
          <>
            <Button onClick={() => {
              setProfileTarget(null);
              setProfileForm((current) => ({ ...current, newPassword: '', confirmPassword: '', confirmAccountChange: false }));
            }}>إلغاء</Button>
            <Button variant="primary" loading={busy} onClick={() => void saveMemberProfile()}>
              حفظ الاسم والمسمّى
            </Button>
          </>
        }
      >
        <div className="col" style={{ gap: 12 }}>
          <TextInput
            label="الاسم داخل المنشأة"
            required
            value={profileForm.fullName}
            onChange={(event) => setProfileForm((current) => ({ ...current, fullName: event.target.value }))}
          />
          <TextInput
            label="المسمى الوظيفي"
            value={profileForm.jobTitle}
            onChange={(event) => setProfileForm((current) => ({ ...current, jobTitle: event.target.value }))}
          />
          <TextInput
            label="بريد تسجيل الدخول"
            type="email"
            dir="ltr"
            value={profileForm.email}
            onChange={(event) => setProfileForm((current) => ({ ...current, email: event.target.value }))}
            disabled={!canManageMemberAccounts || gateway.kind !== 'supabase'}
            hint="البريد يخص حساب الدخول. التغيير الإداري فوري ويؤكد العنوان الجديد؛ تأكد من صحته قبل الحفظ."
          />
          {canManageMemberAccounts && gateway.kind === 'supabase' ? (
            <>
              <TextInput
                label="كلمة مرور جديدة (اختياري)"
                type="password"
                autoComplete="new-password"
                value={profileForm.newPassword}
                onChange={(event) => setProfileForm((current) => ({ ...current, newPassword: event.target.value }))}
                hint="لا يمكن عرض كلمة المرور الحالية. اترك الحقل فارغًا إن لم ترد تغييرها."
              />
              <TextInput
                label="تأكيد كلمة المرور الجديدة"
                type="password"
                autoComplete="new-password"
                value={profileForm.confirmPassword}
                onChange={(event) => setProfileForm((current) => ({ ...current, confirmPassword: event.target.value }))}
                disabled={!profileForm.newPassword}
              />
              <p className="hint" role="note">
                تغيير البريد أو كلمة المرور يؤثر على تسجيل دخول العضو في حسابه. لا يستطيع مالك المنشأة تغيير بيانات دخول حساب مشترك مع منشأة أخرى؛ يُجرى ذلك لمالك المنصة عبر جلسة الدعم المسجلة.
              </p>
              <label className="row wrap" style={{ gap: 8 }}>
                <input
                  type="checkbox"
                  checked={profileForm.confirmAccountChange}
                  onChange={(event) => setProfileForm((current) => ({ ...current, confirmAccountChange: event.target.checked }))}
                />
                <span>أؤكد أنني راجعت بيانات الدخول الجديدة وأبلغت العضو بالتغيير.</span>
              </label>
              <div className="row wrap" style={{ gap: 8 }}>
                <Button
                  variant="outline"
                  loading={busy}
                  disabled={
                    busy || !profileForm.confirmAccountChange ||
                    (profileForm.email.trim().toLowerCase() === (profileTarget?.profile?.email ?? '').trim().toLowerCase() && !profileForm.newPassword) ||
                    Boolean(profileForm.newPassword && profileForm.newPassword !== profileForm.confirmPassword)
                  }
                  onClick={() => void saveMemberAccountAuth()}
                >
                  حفظ بيانات الدخول
                </Button>
                <Button
                  icon="mail"
                  variant="ghost"
                  disabled={busy || !profileTarget?.profile?.email}
                  onClick={() => void sendMemberPasswordReset()}
                >
                  إرسال رابط إعادة تعيين كلمة المرور
                </Button>
              </div>
            </>
          ) : gateway.kind === 'local' ? (
            <p className="hint">تعديل البريد وكلمة المرور متاح فقط عند الاتصال الآمن بـ Supabase؛ تظل إدارة الاسم والمسمّى متاحة محليًا.</p>
          ) : null}
        </div>
      </Modal>

      <Modal
        open={Boolean(placementTarget)}
        title={`ارتباطات ${placementTarget?.profile?.fullName ?? 'الموظف'}`}
        onClose={() => setPlacementTarget(null)}
      >
        <div className="stack" style={{ gap: 14 }}>
          <p className="small muted">
            هذه ارتباطات تنظيمية مستقلة. حذف أحدها لا يحذف الحساب ولا العضوية ولا بقية الارتباطات.
          </p>
          {placementTarget?.placements.length === 0 ? (
            <EmptyState icon="link" title="لا ارتباطات" description="أضف فرعًا أو علامة لهذا الموظف." />
          ) : (
            <div className="stack">
              {placementTarget?.placements.map((placement) => (
                <div key={placement.id} className="list-row">
                  <div className="grow">
                    <div className="row wrap" style={{ gap: 6 }}>
                      <strong>{placementName(placement)}</strong>
                      <Badge tone={placement.scopeType === 'brand' ? 'info' : 'muted'}>
                        {placement.scopeType === 'branch' ? 'فرع' : 'علامة'}
                      </Badge>
                      {placement.isPrimary ? <Badge tone="primary">أساسي</Badge> : null}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="danger"
                    icon="trash"
                    disabled={!canManage}
                    onClick={() =>
                      setLifecycle({
                        entityType: 'placement',
                        entityId: placement.id,
                        action: 'delete',
                        name: placementName(placement),
                        scopeType: placement.scopeType,
                        scopeId: placement.scopeId,
                        description:
                          'سيُحذف ارتباط الموظف بهذا النطاق فقط، ويمكن استعادته من تبويب المحذوفات.',
                      })
                    }
                  >
                    حذف الارتباط
                  </Button>
                </div>
              ))}
            </div>
          )}

          {canManage ? (
            <Card>
              <CardHeader title="إضافة ارتباط" />
              <div className="row wrap" style={{ gap: 10, padding: 12, alignItems: 'flex-end' }}>
                <div style={{ minWidth: 130 }}>
                  <SelectInput
                    label="النوع"
                    value={newPlacementType}
                    onChange={(event) => {
                      setNewPlacementType(event.target.value as 'branch' | 'brand');
                      setNewPlacementId('');
                    }}
                  >
                    <option value="branch">فرع</option>
                    <option value="brand">علامة</option>
                  </SelectInput>
                </div>
                <div style={{ minWidth: 220, flex: 1 }}>
                  <SelectInput
                    label={newPlacementType === 'branch' ? 'الفرع' : 'العلامة'}
                    value={newPlacementId}
                    onChange={(event) => setNewPlacementId(event.target.value)}
                  >
                    <option value="">اختر…</option>
                    {(newPlacementType === 'branch' ? accessibleBranches : accessibleBrands).map((scope) => (
                      <option key={scope.id} value={scope.id}>{scope.name}</option>
                    ))}
                  </SelectInput>
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  icon="plus"
                  loading={busy}
                  disabled={!newPlacementId}
                  onClick={() => void addPlacement()}
                >
                  إضافة
                </Button>
              </div>
            </Card>
          ) : null}
        </div>
      </Modal>

      <Modal
        open={Boolean(createdCredentials)}
        title="بيانات دخول الموظف"
        onClose={() => setCreatedCredentials(null)}
        footer={
          <Button variant="primary" onClick={() => setCreatedCredentials(null)}>
            تم
          </Button>
        }
      >
        <div className="col" style={{ gap: 12 }}>
          <p className="small">
            أُنشئ الحساب وأُضيف إلى المنشأة. أرسل هاتين المعلومتين للموظف الآن — لن تظهر كلمة المرور
            مرة أخرى.
          </p>
          <div className="field">
            <span className="label">البريد الإلكتروني</span>
            <div className="row spread" style={{ gap: 8 }}>
              <code dir="ltr" className="mono small">{createdCredentials?.email}</code>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => createdCredentials && void copyText(createdCredentials.email, 'البريد')}
              >
                نسخ
              </Button>
            </div>
          </div>
          <div className="field">
            <span className="label">كلمة المرور المؤقتة</span>
            <div className="row spread" style={{ gap: 8 }}>
              <code dir="ltr" className="mono small">{createdCredentials?.password}</code>
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  createdCredentials && void copyText(createdCredentials.password, 'كلمة المرور')
                }
              >
                نسخ
              </Button>
            </div>
          </div>
          <Button
            variant="outline"
            onClick={() =>
              createdCredentials &&
              void copyText(
                `بريد الدخول: ${createdCredentials.email}\nكلمة المرور: ${createdCredentials.password}\nرابط التطبيق: https://taskflow-7qp.pages.dev/login`,
                'بيانات الدخول',
              )
            }
          >
            نسخ الرسالة كاملة
          </Button>
          <p className="hint">
            يُفضّل أن يغيّر الموظف كلمة المرور من «الملف الشخصي» بعد أول دخول. لا تُرسل كلمة المرور
            في مجموعة عامة.
          </p>
        </div>
      </Modal>

      <Modal
        open={Boolean(editTarget)}
        title={`أدوار ${editTarget?.profile?.fullName ?? 'الموظف'}`}
        onClose={() => setEditTarget(null)}
        footer={
          <>
            <Button onClick={() => setEditTarget(null)}>إلغاء</Button>
            <Button variant="primary" loading={busy} onClick={() => void saveRoles()}>
              حفظ الأدوار
            </Button>
          </>
        }
      >
        <p className="small muted">
          الأدوار المتعددة تُدمج صلاحياتها. لا يمنح اسم الدور أي صلاحية تلقائيًا. النطاق يُحدَّد من
          إعدادات الدور.
        </p>
        <div className="col" style={{ gap: 6 }}>
          {roles.map((role) => (
            <label key={role.id} className="check">
              <input
                type="checkbox"
                checked={editRoleIds.includes(role.id)}
                onChange={(event) =>
                  setEditRoleIds((current) =>
                    event.target.checked ? [...current, role.id] : current.filter((id) => id !== role.id),
                  )
                }
              />
              <span>
                {role.name}
                {role.description ? <span className="hint" style={{ display: 'block' }}>{role.description}</span> : null}
              </span>
            </label>
          ))}
        </div>
      </Modal>

      <OrgLifecycleDialog
        request={lifecycle}
        onClose={() => setLifecycle(null)}
        onConfirm={(reason, confirmation) => {
          if (!lifecycle) return Promise.resolve();
          return runLifecycle(lifecycle, reason, confirmation);
        }}
      />
    </div>
  );
}
