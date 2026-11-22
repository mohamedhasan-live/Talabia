import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth, useActor } from '@/app/auth';
import { useOrgLookups } from '@/app/lookups';
import { getCachedData, setCachedData, optimisticRemoveTaskFromCache, type TasksListCachedData } from '@/app/data-cache';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorAlert,
  TableSkeleton,
  PageHeader,
  SearchInput,
} from '@/components/ui';
import {
  CloneTaskModal,
  EMPTY_TASK_FILTERS,
  QuickCompleteTaskModal,
  TaskCard,
  TaskFilterBar,
  TaskSeriesCard,
  TaskTable,
  groupTasksIntoItems,
  type TaskFilterState,
  type TaskSeriesGroup,
} from '@/components/task-widgets';
import { Icon } from '@/components/Icons';
import type { Task, TaskPriority, TaskStatus } from '@/domain/types';
import { archiveMissedRoundsInSeries, deleteTask, deleteTasksBatch, listTasks, prefetchTaskDetails, snoozeTaskForRushHour, type TaskView } from '@/services/task-service';
import { ensureTodayRecurringOccurrences } from '@/services/template-service';
import { useToast } from '@/app/toast';
import { translate } from '@/app/i18n';

const VIEW_META: Record<string, { title: string; subtitle: string; empty: string }> = {
  assigned: {
    title: 'المسندة إليّ',
    subtitle: 'كل المهام التي أنت مسؤول عنها حاليًا، مع حالة الاعتماد والاستحقاق.',
    empty: 'لا توجد مهام مسندة إليك حاليًا.',
  },
  created: {
    title: 'أنشأتها',
    subtitle: 'المهام التي أنشأتها، بما فيها المهام المسندة لغيرك.',
    empty: 'لم تنشئ أي مهمة بعد.',
  },
  personal: {
    title: 'مهامي الشخصية',
    subtitle: 'مساحة خاصة بك. لا يراها غيرك إلا بصلاحية اطلاع إداري صريحة ومسجّلة في التدقيق.',
    empty: 'لا مهام شخصية. أنشئ مهمة شخصية من زر «مهمة جديدة».',
  },
  supervised: {
    title: 'تحت إشرافي',
    subtitle: 'مهام أعضاء الفريق المرتبطين بك في علاقات إشراف فعّالة.',
    empty: 'لا توجد مهام لفريقك ضمن نطاق إشرافك.',
  },
  overdue: {
    title: 'المهام المتأخرة',
    subtitle: 'مهام لم تُنجز بعد وتجاوزت موعد استحقاقها. المتأخرة حالة مشتقة لا تُخزَّن.',
    empty: 'لا توجد مهام متأخرة. هذا جيد.',
  },
  board: {
    title: 'كل المهام',
    subtitle: 'عرض شامل للمهام داخل نطاق وصولك.',
    empty: 'لا توجد مهام في هذا النطاق.',
  },
};

