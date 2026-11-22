import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/app/auth';
import type { DataGateway } from '@/data/types';
import type { Branch, Membership, Task, TaskCategory, TaskStep } from '@/domain/types';
import type { Actor } from '@/services/org-service';
import { formatDate, formatDateTime, formatSlotTime, formatTime, relativeTime, todayInZone } from '@/lib/format';
import { addStep, cloneTaskToBranches, completeTask, isTaskOverdue, isTaskSnoozed, prefetchTaskDetails, priorityLabel, toggleStep } from '@/services/task-service';
import { getGateway } from '@/services/gateway';
import { adaptTitleForBranch, stepAppliesToTask } from '@/services/template-service';
import { uploadAttachment } from '@/services/attachment-service';
import { applyPhotoWatermark } from '@/services/operations-hub-service';
import { SETTING_KEYS, UPLOAD_ACCEPT_ATTRIBUTE, type OperationalFeaturesConfig, type TemplateChecklistStepDef } from '@/domain/settings';
import { newId } from '@/domain/ids';
import { translate } from '@/app/i18n';
import { playSound } from '@/app/sound';
import {
  ApprovalBadge,
  Badge,
  Button,
  Modal,
  PriorityBadge,
  SelectInput,
  StatusBadge,
  TextArea,
  TextInput,
} from './ui';
import { Icon } from './Icons';

export interface TaskFilterState {
  status: string;
  priority: string;
  branchId: string;
  categoryId: string;
  assigneeMembershipId: string;
  search: string;
  from: string;
  to: string;
}

export const EMPTY_TASK_FILTERS: TaskFilterState = {
  status: '',
  priority: '',
  branchId: '',
  categoryId: '',
  assigneeMembershipId: '',
  search: '',
  from: '',
  to: '',
};

const TIME_SUFFIX_RE = /^(.+?)\s*[—–-]\s*([01]?\d|2[0-3]):([0-5]\d)\s*$/;

export interface TaskSeriesDayBucket {
  localDate: string;
  label: string;
  isToday: boolean;
  tasks: Task[];
}

export interface TaskSeriesGroup {
  key: string;
  baseTitle: string;
  tasks: Task[];
  activeTask: Task;
  dayBuckets: TaskSeriesDayBucket[];
  overdueCount: number;
}

export type GroupedTaskItem =
  | { kind: 'single'; key: string; task: Task }
  | { kind: 'series'; key: string; group: TaskSeriesGroup };

export function extractTaskSeriesMeta(
  task: Task,
  timeZone: string,
  timeFormat: '12h' | '24h' = '12h',
): {
  groupKey: string | null;
  baseTitle: string;
  slotLabel: string;
} {
  const trimmed = task.title.trim();
  const match = TIME_SUFFIX_RE.exec(trimmed);
  const baseTitle = match ? match[1]!.trim() : trimmed;
  const rawSlot = match
    ? `${match[2]!.padStart(2, '0')}:${match[3]!}`
    : task.startAt || task.dueAt
      ? formatTime(task.startAt || task.dueAt, timeZone)
      : null;
  const slotLabel = rawSlot ? formatSlotTime(rawSlot, timeFormat, timeZone) : task.localDate;

  if (task.templateId) {
    return {
      groupKey: `tpl:${task.templateId}:${task.branchId ?? ''}`,
      baseTitle,
      slotLabel,
    };
  }
  if (match) {
    return {
      groupKey: `series:${baseTitle}:${task.branchId ?? ''}:${task.categoryId}`,
      baseTitle,
      slotLabel,
    };
  }
  return {
    groupKey: null,
    baseTitle: trimmed,
    slotLabel,
  };
}

function pickActiveSeriesTask(tasks: Task[], today: string, nowMs: number): Task {
  const sorted = [...tasks].sort((a, b) => {
    const aTime = new Date(a.startAt || a.dueAt || a.createdAt).getTime();
    const bTime = new Date(b.startAt || b.dueAt || b.createdAt).getTime();
    return aTime - bTime;
  });

  const actionable = sorted.filter((t) => t.status !== 'completed' && t.status !== 'cancelled');
  const pool = actionable.length > 0 ? actionable : sorted;

  // 1) جولة نشطة حاليًا (بدأت ولم ينتهِ وقت استحقاقها بعد)
  const inWindow = pool.find((t) => {
    const startMs = new Date(t.startAt).getTime();
    const dueMs = t.dueAt ? new Date(t.dueAt).getTime() : startMs + 3_600_000;
    return startMs <= nowMs && nowMs <= dueMs;
  });
  if (inWindow) return inWindow;

  // 2) أقرب جولة قادمة في نفس اليوم الحالي
  const upcomingToday = pool.find((t) => {
    if (t.localDate !== today) return false;
    const dueMs = t.dueAt ? new Date(t.dueAt).getTime() : new Date(t.startAt).getTime();
    return dueMs >= nowMs;
  });
  if (upcomingToday) return upcomingToday;

  // 3) أي جولة في اليوم الحالي (الأحدث في اليوم)
  const todayTasks = pool.filter((t) => t.localDate === today);
  if (todayTasks.length > 0) return todayTasks[todayTasks.length - 1]!;

  // 4) أقرب جولة مستقبلية
  const upcomingAny = pool.find((t) => new Date(t.startAt).getTime() >= nowMs);
  if (upcomingAny) return upcomingAny;

  // 5) أحدث جولة في السلسلة
  return pool[pool.length - 1] ?? sorted[0]!;
}

export function groupTasksIntoItems(tasks: Task[], timeZone: string): GroupedTaskItem[] {
  const today = todayInZone(timeZone);
  const nowMs = Date.now();
  const buckets = new Map<string, { baseTitle: string; tasks: Task[] }>();
  const order: Array<{ type: 'single'; task: Task } | { type: 'bucket'; key: string }> = [];

  for (const task of tasks) {
    const meta = extractTaskSeriesMeta(task, timeZone);
    if (!meta.groupKey) {
      order.push({ type: 'single', task });
      continue;
    }
    const existing = buckets.get(meta.groupKey);
    if (existing) {
      existing.tasks.push(task);
    } else {
      buckets.set(meta.groupKey, { baseTitle: meta.baseTitle, tasks: [task] });
      order.push({ type: 'bucket', key: meta.groupKey });
    }
  }

  const result: GroupedTaskItem[] = [];
  for (const entry of order) {
    if (entry.type === 'single') {
      result.push({ kind: 'single', key: entry.task.id, task: entry.task });
      continue;
    }
    const bucket = buckets.get(entry.key);
    if (!bucket) continue;
    if (bucket.tasks.length === 1) {
      const onlyTask = bucket.tasks[0]!;
      result.push({ kind: 'single', key: onlyTask.id, task: onlyTask });
      continue;
    }

    const sortedTasks = [...bucket.tasks].sort((a, b) => {
      const aTime = new Date(a.startAt || a.dueAt || a.createdAt).getTime();
      const bTime = new Date(b.startAt || b.dueAt || b.createdAt).getTime();
      return aTime - bTime;
    });

    const activeTask = pickActiveSeriesTask(sortedTasks, today, nowMs);
    const byDate = new Map<string, Task[]>();
    for (const task of sortedTasks) {
      const dateKey = task.localDate || today;
      const list = byDate.get(dateKey);
      if (list) list.push(task);
      else byDate.set(dateKey, [task]);
    }

    const dayBuckets: TaskSeriesDayBucket[] = [...byDate.entries()]
      .sort(([dateA], [dateB]) => {
        if (dateA === today && dateB !== today) return -1;
        if (dateB === today && dateA !== today) return 1;
        return dateB.localeCompare(dateA);
      })
      .map(([localDate, dayTasks]) => ({
        localDate,
        label:
          localDate === today
            ? `اليوم (${formatDate(`${localDate}T12:00:00Z`, timeZone)})`
            : formatDate(`${localDate}T12:00:00Z`, timeZone),
        isToday: localDate === today,
        tasks: dayTasks,
      }));

    const overdueCount = sortedTasks.filter((t) => isTaskOverdue(t)).length;

    result.push({
      kind: 'series',
      key: entry.key,
      group: {
        key: entry.key,
        baseTitle: bucket.baseTitle,
        tasks: sortedTasks,
        activeTask,
        dayBuckets,
        overdueCount,
      },
    });
  }

  return result;
}

