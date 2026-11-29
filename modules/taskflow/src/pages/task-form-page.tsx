import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { useAuth, useActor } from '@/app/auth';
import { useOrgLookups } from '@/app/lookups';
import { talabiaOrg } from '@/data/supabase/talabia-bridge';
import {
  Button,
  ErrorAlert,
  LoadingBlock,
  PageHeader,
  SelectInput,
  SwitchField,
  TextArea,
  TextInput,
} from '@/components/ui';
import { Icon } from '@/components/Icons';
import { getTaskDetails, createTask, updateTask, assignTask, addStep } from '@/services/task-service';
import { registerEntityTranslation, getEntityTranslation } from '@/app/i18n';
import { todayInZone } from '@/lib/format';
import type { AssignmentMode, CompletionRule, TaskVisibility } from '@/domain/types';

interface FormState {
  title: string;
  titleEn: string;
  description: string;
  instructions: string;
  taskType: 'personal' | 'operational' | 'administrative';
  priority: 'low' | 'normal' | 'high' | 'urgent';
  categoryId: string;
  brandId: string;
  branchId: string;
  date: string;
  time: string;
  dueDate: string;
  dueTime: string;
  assignmentMode: AssignmentMode;
  completionRule: CompletionRule;
  requiresProof: boolean;
  requiresApproval: boolean;
  approverMembershipId: string;
  isPersonal: boolean;
  visibility: TaskVisibility;
  assigneeIds: string[];
  steps: string[];
}