export function TasksListPage({ view: fixedView }: { view?: TaskView }) {
  const params = useParams();
  const [searchParams] = useSearchParams();
  const checkpointTemplateId = searchParams.get('checkpoint');
  const navigate = useNavigate();
  const { gateway, settings, snapshot, can, refresh } = useAuth();
  const actor = useActor();
  const lookups = useOrgLookups();
  const toast = useToast();
  const routeView = (fixedView ?? (params.view as TaskView) ?? 'board') as TaskView;
  const view = snapshot?.platformSupportSession ? 'board' : routeView;
  const meta = VIEW_META[view] ?? VIEW_META['board']!;
  const [filters, setFilters] = useState<TaskFilterState>(EMPTY_TASK_FILTERS);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(100);
  const [layout, setLayoutState] = useState<'table' | 'cards'>(() => {
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem('taskflow:tasks-layout');
      if (stored === 'table' || stored === 'cards') return stored;
    }
    return 'cards';
  });

  const setLayout = (next: 'table' | 'cards') => {
    setLayoutState(next);
    try {
      localStorage.setItem('taskflow:tasks-layout', next);
    } catch {}
  };

  const isDefaultQuery = !filters.branchId && !filters.categoryId && !filters.assigneeMembershipId && !filters.from && !filters.to && !filters.status && !filters.priority && !search && !checkpointTemplateId;
  const cacheKey = isDefaultQuery ? `tasks-list:${actor?.companyId || ''}:${actor?.membershipId || ''}:${view}:${page}` : null;
  const cached = cacheKey ? getCachedData<TasksListCachedData>(cacheKey) : undefined;

  const [tasks, setTasks] = useState<Task[]>(() => cached?.rows ?? []);
  const [total, setTotal] = useState<number | null>(() => cached?.total ?? null);
  const [loading, setLoading] = useState<boolean>(() => !cached);
  const [error, setError] = useState<string | null>(null);
  const [taskToDelete, setTaskToDelete] = useState<Task | null>(null);
  const [seriesToDelete, setSeriesToDelete] = useState<TaskSeriesGroup | null>(null);
  const [taskToClone, setTaskToClone] = useState<Task | null>(null);
  const [taskToQuickComplete, setTaskToQuickComplete] = useState<Task | null>(null);
  const [deleting, setDeleting] = useState(false);

  const quickCompleteEnabled = settings?.operationalFeatures.quickCompleteEnabled !== false;
  const canCloneTask = Boolean(actor && (actor.isPlatformSupport || can('task.create')));

  const canDeleteTaskRow = useCallback(
    (task: Task) => {
      if (!actor) return false;
      if (actor.isPlatformSupport || can('task.delete')) return true;
      return Boolean(
        (actor.membershipId && task.createdByMembershipId === actor.membershipId) ||
          task.createdByUserId === actor.userId,
      );
    },
    [actor, can],
  );

  useEffect(() => {
    setPage(1);
  }, [view, filters, search, pageSize]);

  const load = useCallback(async (isSilent = false) => {
    if (!actor) return;
    const currentCached = cacheKey ? getCachedData<TasksListCachedData>(cacheKey) : undefined;
    if (!isSilent && !currentCached) {
      setLoading(true);
    }
    setError(null);
    try {
      // توليد المهام المتكررة يجري في الخلفية دون تعطيل استجابة القائمة
      if (settings?.autoGenerateRecurring) {
        void ensureTodayRecurringOccurrences(gateway, actor.companyId, actor.userId).then((created) => {
          if (created > 0) {
            void load(true);
          }
        }).catch(() => {});
      }
      const result = await listTasks(gateway, {
        companyId: actor.companyId,
        view,
        actorMembershipId: actor.membershipId,
        isPlatformSupport: actor.isPlatformSupport,
        supervisedMembershipIds: snapshot?.access?.supervisedMembershipIds ?? [],
        filters: {
          status: filters.status ? [filters.status as TaskStatus] : undefined,
          priority: filters.priority ? [filters.priority as TaskPriority] : undefined,
          branchId: filters.branchId || null,
          categoryId: filters.categoryId || null,
          assigneeMembershipId: filters.assigneeMembershipId || null,
          from: filters.from || null,
          to: filters.to || null,
          search,
          page,
          pageSize,
        },
      });
      const filteredRows = checkpointTemplateId
        ? result.rows.filter((r) => r.templateId === checkpointTemplateId)
        : result.rows;
      setTasks(filteredRows);
      setTotal(checkpointTemplateId ? filteredRows.length : result.total);
      if (cacheKey) {
        setCachedData(cacheKey, { rows: filteredRows, total: result.total });
      }
    } catch (cause) {
      if (!currentCached) {
        setError(cause instanceof Error ? cause.message : 'تعذّر تحميل المهام');
      }
    } finally {
      setLoading(false);
    }
  }, [actor, cacheKey, checkpointTemplateId, filters, gateway, page, pageSize, search, settings?.autoGenerateRecurring, snapshot?.access?.supervisedMembershipIds, view]);

  useEffect(() => {
    const existing = cacheKey ? getCachedData<TasksListCachedData>(cacheKey) : undefined;
    if (existing) {
      setTasks(existing.rows);
      setTotal(existing.total);
      setLoading(false);
      void load(true);
    } else {
      void load(false);
    }
  }, [cacheKey, load]);

  // تحميل استباقي فائق السرعة في الخلفية لأول 8 مهام لفتحها بـ 0ms فوري
  useEffect(() => {
    if (!tasks || tasks.length === 0) return;
    const timer = setTimeout(() => {
      tasks.slice(0, 8).forEach((t) => {
        void prefetchTaskDetails(gateway, t.id);
      });
    }, 200);
    return () => clearTimeout(timer);
  }, [gateway, tasks]);

  const timeZone = settings?.timeZone ?? 'Asia/Riyadh';
  const hasFilters =
    search.trim().length > 0 || Object.values(filters).some((value) => value !== '');

  return (
    <div className="page">
      <PageHeader
        title={translate(meta.title)}
        subtitle={translate(meta.subtitle)}
        actions={
          <>
            <Button
              size="sm"
              variant={layout === 'table' ? 'soft' : 'outline'}
              icon="list"
              onClick={() => setLayout('table')}
            >{translate('جدول')}</Button>
            <Button
              size="sm"
              variant={layout === 'cards' ? 'soft' : 'outline'}
              icon="grid"
              onClick={() => setLayout('cards')}
            >{translate('بطاقات')}</Button>
            <Link to="/tasks/new" className="btn btn-primary btn-sm">
              <Icon name="plus" size={15} /> {translate('مهمة جديدة')}
            </Link>
          </>
        }
      />

      <div className="card">
        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="row wrap" style={{ width: '100%' }}>
            <div style={{ flex: 1, minWidth: 240 }}>
              <SearchInput value={search} onChange={setSearch} placeholder={translate('ابحث بالعنوان أو الوصف…')} />
            </div>
          </div>
          <TaskFilterBar
            value={filters}
            onChange={setFilters}
            branches={lookups.branches}
            categories={lookups.categories}
            members={lookups.members}
            showAssignee={view !== 'personal'}
          />
          {hasFilters ? (
            <div>
              <Button
                size="sm"
                icon="close"
                onClick={() => {
                  setFilters(EMPTY_TASK_FILTERS);
                  setSearch('');
                }}
              >
                {translate('مسح الفلاتر')}
              </Button>
            </div>
          ) : null}
        </div>
      </div>

      {error ? <ErrorAlert message={error} /> : null}

      <div className="card">
        {loading && tasks.length === 0 ? (
          <TableSkeleton rows={pageSize > 8 ? 8 : pageSize} cols={6} />
        ) : tasks.length === 0 ? (
          <EmptyState
            icon={view === 'overdue' ? 'check-circle' : 'inbox'}
            title={translate(meta.empty)}
            description={
              view === 'personal'
                ? 'المهام الشخصية خاصة افتراضيًا ولا تظهر في تقارير المنشأة.'
                : undefined
            }
            action={
              <Button variant="primary" icon="plus" onClick={() => navigate('/tasks/new')}>
                {translate('إنشاء مهمة')}
              </Button>
            }
          />
        ) : layout === 'table' ? (
          <TaskTable
            tasks={tasks}
            timeZone={timeZone}
            branchNames={lookups.branchNames}
            memberNames={lookups.memberNames}
            canDeleteTask={canDeleteTaskRow}
            onDeleteTask={(task) => setTaskToDelete(task)}
            onDeleteSeries={(group) => setSeriesToDelete(group)}
            onCloneTask={canCloneTask ? (task) => setTaskToClone(task) : undefined}
            onQuickComplete={
              quickCompleteEnabled ? (task) => setTaskToQuickComplete(task) : undefined
            }
          />
        ) : (
          <div className="card-body">
            <div className="task-cards-grid">
              {groupTasksIntoItems(tasks, timeZone).map((item) =>
                item.kind === 'series' ? (
                  <TaskSeriesCard
                    key={item.key}
                    group={item.group}
                    timeZone={timeZone}
                    features={settings?.operationalFeatures}
                    onQuickComplete={
                      quickCompleteEnabled
                        ? (task) => setTaskToQuickComplete(task)
                        : undefined
                    }
                                        onDeleteSeries={
                      canDeleteTaskRow(item.group.activeTask)
                        ? (group) => setSeriesToDelete(group)
                        : undefined
                    }
                    onSnoozeRushHour={
                      settings?.operationalFeatures.roundsRushHourSnoozeEnabled !== false
                        ? async (task) => {
                            if (!actor) return;
                            try {
                              await snoozeTaskForRushHour(gateway, actor, task, 45);
                              toast.info('تم تأجيل الجولة 45 دقيقة بنجاح.');
                              await load(true);
                            } catch (err) {
                              toast.error(err instanceof Error ? err.message : 'تعذّر تأجيل الجولة');
                            }
                          }
                        : undefined
                    }
                    onArchiveMissed={async (group) => {
                      if (!actor) return;
                      try {
                        const count = await archiveMissedRoundsInSeries(gateway, actor, group.tasks);
                        toast.success(`تمت تصفية وأرشفة ${count} جولة فائتة سابقة بنجاح ✓`);
                        await load(true);
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : 'تعذّر تصفية الجولات');
                      }
                    }}
                  />
                ) : (
                  <TaskCard
                    key={item.key}
                    task={item.task}
                    timeZone={timeZone}
                    onQuickComplete={
                      quickCompleteEnabled
                        ? (task) => setTaskToQuickComplete(task)
                        : undefined
                    }
                    onCloneTask={canCloneTask && !item.task.templateId ? (task) => setTaskToClone(task) : undefined}
                    onDeleteTask={
                      canDeleteTaskRow(item.task)
                        ? (task) => setTaskToDelete(task)
                        : undefined
                    }
                  />
                ),
              )}
            </div>
          </div>
        )}
        {total !== null && total > tasks.length ? (
          <div className="center" style={{ padding: '14px 0', borderTop: '1px solid var(--border)' }}>
            <Button
              variant="outline"
              size="sm"
              icon="chevron-down"
              loading={loading}
              onClick={() => setPageSize((prev) => prev + 50)}
            >
              {translate('عرض المزيد من المهام')} ({tasks.length} {translate('من')} {total})
            </Button>
          </div>
        ) : null}
      </div>

      {view === 'personal' ? (
        <p className="hint">
          <Icon name="lock" size={13} /> المهام الشخصية لا تظهر في لوحة المنشأة ولا في تقارير الأداء
          إلا إذا منحك مسؤول المنشأة صلاحية «الاطلاع الإداري على المهام الشخصية»، ويُسجَّل كل اطلاع.
        </p>
      ) : null}

      <ConfirmDialog
        open={taskToDelete !== null}
        title="حذف المهمة نهائيًا"
        message={
          taskToDelete ? (
            <div className="col" style={{ gap: 8 }}>
              <p>
                هل تريد حذف المهمة <strong>«{taskToDelete.title}»</strong> ومرفقاتها وسجلها نهائيًا؟
              </p>
              {taskToDelete.status === 'completed' &&
              (settings?.completedTaskRetention?.preserveCompletedCount ?? true) ? (
                <p className="tiny muted">
                  ملاحظة: لأن المهمة مكتملة وخيار الاحتفاظ بعدّاد الإنجاز مفعّل، سيظل رقمها محسوبًا في بطاقة المهام المكتملة.
                </p>
              ) : null}
            </div>
          ) : (
            ''
          )
        }
        confirmLabel="حذف المهمة نهائيًا"
        danger
        loading={deleting}
        onClose={() => setTaskToDelete(null)}
        onConfirm={async () => {
          if (!actor || !taskToDelete) return;
          setDeleting(true);
          setError(null);
          try {
            await deleteTask(gateway, actor, taskToDelete.id);
            optimisticRemoveTaskFromCache(taskToDelete.id);
            toast.success('تم حذف المهمة نهائيًا.');
            setTaskToDelete(null);
            await refresh();
            await load(true);
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'تعذّر حذف المهمة');
          } finally {
            setDeleting(false);
          }
        }}
      />

      <ConfirmDialog
        open={seriesToDelete !== null}
        title="حذف جولات السلسلة المتكررة"
        message={
          seriesToDelete ? (
            <div className="col" style={{ gap: 8 }}>
              <p>
                هل تريد حذف جميع الجولات المعروضة لهذه المهمة المتكررة{' '}
                <strong>«{seriesToDelete.baseTitle}»</strong> وعددها{' '}
                <strong>{seriesToDelete.tasks.length} جولة</strong> نهائيًا؟
              </p>
              <p className="tiny muted">
                ملاحظة: لإيقاف توليد مواعيد مستقبلية من القالب نفسه، يمكنك أيضًا حذف القالب من صفحة «قوالب التكرار».
              </p>
            </div>
          ) : (
            ''
          )
        }
        confirmLabel={`حذف ${seriesToDelete?.tasks.length ?? 0} جولة نهائيًا`}
        danger
        loading={deleting}
        onClose={() => setSeriesToDelete(null)}
        onConfirm={async () => {
          if (!actor || !seriesToDelete) return;
          setDeleting(true);
          setError(null);
          try {
            const count = await deleteTasksBatch(
              gateway,
              actor,
              seriesToDelete.tasks.map((t) => t.id),
            );
            seriesToDelete.tasks.forEach((t) => optimisticRemoveTaskFromCache(t.id));
            toast.success(`تم حذف ${count} جولة نهائيًا.`);
            setSeriesToDelete(null);
            await refresh();
            await load(true);
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'تعذّر حذف الجولات');
          } finally {
            setDeleting(false);
          }
        }}
      />

      <CloneTaskModal
        task={taskToClone}
        gateway={gateway}
        actor={actor}
        branches={lookups.branches}
        members={lookups.members}
        branchNames={lookups.branchNames}
        memberNames={lookups.memberNames}
        onClose={() => setTaskToClone(null)}
        onSuccess={async (created) => {
          toast.success(`تم نسخ المهمة بنجاح (${created.length} مهمة).`);
          setTaskToClone(null);
          await refresh();
          await load();
        }}
      />

      <QuickCompleteTaskModal
        task={taskToQuickComplete}
        gateway={gateway}
        actor={actor}
        branchName={
          taskToQuickComplete?.branchId
            ? (lookups.branchNames.get(taskToQuickComplete.branchId) ?? '')
            : ''
        }
        actorName={snapshot?.membershipProfile?.fullName ?? snapshot?.profile?.fullName ?? 'الموظف'}
        photoWatermarkEnabled={settings?.operationalFeatures.photoWatermarkEnabled !== false}
        cameraOnlyProof={Boolean(settings?.operationalFeatures.cameraOnlyProof)}
        checklistRequired={Boolean(settings?.operationalFeatures.roundsChecklistRequired)}
        onClose={() => setTaskToQuickComplete(null)}
        onSuccess={async () => {
          toast.success('تم إنجاز المهمة بنجاح ✓');
          setTaskToQuickComplete(null);
          await refresh();
          await load();
        }}
      />
    </div>
  );
}
