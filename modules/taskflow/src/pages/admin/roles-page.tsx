import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth, useActor } from '@/app/auth';
import type { DataGateway, RoleDeletionImpact } from '@/data/types';
import { useOrgLookups } from '@/app/lookups';
import { getCachedData, setCachedData, type RolesCachedData } from '@/app/data-cache';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  EmptyState,
  ErrorAlert,
  LoadingBlock,
  PageHeader,
  TextArea,
  TextInput,
} from '@/components/ui';
import { Icon } from '@/components/Icons';
import {
  createRole,
  deleteRole,
  getRoleDeletionImpact,
  listDeletedRoles,
  listRolePermissions,
  listRoles,
  listRoleScopes,
  restoreRole,
  setRolePermissions,
  setRoleScopes,
  updateRole,
} from '@/services/org-service';
import { PERMISSION_CATALOG, type PermissionKey } from '@/domain/permissions';
import type { Role, RolePermission, RoleScope, ScopeType } from '@/domain/types';
import { toUserMessage } from '@/domain/errors';
import { useToast } from '@/app/toast';
import { getLocalizedText, getEntityTranslation, registerEntityTranslation, translate } from '@/app/i18n';

const GROUP_LABELS: Record<string, string> = {
  tasks: 'المهام',
  attachments: 'المرفقات',
  organization: 'المستخدمون والتنظيم',
  reports: 'التقارير والتدقيق',
};

const SCOPE_LABELS: Record<ScopeType, string> = {
  all_platform: 'كل المنصة',
  company: 'كل المنشأة',
  branch: 'فرع محدد',
  brand: 'علامة محددة',
  supervised: 'المرؤوسون تحت الإشراف',
  self: 'الذات فقط',
};

function useRoleManagementAccess(
  gateway: DataGateway,
  actor: ReturnType<typeof useActor>,
  hasRoleManagePermission: boolean,
) {
  const [isCompanyOwner, setIsCompanyOwner] = useState(false);

  useEffect(() => {
    let active = true;
    setIsCompanyOwner(false);
    if (!actor || actor.isPlatformSupport || !actor.membershipId) return () => { active = false; };
    void gateway.table('memberships').get(actor.membershipId).then((membership) => {
      if (active) setIsCompanyOwner(Boolean(membership?.companyId === actor.companyId && membership.isCompanyOwner));
    }).catch(() => {
      if (active) setIsCompanyOwner(false);
    });
    return () => { active = false; };
  }, [actor, gateway]);

  return {
    isCompanyOwner,
    canManageRoles: Boolean(actor && !actor.isPlatformSupport && (isCompanyOwner || hasRoleManagePermission)),
  };
}

function useRoleDeletionPreview(gateway: DataGateway, actor: ReturnType<typeof useActor>) {
  const requestSequence = useRef(0);
  const [impact, setImpact] = useState<RoleDeletionImpact | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (roleId: string) => {
    const request = ++requestSequence.current;
    setImpact(null);
    setError(null);
    setLoading(true);
    try {
      if (!actor) throw new Error('لا توجد عضوية نشطة لإدارة الأدوار');
      const next = await getRoleDeletionImpact(gateway, actor, roleId);
      if (request === requestSequence.current) setImpact(next);
    } catch (cause) {
      if (request === requestSequence.current) setError(toUserMessage(cause));
    } finally {
      if (request === requestSequence.current) setLoading(false);
    }
  }, [actor, gateway]);

  const clear = useCallback(() => {
    requestSequence.current += 1;
    setImpact(null);
    setError(null);
    setLoading(false);
  }, []);

  return { impact, loading, error, setError, load, clear };
}