export function TaskFormPage() {
  const { taskId } = useParams();
  const editing = Boolean(taskId);
  const navigate = useNavigate();
  const { gateway, settings, snapshot, can } = useAuth();
  const actor = useActor();
  const lookups = useOrgLookups();
  const timeZone = settings?.timeZone ?? snapshot?.companies.find((c) => c.id === snapshot.activeCompanyId)?.timeZone ?? 'Asia/Riyadh';

  const talQ = new URLSearchParams((window.location.hash.split('?')[1] || ''));
  const [form, setForm] = useState<FormState>({
    title: taskId ? '' : (talQ.get('title') || '').slice(0, 200),
    titleEn: '',
    description: taskId ? '' : (talQ.get('desc') || '').slice(0, 2000),
    instructions: '',
    taskType: 'operational',
    priority: 'normal',
    categoryId: '',
    brandId: '',
    branchId: '',
    date: todayInZone(timeZone),
    time: '09:00',
    dueDate: todayInZone(timeZone),
    dueTime: '17:00',
    assignmentMode: 'single',
    completionRule: 'each',
    requiresProof: false,
    requiresApproval: false,
    approverMembershipId: '',
    isPersonal: false,
    visibility: 'assignees',
    assigneeIds: [],
    steps: [''],
  });
  const [existingSteps, setExistingSteps] = useState<Array<{ id: string; title: string }>>([]);
  const [loading, setLoading] = useState(editing);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!editing || !taskId) return;
    let active = true;
    setLoading(true);
    void (async () => {
      try {
        const details = await getTaskDetails(gateway, taskId);
        if (!active) return;
        const task = details.task;
        setForm({
          title: task.title,
          titleEn: (task as any).titleEn || getEntityTranslation(task.id) || '',
          description: task.description ?? '',
          instructions: task.instructions ?? '',
          taskType: task.taskType,
          priority: task.priority,
          categoryId: task.categoryId,
          brandId: task.brandId ?? '',
          branchId: task.branchId ?? '',
          date: formatInTimeZone(task.startAt, timeZone, 'yyyy-MM-dd'),
          time: formatInTimeZone(task.startAt, timeZone, 'HH:mm'),
          dueDate: task.dueAt ? formatInTimeZone(task.dueAt, timeZone, 'yyyy-MM-dd') : '',
          dueTime: task.dueAt ? formatInTimeZone(task.dueAt, timeZone, 'HH:mm') : '',
          assignmentMode: task.assignmentMode,
          completionRule: task.completionRule,
          requiresProof: task.requiresProof,
          requiresApproval: task.requiresApproval,
          approverMembershipId: task.approverMembershipId ?? '',
          isPersonal: task.isPersonal,
          visibility: task.visibility,
          assigneeIds: details.assignees.map((assignee) => assignee.membershipId),
          steps: [''],
        });
        setExistingSteps(details.steps.map((step) => ({ id: step.id, title: step.title })));
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'تعذّر تحميل المهمة');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [editing, gateway, taskId, timeZone]);

  useEffect(() => {
    if (!editing && form.categoryId === '' && lookups.categories.length > 0) {
      const personalCategory = lookups.categories.find((category) => category.kind === 'personal');
      setForm((current) => ({
        ...current,
        categoryId: (form.isPersonal ? personalCategory?.id : undefined) ?? lookups.categories[0]!.id,
      }));
    }
  }, [editing, form.categoryId, form.isPersonal, lookups.categories]);

  const selectableMembers = useMemo(
    () => lookups.members.filter((member) => member.status === 'active'),
    [lookups.members],
  );
  type TalUnit = { id: string; name: string; userIds: string[] };
  const [talOrg, setTalOrg] = useState<{ departments: TalUnit[]; groups: TalUnit[] } | null>(null);
  useEffect(() => { let on = true; void talabiaOrg().then((o) => { const v = o as { departments?: TalUnit[]; groups?: TalUnit[] } | null; if (on && v && Array.isArray(v.departments) && Array.isArray(v.groups)) setTalOrg({ departments: v.departments, groups: v.groups }); }); return () => { on = false; }; }, []);
  const unitMembers = (u: TalUnit) => selectableMembers.filter((m) => u.userIds.includes(m.userId)).map((m) => m.id);
  function toggleUnit(u: TalUnit) {
    const ids = unitMembers(u);
    if (ids.length === 0) return;
    setForm((current) => {
      const all = ids.every((id) => current.assigneeIds.includes(id));
      const next = all ? current.assigneeIds.filter((id) => !ids.includes(id)) : Array.from(new Set([...current.assigneeIds, ...ids]));
      return { ...current, assigneeIds: next, assignmentMode: next.length > 1 && current.assignmentMode === 'single' ? 'group' : current.assignmentMode };
    });
  }

  const update = (patch: Partial<FormState>) => setForm((current) => ({ ...current, ...patch }));

  function toggleAssignee(membershipId: string) {
    setForm((current) => ({
      ...current,
      assigneeIds: current.assigneeIds.includes(membershipId)
        ? current.assigneeIds.filter((id) => id !== membershipId)
        : [...current.assigneeIds, membershipId],
    }));
  }

  function setPersonal(personal: boolean) {
    if (personal && (!actor || actor.isPlatformSupport || !actor.membershipId)) return;
    update({
      isPersonal: personal,
      taskType: personal ? 'personal' : 'operational',
      visibility: personal ? 'private' : 'assignees',
      assigneeIds: personal && actor?.membershipId ? [actor.membershipId] : form.assigneeIds,
      assignmentMode: personal ? 'single' : form.assignmentMode,
      categoryId:
        lookups.categories.find((category) => category.kind === (personal ? 'personal' : 'work'))?.id ??
        form.categoryId,
    });
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!actor) return;
    setError(null);
    if (form.title.trim().length < 2) return setError('عنوان المهمة مطلوب');
    if (!form.categoryId) return setError('اختر فئة للمهمة');
    if (form.assigneeIds.length === 0) return setError('اختر مسؤولًا واحدًا على الأقل');
    if (form.dueDate && form.dueDate < form.date) return setError('موعد الاستحقاق لا يمكن أن يسبق تاريخ البدء');
    if (form.requiresApproval && form.approverMembershipId === actor.membershipId) {
      return setError('لا يمكن أن تكون أنت المعتمد لنفسك. اختر معتمدًا آخر.');
    }

    setBusy(true);
    try {
      const startAt = fromZonedTime(`${form.date}T${form.time}:00`, timeZone).toISOString();
      const dueAt = form.dueDate
        ? fromZonedTime(`${form.dueDate}T${form.dueTime || '23:59'}:00`, timeZone).toISOString()
        : null;
      const base = {
        brandId: form.brandId || null,
        branchId: form.branchId || null,
        categoryId: form.categoryId,
        title: form.title.trim(),
        description: form.description.trim() || null,
        instructions: form.instructions.trim() || null,
        taskType: form.taskType,
        priority: form.priority,
        isPersonal: form.isPersonal,
        visibility: form.visibility,
        assignmentMode: form.assignmentMode,
        completionRule: form.completionRule,
        requiresProof: form.requiresProof,
        requiresApproval: form.requiresApproval,
        approverMembershipId: form.requiresApproval ? form.approverMembershipId || null : null,
        assigneeMembershipIds: form.assigneeIds,
        startAt,
        dueAt,
        localDate: form.date,
        timeZone,
      };

      if (editing && taskId) {
        await updateTask(gateway, actor, {
          taskId,
          patch: {
            brandId: base.brandId,
            branchId: base.branchId,
            categoryId: base.categoryId,
            title: base.title,
            description: base.description,
            instructions: base.instructions,
            taskType: base.taskType,
            priority: base.priority,
            visibility: base.visibility,
            completionRule: base.completionRule,
            requiresProof: base.requiresProof,
            requiresApproval: base.requiresApproval,
            approverMembershipId: base.approverMembershipId,
            startAt: base.startAt,
            dueAt: base.dueAt,
            localDate: base.localDate,
          },
        });
        registerEntityTranslation(taskId, form.titleEn.trim(), base.title);
        if (can('task.assign')) {
          await assignTask(gateway, actor, taskId, form.assigneeIds);
        }
        for (const step of form.steps.filter((entry) => entry.trim().length >= 2)) {
          const createdStep = await addStep(gateway, taskId, step, existingSteps.length);
          setExistingSteps((current) => [...current, { id: createdStep.id, title: createdStep.title }]);
        }
        navigate(`/tasks/${taskId}`);
      } else {
        const created = await createTask(gateway, actor, {
          task: base,
          steps: form.steps.map((step) => step.trim()).filter((step) => step.length >= 2),
        });
        registerEntityTranslation(created.id, form.titleEn.trim(), base.title);
        navigate(`/tasks/${created.id}`);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر حفظ المهمة');
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <LoadingBlock label="جارٍ تحميل المهمة…" />;

  return (
    <div className="page">
      <PageHeader
        title={editing ? 'تعديل المهمة' : 'مهمة جديدة'}
        subtitle="حدّد التفاصيل والمسؤولين وقواعد الإنجاز والاعتماد. يمكن تعديل القالب لاحقًا دون التأثير على النسخ المنفذة."
        actions={
          <Button icon="arrow-right" onClick={() => navigate(editing && taskId ? `/tasks/${taskId}` : '/')}>
            رجوع
          </Button>
        }
      />

      {error ? <ErrorAlert message={error} /> : null}

      <form onSubmit={submit} className="col" style={{ gap: 18 }}>
        <div className="card">
          <div className="card-header">
            <h2>التفاصيل الأساسية</h2>
          </div>
          <div className="card-body form-grid">
            <TextInput
              className="full"
              label="عنوان المهمة"
              required
              value={form.title}
              onChange={(event) => update({ title: event.target.value })}
              placeholder="مثال: جرد المخزون الأسبوعي"
              maxLength={200}
            />
            <TextInput
              className="full"
              label="عنوان المهمة بالإنجليزي (اختياري / Task Title EN)"
              dir="ltr"
              placeholder="e.g. Weekly Inventory Audit"
              value={form.titleEn}
              onChange={(event) => update({ titleEn: event.target.value })}
              maxLength={200}
            />
            <TextArea
              className="full"
              label="الوصف"
              value={form.description}
              onChange={(event) => update({ description: event.target.value })}
              placeholder="ما المطلوب تنفيذه؟"
            />
            <TextArea
              className="full"
              label="تعليمات التنفيذ"
              value={form.instructions}
              onChange={(event) => update({ instructions: event.target.value })}
              placeholder="خطوات أو معايير القبول التي تظهر للمنفّذ"
            />
            <SelectInput
              label="النوع"
              value={form.taskType}
              onChange={(event) => update({ taskType: event.target.value as FormState['taskType'] })}
            >
              <option value="operational">تشغيلية</option>
              <option value="administrative">إدارية</option>
              <option value="personal">شخصية</option>
            </SelectInput>
            <SelectInput
              label="الأولوية"
              value={form.priority}
              onChange={(event) => update({ priority: event.target.value as FormState['priority'] })}
            >
              <option value="low">منخفضة</option>
              <option value="normal">عادية</option>
              <option value="high">عالية</option>
              <option value="urgent">عاجلة</option>
            </SelectInput>
            <SelectInput
              label="الفئة"
              required
              value={form.categoryId}
              onChange={(event) => update({ categoryId: event.target.value })}
            >
              <option value="">اختر فئة</option>
              {lookups.categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </SelectInput>
            <SelectInput
              label="العلامة التجارية"
              value={form.brandId}
              onChange={(event) => update({ brandId: event.target.value })}
            >
              <option value="">بدون علامة</option>
              {lookups.brands.map((brand) => (
                <option key={brand.id} value={brand.id}>
                  {brand.name}
                </option>
              ))}
            </SelectInput>
            <SelectInput
              label="الفرع"
              value={form.branchId}
              onChange={(event) => update({ branchId: event.target.value })}
            >
              <option value="">بدون فرع</option>
              {lookups.branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </SelectInput>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h2>التوقيت</h2>
            <span className="tiny muted">المنطقة الزمنية: {timeZone}</span>
          </div>
          <div className="card-body form-grid">
            <TextInput
              label="تاريخ البدء"
              type="date"
              required
              value={form.date}
              onChange={(event) => update({ date: event.target.value })}
            />
            <TextInput
              label="وقت البدء"
              type="time"
              required
              value={form.time}
              onChange={(event) => update({ time: event.target.value })}
            />
            <TextInput
              label="تاريخ الاستحقاق"
              type="date"
              value={form.dueDate}
              onChange={(event) => update({ dueDate: event.target.value })}
            />
            <TextInput
              label="وقت الاستحقاق"
              type="time"
              value={form.dueTime}
              onChange={(event) => update({ dueTime: event.target.value })}
            />
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h2>الإسناد والإنجاز</h2>
          </div>
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="form-grid">
              <SelectInput
                label="طريقة الإسناد"
                value={form.assignmentMode}
                onChange={(event) => update({ assignmentMode: event.target.value as AssignmentMode })}
              >
                <option value="single">شخص واحد</option>
                <option value="multi">عدة أشخاص</option>
                <option value="group">مجموعة</option>
                <option value="scope">كل نطاق محدد</option>
              </SelectInput>
              <SelectInput
                label="قاعدة الإنجاز"
                value={form.completionRule}
                onChange={(event) => update({ completionRule: event.target.value as CompletionRule })}
                hint="each = إنجاز كل مسؤول، any = يكفي أحدهم."
              >
                <option value="each">إنجاز كل مسؤول</option>
                <option value="any">إنجاز أي مسؤول</option>
                <option value="each_with_approval">كل مسؤول + اعتماد</option>
                <option value="any_with_approval">أي مسؤول + اعتماد</option>
              </SelectInput>
            </div>

            {talOrg && !form.isPersonal && talOrg.departments.length + talOrg.groups.length > 0 ? (
              <div className="field" data-tal-units="">
                <span className="label">إسناد إلى قسم أو مجموعة</span>
                <div className="row wrap" style={{ gap: 8 }}>
                  {[...talOrg.departments.map((u) => ({ u, k: 'قسم' })), ...talOrg.groups.map((u) => ({ u, k: 'مجموعة' }))].map(({ u, k }) => {
                    const ids = unitMembers(u);
                    const on = ids.length > 0 && ids.every((id) => form.assigneeIds.includes(id));
                    const missing = u.userIds.length - ids.length;
                    return (
                      <Button key={k + u.id} type="button" size="sm" variant={on ? 'primary' : 'outline'} data-tal-unit={u.id} aria-pressed={on} disabled={ids.length === 0} title={missing > 0 ? `${missing} بلا حساب في المهام` : undefined} onClick={() => toggleUnit(u)}>
                        {k} {u.name} · {ids.length}
                      </Button>
                    );
                  })}
                </div>
                <span className="hint">يُضاف كل من في القسم أو المجموعة وله حساب في المهام، ويمكن إزالة أي منهم من القائمة أدناه.</span>
              </div>
            ) : null}

            <div className="field">
              <span className="label">المسؤولون</span>
              <div
                className="row wrap"
                style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 10, maxHeight: 220, overflow: 'auto' }}
              >
                {selectableMembers.length === 0 ? (
                  <span className="hint">لا يوجد أعضاء فعّلهم مسؤول المنشأة بعد.</span>
                ) : null}
                {selectableMembers.map((member) => (
                  <label key={member.id} className="check" style={{ minWidth: 170 }}>
                    <input
                      type="checkbox"
                      checked={form.assigneeIds.includes(member.id)}
                      onChange={() => toggleAssignee(member.id)}
                    />
                    <span>
                      {lookups.memberNames.get(member.id) ?? member.id.slice(0, 8)}
                      {member.id === actor?.membershipId ? ' (أنت)' : ''}
                    </span>
                  </label>
                ))}
              </div>
              <span className="hint">
                <Icon name="info" size={12} /> إسناد مهمة شخصية لغيرك يتطلب صلاحية «مشاركة المهام
                الشخصية» المنفصلة، ويُسجَّل في التدقيق.
              </span>
            </div>

            <div className="form-grid">
              <div className="col" style={{ gap: 10 }}>
                <SwitchField
                  label="تتطلب إثبات إنجاز"
                  hint="صورة أو مستند أو ملاحظة إثبات قبل الإكمال."
                  checked={form.requiresProof}
                  onChange={(checked) => update({ requiresProof: checked })}
                />
                <SwitchField
                  label="تتطلب اعتمادًا بعد الإنجاز"
                  hint="تُغلق المهمة نهائيًا بعد قرار المعتمد."
                  checked={form.requiresApproval}
                  onChange={(checked) => update({ requiresApproval: checked })}
                />
                <SwitchField
                  label="مهمة شخصية خاصة"
                  hint="مرئية لك فقط افتراضيًا، ولا تدخل تقارير المنشأة."
                  checked={form.isPersonal}
                  onChange={(checked) => setPersonal(checked)}
                />
              </div>
              <div className="col" style={{ gap: 10 }}>
                <SelectInput
                  label="المعتمد"
                  value={form.approverMembershipId}
                  onChange={(event) => update({ approverMembershipId: event.target.value })}
                  hint="لا يُسمح باعتماد المنفّذ لإنجازه بنفسه."
                  disabled={!form.requiresApproval}
                >
                  <option value="">يحدده الخادم من سلسلة الإشراف</option>
                  {selectableMembers
                    .filter((member) => member.id !== actor?.membershipId)
                    .map((member) => (
                      <option key={member.id} value={member.id}>
                        {lookups.memberNames.get(member.id) ?? member.id.slice(0, 8)}
                      </option>
                    ))}
                </SelectInput>
                <SelectInput
                  label="الرؤية"
                  value={form.visibility}
                  onChange={(event) => update({ visibility: event.target.value as TaskVisibility })}
                >
                  <option value="private">خاصة</option>
                  <option value="assignees">للمسند إليهم</option>
                  <option value="company">للمنشأة</option>
                </SelectInput>
              </div>
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h2>خطوات التنفيذ</h2>
            <Button
              type="button"
              size="sm"
              icon="plus"
              onClick={() => update({ steps: [...form.steps, ''] })}
            >
              إضافة خطوة
            </Button>
          </div>
          <div className="card-body col">
            {existingSteps.map((step) => (
              <div key={step.id} className="row small muted">
                <Icon name="check" size={14} /> {step.title}
              </div>
            ))}
            {form.steps.map((step, index) => (
              <div key={index} className="row">
                <TextInput
                  className="grow"
                  aria-label={`خطوة ${index + 1}`}
                  value={step}
                  placeholder={`الخطوة ${index + 1}`}
                  onChange={(event) => {
                    const next = [...form.steps];
                    next[index] = event.target.value;
                    update({ steps: next });
                  }}
                />
                {form.steps.length > 1 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    icon="trash"
                    aria-label="حذف الخطوة"
                    onClick={() => update({ steps: form.steps.filter((_, position) => position !== index) })}
                  />
                ) : null}
              </div>
            ))}
            <span className="hint">يمكن للمنفّذ تعليم الخطوات كمكتملة أثناء التنفيذ.</span>
          </div>
        </div>

        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button type="button" onClick={() => navigate(-1)}>
            إلغاء
          </Button>
          <Button type="submit" variant="primary" loading={busy} icon="check">
            {editing ? 'حفظ التعديلات' : 'إنشاء المهمة'}
          </Button>
        </div>
      </form>
    </div>
  );
}
