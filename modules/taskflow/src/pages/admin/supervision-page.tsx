import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth, useActor } from '@/app/auth';
import { useOrgLookups } from '@/app/lookups';
import { getCachedData, setCachedData, type SupervisionCachedData } from '@/app/data-cache';
import {
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  EmptyState,
  ErrorAlert,
  LoadingBlock,
  Modal,
  PageHeader,
  SwitchField,
  TextInput,
} from '@/components/ui';
import { Icon } from '@/components/Icons';
import { SupervisionMemberPicker } from '@/components/supervision-member-picker';
import { eligibleSubordinateIds as findEligibleSubordinateIds } from '@/domain/supervision-hierarchy';
import { createSupervision, endSupervision, listMembershipDirectory, listRoles, listSupervision } from '@/services/org-service';
import { formatDate } from '@/lib/format';
import { useToast } from '@/app/toast';
import type { Membership, Role, SupervisionRelation } from '@/domain/types';

export function SupervisionPage() {
  const { gateway, can, settings } = useAuth();
  const actor = useActor();
  const lookups = useOrgLookups();
  const toast = useToast();

  const cacheKey = actor?.companyId ? `supervision:${actor.companyId}` : '';
  const cached = cacheKey ? getCachedData<SupervisionCachedData>(cacheKey) : undefined;

  const [relations, setRelations] = useState<SupervisionRelation[]>(() => cached?.relations ?? []);
  const [members, setMembers] = useState<Membership[]>(() => cached?.members ?? []);
  const [roles, setRoles] = useState<Role[]>(() => cached?.roles ?? []);
  const [memberRoleIds, setMemberRoleIds] = useState<Map<string, string[]>>(() => cached?.memberRoleIds ?? new Map());
  const [loading, setLoading] = useState<boolean>(() => !cached);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [endTarget, setEndTarget] = useState<SupervisionRelation | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    supervisorMembershipIds: [] as string[],
    subordinateMembershipIds: [] as string[],
    canViewTasks: true,
    canAssignTasks: false,
    canApproveTasks: false,
    canViewReports: false,
    note: '',
  });
  const roleNames = useMemo(() => new Map(roles.map((role) => [role.id, role.name])), [roles]);
  const eligibleSubordinates = useMemo(
    () => findEligibleSubordinateIds(members, memberRoleIds, roles, form.supervisorMembershipIds),
    [form.supervisorMembershipIds, memberRoleIds, members, roles],
  );

  const load = useCallback(async (isSilent = false) => {
    if (!actor) return;
    const currentCached = cacheKey ? getCachedData<SupervisionCachedData>(cacheKey) : undefined;
    if (!isSilent && !currentCached) {
      setLoading(true);
    }
    setError(null);
    try {
      const [nextRelations, nextRoles, directory] = await Promise.all([
        listSupervision(gateway, actor.companyId),
        listRoles(gateway, actor.companyId),
        listMembershipDirectory(gateway, actor.companyId),
      ]);
      const roleAssignments = directory.length
        ? await gateway.table('membership_roles').list({
            filter: { membershipId: { op: 'in', value: directory.map((entry) => entry.membership.id) } },
          })
        : [];
      const now = Date.now();
      const activeRoleAssignments = roleAssignments.filter(
        (assignment) => !assignment.expiresAt || Date.parse(assignment.expiresAt) > now,
      );
      const nextMembers = directory.map((entry) => entry.membership);
      const nextMemberRoleIds = new Map(directory.map((entry) => [
        entry.membership.id,
        activeRoleAssignments.filter((assignment) => assignment.membershipId === entry.membership.id).map((entry) => entry.roleId),
      ]));
      setRelations(nextRelations);
      setRoles(nextRoles);
      setMembers(nextMembers);
      setMemberRoleIds(nextMemberRoleIds);
      if (cacheKey) {
        setCachedData(cacheKey, {
          relations: nextRelations,
          roles: nextRoles,
          members: nextMembers,
          memberRoleIds: nextMemberRoleIds,
        });
      }
    } catch (cause) {
      if (!currentCached) {
        setError(cause instanceof Error ? cause.message : 'تعذّر تحميل علاقات الإشراف');
      }
    } finally {
      setLoading(false);
    }
  }, [actor, cacheKey, gateway]);

  useEffect(() => {
    const existing = cacheKey ? getCachedData<SupervisionCachedData>(cacheKey) : undefined;
    if (existing) {
      setRelations(existing.relations);
      setRoles(existing.roles);
      setMembers(existing.members);
      setMemberRoleIds(existing.memberRoleIds);
      setLoading(false);
      void load(true);
    } else {
      void load(false);
    }
  }, [cacheKey, load]);

  if (!can('supervision.manage')) return <ErrorAlert message="لا تملك صلاحية إدارة الإشراف." />;

  async function save() {
    if (!actor) return;
    const supervisors = form.supervisorMembershipIds;
    const subordinates = form.subordinateMembershipIds;
    if (!supervisors.length || !subordinates.length) {
      setError('اختر مشرفًا واحدًا على الأقل ومرؤوسًا واحدًا على الأقل');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await createSupervision(gateway, actor, {
        supervisorMembershipIds: supervisors,
        subordinateMembershipIds: subordinates,
        canViewTasks: form.canViewTasks,
        canAssignTasks: form.canAssignTasks,
        canApproveTasks: form.canApproveTasks,
        canViewReports: form.canViewReports,
        note: form.note,
      });
      toast.success(`تمت إضافة ${supervisors.length * subordinates.length} علاقة إشراف.`);
      setOpen(false);
      setForm({
        supervisorMembershipIds: [],
        subordinateMembershipIds: [],
        canViewTasks: true,
        canAssignTasks: false,
        canApproveTasks: false,
        canViewReports: false,
        note: '',
      });
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر حفظ العلاقة');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <PageHeader
        title="الإشراف والتسلسل الإداري"
        subtitle="علاقات إشراف مرنة وقابلة للإنهاء دون حذف التاريخ. تُستخدم في نطاق الرؤية والاعتماد الافتراضي."
        actions={
          <Button variant="primary" icon="plus" onClick={() => setOpen(true)}>
            علاقة إشراف
          </Button>
        }
      />

      {error ? <ErrorAlert message={error} /> : null}

      <Card>
        <CardHeader title={`العلاقات النشطة والسابقة (${relations.length})`} />
        {loading && relations.length === 0 ? (
          <LoadingBlock />
        ) : relations.length === 0 ? (
          <EmptyState icon="branch" title="لا علاقات إشراف" description="أضف علاقة لتحديد من يشرف على من." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>المشرف</th>
                  <th>المرؤوس</th>
                  <th>الصلاحيات</th>
                  <th>البداية</th>
                  <th>الحالة</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {relations.map((relation) => (
                  <tr key={relation.id}>
                    <td className="strong small">
                      {lookups.memberNames.get(relation.supervisorMembershipId) ?? '—'}
                    </td>
                    <td className="strong small">
                      {lookups.memberNames.get(relation.subordinateMembershipId) ?? '—'}
                    </td>
                    <td className="small">
                      <div className="row wrap" style={{ gap: 4 }}>
                        {relation.canViewTasks ? <span className="badge badge-muted">رؤية</span> : null}
                        {relation.canAssignTasks ? <span className="badge badge-muted">إسناد</span> : null}
                        {relation.canApproveTasks ? <span className="badge badge-muted">اعتماد</span> : null}
                        {relation.canViewReports ? <span className="badge badge-muted">تقارير</span> : null}
                      </div>
                    </td>
                    <td className="small">{formatDate(relation.startsAt, settings?.timeZone)}</td>
                    <td>
                      {relation.endsAt ? (
                        <span className="badge badge-muted">منتهية</span>
                      ) : (
                        <span className="badge badge-success">نشطة</span>
                      )}
                    </td>
                    <td>
                      {!relation.endsAt ? (
                        <Button size="sm" variant="ghost" icon="x" onClick={() => setEndTarget(relation)}>
                          إنهاء
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="hint">
        <Icon name="info" size={13} /> إنهاء العلاقة يحفظ تاريخها ولا يحذفها. لا يمكن للمستخدم أن يكون
        مشرفًا على نفسه.
      </div>

      <Modal
        open={open}
        title="علاقة إشراف جديدة"
        wide
        onClose={() => setOpen(false)}
        footer={
          <>
            <Button onClick={() => setOpen(false)}>إلغاء</Button>
            <Button variant="primary" loading={busy} onClick={() => void save()} icon="plus">
              إضافة
            </Button>
          </>
        }
      >
        <div className="col" style={{ gap: 12 }}>
          <SupervisionMemberPicker
            label="المشرفون"
            members={members}
            memberNames={lookups.memberNames}
            memberRoleIds={memberRoleIds}
            roleNames={roleNames}
            value={form.supervisorMembershipIds}
            excludedIds={new Set(form.subordinateMembershipIds)}
            onChange={(supervisorMembershipIds) => {
              const allowed = findEligibleSubordinateIds(members, memberRoleIds, roles, supervisorMembershipIds);
              setForm((current) => ({
                ...current,
                supervisorMembershipIds,
                subordinateMembershipIds: current.subordinateMembershipIds.filter((id) => allowed.has(id)),
              }));
            }}
            hint="ابحث بالاسم أو المسمى، ثم أضف الأشخاص كوسوم."
            emptyMessage="لا توجد أسماء مطابقة."
          />
          <SupervisionMemberPicker
            label="المرؤوسون"
            members={members}
            memberNames={lookups.memberNames}
            memberRoleIds={memberRoleIds}
            roleNames={roleNames}
            value={form.subordinateMembershipIds}
            allowedIds={eligibleSubordinates}
            excludedIds={new Set(form.supervisorMembershipIds)}
            onChange={(subordinateMembershipIds) => setForm((current) => ({ ...current, subordinateMembershipIds }))}
            hint={form.supervisorMembershipIds.length
              ? 'تظهر هنا فقط الأدوار التي سمح بها إعداد التسلسل الإداري لكل المشرفين المحددين.'
              : 'حدد مشرفًا أولًا لعرض المرؤوسين المسموح بهم.'}
            emptyMessage={form.supervisorMembershipIds.length
              ? roles.length === 0
                ? 'تعذّر تحميل الأدوار؛ حدّث الصفحة وحاول مجددًا.'
                : 'لا توجد نتائج مطابقة ضمن الأدوار المسموح بها. اضبط التسلسل من صفحة الأدوار والصلاحيات.'
              : 'حدد مشرفًا أولًا لعرض المرؤوسين المسموح بهم.'}
          />
          <div className="col" style={{ gap: 8 }}>
            <SwitchField
              label="رؤية مهام المرؤوس"
              checked={form.canViewTasks}
              onChange={(checked) => setForm((current) => ({ ...current, canViewTasks: checked }))}
            />
            <SwitchField
              label="إسناد مهام للمرؤوس"
              checked={form.canAssignTasks}
              onChange={(checked) => setForm((current) => ({ ...current, canAssignTasks: checked }))}
            />
            <SwitchField
              label="اعتماد إنجاز المرؤوس"
              checked={form.canApproveTasks}
              onChange={(checked) => setForm((current) => ({ ...current, canApproveTasks: checked }))}
            />
            <SwitchField
              label="رؤية تقارير المرؤوس"
              checked={form.canViewReports}
              onChange={(checked) => setForm((current) => ({ ...current, canViewReports: checked }))}
            />
          </div>
          <TextInput
            label="ملاحظة"
            value={form.note}
            onChange={(event) => setForm((current) => ({ ...current, note: event.target.value }))}
          />
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(endTarget)}
        title="إنهاء علاقة الإشراف"
        message="سيتوقف نطاق الإشراف فورًا، ويبقى السجل التاريخي."
        confirmLabel="إنهاء"
        danger
        onClose={() => setEndTarget(null)}
        onConfirm={async () => {
          if (!endTarget) return;
          if (!actor) return;
          try {
            await endSupervision(gateway, actor, endTarget.id);
            toast.success('تم إنهاء العلاقة.');
            setEndTarget(null);
            await load();
          } catch (cause) {
            toast.error(cause instanceof Error ? cause.message : 'تعذّر الإنهاء');
          }
        }}
      />
    </div>
  );
}