function RoleDeletionImpactMessage({
  roleName,
  impact,
  loading,
  error,
}: {
  roleName: string;
  impact: RoleDeletionImpact | null;
  loading: boolean;
  error: string | null;
}) {
  const statusLabels: Record<string, string> = {
    active: 'عضوية نشطة',
    invited: 'دعوة معلّقة',
    suspended: 'عضوية موقوفة',
    ended: 'عضوية منتهية',
  };

  return (
    <div className="col" style={{ gap: 8 }}>
      <p>سينتقل الدور «{roleName}» إلى سلة المحذوفات، وستُزال إسناداته ومراجع التسلسل المرتبطة به. لن تُحذف حسابات الأشخاص أو ملفاتهم أو بياناتهم.</p>
      {loading ? <p className="hint">جارٍ جلب أسماء الأعضاء والارتباطات…</p> : null}
      {error ? <p role="alert" style={{ color: 'var(--danger)' }}>{error} لم يُنفّذ الحذف؛ أغلق التنبيه وافتحه مجددًا لتحديث المعاينة.</p> : null}
      {impact ? (
        <>
          <div>
            <strong>الأعضاء المرتبطون بهذا الدور ({impact.assignedMembers.length})</strong>
            {impact.assignedMembers.length ? (
              <ul>
                {impact.assignedMembers.map((member) => {
                  const assignmentExpired = member.assignmentExpiresAt !== null && Date.parse(member.assignmentExpiresAt) <= Date.now();
                  const status = member.isDeleted
                    ? 'عضوية محذوفة'
                    : assignmentExpired
                      ? 'انتهى الإسناد'
                      : statusLabels[member.membershipStatus] ?? member.membershipStatus;
                  return <li key={member.membershipId}>{member.fullName} — {status}</li>;
                })}
              </ul>
            ) : <p className="small muted">لا توجد عضويات مرتبطة بهذا الدور.</p>}
          </div>
          <div>
            <strong>الأدوار التي تشير إليه في التسلسل ({impact.dependentRoles.length})</strong>
            {impact.dependentRoles.length ? (
              <>
                <ul>
                  {impact.dependentRoles.map((dependent) => (
                    <li key={dependent.id}>{dependent.name}{dependent.isDeleted ? ' — محذوف من القوائم' : ''}</li>
                  ))}
                </ul>
                <p className="small muted">سيُزال المرجع تلقائيًا من هذه الأدوار بعد موافقتك.</p>
              </>
            ) : <p className="small muted">لا توجد أدوار تشير إليه في التسلسل الإداري.</p>}
          </div>
          <p className="small muted">يمكن استعادة الدور لاحقًا من السلة. الاستعادة لا تعيد تلقائيًا إسناد الموظفين أو مراجع التسلسل التي أزيلت عند الحذف.</p>
        </>
      ) : null}
    </div>
  );
}