export function TaskSeriesDetailsView({
  group,
  timeZone,
  features,
  onDeleteSeries,
  onQuickComplete: _onQuickComplete,
  onSnoozeRushHour: _onSnoozeRushHour,
  onArchiveMissed,
  onCloseModal,
  showTitle = false,
}: {
  group: TaskSeriesGroup;
  timeZone: string;
  features?: Partial<OperationalFeaturesConfig>;
  onDeleteSeries?: (group: TaskSeriesGroup) => void;
  onQuickComplete?: (task: Task) => void;
  onSnoozeRushHour?: (task: Task) => void;
  onArchiveMissed?: (group: TaskSeriesGroup) => void;
  onCloseModal?: () => void;
  showTitle?: boolean;
}) {
  const [showMissedDetails, setShowMissedDetails] = useState(false);
  const { settings } = useAuth();
  const timeFormat = settings?.timeFormat ?? '12h';
  const { activeTask, dayBuckets, overdueCount } = group;
  const activeMeta = extractTaskSeriesMeta(activeTask, timeZone, timeFormat);
  const activeOverdue = isTaskOverdue(activeTask);

  const primaryBucket = dayBuckets[0];
  const todayTasks = primaryBucket?.isToday ? primaryBucket.tasks : [];

  const complianceStats = useMemo(() => {
    if (todayTasks.length === 0) return null;
    const nowMs = Date.now();
    const pastOrDueTasks = todayTasks.filter((t) => {
      if (t.status === 'completed') return true;
      if (!t.dueAt) return false;
      return new Date(t.dueAt).getTime() <= nowMs;
    });
    const completedCount = todayTasks.filter((t) => t.status === 'completed').length;
    const totalDue = pastOrDueTasks.length;
    if (totalDue === 0) {
      return { percentage: 100, completed: 0, total: 0, isPerfect: true };
    }
    const pct = Math.round((completedCount / totalDue) * 100);
    return {
      percentage: pct,
      completed: completedCount,
      total: totalDue,
      isPerfect: pct === 100,
    };
  }, [todayTasks]);

  const missedTodaySlots = useMemo(() => {
    return todayTasks.filter(
      (t) => t.status === 'cancelled' || (t.status !== 'completed' && isTaskOverdue(t)),
    );
  }, [todayTasks]);

  const upcomingTodaySlots = useMemo(() => {
    const missedIds = new Set(missedTodaySlots.map((t) => t.id));
    return (primaryBucket?.tasks ?? group.tasks).filter((t) => !missedIds.has(t.id));
  }, [group.tasks, missedTodaySlots, primaryBucket]);

  const timelineActive = features?.roundsTimelineEnabled !== false;

  const renderSlotChip = (slotTask: Task) => {
    const slotMeta = extractTaskSeriesMeta(slotTask, timeZone, timeFormat);
    const isCurrent = slotTask.id === activeTask.id;
    const isDone = slotTask.status === 'completed';
    const isSlotOverdue = isTaskOverdue(slotTask);

    return (
      <Link
        key={slotTask.id}
        to={`/tasks/${slotTask.id}`}
        className={`series-slot-chip ${isCurrent ? 'is-current' : ''} ${
          isDone ? 'is-done' : ''
        } ${isSlotOverdue ? 'is-overdue' : ''}`}
        style={
          timelineActive
            ? {
                borderColor: isDone
                  ? 'var(--success)'
                  : isCurrent
                  ? 'var(--primary)'
                  : isSlotOverdue
                  ? 'var(--danger)'
                  : undefined,
                background: isDone
                  ? 'var(--success-soft, rgba(22,163,74,0.12))'
                  : isCurrent
                  ? 'var(--primary-soft, rgba(37,99,235,0.15))'
                  : isSlotOverdue
                  ? 'rgba(239,68,68,0.10)'
                  : undefined,
                color: isDone
                  ? 'var(--success)'
                  : isCurrent
                  ? 'var(--primary)'
                  : isSlotOverdue
                  ? 'var(--danger)'
                  : undefined,
              }
            : undefined
        }
        title={`${slotTask.title} — ${
          isDone
            ? '✓ ' + translate('مكتملة')
            : isCurrent
            ? '⚡ ' + translate('الجولة الحالية الآن')
            : isSlotOverdue
            ? '⚠️ ' + translate('فائتة / متأخرة')
            : translate('قادمة')
        } (${slotTask.dueAt ? formatDateTime(slotTask.dueAt, timeZone) : ''})`}
        onClick={onCloseModal}
      >
        <span
          className="series-slot-dot"
          style={
            timelineActive
              ? {
                  background: isDone
                    ? 'var(--success)'
                    : isCurrent
                    ? 'var(--primary)'
                    : isSlotOverdue
                    ? 'var(--danger)'
                    : 'var(--border)',
                  boxShadow: isCurrent ? '0 0 0 3px rgba(37,99,235,0.3)' : undefined,
                }
              : undefined
          }
        />
        <bdi>{slotMeta.slotLabel}</bdi>
        {isDone ? <span style={{ fontSize: 10, marginRight: 2 }}>✓</span> : null}
      </Link>
    );
  };

  return (
    <div className="series-modal-content col" style={{ gap: 14 }}>
      {showTitle ? (
        <div
          className="row wrap"
          style={{
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
            paddingBottom: 8,
            borderBottom: '1px solid var(--border)',
          }}
        >
          <div className="row wrap" style={{ gap: 8, alignItems: 'center' }}>
            <span style={{ fontWeight: 700, fontSize: '0.98rem' }}>{group.baseTitle}</span>
            <PriorityBadge priority={activeTask.priority} />
            {features?.roundsComplianceScoreEnabled !== false && complianceStats ? (
              <span
                className="badge"
                style={{
                  background: complianceStats.isPerfect
                    ? 'rgba(22, 163, 74, 0.16)'
                    : complianceStats.percentage >= 80
                    ? 'rgba(37, 99, 235, 0.16)'
                    : 'rgba(239, 68, 68, 0.16)',
                  color: complianceStats.isPerfect
                    ? 'var(--success)'
                    : complianceStats.percentage >= 80
                    ? 'var(--primary)'
                    : 'var(--danger)',
                  fontWeight: 700,
                  fontSize: '0.72rem',
                  padding: '2px 8px',
                  borderRadius: 20,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  border: '1px solid currentColor',
                }}
              >
                <Icon name={complianceStats.isPerfect ? 'check-circle' : 'chart'} size={11} />
                <span>{complianceStats.percentage}%</span>
              </span>
            ) : null}
          </div>
          <div className="row wrap" style={{ gap: 6, alignItems: 'center' }}>
            <span className="series-pill" title="مهمة دورية متكررة">
              <Icon name="repeat" size={12} />
              <span>{group.tasks.length} {translate('جولة')}</span>
            </span>
            {onDeleteSeries ? (
              <button
                type="button"
                className="card-mini-btn is-danger"
                style={{ padding: '2px 8px', fontSize: 11, borderRadius: 6 }}
                title="حذف جولات هذه السلسلة"
                onClick={() => {
                  onCloseModal?.();
                  onDeleteSeries(group);
                }}
              >
                <Icon name="trash" size={11} />
                <span>{translate('حذف')}</span>
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* بطاقة الجولة الحالية المميزة */}
      <Link
        to={`/tasks/${activeTask.id}`}
        className={`series-spotlight ${activeOverdue ? 'is-overdue' : ''}`}
        title="اضغط لفتح الجولة الحالية أو القادمة"
        onClick={onCloseModal}
      >
        <div className="series-spotlight-main">
          <span className="series-spotlight-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Icon name="clock" size={14} />
            <span>{translate('الجولة الحالية / القادمة الآن')}</span>
            {isTaskSnoozed(activeTask.id) ? (
              <span
                style={{
                  background: 'rgba(234, 179, 8, 0.22)',
                  color: '#eab308',
                  border: '1px solid rgba(234, 179, 8, 0.55)',
                  fontSize: 10.5,
                  fontWeight: 700,
                  padding: '1px 6px',
                  borderRadius: 4,
                }}
              >
                {translate('مؤجلة ⏰')}
              </span>
            ) : null}
          </span>
          <span className="series-spotlight-time">
            <bdi>{activeMeta.slotLabel}</bdi>
          </span>
        </div>
        <div className="series-spotlight-sub">
          <span>
            {isTaskSnoozed(activeTask.id) ? (
              <span style={{ color: '#eab308', fontWeight: 600 }}>
                {translate('مؤجلة حتى')} {activeTask.dueAt ? formatTime(activeTask.dueAt, timeZone) : '—'}
              </span>
            ) : activeTask.dueAt ? (
              `${translate('المهلة حتى')} ${formatTime(activeTask.dueAt, timeZone)}`
            ) : (
              translate('بدون موعد')
            )}
          </span>
          <span className="series-open-link">{translate('فتح تفاصيل الجولة ←')}</span>
        </div>
      </Link>

      {/* مواعيد اليوم بالتفصيل */}
      <div className="series-slots-section">
        <div className="series-slots-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
          <span className="strong small">
            {primaryBucket?.isToday
              ? `${translate('مواعيد اليوم')} (${upcomingTodaySlots.length} جولة)`
              : `${translate('أحدث المواعيد')} (${primaryBucket?.label ?? ''})`}
          </span>
          <div className="row" style={{ gap: 6, alignItems: 'center' }}>
            {overdueCount > 0 ? (
              <span className="tiny danger-text strong">{overdueCount} {translate('متأخرة')}</span>
            ) : null}
            {overdueCount > 0 && onArchiveMissed ? (
              <button
                type="button"
                className="card-mini-btn is-danger"
                style={{ padding: '2px 8px', fontSize: 11, borderRadius: 6 }}
                title="أرشفة وتصفية الجولات الفائتة السابقة لتنظيف اللوحة"
                onClick={() => onArchiveMissed(group)}
              >
                <Icon name="trash" size={11} /> {translate('تصفية الفائتة')}
              </button>
            ) : null}
          </div>
        </div>

        <div className="series-slots-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(88px, 1fr))', gap: 8 }}>
          {upcomingTodaySlots.map((slotTask) => (
            <div key={slotTask.id} onClick={onCloseModal}>
              {renderSlotChip(slotTask)}
            </div>
          ))}
        </div>

        {dayBuckets.length > 1 ? (
          <div className="series-days-expanded" style={{ marginTop: 12 }}>
            {dayBuckets.slice(1).map((bucket) => (
              <div key={bucket.localDate} className="series-day-group" style={{ marginTop: 8 }}>
                <div className="series-day-title" style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0' }}>
                  <span className="strong small">{bucket.label}</span>
                  <span className="tiny muted">{bucket.tasks.length} جولة</span>
                </div>
                <div className="series-slots-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(88px, 1fr))', gap: 8 }}>
                  {bucket.tasks.map((slotTask) => (
                    <div key={slotTask.id} onClick={onCloseModal}>
                      {renderSlotChip(slotTask)}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : null}

        {missedTodaySlots.length > 0 ? (
          <div
            style={{
              marginTop: 12,
              borderRadius: 8,
              background: 'rgba(239, 68, 68, 0.06)',
              border: '1px solid rgba(239, 68, 68, 0.22)',
              overflow: 'hidden',
            }}
          >
            <button
              type="button"
              onClick={() => setShowMissedDetails((prev) => !prev)}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '8px 12px',
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                color: 'var(--danger)',
                fontWeight: 600,
                fontSize: '0.82rem',
              }}
              title="اضغط لعرض أو إخفاء تفاصيل الجولات الفائتة"
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Icon name="x" size={14} />
                <span>{translate('الجولات الفائتة اليوم')} ({missedTodaySlots.length})</span>
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: '0.78rem', opacity: 0.9 }}>
                <span>{showMissedDetails ? translate('إخفاء التفاصيل') : translate('عرض التفاصيل')}</span>
                <Icon name={showMissedDetails ? 'chevron-up' : 'chevron-down'} size={13} />
              </span>
            </button>

            {showMissedDetails ? (
              <div style={{ padding: '6px 12px 10px' }}>
                <div className="series-slots-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(88px, 1fr))', gap: 8 }}>
                  {missedTodaySlots.map((slotTask) => {
                    const slotMeta = extractTaskSeriesMeta(slotTask, timeZone, timeFormat);
                    return (
                      <Link
                        key={slotTask.id}
                        to={`/tasks/${slotTask.id}`}
                        className="series-slot-chip is-overdue"
                        style={{
                          borderColor: 'var(--danger)',
                          background: 'rgba(239, 68, 68, 0.16)',
                          color: 'var(--danger)',
                          fontWeight: 700,
                        }}
                        title={`${slotTask.title} — جولة فائتة`}
                        onClick={onCloseModal}
                      >
                        <span className="series-slot-dot" style={{ background: 'var(--danger)' }} />
                        <bdi>{slotMeta.slotLabel}</bdi>
                        <span style={{ fontSize: 10, marginRight: 2 }}>✕</span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function TaskSeriesCard({
  group,
  timeZone,
  features,
  onDeleteSeries,
  onQuickComplete,
  onSnoozeRushHour,
  onArchiveMissed,
}: {
  group: TaskSeriesGroup;
  timeZone: string;
  features?: Partial<OperationalFeaturesConfig>;
  onDeleteSeries?: (group: TaskSeriesGroup) => void;
  onQuickComplete?: (task: Task) => void;
  onSnoozeRushHour?: (task: Task) => void;
  onArchiveMissed?: (group: TaskSeriesGroup) => void;
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const { settings } = useAuth();
  const timeFormat = settings?.timeFormat ?? '12h';
  const { activeTask, dayBuckets } = group;
  const activeMeta = extractTaskSeriesMeta(activeTask, timeZone, timeFormat);
  const activeOverdue = isTaskOverdue(activeTask);

  const primaryBucket = dayBuckets[0];
  const todayTasks = primaryBucket?.isToday ? primaryBucket.tasks : [];

  const complianceStats = useMemo(() => {
    if (todayTasks.length === 0) return null;
    const nowMs = Date.now();
    const pastOrDueTasks = todayTasks.filter((t) => {
      if (t.status === 'completed') return true;
      if (!t.dueAt) return false;
      return new Date(t.dueAt).getTime() <= nowMs;
    });
    const completedCount = todayTasks.filter((t) => t.status === 'completed').length;
    const totalDue = pastOrDueTasks.length;
    if (totalDue === 0) {
      return { percentage: 100, completed: 0, total: 0, isPerfect: true };
    }
    const pct = Math.round((completedCount / totalDue) * 100);
    return {
      percentage: pct,
      completed: completedCount,
      total: totalDue,
      isPerfect: pct === 100,
    };
  }, [todayTasks]);

  const missedTodaySlots = useMemo(() => {
    return todayTasks.filter(
      (t) => t.status === 'cancelled' || (t.status !== 'completed' && isTaskOverdue(t)),
    );
  }, [todayTasks]);

  const upcomingTodaySlots = useMemo(() => {
    const missedIds = new Set(missedTodaySlots.map((t) => t.id));
    return (primaryBucket?.tasks ?? group.tasks).filter((t) => !missedIds.has(t.id));
  }, [group.tasks, missedTodaySlots, primaryBucket]);

  return (
    <>
      {/* البطاقة المدمجة والمختصرة على لوحة كانبان */}
      <div
        className={`task-card task-series-card task-series-compact ${activeOverdue ? 'overdue' : ''}`}
        onClick={() => setModalOpen(true)}
      >
        <div className="row wrap" style={{ justifyContent: 'space-between', gap: 6, alignItems: 'center' }}>
          <div className="row wrap" style={{ gap: 6, alignItems: 'center' }}>
            <PriorityBadge priority={activeTask.priority} />
            {features?.roundsComplianceScoreEnabled !== false && complianceStats ? (
              <span
                className="badge"
                style={{
                  background: complianceStats.isPerfect
                    ? 'rgba(22, 163, 74, 0.16)'
                    : complianceStats.percentage >= 80
                    ? 'rgba(37, 99, 235, 0.16)'
                    : 'rgba(239, 68, 68, 0.16)',
                  color: complianceStats.isPerfect
                    ? 'var(--success)'
                    : complianceStats.percentage >= 80
                    ? 'var(--primary)'
                    : 'var(--danger)',
                  fontWeight: 700,
                  fontSize: '0.72rem',
                  padding: '2px 8px',
                  borderRadius: 20,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  border: '1px solid currentColor',
                }}
                title={`نسبة الالتزام بالجولات اليوم: ${complianceStats.completed} مكتملة من ${complianceStats.total} مستحقة`}
              >
                <Icon name={complianceStats.isPerfect ? 'check-circle' : 'chart'} size={11} />
                <span>{complianceStats.percentage}%</span>
              </span>
            ) : null}
          </div>
          <span className="series-pill" title="مهمة دورية متكررة">
            <Icon name="repeat" size={12} />
            <span>{group.tasks.length} {translate('جولة')}</span>
          </span>
        </div>

        <div className="task-series-title-row">
          <div className="task-title" style={{ fontSize: '0.94rem', fontWeight: 700, lineHeight: 1.35, margin: '2px 0' }}>
            {group.baseTitle}
          </div>
        </div>

        <div className="series-compact-summary">
          <div className="series-compact-slot">
            <span style={{ color: activeOverdue ? 'var(--danger)' : 'var(--primary)', fontWeight: 700 }}>
              ⚡ {activeMeta.slotLabel}
            </span>
            {activeTask.dueAt ? (
              <span className="tiny muted" style={{ fontSize: '0.75rem' }}>({formatTime(activeTask.dueAt, timeZone)})</span>
            ) : null}
          </div>
          <div className="series-compact-action">
            <span>{translate('عرض كل الجولات')} ({upcomingTodaySlots.length})</span>
            <Icon name="chevron-left" size={13} />
          </div>
        </div>
      </div>

      {/* النافذة المنبثقة الشاملة عند النقر للتعمق في جميع الجولات */}
      {modalOpen ? (
        <Modal
          open={modalOpen}
          onClose={() => setModalOpen(false)}
          title={`سلسلة جولات: ${group.baseTitle}`}
          wide
          footer={
            <div className="row wrap" style={{ width: '100%', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <div>
                {onDeleteSeries ? (
                  <Button
                    variant="danger"
                    size="sm"
                    icon="trash"
                    onClick={() => {
                      setModalOpen(false);
                      onDeleteSeries(group);
                    }}
                  >
                    {translate('حذف جولات هذه السلسلة')}
                  </Button>
                ) : null}
              </div>
              <Button variant="ghost" size="sm" onClick={() => setModalOpen(false)}>
                {translate('إغلاق')}
              </Button>
            </div>
          }
        >
          <TaskSeriesDetailsView
            group={group}
            timeZone={timeZone}
            features={features}
            onDeleteSeries={onDeleteSeries}
            onQuickComplete={onQuickComplete}
            onSnoozeRushHour={onSnoozeRushHour}
            onArchiveMissed={onArchiveMissed}
            onCloseModal={() => setModalOpen(false)}
            showTitle={false}
          />
        </Modal>
      ) : null}
    </>
  );
}

/**
 * بطاقة/زر المركز الموحد للمهام المجدولة (ScheduledSeriesHubCard)
 * عند وجود أكثر من قالب مجدول، تجمعهم في بطاقة واحدة مدمجة وأنيقة على اللوحة (~95px)
 * كزر مدخل يفتح شاشة المجدول الكاملة بجميع القوالب والجولات.
 */
export function ScheduledSeriesHubCard({
  groups,
  timeZone,
  features,
  onDeleteSeries,
  onQuickComplete,
  onSnoozeRushHour,
  onArchiveMissed,
}: {
  groups: TaskSeriesGroup[];
  timeZone: string;
  features?: Partial<OperationalFeaturesConfig>;
  onDeleteSeries?: (group: TaskSeriesGroup) => void;
  onQuickComplete?: (task: Task) => void;
  onSnoozeRushHour?: (task: Task) => void;
  onArchiveMissed?: (group: TaskSeriesGroup) => void;
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedTab, setSelectedTab] = useState<string>('all');
  const { settings } = useAuth();
  const timeFormat = settings?.timeFormat ?? '12h';
  const navigate = useNavigate();

  const totalTasksCount = useMemo(() => {
    return groups.reduce((acc, g) => acc + g.tasks.length, 0);
  }, [groups]);

  const allActiveTasks = useMemo(() => {
    return groups.map((g) => g.activeTask);
  }, [groups]);

  const earliestActive = useMemo(() => {
    const sorted = [...allActiveTasks].sort((a, b) => {
      const tA = a.dueAt ? new Date(a.dueAt).getTime() : Infinity;
      const tB = b.dueAt ? new Date(b.dueAt).getTime() : Infinity;
      return tA - tB;
    });
    return sorted[0] || groups[0]?.activeTask;
  }, [allActiveTasks, groups]);

  const earliestMeta = earliestActive ? extractTaskSeriesMeta(earliestActive, timeZone, timeFormat) : null;
  const earliestOverdue = earliestActive ? isTaskOverdue(earliestActive) : false;

  const overallCompliance = useMemo(() => {
    let completed = 0;
    let totalDue = 0;
    const nowMs = Date.now();
    for (const g of groups) {
      const todayTasks = g.dayBuckets[0]?.isToday ? g.dayBuckets[0].tasks : [];
      completed += todayTasks.filter((t) => t.status === 'completed').length;
      totalDue += todayTasks.filter((t) => {
        if (t.status === 'completed') return true;
        if (!t.dueAt) return false;
        return new Date(t.dueAt).getTime() <= nowMs;
      }).length;
    }
    if (totalDue === 0) return { percentage: 100, isPerfect: true };
    const pct = Math.round((completed / totalDue) * 100);
    return { percentage: pct, isPerfect: pct === 100 };
  }, [groups]);

  const templateNamesSummary = useMemo(() => {
    return groups.map((g) => g.baseTitle).join(' • ');
  }, [groups]);

  const activeGroup = useMemo(() => {
    if (selectedTab === 'all') return null;
    return groups.find((g) => g.baseTitle === selectedTab || g.activeTask.id === selectedTab);
  }, [groups, selectedTab]);

  return (
    <>
      {/* البطاقة الموحدة للمجدول على لوحة كانبان - بارتفاع ثابت مدمج */}
      <div
        className={`task-card task-series-card task-series-compact scheduled-series-hub-card ${
          earliestOverdue ? 'overdue' : ''
        }`}
        onClick={() => setModalOpen(true)}
      >
        <div className="row wrap" style={{ justifyContent: 'space-between', gap: 6, alignItems: 'center' }}>
          <div className="row wrap" style={{ gap: 6, alignItems: 'center' }}>
            <span
              className="badge"
              style={{
                background: 'rgba(56, 189, 248, 0.14)',
                color: 'var(--primary-strong, #38bdf8)',
                fontWeight: 700,
                fontSize: '0.72rem',
                padding: '2px 8px',
                borderRadius: 20,
                border: '1px solid rgba(56, 189, 248, 0.35)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <Icon name="repeat" size={11} />
              <span>{groups.length} {translate('قوالب مجدولة')}</span>
            </span>

            {overallCompliance ? (
              <span
                className="badge"
                style={{
                  background: overallCompliance.isPerfect
                    ? 'rgba(22, 163, 74, 0.16)'
                    : 'rgba(37, 99, 235, 0.16)',
                  color: overallCompliance.isPerfect ? 'var(--success)' : 'var(--primary)',
                  fontWeight: 700,
                  fontSize: '0.72rem',
                  padding: '2px 8px',
                  borderRadius: 20,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  border: '1px solid currentColor',
                }}
              >
                <Icon name={overallCompliance.isPerfect ? 'check-circle' : 'chart'} size={11} />
                <span>{overallCompliance.percentage}%</span>
              </span>
            ) : null}
          </div>

          <span className="series-pill" title="إجمالي الجولات المجدولة لليوم">
            <Icon name="calendar" size={12} />
            <span>{totalTasksCount} {translate('جولة')}</span>
          </span>
        </div>

        <div className="task-series-title-row">
          <div className="task-title" style={{ fontSize: '0.94rem', fontWeight: 700, lineHeight: 1.35, margin: '2px 0' }}>
            {translate('المهام والجولات المجدولة اليوم')}
          </div>
          <div
            className="tiny muted"
            style={{
              fontSize: '0.74rem',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              maxWidth: '100%',
              opacity: 0.85,
            }}
            title={templateNamesSummary}
          >
            {templateNamesSummary}
          </div>
        </div>

        <div className="series-compact-summary">
          <div className="series-compact-slot">
            <span style={{ color: earliestOverdue ? 'var(--danger)' : 'var(--primary)', fontWeight: 700 }}>
              ⚡ {earliestMeta?.slotLabel ?? translate('الجولات اليوم')}
            </span>
            {earliestActive?.dueAt ? (
              <span className="tiny muted" style={{ fontSize: '0.75rem' }}>
                ({formatTime(earliestActive.dueAt, timeZone)})
              </span>
            ) : null}
          </div>
          <div className="series-compact-action">
            <span>{translate('فتح المجدول')} ({totalTasksCount})</span>
            <Icon name="chevron-left" size={13} />
          </div>
        </div>
      </div>

      {/* النافذة الشاملة لمركز المهام المجدولة */}
      {modalOpen ? (
        <Modal
          open={modalOpen}
          onClose={() => setModalOpen(false)}
          title={`مركز المهام المجدولة (${groups.length} قوالب • ${totalTasksCount} جولة)`}
          wide
          footer={
            <div className="row wrap" style={{ width: '100%', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <Button
                variant="ghost"
                size="sm"
                icon="repeat"
                onClick={() => {
                  setModalOpen(false);
                  navigate('/templates');
                }}
              >
                {translate('إدارة قوالب التكرار')}
              </Button>
              <Button variant="primary" size="sm" onClick={() => setModalOpen(false)}>
                {translate('إغلاق')}
              </Button>
            </div>
          }
        >
          <div className="col" style={{ gap: 14 }}>
            {/* شريط التبويبات للتنقل بين القوالب */}
            <div
              className="hub-tabs-row"
              style={{
                display: 'flex',
                gap: 6,
                overflowX: 'auto',
                paddingBottom: 4,
                borderBottom: '1px solid var(--border)',
              }}
            >
              <button
                type="button"
                className={`btn btn-sm ${selectedTab === 'all' ? 'btn-primary' : 'btn-ghost'}`}
                style={{ borderRadius: 20, whiteSpace: 'nowrap', fontSize: '0.8rem', padding: '4px 12px' }}
                onClick={() => setSelectedTab('all')}
              >
                <span>{translate('كافة القوالب')} ({totalTasksCount})</span>
              </button>
              {groups.map((g) => {
                const isSelected = selectedTab === g.baseTitle;
                return (
                  <button
                    key={g.activeTask.id}
                    type="button"
                    className={`btn btn-sm ${isSelected ? 'btn-primary' : 'btn-ghost'}`}
                    style={{ borderRadius: 20, whiteSpace: 'nowrap', fontSize: '0.8rem', padding: '4px 12px' }}
                    onClick={() => setSelectedTab(g.baseTitle)}
                  >
                    <span>{g.baseTitle} ({g.tasks.length})</span>
                  </button>
                );
              })}
            </div>

            {/* محتوى التبويب المختار */}
            {selectedTab === 'all' ? (
              <div className="col" style={{ gap: 16 }}>
                {groups.map((grp) => (
                  <div
                    key={grp.activeTask.id}
                    className="hub-group-card"
                    style={{
                      background: 'var(--surface-1)',
                      border: '1px solid var(--border)',
                      borderRadius: 10,
                      padding: 14,
                    }}
                  >
                    <TaskSeriesDetailsView
                      group={grp}
                      timeZone={timeZone}
                      features={features}
                      onDeleteSeries={onDeleteSeries}
                      onQuickComplete={onQuickComplete}
                      onSnoozeRushHour={onSnoozeRushHour}
                      onArchiveMissed={onArchiveMissed}
                      onCloseModal={() => setModalOpen(false)}
                      showTitle={true}
                    />
                  </div>
                ))}
              </div>
            ) : activeGroup ? (
              <div
                className="hub-group-card"
                style={{
                  background: 'var(--surface-1)',
                  border: '1px solid var(--border)',
                  borderRadius: 10,
                  padding: 14,
                }}
              >
                <TaskSeriesDetailsView
                  group={activeGroup}
                  timeZone={timeZone}
                  features={features}
                  onDeleteSeries={onDeleteSeries}
                  onQuickComplete={onQuickComplete}
                  onSnoozeRushHour={onSnoozeRushHour}
                  onArchiveMissed={onArchiveMissed}
                  onCloseModal={() => setModalOpen(false)}
                  showTitle={true}
                />
              </div>
            ) : null}
          </div>
        </Modal>
      ) : null}
    </>
  );
}

export function TaskCard({
  task,
  timeZone,
  assigneeCount,
  onCloneTask,
  onDeleteTask,
  onQuickComplete,
}: {
  task: Task;
  timeZone: string;
  assigneeCount?: number;
  onCloneTask?: (task: Task) => void;
  onDeleteTask?: (task: Task) => void;
  onQuickComplete?: (task: Task) => void;
}) {
  const overdue = isTaskOverdue(task);
  return (
    <div className={`task-card ${overdue ? 'overdue' : ''}`}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <PriorityBadge priority={task.priority} />
        {task.requiresProof ? (
          <span className="tiny muted" title="تتطلب إثبات إنجاز">
            <Icon name="paperclip" size={14} />
          </span>
        ) : null}
      </div>
      <Link
        to={`/tasks/${task.id}`}
        className="task-series-title-link"
        onMouseEnter={() => { try { void prefetchTaskDetails(getGateway(), task.id); } catch {} }}
        onTouchStart={() => { try { void prefetchTaskDetails(getGateway(), task.id); } catch {} }}
      >
        <div className="task-title">{task.title}</div>
      </Link>
      <div className="task-meta">
        <span className={overdue ? 'danger-text strong' : ''}>
          <Icon name="clock" size={13} /> {task.dueAt ? formatDateTime(task.dueAt, timeZone) : translate('بدون موعد')}
        </span>
        {assigneeCount && assigneeCount > 1 ? (
          <span>
            <Icon name="users" size={13} /> {assigneeCount}
          </span>
        ) : null}
      </div>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap', justifyContent: 'space-between' }}>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <StatusBadge status={task.status} />
          <ApprovalBadge state={task.approvalState} />
          {task.isPersonal ? <Badge tone="muted">{translate('شخصية')}</Badge> : null}
        </div>
        {onQuickComplete || onCloneTask || onDeleteTask ? (
          <div className="row" style={{ gap: 4 }}>
            {onQuickComplete &&
            (task.status === 'pending' ||
              task.status === 'scheduled' ||
              task.status === 'in_progress') ? (
              <button
                type="button"
                className="card-mini-btn"
                style={{
                  background: 'var(--success-soft, rgba(22,163,74,0.14))',
                  color: 'var(--success)',
                  borderColor: 'var(--success)',
                  fontWeight: 700,
                }}
                title="إنجاز سريع للمهمة"
                onClick={() => onQuickComplete(task)}
              >
                <Icon name="check" size={12} /> {translate('إنجاز سريع')}
              </button>
            ) : null}
            {onCloneTask ? (
              <button
                type="button"
                className="card-mini-btn"
                title="نسخ المهمة لفرع آخر"
                onClick={() => onCloneTask(task)}
              >
                <Icon name="branch" size={12} /> {translate('نسخ لفرع')}
              </button>
            ) : null}
            {onDeleteTask ? (
              <button
                type="button"
                className="card-mini-btn is-danger"
                title="حذف المهمة"
                onClick={() => onDeleteTask(task)}
              >
                <Icon name="trash" size={12} /> {translate('حذف')}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function TaskTable({
  tasks,
  timeZone,
  branchNames,
  memberNames,
  canDeleteTask,
  onDeleteTask,
  onDeleteSeries,
  onCloneTask,
  onQuickComplete,
}: {
  tasks: Task[];
  timeZone: string;
  branchNames: Map<string, string>;
  memberNames: Map<string, string>;
  canDeleteTask?: (task: Task) => boolean;
  onDeleteTask?: (task: Task) => void;
  onDeleteSeries?: (group: TaskSeriesGroup) => void;
  onCloneTask?: (task: Task) => void;
  onQuickComplete?: (task: Task) => void;
}) {
  const { settings } = useAuth();
  const timeFormat = settings?.timeFormat ?? '12h';
  const groupedItems = useMemo(() => groupTasksIntoItems(tasks, timeZone), [tasks, timeZone]);
  const [expandedSeriesKeys, setExpandedSeriesKeys] = useState<Record<string, boolean>>({});

  const toggleSeries = (key: string) => {
    setExpandedSeriesKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="table-wrap">
      <table className="table tasks-table">
        <thead>
          <tr>
            <th>{translate('المهمة')}</th>
            <th>{translate('الحالة')}</th>
            <th>{translate('الاعتماد')}</th>
            <th>{translate('الأولوية')}</th>
            <th>{translate('الفرع')}</th>
            <th>{translate('الاستحقاق')}</th>
            <th>{translate('المنشئ')}</th>
            <th aria-label="إجراءات" />
          </tr>
        </thead>
        <tbody>
          {groupedItems.map((item) => {
            if (item.kind === 'single') {
              const task = item.task;
              const overdue = isTaskOverdue(task);
              return (
                <tr key={task.id}>
                  <td>
                    <Link to={`/tasks/${task.id}`} className="strong">
                      {task.title}
                    </Link>
                    {task.isPersonal ? (
                      <span className="badge badge-muted" style={{ marginInlineStart: 6 }}>
                        شخصية
                      </span>
                    ) : null}
                  </td>
                  <td>
                    <StatusBadge status={task.status} />
                  </td>
                  <td>
                    <ApprovalBadge state={task.approvalState} />
                  </td>
                  <td>{priorityLabel(task.priority)}</td>
                  <td className="small muted">
                    {task.branchId ? (branchNames.get(task.branchId) ?? '—') : '—'}
                  </td>
                  <td className={overdue ? 'danger-text strong small' : 'small'}>
                    {task.dueAt ? formatDateTime(task.dueAt, timeZone) : '—'}
                  </td>
                  <td className="small muted">
                    {task.createdByMembershipId
                      ? memberNames.get(task.createdByMembershipId) ?? 'عضوية محذوفة'
                      : task.createdByUserId
                        ? 'المنصة'
                        : '—'}
                  </td>
                  <td>
                    <div className="actions">
                      <Link to={`/tasks/${task.id}`} className="btn btn-sm btn-ghost" aria-label="عرض">
                        عرض
                      </Link>
                      {onQuickComplete &&
                      (task.status === 'pending' ||
                        task.status === 'scheduled' ||
                        task.status === 'in_progress') ? (
                        <button
                          type="button"
                          className="card-mini-btn"
                          style={{
                            background: 'var(--success-soft, rgba(22,163,74,0.14))',
                            color: 'var(--success)',
                            borderColor: 'var(--success)',
                            fontWeight: 700,
                          }}
                          title="إنجاز سريع للمهمة"
                          onClick={() => onQuickComplete(task)}
                        >
                          <Icon name="check" size={12} /> {translate('إنجاز سريع')}
                        </button>
                      ) : null}
                      {onCloneTask ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          icon="branch"
                          aria-label="نسخ المهمة لفرع آخر"
                          onClick={() => onCloneTask(task)}
                        >
                          نسخ لفرع
                        </Button>
                      ) : null}
                      {onDeleteTask && (!canDeleteTask || canDeleteTask(task)) ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          icon="trash"
                          aria-label="حذف المهمة"
                          onClick={() => onDeleteTask(task)}
                        >
                          حذف
                        </Button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            }

            const { group } = item;
            const { activeTask } = group;
            const isExpanded = Boolean(expandedSeriesKeys[group.key]);
            const activeOverdue = isTaskOverdue(activeTask);
            const previewSlots = (group.dayBuckets[0]?.tasks ?? group.tasks).slice(0, 6);

            return (
              <Fragment key={group.key}>
                <tr className="series-table-row">
                  <td>
                    <div className="col" style={{ gap: 6 }}>
                      <div className="row wrap" style={{ gap: 8 }}>
                        <Link to={`/tasks/${activeTask.id}`} className="strong">
                          {group.baseTitle}
                        </Link>
                        <span className="series-pill">
                          <Icon name="repeat" size={11} />
                          <span>{group.tasks.length} {translate('جولة')}</span>
                        </span>
                        {group.overdueCount > 0 ? (
                          <span className="badge badge-danger">{group.overdueCount} متأخرة</span>
                        ) : null}
                      </div>
                      <div className="series-slots-grid" style={{ maxWidth: 460 }}>
                        {previewSlots.map((slotTask) => {
                          const slotMeta = extractTaskSeriesMeta(slotTask, timeZone, timeFormat);
                          const isCurrent = slotTask.id === activeTask.id;
                          const isDone = slotTask.status === 'completed';
                          const isSlotOverdue = isTaskOverdue(slotTask);
                          return (
                            <Link
                              key={slotTask.id}
                              to={`/tasks/${slotTask.id}`}
                              className={`series-slot-chip ${isCurrent ? 'is-current' : ''} ${
                                isDone ? 'is-done' : ''
                              } ${isSlotOverdue ? 'is-overdue' : ''}`}
                              title={`${slotTask.title} — ${
                                slotTask.dueAt ? formatDateTime(slotTask.dueAt, timeZone) : ''
                              }`}
                            >
                              <span className="series-slot-dot" />
                              <bdi>{slotMeta.slotLabel}</bdi>
                            </Link>
                          );
                        })}
                        <button
                          type="button"
                          className="series-inline-toggle"
                          onClick={() => toggleSeries(group.key)}
                        >
                          <Icon name={isExpanded ? 'chevron-up' : 'chevron-down'} size={12} />
                          <span>{isExpanded ? 'طيّ' : `كل الجولات (${group.tasks.length})`}</span>
                        </button>
                      </div>
                    </div>
                  </td>
                  <td>
                    <StatusBadge status={activeTask.status} />
                  </td>
                  <td>
                    <ApprovalBadge state={activeTask.approvalState} />
                  </td>
                  <td>{priorityLabel(activeTask.priority)}</td>
                  <td className="small muted">
                    {activeTask.branchId ? (branchNames.get(activeTask.branchId) ?? '—') : '—'}
                  </td>
                  <td className={activeOverdue ? 'danger-text strong small' : 'small'}>
                    <div>
                      {activeTask.dueAt ? formatDateTime(activeTask.dueAt, timeZone) : '—'}
                    </div>
                    <div className="tiny muted">{translate('الجولة الحالية / القادمة')}</div>
                  </td>
                  <td className="small muted">
                    {activeTask.createdByMembershipId
                      ? memberNames.get(activeTask.createdByMembershipId) ?? 'عضوية محذوفة'
                      : activeTask.createdByUserId
                        ? 'المنصة'
                        : '—'}
                  </td>
                  <td>
                    <div className="actions">
                      <Link
                        to={`/tasks/${activeTask.id}`}
                        className="btn btn-sm btn-primary"
                        aria-label="فتح الجولة الحالية"
                      >
                        {translate('الجولة الحالية')}
                      </Link>
                      {onQuickComplete &&
          (activeTask.status === 'pending' ||
            activeTask.status === 'scheduled' ||
            activeTask.status === 'in_progress') ? (
            <button
              type="button"
              className="card-mini-btn"
              style={{
                background: 'var(--success-soft, rgba(22,163,74,0.14))',
                color: 'var(--success)',
                borderColor: 'var(--success)',
                fontWeight: 700,
              }}
              title="إنجاز سريع للجولة الحالية"
              onClick={() => onQuickComplete(activeTask)}
            >
              <Icon name="check" size={12} /> {translate('إنجاز سريع')}
            </button>
          ) : null}
          {onCloneTask ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          icon="branch"
                          aria-label="نسخ لفرع آخر"
                          onClick={() => onCloneTask(activeTask)}
                        >
                          نسخ لفرع
                        </Button>
                      ) : null}
                      {onDeleteSeries && (!canDeleteTask || canDeleteTask(activeTask)) ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          icon="trash"
                          aria-label="حذف الجولات"
                          onClick={() => onDeleteSeries(group)}
                        >
                          حذف
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={isExpanded ? 'chevron-up' : 'chevron-down'}
                        onClick={() => toggleSeries(group.key)}
                      >
                        {isExpanded ? translate('طيّ') : translate('التفاصيل')}
                      </Button>
                    </div>
                  </td>
                </tr>
                {isExpanded
                  ? group.tasks.map((subTask) => {
                      const subOverdue = isTaskOverdue(subTask);
                      const subMeta = extractTaskSeriesMeta(subTask, timeZone, timeFormat);
                      return (
                        <tr key={subTask.id} className="series-sub-row">
                          <td style={{ paddingInlineStart: 28 }}>
                            <Link to={`/tasks/${subTask.id}`} className="small strong">
                              <span className="muted">↳ جولة </span>
                              <bdi>{subMeta.slotLabel}</bdi>
                              <span className="muted"> · {formatDate(subTask.startAt, timeZone)}</span>
                            </Link>
                          </td>
                          <td>
                            <StatusBadge status={subTask.status} />
                          </td>
                          <td>
                            <ApprovalBadge state={subTask.approvalState} />
                          </td>
                          <td className="small">{priorityLabel(subTask.priority)}</td>
                          <td className="small muted">
                            {subTask.branchId ? (branchNames.get(subTask.branchId) ?? '—') : '—'}
                          </td>
                          <td className={subOverdue ? 'danger-text strong small' : 'small'}>
                            {subTask.dueAt ? formatDateTime(subTask.dueAt, timeZone) : '—'}
                          </td>
                          <td className="small muted">—</td>
                          <td>
                            <div className="actions">
                              <Link to={`/tasks/${subTask.id}`} className="btn btn-sm btn-ghost">
                                عرض
                              </Link>
                              {onQuickComplete &&
                              (subTask.status === 'pending' ||
                                subTask.status === 'scheduled' ||
                                subTask.status === 'in_progress') ? (
                                <button
                                  type="button"
                                  className="card-mini-btn"
                                  style={{
                                    background: 'var(--success-soft, rgba(22,163,74,0.14))',
                                    color: 'var(--success)',
                                    borderColor: 'var(--success)',
                                    fontWeight: 700,
                                  }}
                                  title="إنجاز سريع لهذه الجولة"
                                  onClick={() => onQuickComplete(subTask)}
                                >
                                  <Icon name="check" size={12} /> {translate('إنجاز سريع')}
                                </button>
                              ) : null}
                              {onCloneTask ? (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  icon="branch"
                                  onClick={() => onCloneTask(subTask)}
                                >
                                  نسخ
                                </Button>
                              ) : null}
                              {onDeleteTask && (!canDeleteTask || canDeleteTask(subTask)) ? (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  icon="trash"
                                  aria-label="حذف الجولة"
                                  onClick={() => onDeleteTask(subTask)}
                                >
                                  حذف
                                </Button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function TaskFilterBar({
  value,
  onChange,
  branches,
  categories,
  members,
  showAssignee = true,
}: {
  value: TaskFilterState;
  onChange: (value: TaskFilterState) => void;
  branches: Branch[];
  categories: TaskCategory[];
  members: Membership[];
  showAssignee?: boolean;
}) {
  const set = (patch: Partial<TaskFilterState>) => onChange({ ...value, ...patch });
  return (
    <div className="filters">
      <SelectInput
        label={translate('الحالة')}
        value={value.status}
        onChange={(event) => set({ status: event.target.value })}
      >
        <option value="">{translate('كل الحالات')}</option>
        <option value="scheduled">{translate('مجدولة')}</option>
        <option value="pending">{translate('قيد الانتظار')}</option>
        <option value="in_progress">{translate('جارية')}</option>
        <option value="completed">{translate('مكتملة')}</option>
        <option value="cancelled">{translate('ملغاة')}</option>
      </SelectInput>
      <SelectInput
        label={translate('الأولوية')}
        value={value.priority}
        onChange={(event) => set({ priority: event.target.value })}
      >
        <option value="">{translate('كل الأولويات')}</option>
        <option value="urgent">{translate('عاجلة')}</option>
        <option value="high">{translate('عالية')}</option>
        <option value="normal">{translate('عادية')}</option>
        <option value="low">{translate('منخفضة')}</option>
      </SelectInput>
      <SelectInput
        label={translate('الفرع')}
        value={value.branchId}
        onChange={(event) => set({ branchId: event.target.value })}
      >
        <option value="">{translate('كل الفروع')}</option>
        {branches.map((branch) => (
          <option key={branch.id} value={branch.id}>
            {branch.name}
          </option>
        ))}
      </SelectInput>
      <SelectInput
        label={translate('الفئة')}
        value={value.categoryId}
        onChange={(event) => set({ categoryId: event.target.value })}
      >
        <option value="">{translate('كل الفئات')}</option>
        {categories.map((category) => (
          <option key={category.id} value={category.id}>
            {category.name}
          </option>
        ))}
      </SelectInput>
      {showAssignee ? (
        <SelectInput
          label={translate('المسؤول')}
          containerClassName="filter-span-2"
          value={value.assigneeMembershipId}
          onChange={(event) => set({ assigneeMembershipId: event.target.value })}
        >
          <option value="">{translate('كل المسؤولين')}</option>
          {members.map((member) => (
            <option key={member.id} value={member.id}>
              {member.jobTitle ?? member.employeeNo ?? member.id.slice(0, 8)}
            </option>
          ))}
        </SelectInput>
      ) : null}
      <TextInput
        label={translate('من تاريخ')}
        type="date"
        value={value.from}
        onChange={(event) => set({ from: event.target.value })}
      />
      <TextInput
        label={translate('إلى تاريخ')}
        type="date"
        value={value.to}
        onChange={(event) => set({ to: event.target.value })}
      />
    </div>
  );
}

export function TaskListSkeleton() {
  return (
    <div className="col" style={{ gap: 10 }}>
      {[0, 1, 2, 3].map((index) => (
        <div
          key={index}
          className="card"
          style={{ height: 56, opacity: 0.55 - index * 0.08 }}
          aria-hidden="true"
        />
      ))}
    </div>
  );
}

export function TaskDueText({ task, timeZone }: { task: Task; timeZone: string }) {
  if (!task.dueAt) return <span className="muted">بدون موعد</span>;
  return (
    <span className={isTaskOverdue(task) ? 'danger-text strong' : ''}>
      {formatDate(task.dueAt, timeZone)} · {relativeTime(task.dueAt)}
    </span>
  );
}

export function CloneTaskModal({
  task,
  gateway,
  actor,
  branches,
  members,
  branchNames,
  memberNames,
  onClose,
  onSuccess,
}: {
  task: Task | null;
  gateway: DataGateway;
  actor: { companyId: string; userId: string; membershipId: string | null } | null;
  branches: Branch[];
  members: Membership[];
  branchNames: Map<string, string>;
  memberNames: Map<string, string>;
  onClose: () => void;
  onSuccess: (createdTasks: Task[]) => void;
}) {
  const [title, setTitle] = useState('');
  const [selectedBranchIds, setSelectedBranchIds] = useState<string[]>([]);
  const [autoAdjustTitle, setAutoAdjustTitle] = useState(true);
  const [assigneeMode, setAssigneeMode] = useState<'branch_scope' | 'same_assignees' | 'custom'>(
    'branch_scope',
  );
  const [customAssigneeIds, setCustomAssigneeIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const branchBrandMap = useMemo(
    () => new Map(branches.map((b) => [b.id, b.brandId])),
    [branches],
  );

  useEffect(() => {
    if (!task) return;
    setTitle(task.title);
    setError(null);
    const otherBranches = branches.filter((b) => b.id !== task.branchId);
    setSelectedBranchIds(
      otherBranches.length > 0
        ? [otherBranches[0]!.id]
        : task.branchId
          ? [task.branchId]
          : [],
    );
    setAutoAdjustTitle(true);
    setAssigneeMode('branch_scope');
    setCustomAssigneeIds(task.assigneeScope.membershipIds);
  }, [branches, task]);

  return (
    <Modal
      open={Boolean(task)}
      title="استنساخ / نسخ المهمة إلى فرع آخر"
      onClose={() => {
        if (!busy) onClose();
      }}
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            إلغاء
          </Button>
          <Button
            variant="primary"
            icon="branch"
            loading={busy}
            onClick={async () => {
              if (!task || !actor) return;
              const targets: Array<string | null> =
                branches.length === 0 ? [null] : selectedBranchIds;
              if (targets.length === 0) {
                setError('اختر فرعًا واحدًا على الأقل للاستنساخ');
                return;
              }
              setBusy(true);
              setError(null);
              try {
                const created = await cloneTaskToBranches(gateway, actor, {
                  sourceTaskId: task.id,
                  targetBranchIds: targets,
                  customBaseTitle: title,
                  autoAdjustBranchName: autoAdjustTitle,
                  assigneeMode,
                  customAssigneeIds,
                  branchNames,
                  branchBrandMap,
                });
                onSuccess(created);
              } catch (cause) {
                setError(cause instanceof Error ? cause.message : 'تعذّر استنساخ المهمة');
              } finally {
                setBusy(false);
              }
            }}
          >
            نسخ المهمة ({selectedBranchIds.length || 1})
          </Button>
        </>
      }
    >
      {task ? (
        <div className="col" style={{ gap: 14 }}>
          {error ? <p className="danger-text small">{error}</p> : null}

          <TextInput
            label="عنوان المهمة"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />

          {branches.length > 0 ? (
            <div className="col" style={{ gap: 8 }}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <span className="small strong">اختر الفرع أو الفروع المستهدفة</span>
                <div className="row" style={{ gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() =>
                      setSelectedBranchIds(
                        branches.filter((b) => b.id !== task.branchId).map((b) => b.id),
                      )
                    }
                  >
                    كل الفروع الأخرى
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => setSelectedBranchIds(branches.map((b) => b.id))}
                  >
                    كل الفروع
                  </button>
                </div>
              </div>

              <div className="branch-checklist">
                {branches.map((branch) => {
                  const checked = selectedBranchIds.includes(branch.id);
                  const isSameBranch = branch.id === task.branchId;
                  const previewTitle = adaptTitleForBranch({
                    baseTitle: title || task.title,
                    sourceBranchId: task.branchId,
                    targetBranchId: branch.id,
                    branchNames,
                    autoAdjustBranchName: autoAdjustTitle,
                  });
                  return (
                    <label
                      key={branch.id}
                      className={`choice-card ${checked ? 'is-selected' : ''}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(event) => {
                          if (event.target.checked) {
                            setSelectedBranchIds((prev) => [...prev, branch.id]);
                          } else {
                            setSelectedBranchIds((prev) =>
                              prev.filter((id) => id !== branch.id),
                            );
                          }
                        }}
                      />
                      <div className="col" style={{ gap: 2, flex: 1 }}>
                        <div className="row" style={{ justifyContent: 'space-between' }}>
                          <span className="strong small">{branch.name}</span>
                          {isSameBranch ? (
                            <Badge tone="muted">الفرع الحالي للمهمة</Badge>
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
              checked={autoAdjustTitle}
              onChange={(event) => setAutoAdjustTitle(event.target.checked)}
            />
            <span className="small">
              تحديث اسم الفرع داخل العنوان تلقائيًا لكل فرع مستهدف
            </span>
          </label>

          <SelectInput
            label="إسناد المسؤولين في الفرع الجديد"
            value={assigneeMode}
            onChange={(event) =>
              setAssigneeMode(
                event.target.value as 'branch_scope' | 'same_assignees' | 'custom',
              )
            }
          >
            <option value="branch_scope">
              تلقائيًا لموظفي الفرع المختار (نطاق الفرع)
            </option>
            <option value="same_assignees">نفس المسؤولين في المهمة الأصلية</option>
            <option value="custom">اختيار موظفين محددين يدويًا</option>
          </SelectInput>

          {assigneeMode === 'custom' ? (
            <div className="branch-checklist" style={{ maxHeight: 160 }}>
              {members.map((member) => {
                const checked = customAssigneeIds.includes(member.id);
                const name =
                  memberNames.get(member.id) ??
                  member.jobTitle ??
                  member.id.slice(0, 8);
                return (
                  <label
                    key={member.id}
                    className={`choice-card ${checked ? 'is-selected' : ''}`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(event) => {
                        if (event.target.checked) {
                          setCustomAssigneeIds((prev) => [...prev, member.id]);
                        } else {
                          setCustomAssigneeIds((prev) =>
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
        </div>
      ) : null}
    </Modal>
  );
}

export function QuickCompleteTaskModal({
  task,
  gateway,
  actor,
  branchName,
  actorName,
  photoWatermarkEnabled,
  cameraOnlyProof,
  checklistRequired: _checklistRequired,
  onClose,
  onSuccess,
}: {
  task: Task | null;
  gateway: DataGateway;
  actor: Actor | null;
  branchName: string;
  actorName: string;
  photoWatermarkEnabled: boolean;
  cameraOnlyProof: boolean;
  checklistRequired?: boolean;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [note, setNote] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [steps, setSteps] = useState<TaskStep[]>([]);
  const [loadingSteps, setLoadingSteps] = useState(false);
  const [newStepText, setNewStepText] = useState('');
  const [addingStep, setAddingStep] = useState(false);

  useEffect(() => {
    setNote('');
    setSelectedFile(null);
    setError(null);
    setNewStepText('');
    if (!task) {
      setSteps([]);
      return;
    }
    setLoadingSteps(true);
    gateway
      .table('task_steps')
      .list({
        filter: { taskId: { op: 'eq', value: task.id } },
        orderBy: [{ field: 'sortOrder', direction: 'asc' }],
      })
      .then(async (res) => {
        if (res.length === 0 && task.templateId) {
          try {
            const settingsRows = await gateway.table('settings').list({
              filter: {
                scopeType: { op: 'eq', value: 'company' },
                scopeId: { op: 'eq', value: task.companyId },
                key: { op: 'eq', value: SETTING_KEYS.templateChecklists },
              },
            });
            const checklistsMap =
              (settingsRows[0]?.value as Record<string, TemplateChecklistStepDef[]> | undefined) ?? {};
            const stepsDef = checklistsMap[task.templateId] ?? [];
            const applicableSteps = stepsDef.filter((s) => stepAppliesToTask(s, task));
            if (applicableSteps.length > 0) {
              const generatedSteps: TaskStep[] = [];
              for (let i = 0; i < applicableSteps.length; i += 1) {
                const step = applicableSteps[i]!;
                const newStep: TaskStep = {
                  id: newId(),
                  taskId: task.id,
                  title: step.title,
                  sortOrder: i + 1,
                  isDone: false,
                  doneByMembershipId: null,
                  doneAt: null,
                };
                try {
                  const saved = await gateway.table('task_steps').insert(newStep);
                  generatedSteps.push(saved);
                } catch {
                  generatedSteps.push(newStep);
                }
              }
              setSteps(generatedSteps);
              return;
            }
          } catch {
            // ignore
          }
        }
        setSteps(res);
      })
      .catch(() => setSteps([]))
      .finally(() => setLoadingSteps(false));
  }, [gateway, task]);

  return (
    <Modal
      open={Boolean(task)}
      title={task ? `إنجاز سريع — ${task.title}` : 'إنجاز سريع'}
      onClose={() => {
        if (!busy) onClose();
      }}
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            إلغاء
          </Button>
          <Button
            variant="primary"
            icon="check"
            loading={busy}
            onClick={async () => {
              if (!task || !actor) return;
              if (steps.length > 0 && steps.some((s) => !s.isDone)) {
                setError('يرجى التأشير على كافة بنود قائمة الفحص أدناه أولاً قبل إنجاز المهمة.');
                return;
              }
              if (task.requiresProof && !selectedFile && !note.trim()) {
                setError('هذه المهمة تتطلب إرفاق صورة إثبات أو كتابة ملاحظة توثيق.');
                return;
              }
              setBusy(true);
              setError(null);
              playSound('completion');
              try {
                const attachmentIds: string[] = [];
                if (selectedFile) {
                  let processedFile = selectedFile;
                  if (photoWatermarkEnabled && selectedFile.type.startsWith('image/')) {
                    processedFile = await applyPhotoWatermark(selectedFile, {
                      companyName: 'TaskFlow',
                      branchName: branchName || 'الفرع',
                      employeeName: actorName || 'الموظف',
                    });
                  }
                  const uploaded = await uploadAttachment(gateway, actor, {
                    companyId: actor.companyId,
                    taskId: task.id,
                    kind: processedFile.type.startsWith('image/') ? 'image' : 'document',
                    file: processedFile,
                  });
                  attachmentIds.push(uploaded.id);
                }
                await completeTask(gateway, actor, {
                  taskId: task.id,
                  proofNote:
                    note.trim() ||
                    (selectedFile ? 'تم إرفاق إثبات الإنجاز عبر الإنجاز السريع' : null),
                  attachmentIds,
                });
                onSuccess();
              } catch (cause) {
                setError(cause instanceof Error ? cause.message : 'تعذّر إتمام المهمة');
              } finally {
                setBusy(false);
              }
            }}
          >
            إتمام المهمة الآن ✓
          </Button>
        </>
      }
    >
      {task ? (
        <div className="col" style={{ gap: 14 }}>
          {error ? <p className="danger-text small">{error}</p> : null}

          <div
            style={{
              padding: '10px 14px',
              borderRadius: 10,
              background: 'var(--bg-muted)',
              border: '1px solid var(--border)',
            }}
          >
            <div className="small strong">{task.title}</div>
            <div className="tiny muted">
              {task.requiresProof
                ? '⚠️ تتطلب هذه المهمة إرفاق صورة إثبات أو ملاحظة توثيق قبل الإنجاز.'
                : 'يمكنك إتمام هذه الجولة فورًا أو إرفاق صورة وملاحظة اختيارية.'}
            </div>
          </div>

          <div
            className="col"
            style={{
              gap: 8,
              padding: '12px',
              borderRadius: 10,
              background: 'var(--bg-muted)',
              border: '1px solid var(--border)',
            }}
          >
            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="small strong">
                📋 قائمة بنود الفحص ({steps.filter((s) => s.isDone).length}/{steps.length})
              </span>
              {steps.length > 0 && steps.some((s) => !s.isDone) ? (
                <button
                  type="button"
                  className="card-mini-btn"
                  style={{
                    background: 'var(--success-soft, rgba(22,163,74,0.12))',
                    color: 'var(--success)',
                    borderColor: 'var(--success)',
                    padding: '2px 8px',
                    fontSize: 11,
                  }}
                  onClick={async () => {
                    if (!actor) return;
                    for (const step of steps.filter((s) => !s.isDone)) {
                      await toggleStep(gateway, actor, step);
                    }
                    const updated = await gateway.table('task_steps').list({
                      filter: { taskId: { op: 'eq', value: task.id } },
                      orderBy: [{ field: 'sortOrder', direction: 'asc' }],
                    });
                    setSteps(updated);
                  }}
                >
                  ✓ تحديد الكل كمكتمل
                </button>
              ) : null}
            </div>

            {loadingSteps ? (
              <div className="tiny muted">جاري تحميل بنود الفحص...</div>
            ) : steps.length === 0 ? (
              <div className="tiny muted">
                لا توجد بنود فحص مسبقة. يمكنك كتابة مهام الجولة بالأسفل (مثل: تنظيف الحمام، مسح الطاولات).
              </div>
            ) : (
              <div className="col" style={{ gap: 6, maxHeight: 180, overflowY: 'auto' }}>
                {steps.map((step) => (
                  <label
                    key={step.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '6px 8px',
                      borderRadius: 6,
                      background: step.isDone ? 'rgba(22,163,74,0.08)' : 'var(--bg)',
                      border: '1px solid var(--border)',
                      cursor: 'pointer',
                      margin: 0,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={step.isDone}
                      onChange={async () => {
                        if (!actor) return;
                        await toggleStep(gateway, actor, step);
                        const updated = await gateway.table('task_steps').list({
                          filter: { taskId: { op: 'eq', value: task.id } },
                          orderBy: [{ field: 'sortOrder', direction: 'asc' }],
                        });
                        setSteps(updated);
                      }}
                      style={{ accentColor: 'var(--success)', width: 16, height: 16 }}
                    />
                    <span
                      style={{
                        flex: 1,
                        fontSize: '0.85rem',
                        textDecoration: step.isDone ? 'line-through' : 'none',
                        color: step.isDone ? 'var(--text-muted)' : 'var(--text)',
                      }}
                    >
                      {step.title}
                    </span>
                  </label>
                ))}
              </div>
            )}

            <div className="row" style={{ gap: 6, marginTop: 4 }}>
              <input
                type="text"
                placeholder="أضف بند فحص (مثل: تنظيف الحمام، مسح الطاولات)..."
                value={newStepText}
                onChange={(e) => setNewStepText(e.target.value)}
                onKeyDown={async (e) => {
                  if (e.key === 'Enter' && newStepText.trim() && task) {
                    e.preventDefault();
                    setAddingStep(true);
                    try {
                      await addStep(gateway, task.id, newStepText.trim(), steps.length);
                      setNewStepText('');
                      const updated = await gateway.table('task_steps').list({
                        filter: { taskId: { op: 'eq', value: task.id } },
                        orderBy: [{ field: 'sortOrder', direction: 'asc' }],
                      });
                      setSteps(updated);
                    } finally {
                      setAddingStep(false);
                    }
                  }
                }}
                style={{
                  flex: 1,
                  padding: '6px 10px',
                  borderRadius: 6,
                  border: '1px solid var(--border)',
                  background: 'var(--input-bg)',
                  fontSize: '0.82rem',
                }}
              />
              <button
                type="button"
                className="card-mini-btn"
                disabled={addingStep || !newStepText.trim()}
                onClick={async () => {
                  if (!newStepText.trim() || !task) return;
                  setAddingStep(true);
                  try {
                    await addStep(gateway, task.id, newStepText.trim(), steps.length);
                    setNewStepText('');
                    const updated = await gateway.table('task_steps').list({
                      filter: { taskId: { op: 'eq', value: task.id } },
                      orderBy: [{ field: 'sortOrder', direction: 'asc' }],
                    });
                    setSteps(updated);
                  } finally {
                    setAddingStep(false);
                  }
                }}
              >
                + إضافة
              </button>
            </div>
          </div>

          <div className="col" style={{ gap: 6 }}>
            <label className="small strong">
              {cameraOnlyProof
                ? '📷 التقاط صورة إثبات مباشرة بالكاميرا'
                : '📎 إرفاق صورة أو ملف إثبات'}
            </label>
            <input
              type="file"
              accept={cameraOnlyProof ? 'image/*' : UPLOAD_ACCEPT_ATTRIBUTE}
              capture={cameraOnlyProof ? 'environment' : undefined}
              onChange={(event) => setSelectedFile(event.target.files?.[0] ?? null)}
            />
            {photoWatermarkEnabled ? (
              <span className="tiny muted">
                🛡️ سيتم ختم الصورة تلقائيًا بالتاريخ والوقت واسم الفرع والموظف.
              </span>
            ) : null}
          </div>

          <TextArea
            label="ملاحظة الإنجاز (اختياري أو كإثبات نصي)"
            rows={2}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="مثال: تم الفحص والتأكد من النظافة ودرجة الحرارة..."
          />
        </div>
      ) : null}
    </Modal>
  );
}

