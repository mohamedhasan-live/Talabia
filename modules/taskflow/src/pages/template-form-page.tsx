import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth, useActor } from '@/app/auth';
import { useOrgLookups } from '@/app/lookups';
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
import { toUserMessage } from '@/domain/errors';
import { createTemplate, getTemplate, saveTemplateChecklistSteps, updateTemplate, type TemplateInput } from '@/services/template-service';
import { registerEntityTranslation, getEntityTranslation } from '@/app/i18n';
import { DEFAULT_RECURRENCE, describeRule, getAvailableRoundTimes, normalizeRule, WEEKDAY_LABELS } from '@/domain/recurrence';
import { SETTING_KEYS, type TemplateChecklistStepDef } from '@/domain/settings';
import { todayInZone } from '@/lib/format';
import type { AssignmentMode, CompletionRule, RecurrenceFrequency, RecurrenceRule, RecurrenceWindow, TaskTemplate, TaskVisibility } from '@/domain/types';

const EMPTY_FORM: TemplateInput = {
  title: '',
  titleEn: '',
  description: null,
  instructions: null,
  taskType: 'operational',
  priority: 'normal',
  branchId: null,
  brandId: null,
  categoryId: '',
  recurrence: DEFAULT_RECURRENCE,
  startDate: '',
  startTime: '08:00',
  durationMinutes: 60,
  timeZone: 'Asia/Riyadh',
  assignmentMode: 'single',
  completionRule: 'each',
  assigneeMembershipIds: [],
  requiresProof: false,
  requiresApproval: false,
  approverMembershipId: null,
  isPersonal: false,
  visibility: 'assignees',
};

