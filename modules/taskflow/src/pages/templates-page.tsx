import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth, useActor } from '@/app/auth';
import { useOrgLookups } from '@/app/lookups';
import { getCachedData, setCachedData } from '@/app/data-cache';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorAlert,
  LoadingBlock,
  Modal,
  PageHeader,
  SelectInput,
  TextInput,
} from '@/components/ui';
import { Icon } from '@/components/Icons';
import {
  adaptTitleForBranch,
  archiveTemplate,
  cloneTemplateToBranches,
  deleteTemplate,
  duplicateTemplate,
  ensureTodayRecurringOccurrences,
  generateOccurrences,
  listTemplates,
  type TemplateTasksDeleteMode,
} from '@/services/template-service';
import { describeRule } from '@/domain/recurrence';
import { todayInZone } from '@/lib/format';
import { useToast } from '@/app/toast';
import type { TaskTemplate } from '@/domain/types';

export function TemplatesPage() {
  const { gateway, settings, can, refresh } = useAuth();
  const actor = useActor();
  const lookups = useOrgLookups();
  const navigate = useNavigate();
  const toast = useToast();
  const [showArchived, setShowArchived] = useState(false);

  const cacheKey = actor?.companyId ? `templates:${actor.companyId}:${showArchived}` : '';
  const cached = cacheKey ? getCachedData<TaskTemplate[]>(cacheKey) : undefined;

  const [templates, setTemplates] = useState<TaskTemplate[]>(() => cached ?? []);
  const [loading, setLoading] = useState<boolean>(() => !cached);
  const [error, setError] = useState<string | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<TaskTemplate | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TaskTemplate | null>(null);
  const [deleteMode, setDeleteMode] = useState<TemplateTasksDeleteMode>('uncompleted');
  const [deleting, setDeleting] = useState(false);

  const [cloneTarget, setCloneTarget] = useState<TaskTemplate | null>(null);
  const [cloneTitle, setCloneTitle] = useState('');
  const [cloneBranchIds, setCloneBranchIds] = useState<string[]>([]);
  const [cloneAutoAdjustTitle, setCloneAutoAdjustTitle] = useState(true);
  const [cloneAssigneeMode, setCloneAssigneeMode] = useState<'branch_scope' | 'same_assignees' | 'custom'>('branch_scope');
  const [cloneCustomAssignees, setCloneCustomAssignees] = useState<string[]>([]);
  const [cloneGenerateNow, setCloneGenerateNow] = useState(true);
  const [cloning, setCloning] = useState(false);

  const [generatingId, setGeneratingId] = useState<string | null>(null);
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);
  const [qrTarget, setQrTarget] = useState<TaskTemplate | null>(null);
  const qrCheckpointsEnabled = settings?.operationalFeatures.qrCheckpointsEnabled !== false;

  const branchBrandMap = useMemo(
    () => new Map(lookups.branches.map((b) => [b.id, b.brandId])),
    [lookups.branches],
  );

  const load = useCallback(async (isSilent = false) => {
    if (!actor) return;
    const currentCached = cacheKey ? getCachedData<TaskTemplate[]>(cacheKey) : undefined;
    if (!isSilent && !currentCached) {
      setLoading(true);
    }
    setError(null);
    try {
      // توليد المهام المتكررة يجري في الخلفية دون تعطيل استجابة القوالب
      if (settings?.autoGenerateRecurring) {
        void ensureTodayRecurringOccurrences(gateway, actor.companyId, actor.userId).then((created) => {
          if (created > 0) {
            void load(true);
          }
        }).catch(() => {});
      }
      const rows = await listTemplates(gateway, actor.companyId, showArchived);
      setTemplates(rows);
      if (cacheKey) {
        setCachedData(cacheKey, rows);
      }
    } catch (cause) {
      if (!currentCached) {
        setError(cause instanceof Error ? cause.message : 'تعذّر تحميل القوالب');
      }
    } finally {
      setLoading(false);
    }
  }, [actor, cacheKey, gateway, settings?.autoGenerateRecurring, showArchived]);

  useEffect(() => {
    const existing = cacheKey ? getCachedData<TaskTemplate[]>(cacheKey) : undefined;
    if (existing) {
      setTemplates(existing);
      setLoading(false);
      void load(true);
    } else {
      void load(false);
    }
  }, [cacheKey, load]);

  const openCloneModal = (template: TaskTemplate) => {
    setCloneTarget(template);
    setCloneTitle(template.title);
    const otherBranches = lookups.branches.filter((b) => b.id !== template.branchId);
    setCloneBranchIds(
      otherBranches.length > 0
        ? [otherBranches[0]!.id]
        : template.branchId
          ? [template.branchId]
          : [],
    );
    setCloneAutoAdjustTitle(true);
    setCloneAssigneeMode('branch_scope');
    setCloneCustomAssignees(template.assigneeScope.membershipIds);
    setCloneGenerateNow(true);
  };

  if (!can('task.template.manage')) {
    return <ErrorAlert message="لا تملك صلاحية إدارة قوالب التكرار." />;
  }

  return (
    <div className="page">
      <PageHeader
        title="قوالب التكرار"
        subtitle="القالب يُنشئ نسخ تنفيذ مستقلة. يمكنك استنساخ أي قالب لفرع آخر أو حذفه مع مهامه المجدولة."
        actions={
          <>
            <Button
              size="sm"
              variant={showArchived ? 'soft' : 'outline'}
              icon="archive"
              onClick={() => setShowArchived((current) => !current)}
            >
              {showArchived ? 'إخفاء المؤرشفة' : 'إظهار المؤرشفة'}
            </Button>
            <Link to="/templates/new" className="btn btn-primary btn-sm">
              <Icon name="plus" size={15} /> قالب جديد
            </Link>
          </>
        }
      />

      {error ? <ErrorAlert message={error} /> : null}

      {loading && templates.length === 0 ? (
        <LoadingBlock />
      ) : templates.length === 0 ? (
        <Card>
          <EmptyState
            icon="repeat"
            title="لا توجد قوالب"
            description="أنشئ قالبًا للمهام اليومية أو الأسبوعية، وسيولّد النظام نسخ تنفيذ تلقائيًا حسب الجدول."
            action={
              <Button variant="primary" icon="plus" onClick={() => navigate('/templates/new')}>
                إنشاء قالب
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="stat-grid">
          {templates.map((template) => {
            const branchName = template.branchId
              ? lookups.branchNames.get(template.branchId)
              : null;
            return (
              <Card key={template.id} className="col">
                <div className="card-body col" style={{ gap: 10 }}>
                  <div className="row wrap" style={{ justifyContent: 'space-between', gap: 6 }}>
                    <div className="row wrap" style={{ gap: 6 }}>
                      <Badge tone={template.status === 'active' ? 'primary' : 'muted'}>
                        {template.status === 'active' ? 'نشط' : 'مؤرشف'}
                      </Badge>
                      {branchName ? (
                        <Badge tone="info">
                          <Icon name="branch" size={11} /> {branchName}
                        </Badge>
                      ) : (
                        <Badge tone="muted">عام على المنشأة</Badge>
                      )}
                    </div>
                    <span className="tiny muted">{template.timeZone}</span>
                  </div>
                  <h3 style={{ fontSize: 16, fontWeight: 700 }}>{template.title}</h3>
                  <div className="small muted">
                    <Icon name="repeat" size={14} /> {describeRule(template.recurrence)}
                  </div>
                  <div className="tiny muted">
                    يبدأ: {template.startDate} · {template.startTime}
                  </div>
                  <div className="tiny muted">
                    آخر توليد حتى: {template.generatedThrough ?? 'لم يُولّد بعد'}
                  </div>
                  {(settings?.templateChecklists?.[template.id]?.length ?? 0) > 0 ? (
                    <div className="tiny strong" style={{ color: 'var(--primary)' }}>
                      ✓ قائمة فحص مدمجة: {settings?.templateChecklists?.[template.id]?.length} خطوة لكل جولة
                    </div>
                  ) : null}
                  <div className="row wrap" style={{ marginTop: 4, gap: 6 }}>
                    <Button
                      size="sm"
                      icon="play"
                      loading={generatingId === template.id}
                      onClick={async () => {
                        setGeneratingId(template.id);
                        try {
                          const through = todayInZone(template.timeZone);
                          const result = await generateOccurrences(
                            gateway,
                            template.id,
                            through,
                            actor?.userId ?? null,
                          );
                          toast.success(`تم توليد ${result.created} نسخة، وتخطي ${result.skipped}.`);
                          await load();
                        } catch (cause) {
                          toast.error(cause instanceof Error ? cause.message : 'تعذّر التوليد');
                        } finally {
                          setGeneratingId(null);
                        }
                      }}
                    >
                      توليد الآن
                    </Button>
                    <Button
                      size="sm"
                      icon="edit"
                      onClick={() => navigate(`/templates/${template.id}/edit`)}
                    >
                      تعديل
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      icon="copy"
                      loading={duplicatingId === template.id}
                      onClick={async () => {
                        if (!actor) return;
                        setDuplicatingId(template.id);
                        try {
                          const cloned = await duplicateTemplate(gateway, actor, template.id); await refresh();
                          toast.success(`تم استنساخ القالب بنجاح كنسخة جديدة: "${cloned.title}"`);
                          await load();
                        } catch (cause) {
                          toast.error(cause instanceof Error ? cause.message : 'تعذّر استنساخ القالب');
                        } finally {
                          setDuplicatingId(null);
                        }
                      }}
                      title="تكرار القالب في نفس الفرع للتعديل على النسخة المكررة"
                    >
                      استنساخ القالب
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      icon="branch"
                      onClick={() => openCloneModal(template)}
                    >
                      نسخ لفرع آخر
                    </Button>
                    {qrCheckpointsEnabled ? (
                      <Button
                        size="sm"
                        variant="outline"
                        icon="shield"
                        onClick={() => setQrTarget(template)}
                      >
                        رمز QR للفحص
                      </Button>
                    ) : null}
                    {template.status === 'active' ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        icon="archive"
                        onClick={() => setArchiveTarget(template)}
                      >
                        أرشفة
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="ghost"
                      icon="trash"
                      onClick={() => {
                        setDeleteTarget(template);
                        setDeleteMode('uncompleted');
                      }}
                    >
                      <span className="danger-text">حذف</span>
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <div className="hint">
        <Icon name="info" size={13} /> التوليد التلقائي يعمل بنظام <strong>اليوم بيومه فقط</strong> (تتجدد الجولات كل يوم تلقائيًا دون تراكم أيام سابقة أو توليد أيام مستقبلية) وذلك عند تفعيله من إعدادات المنشأة. حالة التوليد التلقائي حاليًا:{' '}
        <strong>{settings?.autoGenerateRecurring ? 'مفعّل' : 'متوقف'}</strong>.
      </div>

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        title="أرشفة القالب"
        message="لن تُولَّد نسخ جديدة من هذا القالب، بينما تبقى النسخ الحالية محفوظة. يمكنك أيضًا استخدام زر «حذف» لحذف القالب ومهامه نهائيًا."
        confirmLabel="أرشفة"
        danger
        onClose={() => setArchiveTarget(null)}
        onConfirm={async () => {
          if (!archiveTarget || !actor) return;
          try {
            await archiveTemplate(gateway, actor, archiveTarget.id);
            toast.success('تمت أرشفة القالب.');
            setArchiveTarget(null);
            await load();
          } catch (cause) {
            toast.error(cause instanceof Error ? cause.message : 'تعذّرت الأرشفة');
          }
        }}
      />

      <Modal
        open={Boolean(deleteTarget)}
        title="حذف قالب التكرار نهائيًا"
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        footer={
          <>
            <Button
              variant="ghost"
              disabled={deleting}
              onClick={() => setDeleteTarget(null)}
            >
              إلغاء
            </Button>
            <Button
              variant="danger"
              icon="trash"
              loading={deleting}
              onClick={async () => {
                if (!deleteTarget || !actor) return;
                setDeleting(true);
                try {
                  const res = await deleteTemplate(gateway, actor, deleteTarget.id, deleteMode);
                  toast.success(
                    res.deletedTasksCount > 0
                      ? `تم حذف القالب مع ${res.deletedTasksCount} مهمة تابعة له نهائيًا.`
                      : 'تم حذف القالب نهائيًا.',
                  );
                  setDeleteTarget(null);
                  await refresh();
                  await load();
                } catch (cause) {
                  toast.error(cause instanceof Error ? cause.message : 'تعذّر حذف القالب');
                } finally {
                  setDeleting(false);
                }
              }}
            >
              تأكيد الحذف النهائي
            </Button>
          </>
        }
      >
        {deleteTarget ? (
          <div className="col" style={{ gap: 12 }}>
            <p>
              أنت على وشك حذف القالب <strong>«{deleteTarget.title}»</strong>. كيف تريد التعامل مع
              المهام/الجولات التي وُلّدت من هذا القالب؟
            </p>
            <div className="col" style={{ gap: 8 }}>
              <label className="choice-card">
                <input
                  type="radio"
                  name="deleteMode"
                  checked={deleteMode === 'uncompleted'}
                  onChange={() => setDeleteMode('uncompleted')}
                />
                <div>
                  <div className="strong small">
                    حذف القالب + حذف جميع الجولات المجدولة وغير المكتملة (موصى به)
                  </div>
                  <div className="tiny muted">
                    ينظف لوحة المهام فورًا من الجولات المجدولة والمتأخرة، ويحتفظ فقط بالمهام المكتملة سابقًا.
                  </div>
                </div>
              </label>

              <label className="choice-card">
                <input
                  type="radio"
                  name="deleteMode"
                  checked={deleteMode === 'all'}
                  onChange={() => setDeleteMode('all')}
                />
                <div>
                  <div className="strong small">
                    حذف القالب + حذف كل المهام المولّدة منه بالكامل (شامل المكتملة)
                  </div>
                  <div className="tiny muted">
                    يمسح القالب وكل جولة وُلّدت منه ومرفقاتها من النظام وقاعدة البيانات نهائيًا.
                  </div>
                </div>
              </label>

              <label className="choice-card">
                <input
                  type="radio"
                  name="deleteMode"
                  checked={deleteMode === 'none'}
                  onChange={() => setDeleteMode('none')}
                />
                <div>
                  <div className="strong small">حذف القالب فقط والإبقاء على المهام الحالية</div>
                  <div className="tiny muted">
                    يتوقف توليد أي مواعيد جديدة، وتبقى الجولات المولّدة سابقًا كما هي في اللوحة.
                  </div>
                </div>
              </label>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(cloneTarget)}
        title="استنساخ / نسخ القالب إلى فرع آخر"
        onClose={() => {
          if (!cloning) {
            setCloneTarget(null);
            void refresh();
          }
        }}
        footer={
          <>
            <Button
              variant="ghost"
              disabled={cloning}
              onClick={() => setCloneTarget(null)}
            >
              إلغاء
            </Button>
            <Button
              variant="primary"
              icon="branch"
              loading={cloning}
              onClick={async () => {
                if (!cloneTarget || !actor) return;
                const targets: Array<string | null> =
                  lookups.branches.length === 0 ? [null] : cloneBranchIds;
                if (targets.length === 0) {
                  toast.error('اختر فرعًا واحدًا على الأقل للاستنساخ');
                  return;
                }
                setCloning(true);
                try {
                  const through = cloneGenerateNow
                    ? todayInZone(cloneTarget.timeZone)
                    : null;
                  const result = await cloneTemplateToBranches(gateway, actor, {
                    templateId: cloneTarget.id,
                    targetBranchIds: targets,
                    customBaseTitle: cloneTitle,
                    autoAdjustBranchName: cloneAutoAdjustTitle,
                    assigneeMode: cloneAssigneeMode,
                    customAssigneeIds: cloneCustomAssignees,
                    generateThroughDate: through,
                    branchNames: lookups.branchNames,
                    branchBrandMap,
                  });
                  toast.success(
                    result.generatedCount > 0
                      ? `تم استنساخ القالب إلى ${result.createdTemplates.length} فرع وتوليد ${result.generatedCount} جولة لليوم.`
                      : `تم استنساخ القالب بنجاح (${result.createdTemplates.length} قالب).`,
                  );
                  setCloneTarget(null); await refresh();
                  await load();
                } catch (cause) {
                  toast.error(cause instanceof Error ? cause.message : 'تعذّر استنساخ القالب');
                } finally {
                  setCloning(false);
                }
              }}
            >
              استنساخ القالب ({cloneBranchIds.length || 1})
            </Button>
          </>
        }
      >
        {cloneTarget ? (
          <div className="col" style={{ gap: 14 }}>
            <TextInput
              label="عنوان القالب الأساسي"
              value={cloneTitle}
              onChange={(event) => setCloneTitle(event.target.value)}
            />

            {lookups.branches.length > 0 ? (
              <div className="col" style={{ gap: 8 }}>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <span className="small strong">اختر الفرع أو الفروع المستهدفة</span>
                  <div className="row" style={{ gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() =>
                        setCloneBranchIds(
                          lookups.branches
                            .filter((b) => b.id !== cloneTarget.branchId)
                            .map((b) => b.id),
                        )
                      }
                    >
                      كل الفروع الأخرى
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => setCloneBranchIds(lookups.branches.map((b) => b.id))}
                    >
                      كل الفروع
                    </button>
                  </div>
                </div>

                <div className="branch-checklist">
                  {lookups.branches.map((branch) => {
                    const checked = cloneBranchIds.includes(branch.id);
                    const isSameBranch = branch.id === cloneTarget.branchId;
                    const previewTitle = adaptTitleForBranch({
                      baseTitle: cloneTitle || cloneTarget.title,
                      sourceBranchId: cloneTarget.branchId,
                      targetBranchId: branch.id,
                      branchNames: lookups.branchNames,
                      autoAdjustBranchName: cloneAutoAdjustTitle,
                    });
                    return (
                      <label key={branch.id} className={`choice-card ${checked ? 'is-selected' : ''}`}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(event) => {
                            if (event.target.checked) {
                              setCloneBranchIds((prev) => [...prev, branch.id]);
                            } else {
                              setCloneBranchIds((prev) => prev.filter((id) => id !== branch.id));
                            }
                          }}
                        />
                        <div className="col" style={{ gap: 2, flex: 1 }}>
                          <div className="row" style={{ justifyContent: 'space-between' }}>
                            <span className="strong small">{branch.name}</span>
                            {isSameBranch ? (
                              <Badge tone="muted">الفرع الحالي للقالب</Badge>
                            ) : null}
                          </div>
                          {checked ? (
                            <span className="tiny muted">العنوان الجديد: «{previewTitle}»</span>
                          ) : null}
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <label className="row" style={{ gap: 8, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={cloneAutoAdjustTitle}
                onChange={(event) => setCloneAutoAdjustTitle(event.target.checked)}
              />
              <span className="small">
                تحديث اسم الفرع داخل عنوان القالب تلقائيًا لكل فرع مستهدف
              </span>
            </label>

            <SelectInput
              label="إسناد المسؤولين في الفرع الجديد"
              value={cloneAssigneeMode}
              onChange={(event) =>
                setCloneAssigneeMode(
                  event.target.value as 'branch_scope' | 'same_assignees' | 'custom',
                )
              }
            >
              <option value="branch_scope">
                تلقائيًا لموظفي الفرع المختار (نطاق الفرع)
              </option>
              <option value="same_assignees">نفس المسؤولين المحددين في القالب الأصلي</option>
              <option value="custom">اختيار موظفين محددين يدويًا</option>
            </SelectInput>

            {cloneAssigneeMode === 'custom' ? (
              <div className="branch-checklist" style={{ maxHeight: 160 }}>
                {lookups.members.map((member) => {
                  const checked = cloneCustomAssignees.includes(member.id);
                  const name =
                    lookups.memberNames.get(member.id) ??
                    member.jobTitle ??
                    member.id.slice(0, 8);
                  return (
                    <label key={member.id} className={`choice-card ${checked ? 'is-selected' : ''}`}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(event) => {
                          if (event.target.checked) {
                            setCloneCustomAssignees((prev) => [...prev, member.id]);
                          } else {
                            setCloneCustomAssignees((prev) =>
                              prev.filter((id) => id !== member.id),
                            );
                          }
                        }}
                      />
                      <span className="small">{name}</span>
                    </label>
                  );
                })}
              </div>
            ) : null}

            <label className="row" style={{ gap: 8, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={cloneGenerateNow}
                onChange={(event) => setCloneGenerateNow(event.target.checked)}
              />
              <span className="small">توليد جولات ومواعيد اليوم فورًا بعد نسخ القالب</span>
            </label>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(qrTarget)}
        title={qrTarget ? `بطاقة رمز الفحص الميداني (QR) — ${qrTarget.title}` : 'بطاقة رمز الفحص الميداني'}
        onClose={() => setQrTarget(null)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setQrTarget(null)}>
              إغلاق
            </Button>
            <Button
              variant="primary"
              onClick={() => window.print()}
            >
              طباعة ملصق الفحص 🖨️
            </Button>
          </>
        }
      >
        {qrTarget ? (
          <div className="col" style={{ gap: 14, alignItems: 'center', textAlign: 'center', padding: 12 }}>
            <Badge tone="primary">
              {qrTarget.branchId
                ? `نقطة فحص: ${lookups.branchNames.get(qrTarget.branchId) ?? 'الفرع'}`
                : 'نقطة فحص عامة للمنشأة'}
            </Badge>
            <h3 style={{ fontSize: 18, fontWeight: 800, margin: 0 }}>{qrTarget.title}</h3>
            <p className="small muted" style={{ maxWidth: 420, margin: 0 }}>
              امسح رمز الاستجابة السريعة (QR) بكاميرا جوالك عند التواجد في موقع الفحص لفتح مهام هذه النقطة مباشرةً وتوثيق الإنجاز.
            </p>
            <div
              style={{
                padding: 16,
                background: '#fff',
                borderRadius: 16,
                border: '2px solid var(--border)',
                boxShadow: 'var(--shadow-sm)',
              }}
            >
              <img
                src={`https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(
                  `${window.location.origin}/tasks/assigned?checkpoint=${qrTarget.id}`,
                )}`}
                alt={`QR Code for ${qrTarget.title}`}
                width={220}
                height={220}
                style={{ display: 'block' }}
              />
            </div>
            <div className="tiny muted">
              معرّف النقطة: <code>{qrTarget.id.slice(0, 12)}</code> · الجدول: {describeRule(qrTarget.recurrence)}
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