export function RolesPage() {
  const { gateway, can } = useAuth();
  const actor = useActor();
  const { canManageRoles } = useRoleManagementAccess(gateway, actor, can('role.manage'));
  const deletionPreview = useRoleDeletionPreview(gateway, actor);
  const toast = useToast();

  const cacheKey = actor?.companyId ? `roles:${actor.companyId}` : '';
  const cached = cacheKey ? getCachedData<RolesCachedData>(cacheKey) : undefined;

  const [roles, setRoles] = useState<Role[]>(() => cached?.roles ?? []);
  const [permissions, setPermissions] = useState<RolePermission[]>([]);
  const [scopes, setScopes] = useState<RoleScope[]>([]);
  const [loading, setLoading] = useState<boolean>(() => !cached);
  const [error, setError] = useState<string | null>(null);
  const [roleView, setRoleView] = useState<'active' | 'trash'>('active');
  const [deletedRoles, setDeletedRoles] = useState<Role[]>([]);
  const [trashLoading, setTrashLoading] = useState(false);
  const [trashError, setTrashError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Role | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<Role | null>(null);
  const [restoreBusy, setRestoreBusy] = useState(false);

  const load = useCallback(async (isSilent = false) => {
    if (!actor) return;
    const currentCached = cacheKey ? getCachedData<RolesCachedData>(cacheKey) : undefined;
    if (!isSilent && !currentCached) {
      setLoading(true);
    }
    setError(null);
    try {
      const nextRoles = await listRoles(gateway, actor.companyId);
      const ids = nextRoles.map((role) => role.id);
      const [nextPermissions, nextScopes] = await Promise.all([
        listRolePermissions(gateway, ids),
        listRoleScopes(gateway, ids),
      ]);
      setRoles(nextRoles);
      setPermissions(nextPermissions);
      setScopes(nextScopes);
      if (cacheKey) {
        setCachedData(cacheKey, { roles: nextRoles });
      }
    } catch (cause) {
      if (!currentCached) {
        setError(cause instanceof Error ? cause.message : 'تعذّر تحميل الأدوار');
      }
    } finally {
      setLoading(false);
    }
  }, [actor, cacheKey, gateway]);

  useEffect(() => {
    const existing = cacheKey ? getCachedData<RolesCachedData>(cacheKey) : undefined;
    if (existing) {
      setRoles(existing.roles);
      setLoading(false);
      void load(true);
    } else {
      void load(false);
    }
  }, [cacheKey, load]);

  async function loadTrash() {
    if (!actor) return;
    setTrashLoading(true);
    setTrashError(null);
    try {
      setDeletedRoles(await listDeletedRoles(gateway, actor));
    } catch (cause) {
      setTrashError(toUserMessage(cause));
    } finally {
      setTrashLoading(false);
    }
  }

  function openRoleTrash() {
    setRoleView('trash');
    void loadTrash();
  }

  async function confirmRoleDeletion() {
    if (!actor || !deleteTarget || !deletionPreview.impact || deletionPreview.loading || deletionPreview.error) return;
    setDeleteBusy(true);
    try {
      await deleteRole(gateway, actor, deleteTarget.id, deletionPreview.impact);
      toast.success(`تم حذف الدور «${deleteTarget.name}».`);
      setDeleteTarget(null);
      deletionPreview.clear();
      await load();
    } catch (cause) {
      deletionPreview.setError(toUserMessage(cause));
    } finally {
      setDeleteBusy(false);
    }
  }

  function openRoleDeletion(role: Role) {
    setDeleteTarget(role);
    void deletionPreview.load(role.id);
  }

  function closeRoleDeletion() {
    if (deleteBusy) return;
    setDeleteTarget(null);
    deletionPreview.clear();
  }

  async function confirmRoleRestore() {
    if (!actor || !restoreTarget || restoreBusy) return;
    setRestoreBusy(true);
    setTrashError(null);
    try {
      await restoreRole(gateway, actor, restoreTarget.id);
      toast.success(`تمت استعادة الدور «${restoreTarget.name}». يمكنك إسناده للموظفين مجددًا عند الحاجة.`);
      setRestoreTarget(null);
      await Promise.all([load(), loadTrash()]);
    } catch (cause) {
      setTrashError(toUserMessage(cause));
      setRestoreTarget(null);
    } finally {
      setRestoreBusy(false);
    }
  }

  if (!can('role.view') && !canManageRoles) return <ErrorAlert message="لا تملك صلاحية عرض الأدوار." />;

  return (
    <div className="page">
      <PageHeader
        title="الأدوار والصلاحيات"
        subtitle="الأدوار قابلة للتخصيص بالكامل. لا يرتبط أي اسم منصب بصلاحيات ثابتة، ويمكن للمستخدم حمل أكثر من دور."
        actions={
          canManageRoles ? (
            <Link to="/admin/roles/new" className="btn btn-primary">
              <Icon name="plus" size={16} /> دور جديد
            </Link>
          ) : null
        }
      />

      {canManageRoles ? (
        <div className="row wrap" role="tablist" aria-label="قوائم الأدوار">
          <Button
            size="sm"
            variant={roleView === 'active' ? 'primary' : 'outline'}
            role="tab"
            aria-selected={roleView === 'active'}
            onClick={() => setRoleView('active')}
          >
            الأدوار النشطة
          </Button>
          <Button
            size="sm"
            variant={roleView === 'trash' ? 'primary' : 'outline'}
            icon="trash"
            role="tab"
            aria-selected={roleView === 'trash'}
            onClick={openRoleTrash}
          >
            سلة المحذوفات
          </Button>
        </div>
      ) : null}

      {roleView === 'active' && error ? <ErrorAlert message={error} /> : null}

      {roleView === 'trash' ? (
        <div className="col" role="tabpanel" aria-label="سلة محذوفات الأدوار">
          {trashError ? <ErrorAlert message={trashError} /> : null}
          <p className="hint">تُحفظ الأدوار المحذوفة هنا. الاستعادة تعيد الدور وصلاحياته ونطاقاته المحفوظة، لكنها لا تعيد إسنادات الموظفين أو مراجع التسلسل التي أزيلت عند الحذف.</p>
          {trashLoading ? (
            <LoadingBlock />
          ) : deletedRoles.length === 0 ? (
            <Card>
              <EmptyState icon="trash" title="سلة المحذوفات فارغة" />
            </Card>
          ) : (
            <div className="stat-grid">
              {deletedRoles.map((role) => (
                <Card key={role.id}>
                  <div className="card-body col" style={{ gap: 10 }}>
                    <div className="row" style={{ justifyContent: 'space-between' }}>
                      <h3 className="strong">{getLocalizedText(role.name, (role as any).nameEn, undefined, role.id)}</h3>
                      <Badge tone="muted">محذوف</Badge>
                    </div>
                    <p className="small muted">{role.description ?? 'بدون وصف'}</p>
                    <p className="small muted">
                      تاريخ الحذف: {role.deletedAt ? new Intl.DateTimeFormat('ar', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(role.deletedAt)) : 'غير معروف'}
                    </p>
                    <div className="row wrap role-card-actions">
                      <Button size="sm" variant="primary" onClick={() => setRestoreTarget(role)}>
                        استعادة الدور
                      </Button>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      ) : loading && roles.length === 0 ? (
        <LoadingBlock />
      ) : roles.length === 0 ? (
        <Card>
          <EmptyState icon="shield" title="لا أدوار" />
        </Card>
      ) : (
        <div className="stat-grid">
          {roles.map((role) => {
            const rolePermissions = permissions.filter((permission) => permission.roleId === role.id);
            const roleScopes = scopes.filter((scope) => scope.roleId === role.id);
            return (
              <Card key={role.id}>
                <div className="card-body col" style={{ gap: 10 }}>
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <h3 className="strong">{getLocalizedText(role.name, (role as any).nameEn, undefined, role.id)}</h3>
                    {role.isSystem ? <Badge tone="primary">نظامي</Badge> : role.isPlatformRole ? <Badge tone="primary">دور منصة</Badge> : <Badge tone="muted">مخصص</Badge>}
                  </div>
                  <p className="small muted" style={{ minHeight: 38 }}>{role.description ?? 'بدون وصف'}</p>
                  <div className="row wrap">
                    <Badge tone="info">{translate(`${rolePermissions.length} صلاحية`)}</Badge>
                    {roleScopes.map((scope) => (
                      <Badge key={scope.id} tone="muted">
                        {translate(SCOPE_LABELS[scope.scopeType])}
                      </Badge>
                    ))}
                  </div>
                  <div className="row wrap role-card-actions" style={{ marginTop: 4 }}>
                    <Link to={`/admin/roles/${role.id}`} className="btn btn-sm btn-outline">
                      <Icon name="edit" size={14} /> {translate('عرض/تعديل')}
                    </Link>
                    {canManageRoles ? (
                      <Button
                        size="sm"
                        variant="danger"
                        icon="trash"
                        aria-label={`حذف الدور ${role.name}`}
                        onClick={() => openRoleDeletion(role)}
                      >
                        حذف
                      </Button>
                    ) : null}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <div className="hint">
        <Icon name="info" size={13} /> صلاحيات المنصة لا تُمنح لأدوار المنشآت. النطاق يوسّع الرؤية فقط ولا يمنح صلاحيات إضافية.
        يمكنك نقل أي دور، بما فيه الأدوار النظامية، إلى سلة المحذوفات ثم استعادته؛ لن تُحذف بيانات الأعضاء.
        قبل الحذف ستظهر لك أسماء الأعضاء والأدوار المرتبطة؛ وتُزال الارتباطات تلقائيًا بعد موافقتك دون حذف بيانات الأشخاص.
        إدارة الأدوار لمالك المنشأة أو للمفوّض بهذه الصلاحية، ومنح «إدارة الأدوار» نفسها لعضو آخر لمالك المنشأة فقط.
      </div>
      {actor?.isPlatformSupport ? (
        <div className="hint">جلسة دعم المنصة للعرض فقط في إدارة أدوار المنشأة؛ يلزم استخدام حساب مالك المنشأة أو عضو فوّضه المالك لإجراء التغييرات.</div>
      ) : null}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="حذف دور"
        message={<RoleDeletionImpactMessage roleName={deleteTarget?.name ?? ''} impact={deletionPreview.impact} loading={deletionPreview.loading} error={deletionPreview.error} />}
        confirmLabel="حذف الدور"
        danger
        loading={deleteBusy || deletionPreview.loading}
        confirmDisabled={!deletionPreview.impact || Boolean(deletionPreview.error) || deletionPreview.loading}
        onClose={closeRoleDeletion}
        onConfirm={() => void confirmRoleDeletion()}
      />
      <ConfirmDialog
        open={Boolean(restoreTarget)}
        title="استعادة دور من سلة المحذوفات"
        message={<>سيعود الدور «{restoreTarget?.name ?? ''}» إلى قائمة الأدوار النشطة بصلاحياته ونطاقاته المحفوظة. لن تُستعاد تلقائيًا إسنادات الموظفين أو مراجع التسلسل التي أزيلت عند الحذف، ويمكنك ضبطها يدويًا بعد الاستعادة.</>}
        confirmLabel="استعادة الدور"
        loading={restoreBusy}
        onClose={() => { if (!restoreBusy) setRestoreTarget(null); }}
        onConfirm={() => void confirmRoleRestore()}
      />
    </div>
  );
}

export function RoleEditorPage() {
  const { roleId } = useParams();
  const editing = Boolean(roleId);
  const navigate = useNavigate();
  const { gateway, can } = useAuth();
  const actor = useActor();
  const { canManageRoles, isCompanyOwner } = useRoleManagementAccess(gateway, actor, can('role.manage'));
  const deletionPreview = useRoleDeletionPreview(gateway, actor);
  const lookups = useOrgLookups();
  const toast = useToast();
  const [role, setRole] = useState<Role | null>(null);
  const [availableRoles, setAvailableRoles] = useState<Role[]>([]);
  const [name, setName] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState(50);
  const [supervisesRoleIds, setSupervisesRoleIds] = useState<string[]>([]);
  const [selectedPermissions, setSelectedPermissions] = useState<PermissionKey[]>([]);
  const [existingRoleManagePermission, setExistingRoleManagePermission] = useState(false);
  const [scopeTypes, setScopeTypes] = useState<ScopeType[]>(['self']);
  const [branchTargets, setBranchTargets] = useState<string[]>([]);
  const [loading, setLoading] = useState(editing);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!actor) return;
    let active = true;
    void listRoles(gateway, actor.companyId).then((nextRoles) => {
      if (active) setAvailableRoles(nextRoles);
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : 'تعذّر تحميل الأدوار');
    });
    return () => { active = false; };
  }, [actor, gateway]);

  useEffect(() => {
    if (!editing || !roleId || !actor) return;
    let active = true;
    setLoading(true);
    void (async () => {
      try {
        const roles = await listRoles(gateway, actor.companyId);
        const target = roles.find((entry) => entry.id === roleId);
        if (!target) throw new Error('الدور غير موجود');
        const [nextPermissions, nextScopes] = await Promise.all([
          listRolePermissions(gateway, [roleId]),
          listRoleScopes(gateway, [roleId]),
        ]);
        if (!active) return;
        setRole(target);
        setName(target.name);
        setNameEn((target as any).nameEn || getEntityTranslation(target.id) || '');
        setDescription(target.description ?? '');
        setPriority(target.priority);
        setSupervisesRoleIds(target.supervisesRoleIds ?? []);
        setSelectedPermissions(nextPermissions.map((permission) => permission.permissionKey));
        setExistingRoleManagePermission(nextPermissions.some((permission) => permission.permissionKey === 'role.manage'));
        setScopeTypes(nextScopes.filter((scope) => scope.scopeType !== 'branch').map((scope) => scope.scopeType));
        setBranchTargets(
          nextScopes.filter((scope) => scope.scopeType === 'branch' && scope.targetId).map((scope) => scope.targetId!),
        );
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'تعذّر تحميل الدور');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [actor, editing, gateway, roleId]);

  if (!can('role.view') && !canManageRoles) return <ErrorAlert message="لا تملك صلاحية عرض الأدوار." />;
  if (loading) return <LoadingBlock />;

  const canManage = canManageRoles;
  const groups = ['tasks', 'attachments', 'organization', 'reports'] as const;

  function togglePermission(key: PermissionKey) {
    setSelectedPermissions((current) =>
      current.includes(key) ? current.filter((entry) => entry !== key) : [...current, key],
    );
  }

  async function save() {
    if (!actor) return;
    if (!canManageRoles) return setError('إدارة الأدوار متاحة لمالك المنشأة أو للمفوّضين بهذه الصلاحية فقط');
    if (!isCompanyOwner && selectedPermissions.includes('role.manage') !== existingRoleManagePermission) {
      return setError('منح أو سحب صلاحية إدارة الأدوار متاح لمالك المنشأة فقط');
    }
    setError(null);
    if (name.trim().length < 2) return setError('اسم الدور مطلوب');
    const scopes: Array<{ scopeType: ScopeType; targetId: string | null }> = [
      ...scopeTypes.map((scopeType) => ({ scopeType, targetId: null })),
      ...branchTargets.map((branchId) => ({ scopeType: 'branch' as ScopeType, targetId: branchId })),
    ];
    if (scopes.length === 0) return setError('اختر نطاقًا واحدًا على الأقل');
    setBusy(true);
    try {
      if (editing && roleId && role) {
        await updateRole(gateway, actor, roleId, {
          name: name.trim(),
          nameEn: nameEn.trim() || null,
          description: description.trim() || null,
          priority,
          supervisesRoleIds,
        });
        registerEntityTranslation(roleId, nameEn.trim(), name.trim());
        await setRolePermissions(gateway, actor, roleId, selectedPermissions);
        await setRoleScopes(gateway, actor, roleId, scopes);
        toast.success('تم تحديث الدور والصلاحيات.');
      } else {
        const created = await createRole(gateway, actor, {
          name: name.trim(),
          nameEn: nameEn.trim() || null,
          description: description.trim() || null,
          priority,
          supervisesRoleIds,
          permissions: selectedPermissions,
          scopes,
        });
        registerEntityTranslation(created.id, nameEn.trim(), name.trim());
        toast.success('تم إنشاء الدور.');
      }
      navigate('/admin/roles');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر حفظ الدور');
    } finally {
      setBusy(false);
    }
  }

  async function deleteCurrentRole() {
    if (!actor || !roleId || !role || !deletionPreview.impact || deletionPreview.loading || deletionPreview.error) return;
    setDeleting(true);
    try {
      await deleteRole(gateway, actor, roleId, deletionPreview.impact);
      toast.success(`تم حذف الدور «${role.name}».`);
      navigate('/admin/roles');
    } catch (cause) {
      deletionPreview.setError(toUserMessage(cause));
    } finally {
      setDeleting(false);
    }
  }

  function openCurrentDelete() {
    if (!role) return;
    setDeleteOpen(true);
    void deletionPreview.load(role.id);
  }

  function closeCurrentDelete() {
    if (deleting) return;
    setDeleteOpen(false);
    deletionPreview.clear();
  }

  return (
    <div className="page">
      <PageHeader
        title={editing ? `تعديل الدور: ${role?.name ?? ''}` : 'دور جديد'}
        subtitle="اختر الصلاحيات والنطاق. النطاق لا يمنح صلاحية، والصلاحية لا تتجاوز النطاق."
        actions={(
          <div className="row wrap" style={{ gap: 8 }}>
            {editing && role && canManage ? (
              <Button variant="danger" icon="trash" onClick={openCurrentDelete}>
                حذف الدور
              </Button>
            ) : null}
            <Button icon="arrow-right" onClick={() => navigate('/admin/roles')}>
              رجوع
            </Button>
          </div>
        )}
      />

      {error ? <ErrorAlert message={error} /> : null}

      <div className="detail-grid">
        <div className="col" style={{ gap: 18 }}>
          <Card>
            <CardHeader title="بيانات الدور" />
            <div className="card-body form-grid">
              <TextInput
                label="اسم الدور"
                required
                value={name}
                disabled={!canManage}
                onChange={(event) => setName(event.target.value)}
                hint={role?.isSystem ? 'يمكن تخصيص اسم الدور النظامي ووصفه وأولويته وصلاحياته ونطاقه.' : undefined}
              />
              <TextInput
                label="الاسم بالإنجليزية (اختياري / English Name)"
                dir="ltr"
                placeholder="e.g. Supervisor, Branch Manager"
                value={nameEn}
                disabled={!canManage}
                onChange={(event) => setNameEn(event.target.value)}
              />
              <TextInput
                label="الأولوية"
                type="number"
                value={priority}
                disabled={!canManage}
                onChange={(event) => setPriority(Number(event.target.value))}
                hint="الأقل رقمًا يُعرض أولًا."
              />
              <TextArea
                className="full"
                label="الوصف"
                value={description}
                disabled={!canManage}
                onChange={(event) => setDescription(event.target.value)}
              />
            </div>
          </Card>

          <Card>
            <CardHeader title="الصلاحيات" actions={<Badge tone="info">{selectedPermissions.length} محددة</Badge>} />
            <div className="card-body col" style={{ gap: 18 }}>
              {groups.map((group) => (
                <div key={group}>
                  <div className="label" style={{ marginBottom: 6 }}>
                    {GROUP_LABELS[group]}
                  </div>
                  <div className="col" style={{ gap: 6 }}>
                    {PERMISSION_CATALOG.filter((permission) => permission.group === group && !permission.platformOnly).map(
                      (permission) => (
                        <label key={permission.key} className="check">
                          <input
                            type="checkbox"
                            checked={selectedPermissions.includes(permission.key)}
                            disabled={!canManage || (permission.key === 'role.manage' && !isCompanyOwner)}
                            onChange={() => togglePermission(permission.key)}
                          />
                          <span>
                            <span>{permission.label}</span>
                            <span className="hint" style={{ display: 'block' }}>{permission.description}</span>
                          </span>
                        </label>
                      ),
                    )}
                  </div>
                  {!isCompanyOwner ? (
                    <p className="hint">تفويض أو سحب «إدارة الأدوار» من عضو آخر متاح لمالك المنشأة فقط.</p>
                  ) : null}
                </div>
              ))}
            </div>
          </Card>
        </div>

        <div className="col" style={{ gap: 18 }}>
          <Card>
            <CardHeader title="التسلسل الإداري" actions={<Badge tone="info">{supervisesRoleIds.length} أدوار</Badge>} />
            <div className="card-body col" style={{ gap: 8 }}>
              <p className="small muted">
                الأعضاء بهذا الدور يمكنهم الإشراف على الأدوار المحددة فقط. اختر الأدوار التابعة له حسب هيكل منشأتك؛ هذا الإعداد مستقل عن أولوية الصلاحيات.
              </p>
              {availableRoles.filter((entry) => entry.id !== roleId).map((entry) => (
                <label key={entry.id} className="check">
                  <input
                    type="checkbox"
                    checked={supervisesRoleIds.includes(entry.id)}
                    disabled={!canManage}
                    onChange={(event) => setSupervisesRoleIds((current) =>
                      event.target.checked
                        ? [...new Set([...current, entry.id])]
                        : current.filter((id) => id !== entry.id),
                    )}
                  />
                  <span>{entry.name}</span>
                </label>
              ))}
              {availableRoles.length === 0 ? <p className="hint">جارٍ تحميل الأدوار…</p> : null}
            </div>
          </Card>

          <Card>
            <CardHeader title="نطاق الوصول" />
            <div className="card-body col" style={{ gap: 8 }}>
              {(['self', 'supervised', 'company', 'brand', 'branch'] as ScopeType[]).map((scopeType) => (
                <label key={scopeType} className="check">
                  <input
                    type="checkbox"
                    checked={scopeTypes.includes(scopeType) || (scopeType === 'branch' && branchTargets.length > 0)}
                    disabled={!canManage}
                    onChange={(event) => {
                      if (scopeType === 'branch') {
                        if (!event.target.checked) setBranchTargets([]);
                        return;
                      }
                      setScopeTypes((current) =>
                        event.target.checked
                          ? [...new Set([...current, scopeType])]
                          : current.filter((entry) => entry !== scopeType),
                      );
                    }}
                  />
                  <span>{SCOPE_LABELS[scopeType]}</span>
                </label>
              ))}
              <p className="hint">
                «كل المنشأة» لا يعني تجاوز RLS؛ بل يحدد أن الدور يعمل على نطاق المنشأة. الفروع تحدد
                نطاقًا أضيق.
              </p>
            </div>
          </Card>

          {lookups.branches.length > 0 ? (
            <Card>
              <CardHeader title="فروع محددة" />
              <div className="card-body col" style={{ gap: 6 }}>
                {lookups.branches.map((branch) => (
                  <label key={branch.id} className="check">
                    <input
                      type="checkbox"
                      checked={branchTargets.includes(branch.id)}
                      disabled={!canManage}
                      onChange={(event) =>
                        setBranchTargets((current) =>
                          event.target.checked
                            ? [...current, branch.id]
                            : current.filter((id) => id !== branch.id),
                        )
                      }
                    />
                    <span>{branch.name}</span>
                  </label>
                ))}
              </div>
            </Card>
          ) : null}

          {canManage ? (
            <Button variant="primary" className="btn-block" loading={busy} icon="check" onClick={() => void save()}>
              {editing ? 'حفظ الدور' : 'إنشاء الدور'}
            </Button>
          ) : null}
        </div>
      </div>
      <ConfirmDialog
        open={deleteOpen}
        title="حذف دور"
        message={<RoleDeletionImpactMessage roleName={role?.name ?? ''} impact={deletionPreview.impact} loading={deletionPreview.loading} error={deletionPreview.error} />}
        confirmLabel="حذف الدور"
        danger
        loading={deleting || deletionPreview.loading}
        confirmDisabled={!deletionPreview.impact || Boolean(deletionPreview.error) || deletionPreview.loading}
        onClose={closeCurrentDelete}
        onConfirm={() => void deleteCurrentRole()}
      />
    </div>
  );
}