export function TemplateFormPage() {
  const { templateId } = useParams();
  const editing = Boolean(templateId);
  const navigate = useNavigate();
  const { gateway, settings, can, refresh } = useAuth();
  const actor = useActor();
  const lookups = useOrgLookups();
  const timeZone = settings?.timeZone ?? 'Asia/Riyadh';
  const [form, setForm] = useState<TemplateInput>({
    ...EMPTY_FORM,
    startDate: todayInZone(timeZone),
    timeZone: timeZone as TemplateInput['timeZone'],
  });
  const [rule, setRule] = useState<RecurrenceRule>(DEFAULT_RECURRENCE);
  const [excludeText, setExcludeText] = useState('');
  const [checklistSteps, setChecklistSteps] = useState<TemplateChecklistStepDef[]>([]);
  const [editingStepIndex, setEditingStepIndex] = useState<number | null>(null);
  const [editingStepTitle, setEditingStepTitle] = useState('');
  const [newStepTitle, setNewStepTitle] = useState('');
  const [newStepRequired, setNewStepRequired] = useState(true);
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkRequired, setBulkRequired] = useState(true);
  const [stepScope, setStepScope] = useState<'all' | 'custom'>('all');
  const [selectedTimes, setSelectedTimes] = useState<string[]>([]);
  const [loading, setLoading] = useState(editing);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [generatedThrough, setGeneratedThrough] = useState<string | null>(null);
  const templateChecklistsEnabled = settings?.operationalFeatures.templateChecklistsEnabled !== false;

  useEffect(() => {
    if (!editing || !templateId) return;
    let active = true;
    setLoading(true);
    void (async () => {
      try {
        const template: TaskTemplate = await getTemplate(gateway, templateId);
        if (!active) return;
        setForm({
          title: template.title,
          titleEn: template.titleEn ?? getEntityTranslation(template.id) ?? '',
          description: template.description,
          instructions: template.instructions,
          taskType: template.taskType,
          priority: template.priority,
          branchId: template.branchId,
          brandId: template.brandId,
          categoryId: template.categoryId,
          recurrence: template.recurrence,
          startDate: template.startDate,
          startTime: template.startTime ? template.startTime.slice(0, 5) : '08:00',
          durationMinutes: template.durationMinutes,
          timeZone: template.timeZone,
          assignmentMode: template.assignmentMode,
          completionRule: template.completionRule,
          assigneeMembershipIds: template.assigneeScope.membershipIds,
          requiresProof: template.requiresProof,
          requiresApproval: template.requiresApproval,
          approverMembershipId: template.approverMembershipId,
          isPersonal: template.isPersonal,
          visibility: template.visibility,
        });
        setRule(template.recurrence);
        setExcludeText(template.recurrence.excludeDates.join('\n'));
        setGeneratedThrough(template.generatedThrough);
        let steps = settings?.templateChecklists?.[template.id] ?? [];
        if (steps.length === 0) {
          try {
            const rows = await gateway.table('settings').list({
              filter: {
                scopeType: { op: 'eq', value: 'company' },
                scopeId: { op: 'eq', value: template.companyId },
                key: { op: 'eq', value: SETTING_KEYS.templateChecklists },
              },
            });
            const map = (rows[0]?.value as Record<string, TemplateChecklistStepDef[]> | undefined) ?? {};
            if (map[template.id]?.length) {
              steps = map[template.id];
            }
          } catch {}
        }
        setChecklistSteps(steps);
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'تعذّر تحميل القالب');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [editing, gateway, templateId]);

  useEffect(() => {
    if (!editing && !form.categoryId && lookups.categories.length > 0) {
      setForm((current) => ({
        ...current,
        categoryId:
          lookups.categories.find((category) => category.kind === (current.isPersonal ? 'personal' : 'work'))?.id ??
          lookups.categories[0]!.id,
      }));
    }
  }, [editing, form.categoryId, form.isPersonal, lookups.categories]);

  function update(patch: Partial<TemplateInput>) {
    setForm((current) => ({ ...current, ...patch }));
  }

  function updateRule(patch: Partial<RecurrenceRule>) {
    setRule((current) => normalizeRule({ ...current, ...patch }));
  }

  function patchWindow(index: number, patch: Partial<RecurrenceWindow>) {
    const windows = [...(rule.windows ?? [])];
    const current = windows[index];
    if (!current) return;
    windows[index] = { ...current, ...patch };
    updateRule({ windows });
  }

  function moveStepUp(idx: number) {
    if (idx <= 0) return;
    setChecklistSteps((prev) => {
      const next = [...prev];
      const item = next[idx]!;
      next[idx] = next[idx - 1]!;
      next[idx - 1] = item;
      return next;
    });
    if (editingStepIndex === idx) setEditingStepIndex(idx - 1);
    else if (editingStepIndex === idx - 1) setEditingStepIndex(idx);
  }

  function moveStepDown(idx: number) {
    if (idx >= checklistSteps.length - 1) return;
    setChecklistSteps((prev) => {
      const next = [...prev];
      const item = next[idx]!;
      next[idx] = next[idx + 1]!;
      next[idx + 1] = item;
      return next;
    });
    if (editingStepIndex === idx) setEditingStepIndex(idx + 1);
    else if (editingStepIndex === idx + 1) setEditingStepIndex(idx);
  }

  function startEditingStep(idx: number) {
    setEditingStepIndex(idx);
    setEditingStepTitle(checklistSteps[idx]?.title ?? '');
  }

  function saveEditingStep(idx: number) {
    const clean = editingStepTitle.trim();
    if (!clean) return;
    setChecklistSteps((prev) => {
      const next = [...prev];
      if (next[idx]) {
        next[idx] = { ...next[idx]!, title: clean };
      }
      return next;
    });
    setEditingStepIndex(null);
    setEditingStepTitle('');
  }

  function cancelEditingStep() {
    setEditingStepIndex(null);
    setEditingStepTitle('');
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!actor) return;
    setError(null);
    if (form.title.trim().length < 2) return setError('عنوان القالب مطلوب');
    if (!form.categoryId) return setError('اختر فئة للقالب');
    if (form.assignmentMode !== 'scope' && form.assigneeMembershipIds.length === 0) {
      return setError('اختر مسؤولًا واحدًا على الأقل، أو استخدم الإسناد حسب النطاق.');
    }
    const excludeDates = excludeText
      .split(/[\n,]+/)
      .map((entry) => entry.trim())
      .filter((entry) => /^\d{4}-\d{2}-\d{2}$/.test(entry));
    const nextRule: RecurrenceRule = normalizeRule({ ...rule, excludeDates });
    const payload: TemplateInput = {
      ...form,
      title: form.title.trim(),
      titleEn: form.titleEn?.trim() || null,
      description: form.description?.trim() || null,
      instructions: form.instructions?.trim() || null,
      recurrence: nextRule,
      timeZone: timeZone as TemplateInput['timeZone'],
      approverMembershipId: form.requiresApproval ? form.approverMembershipId : null,
    };
    setBusy(true);
    try {
      let savedTemplateId = templateId ?? '';
      if (editing && templateId) {
        await updateTemplate(gateway, actor, templateId, payload);
      } else {
        const created = await createTemplate(gateway, actor, payload);
        savedTemplateId = created.id;
      }
      if (savedTemplateId) {
        registerEntityTranslation(savedTemplateId, form.titleEn?.trim() || '', form.title.trim());
      }
      if (templateChecklistsEnabled && savedTemplateId) {
        await saveTemplateChecklistSteps(
          gateway,
          actor.companyId,
          actor.userId,
          savedTemplateId,
          checklistSteps,
        );
        await refresh();
      }
      navigate('/templates');
    } catch (cause) {
      setError(toUserMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  if (!can('task.template.manage')) return <ErrorAlert message="لا تملك صلاحية إدارة القوالب." />;
  if (loading) return <LoadingBlock label="جارٍ تحميل القالب…" />;

  return (
    <div className="page">
      <PageHeader
        title={editing ? 'تعديل القالب' : 'قالب تكرار جديد'}
        subtitle="التعديل يطبق على المواعيد التي لم تُولَّد بعد. النسخ السابقة تحتفظ ببياناتها وسجلها."
        actions={
          <Button icon="arrow-right" onClick={() => navigate('/templates')}>
            رجوع
          </Button>
        }
      />

      {error ? <ErrorAlert message={error} /> : null}
      {generatedThrough ? (
        <div className="hint">
          <Icon name="info" size={13} /> وُلّدت نسخ حتى {generatedThrough}. تغيير تاريخ البدء أو القاعدة
          لا يُعيد توليد الماضي؛ يُمنع التكرار عبر occurrenceKey.
        </div>
      ) : null}

      <form onSubmit={submit} className="col" style={{ gap: 18 }}>
        <div className="card">
          <div className="card-header">
            <h2>بيانات القالب</h2>
          </div>
          <div className="card-body form-grid">
            <TextInput
              className="full"
              label="العنوان"
              required
              value={form.title}
              onChange={(event) => update({ title: event.target.value })}
              maxLength={200}
            />
            <TextInput
              className="full"
              label="العنوان بالإنجليزي (اختياري / Title EN)"
              dir="ltr"
              placeholder="e.g. Periodic Branch Cleaning"
              value={form.titleEn ?? ''}
              onChange={(event) => update({ titleEn: event.target.value })}
              maxLength={200}
            />
            <TextArea
              className="full"
              label="الوصف"
              value={form.description ?? ''}
              onChange={(event) => update({ description: event.target.value })}
            />
            <TextArea
              className="full"
              label="تعليمات التنفيذ"
              value={form.instructions ?? ''}
              onChange={(event) => update({ instructions: event.target.value })}
            />
            <SelectInput
              label="النوع"
              value={form.taskType}
              onChange={(event) => update({ taskType: event.target.value as TemplateInput['taskType'] })}
            >
              <option value="operational">تشغيلية</option>
              <option value="administrative">إدارية</option>
              <option value="personal">شخصية</option>
            </SelectInput>
            <SelectInput
              label="الأولوية"
              value={form.priority}
              onChange={(event) => update({ priority: event.target.value as TemplateInput['priority'] })}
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
              label="العلامة"
              value={form.brandId ?? ''}
              onChange={(event) => update({ brandId: event.target.value || null })}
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
              value={form.branchId ?? ''}
              onChange={(event) => update({ branchId: event.target.value || null })}
            >
              <option value="">بدون فرع</option>
              {lookups.branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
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

        <div className="card">
          <div className="card-header">
            <h2>الجدول الزمني</h2>
            <BadgePreview rule={rule} />
          </div>
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="form-grid">
              <SelectInput
                label="التكرار"
                value={rule.frequency}
                onChange={(event) => {
                  const frequency = event.target.value as RecurrenceFrequency;
                  updateRule({ frequency });
                  if (frequency === 'flexible') {
                    update({
                      assignmentMode: 'group',
                      completionRule: form.requiresApproval ? 'any_with_approval' : 'any',
                    });
                  }
                }}
              >
                <option value="once">مرة واحدة</option>
                <option value="daily">يوميًا</option>
                <option value="weekly">أسبوعيًا (أيام محددة)</option>
                <option value="interval_days">كل عدد من الأيام</option>
                <option value="interval_weeks">كل عدد من الأسابيع</option>
                <option value="monthly_day">شهريًا (يوم محدد)</option>
                <option value="custom">جدول مخصص</option>
                <option value="flexible">جدول مرن داخل اليوم</option>
              </SelectInput>
              <TextInput
                label="تاريخ البدء"
                type="date"
                required
                value={form.startDate}
                onChange={(event) => update({ startDate: event.target.value })}
              />
              {rule.frequency !== 'flexible' ? (
                <TextInput
                  label="وقت البدء"
                  type="time"
                  required
                  value={form.startTime}
                  onChange={(event) => update({ startTime: event.target.value })}
                />
              ) : (
                <p className="hint full" style={{ margin: 0 }}>
                  أوقات الجولات تضبطها في الفترات أدناه، وكل جولة تُنشأ كمهمة مستقلة.
                </p>
              )}
              <TextInput
                label="مدة التنفيذ (دقيقة)"
                type="number"
                min={0}
                max={1440}
                value={form.durationMinutes}
                onChange={(event) => update({ durationMinutes: Number(event.target.value) })}
              />
              <TextInput
                label="ينتهي في (تاريخ)"
                type="date"
                value={rule.untilDate ?? ''}
                onChange={(event) => updateRule({ untilDate: event.target.value || null })}
                hint="اتركه فارغًا للاستمرار."
              />
              <TextInput
                label="حد مرات التكرار"
                type="number"
                min={1}
                value={rule.maxOccurrences ?? ''}
                onChange={(event) =>
                  updateRule({ maxOccurrences: event.target.value ? Number(event.target.value) : null })
                }
                hint="اتركه فارغًا بلا حد."
              />
            </div>

            {rule.frequency === 'interval_days' ||
            rule.frequency === 'interval_weeks' ||
            rule.frequency === 'custom' ? (
              <TextInput
                label={
                  rule.frequency === 'interval_days'
                    ? 'كل كم يوم؟'
                    : rule.frequency === 'interval_weeks'
                      ? 'كل كم أسبوع؟'
                      : 'كل كم يوم (اختياري للجدول المخصص)'
                }
                type="number"
                min={1}
                value={rule.interval}
                onChange={(event) => updateRule({ interval: Math.max(1, Number(event.target.value)) })}
              />
            ) : null}

            {rule.frequency === 'weekly' ||
            rule.frequency === 'interval_weeks' ||
            rule.frequency === 'custom' ? (
              <div className="field">
                <span className="label">أيام الأسبوع</span>
                <div className="row wrap">
                  {WEEKDAY_LABELS.map((label, index) => (
                    <label key={label} className="check" style={{ minWidth: 92 }}>
                      <input
                        type="checkbox"
                        checked={rule.weekdays.includes(index)}
                        onChange={(event) =>
                          updateRule({
                            weekdays: event.target.checked
                              ? [...rule.weekdays, index]
                              : rule.weekdays.filter((day) => day !== index),
                          })
                        }
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </div>
            ) : null}

            {rule.frequency === 'flexible' ? (
              <div className="col" style={{ gap: 12 }}>
                <div className="row spread wrap">
                  <div>
                    <div className="strong">ارسم فترات الجولات</div>
                    <div className="tiny muted">وقت النهاية غير شامل؛ لا تُنشأ جولة عند لحظة الإغلاق.</div>
                  </div>
                  <Button type="button" size="sm" icon="plus" onClick={() => updateRule({
                    windows: [...(rule.windows ?? []), {
                      weekdays: [0, 1, 2, 3, 4, 5, 6],
                      startTime: '08:30',
                      endTime: '23:00',
                      intervalMinutes: 60,
                    }],
                  })}>
                    إضافة فترة
                  </Button>
                </div>
                {(rule.windows ?? []).map((window, index) => (
                  <div className="card" key={`window-${index}`}>
                    <div className="card-header row spread">
                      <h3 style={{ margin: 0 }}>الفترة {index + 1}</h3>
                      <Button type="button" size="sm" variant="danger" icon="trash" onClick={() => updateRule({
                        windows: (rule.windows ?? []).filter((_, i) => i !== index),
                      })}>
                        حذف الفترة
                      </Button>
                    </div>
                    <div className="card-body col" style={{ gap: 12 }}>
                      <div className="field">
                        <span className="label">أيام تشغيل هذه الفترة</span>
                        <div className="row wrap">
                          {WEEKDAY_LABELS.map((label, day) => (
                            <label key={label} className="check" style={{ minWidth: 88 }}>
                              <input
                                type="checkbox"
                                checked={window.weekdays.includes(day)}
                                onChange={(event) => patchWindow(index, {
                                  weekdays: [...new Set(event.target.checked
                                    ? [...window.weekdays, day]
                                    : window.weekdays.filter((value) => value !== day))].sort(),
                                })}
                              />
                              <span>{label}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                      <div className="form-grid">
                        <TextInput label="من الساعة" type="time" value={window.startTime}
                          onChange={(event) => patchWindow(index, { startTime: event.target.value })} />
                        <TextInput label="حتى الساعة (غير شاملة؛ 00:00 = منتصف الليل)" type="time" value={window.endTime}
                          onChange={(event) => patchWindow(index, { endTime: event.target.value })} />
                        <TextInput label="جولة كل (دقيقة)" type="number" min={1} max={1440} value={window.intervalMinutes}
                          onChange={(event) => patchWindow(index, { intervalMinutes: Math.max(1, Number(event.target.value) || 1) })} />
                      </div>
                      <div className="hint">إذا كان وقت النهاية أسبق من البداية، تُحسب الفترة ممتدة إلى اليوم التالي. وقت النهاية نفسه غير مشمول.</div>
                    </div>
                  </div>
                ))}
                {(rule.windows ?? []).length === 0 ? (
                  <div className="hint">أضف فترة، ثم اختر أيامها وساعاتها والفاصل بين الجولات.</div>
                ) : null}
              </div>
            ) : null}

            {rule.frequency === 'monthly_day' || rule.frequency === 'custom' ? (
              <TextInput
                label="يوم الشهر (1-31)"
                type="number"
                min={1}
                max={31}
                value={rule.monthDay ?? ''}
                onChange={(event) =>
                  updateRule({ monthDay: event.target.value ? Number(event.target.value) : null })
                }
              />
            ) : null}

            <TextArea
              label="تواريخ مستثناة"
              value={excludeText}
              onChange={(event) => setExcludeText(event.target.value)}
              placeholder="تاريخ في كل سطر، مثل 2026-01-01"
              hint="تُستثنى هذه التواريخ من التوليد (عطلات أو مناسبات)."
            />
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h2>الإسناد والإنجاز</h2>
          </div>
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="form-grid">
              <SelectInput
                label="طريقة الإسناد"
                value={form.assignmentMode}
                onChange={(event) => update({ assignmentMode: event.target.value as AssignmentMode })}
                hint="scope = كل من يخدم في الفرع/العلامة أو تحت إشرافك."
              >
                <option value="single">شخص واحد</option>
                <option value="multi">عدة أشخاص</option>
                <option value="group">مجموعة</option>
                <option value="scope">حسب النطاق</option>
              </SelectInput>
              <SelectInput
                label="قاعدة الإنجاز"
                value={form.completionRule}
                onChange={(event) => {
                  const selected = event.target.value as CompletionRule;
                  const requiresApproval = selected.endsWith('with_approval') || form.requiresApproval;
                  const isAny = selected.startsWith('any');
                  update({
                    requiresApproval,
                    completionRule: isAny
                      ? requiresApproval ? 'any_with_approval' : 'any'
                      : requiresApproval ? 'each_with_approval' : 'each',
                  });
                }}
                hint={form.completionRule.startsWith('any')
                  ? 'أول مسؤول يُكمل الجولة يُنهيها للجميع.'
                  : 'يجب على كل مسؤول إكمال الجولة قبل إغلاقها.'}
              >
                <option value="each">كل مسؤول</option>
                <option value="any">أي مسؤول</option>
                <option value="each_with_approval">كل مسؤول + اعتماد</option>
                <option value="any_with_approval">أي مسؤول + اعتماد</option>
              </SelectInput>
            </div>

            <div className="field">
              <span className="label">المسؤولون</span>
              <div
                className="row wrap"
                style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 10, maxHeight: 220, overflow: 'auto' }}
              >
                {lookups.members.map((member) => (
                  <label key={member.id} className="check" style={{ minWidth: 170 }}>
                    <input
                      type="checkbox"
                      checked={form.assigneeMembershipIds.includes(member.id)}
                      onChange={(event) =>
                        update({
                          assigneeMembershipIds: event.target.checked
                            ? [...form.assigneeMembershipIds, member.id]
                            : form.assigneeMembershipIds.filter((id) => id !== member.id),
                        })
                      }
                    />
                    <span>{lookups.memberNames.get(member.id) ?? member.id.slice(0, 8)}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="form-grid">
              <div className="col" style={{ gap: 10 }}>
                <SwitchField
                  label="تتطلب إثبات إنجاز"
                  checked={form.requiresProof}
                  onChange={(checked) => update({ requiresProof: checked })}
                />
                <SwitchField
                  label="تتطلب اعتمادًا"
                  checked={form.requiresApproval}
                  onChange={(checked) => update({
                    requiresApproval: checked,
                    completionRule: checked
                      ? form.completionRule.startsWith('any') ? 'any_with_approval' : 'each_with_approval'
                      : form.completionRule.startsWith('any') ? 'any' : 'each',
                  })}
                />
                <SwitchField
                  label="قالب شخصي"
                  checked={form.isPersonal}
                  onChange={(checked) => update({ isPersonal: checked })}
                />
              </div>
              <SelectInput
                label="المعتمد"
                value={form.approverMembershipId ?? ''}
                onChange={(event) => update({ approverMembershipId: event.target.value || null })}
                disabled={!form.requiresApproval}
                hint="اتركه فارغًا ليحدده الخادم من سلسلة الإشراف."
              >
                <option value="">حسب سلسلة الإشراف</option>
                {lookups.members
                  .filter((member) => member.id !== actor?.membershipId)
                  .map((member) => (
                    <option key={member.id} value={member.id}>
                      {lookups.memberNames.get(member.id) ?? member.id.slice(0, 8)}
                    </option>
                  ))}
              </SelectInput>
            </div>
          </div>
        </div>

        {templateChecklistsEnabled ? (() => {
          const availableRoundTimes = getAvailableRoundTimes(rule, form.startTime);

          return (
            <div className="card">
              <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <h2>قائمة الفحص المتكررة (Checklist لكل جولة)</h2>
                <div className="row" style={{ gap: 8 }}>
                  <Button
                    type="button"
                    size="sm"
                    variant={bulkMode ? 'primary' : 'ghost'}
                    icon="list"
                    onClick={() => setBulkMode(!bulkMode)}
                  >
                    {bulkMode ? 'إلغاء اللصق الجماعي' : '📋 لصق مهام متعددة دفعة واحدة'}
                  </Button>
                  {checklistSteps.length > 0 ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      icon="trash"
                      onClick={() => {
                        if (window.confirm('هل تريد مسح جميع الخطوات المضافة أدناه؟')) {
                          setChecklistSteps([]);
                        }
                      }}
                    >
                      مسح الكل ({checklistSteps.length})
                    </Button>
                  ) : null}
                </div>
              </div>
              <div className="card-body col" style={{ gap: 14 }}>
                <p className="small muted" style={{ margin: 0 }}>
                  أضف خطوات فحص فرعية؛ يمكنك تطبيق الخطوة على <strong>جميع الجولات</strong> أو تخصيصها <strong>لمواعيد وجولات محددة فقط</strong>.
                </p>

                {/* خيار تحديد نطاق التطبيق (عام لكل الجولات أو تخصيص لمواعيد معينة) */}
                <div className="col" style={{ gap: 8 }}>
                  <div className="row wrap" style={{ gap: 14, alignItems: 'center' }}>
                    <span className="small strong" style={{ color: 'var(--text)' }}>
                      نطاق تطبيق الخطوات:
                    </span>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', margin: 0 }}>
                      <input
                        type="radio"
                        name="stepScope"
                        checked={stepScope === 'all'}
                        onChange={() => setStepScope('all')}
                      />
                      <span className="small">🔵 كل الجولات (تظهر في جميع المواعيد)</span>
                    </label>
                    {availableRoundTimes.length > 1 ? (
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', margin: 0 }}>
                        <input
                          type="radio"
                          name="stepScope"
                          checked={stepScope === 'custom'}
                          onChange={() => setStepScope('custom')}
                        />
                        <span className="small">
                          🕒 تخصيص لمواعيد محددة {selectedTimes.length > 0 ? `(${selectedTimes.length} جولة)` : ''}
                        </span>
                      </label>
                    ) : null}
                  </div>

                  {stepScope === 'custom' && availableRoundTimes.length > 1 ? (
                    <div
                      className="col"
                      style={{
                        gap: 8,
                        marginTop: 4,
                        padding: '10px 12px',
                        borderRadius: 8,
                        background: 'rgba(234, 179, 8, 0.06)',
                        border: '1px solid rgba(234, 179, 8, 0.25)',
                      }}
                    >
                      <div className="row wrap" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <span className="tiny strong" style={{ color: '#eab308' }}>
                          اختر مواعيد الجولات التي ترغب بتطبيق الخطوة عليها:
                        </span>
                        <div className="row wrap" style={{ gap: 6 }}>
                          <button
                            type="button"
                            className="card-mini-btn"
                            style={{ fontSize: 11, padding: '2px 8px' }}
                            onClick={() => setSelectedTimes([...availableRoundTimes])}
                          >
                            تحديد الكل
                          </button>
                          {availableRoundTimes.length > 0 ? (
                            <button
                              type="button"
                              className="card-mini-btn"
                              style={{ fontSize: 11, padding: '2px 8px' }}
                              onClick={() => setSelectedTimes([availableRoundTimes[0]!])}
                            >
                              أول جولة ({availableRoundTimes[0]})
                            </button>
                          ) : null}
                          {availableRoundTimes.length > 1 ? (
                            <button
                              type="button"
                              className="card-mini-btn"
                              style={{ fontSize: 11, padding: '2px 8px' }}
                              onClick={() => setSelectedTimes([availableRoundTimes[availableRoundTimes.length - 1]!])}
                            >
                              آخر جولة ({availableRoundTimes[availableRoundTimes.length - 1]})
                            </button>
                          ) : null}
                          {selectedTimes.length > 0 ? (
                            <button
                              type="button"
                              className="card-mini-btn is-danger"
                              style={{ fontSize: 11, padding: '2px 8px' }}
                              onClick={() => setSelectedTimes([])}
                            >
                              مسح التحديد
                            </button>
                          ) : null}
                        </div>
                      </div>

                      <div className="row wrap" style={{ gap: 6, marginTop: 2 }}>
                        {availableRoundTimes.map((time) => {
                          const isSelected = selectedTimes.includes(time);
                          return (
                            <button
                              key={time}
                              type="button"
                              onClick={() => {
                                setSelectedTimes((prev) =>
                                  prev.includes(time) ? prev.filter((t) => t !== time) : [...prev, time]
                                );
                              }}
                              style={{
                                padding: '4px 10px',
                                borderRadius: 6,
                                fontSize: '0.82rem',
                                fontWeight: 600,
                                cursor: 'pointer',
                                border: isSelected ? '1px solid #eab308' : '1px solid var(--border)',
                                background: isSelected ? '#eab308' : 'var(--bg)',
                                color: isSelected ? '#000' : 'var(--text)',
                                transition: 'all 0.15s ease',
                              }}
                            >
                              {isSelected ? `✓ ${time}` : time}
                            </button>
                          );
                        })}
                      </div>
                      {selectedTimes.length === 0 ? (
                        <span className="tiny" style={{ color: '#eab308' }}>
                          ⚠️ لم تختر أي جولة محددة بعد؛ انقر على الأوقات بالأعلى لاختيارها.
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                {bulkMode ? (
                  <div
                    className="col"
                    style={{
                      gap: 12,
                      padding: '16px',
                      borderRadius: 12,
                      background: 'var(--bg-muted)',
                      border: '1px dashed var(--primary)',
                    }}
                  >
                    <div className="small strong" style={{ color: 'var(--primary)' }}>
                      📝 الصق أو اكتب عدة مهام فرعية (كل مهمة في سطر مستقل):
                    </div>
                    <TextArea
                      value={bulkText}
                      onChange={(event) => setBulkText(event.target.value)}
                      placeholder={"تنظيف الحمام وتعقيم المقابض\nمسح وترتيب الطاولات والكراسي\nتفريغ سلات المهملات وتغيير الأكياس\nفحص درجة حرارة الثلاجات وتسجيلها"}
                      rows={5}
                    />
                    <div className="row wrap" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                      <label className="check" style={{ margin: 0, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <input
                          type="checkbox"
                          checked={bulkRequired}
                          onChange={(event) => setBulkRequired(event.target.checked)}
                        />
                        <span>تعيين جميع هذه المهام كخطوات إلزامية</span>
                      </label>
                      <div className="row" style={{ gap: 8 }}>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setBulkText('');
                            setBulkMode(false);
                          }}
                        >
                          إلغاء
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="primary"
                          icon="plus"
                          disabled={!bulkText.trim()}
                          onClick={() => {
                            const lines = bulkText
                              .split('\n')
                              .map((line) => line.trim().replace(/^[-*•\d.)\s]+/, ''))
                              .filter((line) => line.length > 0);
                            if (lines.length > 0) {
                              const targetTimes =
                                stepScope === 'custom' && selectedTimes.length > 0
                                  ? [...selectedTimes]
                                  : undefined;
                              setChecklistSteps((prev) => [
                                ...prev,
                                ...lines.map((title) => ({
                                  title,
                                  isRequired: bulkRequired,
                                  targetTimes,
                                })),
                              ]);
                              setBulkText('');
                              setBulkMode(false);
                            }
                          }}
                        >
                          إضافة الكل دفعة واحدة (
                          {
                            bulkText
                              .split('\n')
                              .map((l) => l.trim())
                              .filter((l) => l.length > 0).length
                          }
                          )
                        </Button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="col" style={{ gap: 8 }}>
                    <div className="row wrap" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <label htmlFor="new-step-title-input" className="small strong" style={{ margin: 0, color: 'var(--text)' }}>
                        عنوان خطوة الفحص
                      </label>
                      <label
                        className="check"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          margin: 0,
                          cursor: 'pointer',
                          fontSize: '0.85rem',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={newStepRequired}
                          onChange={(event) => setNewStepRequired(event.target.checked)}
                        />
                        <span>خطوة إلزامية</span>
                      </label>
                    </div>

                    <div className="row" style={{ gap: 8, alignItems: 'stretch' }}>
                      <input
                        id="new-step-title-input"
                        type="text"
                        className="input"
                        style={{
                          flex: 1,
                          minHeight: 42,
                          fontSize: '0.9rem',
                        }}
                        value={newStepTitle}
                        onChange={(event) => setNewStepTitle(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            if (!newStepTitle.trim()) return;
                            const targetTimes =
                              stepScope === 'custom' && selectedTimes.length > 0
                                ? [...selectedTimes]
                                : undefined;
                            setChecklistSteps((prev) => [
                              ...prev,
                              {
                                title: newStepTitle.trim(),
                                isRequired: newStepRequired,
                                targetTimes,
                              },
                            ]);
                            setNewStepTitle('');
                          }
                        }}
                        placeholder="مثال: فحص درجة حرارة الثلاجة، تنظيف الحمام، مسح الطاولات..."
                      />
                      <Button
                        type="button"
                        variant="primary"
                        icon="plus"
                        style={{
                          minHeight: 42,
                          paddingInline: 18,
                          whiteSpace: 'nowrap',
                          fontWeight: 600,
                        }}
                        onClick={() => {
                          if (!newStepTitle.trim()) return;
                          const targetTimes =
                            stepScope === 'custom' && selectedTimes.length > 0
                              ? [...selectedTimes]
                              : undefined;
                          setChecklistSteps((prev) => [
                            ...prev,
                            {
                              title: newStepTitle.trim(),
                              isRequired: newStepRequired,
                              targetTimes,
                            },
                          ]);
                          setNewStepTitle('');
                        }}
                      >
                        إضافة الخطوة
                      </Button>
                    </div>
                  </div>
                )}

                {checklistSteps.length > 0 ? (
                  <div className="col" style={{ gap: 6 }}>
                    {checklistSteps.map((step, idx) => {
                      const isEditing = editingStepIndex === idx;
                      return (
                        <div
                          key={`step-${idx}`}
                          className="row wrap"
                          style={{
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            padding: '8px 12px',
                            borderRadius: 8,
                            border: isEditing ? '1px solid var(--primary)' : '1px solid var(--border)',
                            background: isEditing ? 'var(--bg)' : 'var(--bg-muted)',
                            gap: 8,
                            boxShadow: isEditing ? '0 0 0 1px var(--primary)' : 'none',
                          }}
                        >
                          {isEditing ? (
                            <div className="row wrap" style={{ flex: 1, gap: 8, alignItems: 'center' }}>
                              <span className="badge badge-muted">{idx + 1}</span>
                              <input
                                type="text"
                                className="input"
                                style={{ flex: 1, minHeight: 36, fontSize: '0.88rem' }}
                                value={editingStepTitle}
                                autoFocus
                                onChange={(e) => setEditingStepTitle(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    saveEditingStep(idx);
                                  } else if (e.key === 'Escape') {
                                    cancelEditingStep();
                                  }
                                }}
                                placeholder="اسم خطوة الفحص..."
                              />
                              <div className="row" style={{ gap: 4 }}>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="primary"
                                  icon="check"
                                  onClick={() => saveEditingStep(idx)}
                                  title="حفظ التعديل"
                                >
                                  حفظ
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  icon="x"
                                  onClick={cancelEditingStep}
                                  title="إلغاء التعديل"
                                >
                                  إلغاء
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <div className="row wrap" style={{ gap: 8, alignItems: 'center', flex: 1 }}>
                                <span className="badge badge-muted">{idx + 1}</span>
                                <span className="small strong">{step.title}</span>

                                {step.targetTimes && step.targetTimes.length > 0 ? (
                                  <span
                                    className="badge"
                                    style={{
                                      background: 'rgba(234, 179, 8, 0.14)',
                                      color: '#eab308',
                                      border: '1px solid rgba(234, 179, 8, 0.35)',
                                      fontSize: 11,
                                    }}
                                    title={`تطبق فقط في الجولات: ${step.targetTimes.join(', ')}`}
                                  >
                                    🕒 مخصصة لـ ({step.targetTimes.join(', ')})
                                  </span>
                                ) : (
                                  <span
                                    className="badge"
                                    style={{
                                      background: 'var(--primary-soft, rgba(59, 130, 246, 0.12))',
                                      color: 'var(--primary)',
                                      fontSize: 11,
                                    }}
                                  >
                                    🔵 كل الجولات
                                  </span>
                                )}

                                {step.isRequired ? (
                                  <span className="badge badge-danger">إلزامية</span>
                                ) : (
                                  <span className="badge badge-muted">اختيارية</span>
                                )}
                              </div>
                              <div className="row wrap" style={{ gap: 4, alignItems: 'center' }}>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  icon="chevron-up"
                                  disabled={idx === 0}
                                  onClick={() => moveStepUp(idx)}
                                  title="تحريك الخطوة لأعلى"
                                />
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  icon="chevron-down"
                                  disabled={idx === checklistSteps.length - 1}
                                  onClick={() => moveStepDown(idx)}
                                  title="تحريك الخطوة لأسفل"
                                />
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  icon="edit"
                                  onClick={() => startEditingStep(idx)}
                                  title="تعديل اسم الخطوة"
                                >
                                  تعديل
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  icon="trash"
                                  onClick={() => {
                                    if (editingStepIndex === idx) cancelEditingStep();
                                    setChecklistSteps((prev) => prev.filter((_, index) => index !== idx));
                                  }}
                                  title="حذف الخطوة"
                                >
                                  حذف
                                </Button>
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="tiny muted">لم تتم إضافة خطوات فحص بعد لهذا القالب.</p>
                )}
              </div>
            </div>
          );
        })() : null}

        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button type="button" onClick={() => navigate('/templates')}>
            إلغاء
          </Button>
          <Button type="submit" variant="primary" loading={busy} icon="check">
            {editing ? 'حفظ التعديلات' : 'إنشاء القالب'}
          </Button>
        </div>
      </form>
    </div>
  );
}

function BadgePreview({ rule }: { rule: RecurrenceRule }) {
  return <span className="badge badge-primary">{describeRule(rule)}</span>;
}
