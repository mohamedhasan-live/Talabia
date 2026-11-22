import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth, useActor } from '@/app/auth';
import { playSound } from '@/app/sound';
import { useOrgLookups } from '@/app/lookups';
import {
  ApprovalBadge,
  Avatar,
  Badge,
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  ErrorAlert,
  LoadingBlock,
  Modal,
  PriorityBadge,
  StatusBadge,
  TextArea,
} from '@/components/ui';
import { Icon, type IconName } from '@/components/Icons';
import { CloneTaskModal } from '@/components/task-widgets';
import { formatBytes, attachmentUrl, uploadAttachment, deleteAttachment } from '@/services/attachment-service';
import {
  addTaskComment,
  applyPhotoWatermark,
  deleteTaskComment,
  listTaskComments,
  type TaskCommentRecord,
} from '@/services/operations-hub-service';
import {
  addStep,
  cancelTask,
  completeTask,
  decideApproval,
  deleteStep,
  deleteTask,
  getCachedTaskDetails,
  getTaskDetails,
  isTaskOverdue,
  isTaskSnoozed,
  reopenTask,
  setCachedTaskDetails,
  snoozeTaskForRushHour,
  taskTypeLabel,
  toggleStep,
  type TaskDetails,
} from '@/services/task-service';
import { formatDateTime, formatTime } from '@/lib/format';
import type { Attachment, TaskStatus } from '@/domain/types';
import { DEFAULT_UPLOAD_POLICY, UPLOAD_ACCEPT_ATTRIBUTE } from '@/domain/settings';
import { AiInspectionModal } from '@/components/AiInspectionModal';

const COMPLETION_RULE_LABELS: Record<string, string> = {
  each: 'كل مسؤول يجب أن ينجز',
  any: 'يكفي إنجاز أحد المسؤولين',
  each_with_approval: 'كل مسؤول ينجز ثم يُعتمد',
  any_with_approval: 'أي مسؤول ينجز ثم يُعتمد',
};

export function TaskDetailsPage() {
  const { taskId } = useParams();
  const navigate = useNavigate();
  const { gateway, snapshot, settings, can, refresh } = useAuth();
  const actor = useActor();
  const lookups = useOrgLookups();
  const templateChecklistsEnabled = settings?.operationalFeatures.templateChecklistsEnabled !== false;
  const roundsRushHourSnoozeEnabled = settings?.operationalFeatures.roundsRushHourSnoozeEnabled !== false;
  const initialCached = taskId ? getCachedTaskDetails(taskId) : null;
  const [details, setDetails] = useState<TaskDetails | null>(() => initialCached);
  const [comments, setComments] = useState<TaskCommentRecord[]>([]);
  const [commentText, setCommentText] = useState('');
  const [commentFile, setCommentFile] = useState<File | null>(null);
  const [commentSending, setCommentSending] = useState(false);
  const [recordingVoice, setRecordingVoice] = useState(false);
  const voiceRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceChunksRef = useRef<BlobPart[]>([]);
  const [loading, setLoading] = useState(() => !initialCached);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [completeOpen, setCompleteOpen] = useState(false);
  const [proofNote, setProofNote] = useState('');
  const [proofFiles, setProofFiles] = useState<File[]>([]);
  const [approveOpen, setApproveOpen] = useState(false);
  const [decision, setDecision] = useState<'approve' | 'return'>('approve');
  const [decisionReason, setDecisionReason] = useState('');
  const [reopenOpen, setReopenOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [cloneOpen, setCloneOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ id: string; name: string; mime: string; url: string } | null>(
    null,
  );
  const [noteOpen, setNoteOpen] = useState(false);
  const [aiInspectionOpen, setAiInspectionOpen] = useState(false);
  const [aiInspectionAttachment, setAiInspectionAttachment] = useState<Attachment | null>(null);
  const [noteText, setNoteText] = useState('');
  const [newStepText, setNewStepText] = useState('');
  const [addingStep, setAddingStep] = useState(false);
  const [snoozingRushHour, setSnoozingRushHour] = useState(false);
  const [localMemberProfiles, setLocalMemberProfiles] = useState<Map<string, { fullName: string; avatarDataUrl?: string | null }>>(() => new Map());
  const [detailsExpanded, setDetailsExpanded] = useState(() => {
    try {
      return localStorage.getItem('taskflow.ui.task_details_expanded') !== '0';
    } catch {
      return true;
    }
  });
  const toggleDetailsExpanded = () => {
    setDetailsExpanded((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('taskflow.ui.task_details_expanded', next ? '1' : '0');
      } catch {}
      return next;
    });
  };

  const hasLoadedRef = useRef(false);
  const [uploadingFiles, setUploadingFiles] = useState(false);

  const load = useCallback(async (options?: { silent?: boolean }) => {
    if (!taskId) return;
    const hasData = Boolean(details || getCachedTaskDetails(taskId));
    if (!options?.silent && !hasLoadedRef.current && !hasData) {
      setLoading(true);
    }
    setError(null);
    try {
      const next = await getTaskDetails(gateway, taskId);
      setDetails(next);
      setCachedTaskDetails(taskId, next);
      hasLoadedRef.current = true;
      setProofNote('');

      // جلب أسماء وصور كافة المنتسبين للمهمة لضمان ظهور الأسماء لجميع الرتب بما فيها العمال
      const relatedMembershipIds = Array.from(new Set([
        ...next.assignees.map((a) => a.membershipId),
        next.task.createdByMembershipId,
        next.task.approverMembershipId,
        ...next.history.map((h) => h.actorMembershipId),
      ].filter(Boolean))) as string[];

      // جلب ملفات أعضاء المنشأة عبر RPC الأمن لضمان ظهور أسماء كافة الزملاء
      void gateway.commands.listCompanyProfiles({ companyId: next.task.companyId }).then((list: any[]) => {
        setLocalMemberProfiles((prev) => {
          const nextMap = new Map(prev);
          for (const row of list) {
            if (row.membershipId && row.fullName) {
              nextMap.set(row.membershipId, { fullName: row.fullName, avatarDataUrl: row.avatarDataUrl });
            }
            if (row.userId && row.fullName) {
              nextMap.set(row.userId, { fullName: row.fullName, avatarDataUrl: row.avatarDataUrl });
            }
          }
          return nextMap;
        });
      }).catch(() => {});

      if (relatedMembershipIds.length > 0) {
        void gateway.table('membership_profiles').list({
          filter: { membershipId: { op: 'in', value: relatedMembershipIds } }
        }).then((rows: any[]) => {
          setLocalMemberProfiles((prev) => {
            const nextMap = new Map(prev);
            for (const row of rows) {
              if (row.membershipId && row.fullName) {
                nextMap.set(row.membershipId, { fullName: row.fullName, avatarDataUrl: row.avatarDataUrl });
              }
            }
            return nextMap;
          });
        }).catch(() => {});
      }

      const commentRows = await listTaskComments(gateway, next.task.companyId, next.task.id).catch(() => []);
      setComments(commentRows);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر تحميل المهمة');
    } finally {
      setLoading(false);
    }
  }, [gateway, taskId]);

  useEffect(() => {
    void load();
  }, [load]);

  const timeZone = details?.task.timeZone ?? settings?.timeZone ?? 'Asia/Riyadh';
  const task = details?.task;
  const isAssignee = Boolean(
    actor && details?.assignees.some((assignee) => assignee.membershipId === actor.membershipId),
  );
  const isApprover = Boolean(actor && task?.approverMembershipId === actor.membershipId);
  const overdue = task ? isTaskOverdue(task) : false;
  const snoozeHistory = details?.history.find((h) => h.reason?.includes('تأجيل'));
  const isSnoozed = Boolean((task && isTaskSnoozed(task.id)) || snoozeHistory);
  const active = task?.status === 'scheduled' || task?.status === 'pending' || task?.status === 'in_progress';
  const canComplete =
    Boolean(task && actor && active && (actor.isPlatformSupport || (isAssignee && can('task.complete'))));
  const canApprove = Boolean(
    task &&
      actor &&
      task.status === 'completed' &&
      task.approvalState === 'pending' &&
      (isApprover || can('task.approve')),
  );
  const isCreator = Boolean(
    actor &&
      task &&
      ((actor.membershipId && task.createdByMembershipId === actor.membershipId) ||
        task.createdByUserId === actor.userId),
  );
  const canDelete = Boolean(
    task && actor && (actor.isPlatformSupport || can('task.delete') || isCreator),
  );

  const getMemberName = (membershipId?: string | null, userId?: string | null) => {
    if (!membershipId && !userId) return null;
    if (membershipId) {
      const direct = localMemberProfiles.get(membershipId)?.fullName;
      if (direct && direct.trim() && direct !== 'عضو') return direct;
      const name = lookups.memberNames.get(membershipId);
      if (name && name !== 'عضو') return name;
    }
    if (userId) {
      const directUser = localMemberProfiles.get(userId)?.fullName;
      if (directUser && directUser.trim() && directUser !== 'عضو') return directUser;
      const nameUser = lookups.memberNames.get(userId);
      if (nameUser && nameUser !== 'عضو') return nameUser;
    }
    if (task?.companyId && typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem(`taskflow.company_profiles:${task.companyId}`);
        if (raw) {
          const list = JSON.parse(raw);
          const found = list.find((p: any) =>
            (membershipId && p.membershipId === membershipId) ||
            (userId && p.userId === userId)
          );
          if (found?.fullName) return found.fullName;
        }
      } catch {}
    }
    if (actor?.membershipId && membershipId === actor.membershipId) {
      return snapshot?.membershipProfile?.fullName || snapshot?.profile?.fullName || 'أنت';
    }
    return (membershipId ? lookups.memberNames.get(membershipId) : null) ?? 'عضو';
  };

  const getMemberAvatar = (membershipId?: string | null, userId?: string | null) => {
    if (!membershipId && !userId) return undefined;
    if (membershipId) {
      const av = localMemberProfiles.get(membershipId)?.avatarDataUrl ?? lookups.memberAvatars.get(membershipId);
      if (av) return av;
    }
    if (userId) {
      const av = localMemberProfiles.get(userId)?.avatarDataUrl ?? lookups.memberAvatars.get(userId);
      if (av) return av;
    }
    return undefined;
  };

  const getBranchName = (branchId?: string | null) => {
    if (!branchId) return '—';
    return lookups.branchNames.get(branchId) ?? '—';
  };

  const getBrandName = (brandId?: string | null) => {
    if (!brandId) return '—';
    return lookups.brandNames.get(brandId) ?? '—';
  };

  async function run(action: () => Promise<unknown>, success: string): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await action();
      setNotice(success);
      setCompleteOpen(false);
      setApproveOpen(false);
      setReopenOpen(false);
      setCancelOpen(false);
      setProofFiles([]);
      setReason('');
      setDecisionReason('');
      await load({ silent: true });
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر تنفيذ العملية');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleUploadAttachmentFiles(files: File[]) {
    if (files.length === 0 || !actor || !task) return;
    setUploadingFiles(true);
    setError(null);
    try {
      const companyObj = snapshot?.companies.find((c) => c.id === task.companyId);
      const branchName = task.branchId
        ? lookups.branchNames.get(task.branchId) ?? null
        : null;
      const employeeName =
        snapshot?.membershipProfile?.fullName ??
        snapshot?.profile?.fullName ??
        snapshot?.session.email ??
        'موظف';

      await Promise.all(
        files.map(async (rawFile) => {
          const processed =
            settings?.operationalFeatures.photoWatermarkEnabled !== false &&
            rawFile.type.startsWith('image/')
              ? await applyPhotoWatermark(rawFile, {
                  companyName: companyObj?.name ?? 'TaskFlow',
                  branchName,
                  employeeName,
                  timeZone,
                })
              : rawFile;
          return uploadAttachment(gateway, actor, {
            companyId: task.companyId,
            taskId: task.id,
            file: processed,
            kind: processed.type.startsWith('image/') ? 'image' : 'document',
          });
        }),
      );

      setNotice(files.length === 1 ? 'تم رفع المرفق بنجاح.' : `تم رفع ${files.length} مرفقات بنجاح.`);
      await load({ silent: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر رفع المرفق');
    } finally {
      setUploadingFiles(false);
    }
  }

  async function handleDeleteAttachment(attachment: Attachment) {
    if (!actor) return;
    const attachmentId = attachment.id;
    const previousAttachments = details?.attachments ?? [];

    // إزالة فورية من الواجهة بنمط Optimistic UI (0ms) كالتيلجرام والآيفون
    setDetails((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        attachments: prev.attachments.filter((a) => a.id !== attachmentId),
      };
    });
    setNotice('تم حذف المرفق.');

    try {
      await deleteAttachment(gateway, actor, attachmentId);
      void load({ silent: true });
    } catch (cause) {
      setDetails((prev) => (prev ? { ...prev, attachments: previousAttachments } : prev));
      setError(cause instanceof Error ? cause.message : 'تعذّر حذف المرفق من السحابة');
    }
  }

  async function submitCompletion() {
    if (!actor || !task) return;
    const incompleteSteps = details?.steps.filter((s) => !s.isDone) ?? [];
    if (incompleteSteps.length > 0) {
      setError(`يرجى التأشير على جميع خطوات الفحص أولاً قبل إكمال المهمة (متبقي ${incompleteSteps.length} خطوة غير مكتملة).`);
      setCompleteOpen(false);
      return;
    }
    if (task.requiresProof && proofFiles.length === 0 && proofNote.trim().length === 0) {
      setError('هذه المهمة تتطلب إثباتًا: أرفق ملفًا أو اكتب ملاحظة إثبات.');
      return;
    }
    // تشغيل صوت الإنجاز فوراً لحظة تأكيد الإكمال لاستجابة فورية (0ms) ودعم متصفحات الجوال وتطبيق الأندرويد بلا تأخير
    playSound('completion');
    await run(async () => {
      const attachmentIds: string[] = [];
      const companyObj = snapshot?.companies.find((c) => c.id === task.companyId);
      const branchName = task.branchId ? lookups.branchNames.get(task.branchId) ?? null : null;
      const employeeName =
        snapshot?.membershipProfile?.fullName ??
        snapshot?.profile?.fullName ??
        snapshot?.session.email ??
        'موظف';
      for (const rawFile of proofFiles) {
        const processedFile =
          settings?.operationalFeatures.photoWatermarkEnabled !== false &&
          rawFile.type.startsWith('image/')
            ? await applyPhotoWatermark(rawFile, {
                companyName: companyObj?.name ?? 'TaskFlow',
                branchName,
                employeeName,
                timeZone,
              })
            : rawFile;
        const attachment = await uploadAttachment(gateway, actor, {
          companyId: task.companyId,
          taskId: task.id,
          file: processedFile,
          kind: processedFile.type.startsWith('image/') ? 'image' : 'document',
        });
        attachmentIds.push(attachment.id);
      }
      await completeTask(gateway, actor, {
        taskId: task.id,
        proofNote: proofNote.trim() || null,
        attachmentIds,
      });
    }, task.requiresApproval ? 'تم تسجيل الإنجاز وإرساله للاعتماد.' : 'تم إكمال المهمة.');
  }

  if (loading && !details) return <LoadingBlock label="جارٍ تحميل المهمة…" />;

  if (!task || !details) {
    return (
      <div className="page">
        <ErrorAlert message={error ?? 'المهمة غير موجودة أو لا تملك صلاحية عرضها.'} />
        <Button icon="arrow-right" onClick={() => navigate('/')}>
          العودة
        </Button>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <div className="row small muted wrap" style={{ marginBottom: 6 }}>
            <Link to="/">لوحة المهام</Link>
            <Icon name="chevron-left" size={13} />
            <span>{details.category?.name ?? 'مهمة'}</span>
            {task.templateId ? (
              <>
                <Icon name="chevron-left" size={13} />
                <Link to="/templates">من قالب متكرر</Link>
              </>
            ) : null}
          </div>
          <h1 style={{ fontSize: 23 }}>{task.title}</h1>
          <div className="row wrap" style={{ marginTop: 8 }}>
            <StatusBadge status={task.status} />
            <ApprovalBadge state={task.approvalState} />
            <PriorityBadge priority={task.priority} />
            {isSnoozed ? <Badge tone="warning">مؤجلة (+45د) ⏰</Badge> : null}
            {task.isPersonal ? <Badge tone="muted">شخصية</Badge> : null}
            {overdue ? <Badge tone="danger">متأخرة</Badge> : null}
            <span className="tiny muted">{taskTypeLabel(task.taskType)}</span>
          </div>
        </div>
        <div className="page-actions">
          {can('task.update') && active ? (
            <Button icon="edit" onClick={() => navigate(`/tasks/${task.id}/edit`)}>
              تعديل
            </Button>
          ) : null}
          {actor && (actor.isPlatformSupport || can('task.create')) ? (
            <Button variant="outline" icon="branch" onClick={() => setCloneOpen(true)}>
              نسخ لفرع آخر
            </Button>
          ) : null}
          {can('task.cancel') && active ? (
            <Button icon="x" onClick={() => setCancelOpen(true)}>
              إلغاء المهمة
            </Button>
          ) : null}
          {can('task.reopen') && task.status === 'completed' ? (
            <Button icon="undo" onClick={() => setReopenOpen(true)}>
              إعادة فتح
            </Button>
          ) : null}
          {roundsRushHourSnoozeEnabled && active && canComplete ? (
            <Button
              variant="outline"
              icon="clock"
              loading={snoozingRushHour}
              title="تأجيل موعد استحقاق الجولة 45 دقيقة"
              onClick={async () => {
                if (!actor || !details) return;
                setSnoozingRushHour(true);
                try {
                  await snoozeTaskForRushHour(gateway, actor, details.task, 45);
                  setNotice('تم تأجيل الجولة 45 دقيقة بنجاح.');
                  await load({ silent: true });
                } catch (e) {
                  setError(e instanceof Error ? e.message : 'تعذّر تأجيل الجولة');
                } finally {
                  setSnoozingRushHour(false);
                }
              }}
            >
              ⏰ تأجيل الجولة (+45د)
            </Button>
          ) : null}
          {canComplete ? (
            <Button
              variant="primary"
              icon="check"
              onClick={() => {
                const incompleteSteps = details?.steps.filter((s) => !s.isDone) ?? [];
                if (incompleteSteps.length > 0) {
                  setError(`يرجى إتمام والتأشير على خطوات الفحص أولاً في قائمة الفحص بالأسفل قبل تسجيل الإنجاز (متبقي ${incompleteSteps.length} خطوة غير مكتملة).`);
                  return;
                }
                setCompleteOpen(true);
              }}
            >
              تسجيل الإنجاز
            </Button>
          ) : null}
          {details?.attachments.some((a) => a.mimeType.startsWith('image/')) ? (
            <Button
              variant="soft"
              icon="sparkles"
              onClick={() => {
                const img = details.attachments.find((a) => a.mimeType.startsWith('image/')) ?? details.attachments[0];
                setAiInspectionAttachment(img);
                setAiInspectionOpen(true);
              }}
            >
              فحص AI
            </Button>
          ) : null}
          {canApprove ? (
            <Button variant="primary" icon="check-circle" onClick={() => setApproveOpen(true)}>
              مراجعة واعتماد
            </Button>
          ) : null}
          {canDelete ? (
            <Button variant="danger" icon="trash" onClick={() => setDeleteOpen(true)}>
              حذف المهمة
            </Button>
          ) : null}
        </div>
      </div>

      {isSnoozed ? (
        <div
          className="row spread wrap"
          style={{
            background: 'rgba(234, 179, 8, 0.12)',
            border: '1px solid rgba(234, 179, 8, 0.45)',
            color: 'var(--warning-text, #ca8a04)',
            padding: '12px 16px',
            borderRadius: 10,
            marginBottom: 16,
            gap: 12,
            alignItems: 'center',
          }}
        >
          <div className="row" style={{ gap: 10, alignItems: 'center' }}>
            <Icon name="clock" size={20} />
            <div className="col" style={{ gap: 2 }}>
              <span className="strong" style={{ fontSize: 14, color: 'var(--text)' }}>
                هذه الجولة تم تأجيلها (+45 دقيقة لساعة الذروة)
              </span>
              <span className="tiny muted">
                الموعد الجديد للاستحقاق أصبح: <strong>{task.dueAt ? formatDateTime(task.dueAt, timeZone) : ''}</strong>
                {snoozeHistory?.actorMembershipId ? ` · قام بالتأجيل: ${getMemberName(snoozeHistory.actorMembershipId)}` : ''}
              </span>
            </div>
          </div>
          <Badge tone="warning">مؤجلة ⏰</Badge>
        </div>
      ) : null}

      {error ? <ErrorAlert message={error} /> : null}
      {notice ? (
        <div
          role="status"
          style={{
            background: 'var(--success-soft)',
            color: 'var(--success)',
            padding: '10px 12px',
            borderRadius: 'var(--radius-sm)',
            fontSize: 13,
          }}
        >
          {notice}
        </div>
      ) : null}

      <div className="detail-grid">
        <div className="col" style={{ gap: 16 }}>
          {templateChecklistsEnabled || details.steps.length > 0 ? (
            <Card>
              <CardHeader
                title={`قائمة المهام والفحص (${details.steps.filter((step) => step.isDone).length}/${details.steps.length})`}
                actions={
                  details.steps.length > 0 ? (
                    <Badge tone="warning">التأشير إلزامي للإنجاز</Badge>
                  ) : undefined
                }
              />
              <div className="card-body col" style={{ gap: 12 }}>
                {details.steps.length > 0 ? (
                  <div style={{ width: '100%', height: 6, borderRadius: 3, background: 'var(--bg-muted)', overflow: 'hidden' }}>
                    <div
                      style={{
                        height: '100%',
                        width: `${Math.round((details.steps.filter((s) => s.isDone).length / details.steps.length) * 100)}%`,
                        background: 'var(--primary)',
                        transition: 'width 0.3s ease',
                      }}
                    />
                  </div>
                ) : null}

                {details.steps.length === 0 ? (
                  <div className="tiny muted">
                    لم تتم إضافة بنود فحص محددة لهذه الجولة بعد.
                  </div>
                ) : null}

                <div className="steps col" style={{ gap: 8 }}>
                  {details.steps.map((step) => (
                    <div
                      key={step.id}
                      className={`step ${step.isDone ? 'done' : ''}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '6px 10px',
                        borderRadius: 8,
                        background: step.isDone ? 'var(--success-soft, rgba(22,163,74,0.08))' : 'var(--bg-muted)',
                        border: '1px solid var(--border)',
                      }}
                    >
                      <label style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, cursor: active ? 'pointer' : 'default', margin: 0 }}>
                        <input
                          type="checkbox"
                          checked={step.isDone}
                          disabled={!active}
                          onChange={async () => {
                            if (!actor) return;
                            const nextDone = !step.isDone;
                            if (nextDone) {
                              playSound('step_check', true);
                            }
                            setDetails((prev) => {
                              if (!prev) return prev;
                              const nextSteps = prev.steps.map((s) =>
                                s.id === step.id
                                  ? {
                                      ...s,
                                      isDone: nextDone,
                                      doneAt: nextDone ? new Date().toISOString() : null,
                                      doneByMembershipId: nextDone ? actor.membershipId : null,
                                    }
                                  : s,
                              );
                              return { ...prev, steps: nextSteps };
                            });
                            setError(null);
                            try {
                              await toggleStep(gateway, actor, step);
                            } catch {
                              // ignore
                            }
                          }}
                          style={{ accentColor: 'var(--success)', width: 18, height: 18, cursor: 'pointer' }}
                        />
                        <span style={{ flex: 1 }}>
                          <span className="step-title" style={{ textDecoration: step.isDone ? 'line-through' : 'none', fontWeight: step.isDone ? 500 : 600 }}>
                            {step.title}
                          </span>
                          {step.doneAt ? (
                            <span className="tiny muted" style={{ display: 'block' }}>
                              تم الإنجاز: {formatDateTime(step.doneAt, timeZone)}
                            </span>
                          ) : null}
                        </span>
                      </label>
                      {active && !task.templateId && can('task.update') ? (
                        <button
                          type="button"
                          className="card-mini-btn is-danger"
                          style={{ padding: '2px 6px', fontSize: 11 }}
                          title="حذف هذا البند"
                          onClick={async () => {
                            try {
                              await deleteStep(gateway, step.id);
                              await load({ silent: true });
                            } catch (err) {
                              setError(err instanceof Error ? err.message : 'تعذّر حذف البند');
                            }
                          }}
                        >
                          <Icon name="trash" size={11} />
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>

                {active && !task.templateId ? (
                  <div className="row wrap" style={{ gap: 8, marginTop: 4 }}>
                    <input
                      type="text"
                      className="input"
                      placeholder="أضف مهمة للجولة (مثل: تنظيف الحمام، تلميع الطاولات)..."
                      value={newStepText}
                      onChange={(e) => setNewStepText(e.target.value)}
                      onKeyDown={async (e) => {
                        if (e.key === 'Enter' && newStepText.trim() && taskId) {
                          e.preventDefault();
                          setAddingStep(true);
                          try {
                            await addStep(gateway, taskId, newStepText.trim(), details.steps.length);
                            setNewStepText('');
                            await load({ silent: true });
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'تعذّر إضافة المهمة');
                          } finally {
                            setAddingStep(false);
                          }
                        }
                      }}
                      style={{
                        flex: 1,
                        minWidth: 200,
                        padding: '8px 12px',
                        borderRadius: 8,
                        border: '1px solid var(--border)',
                        background: 'var(--input-bg)',
                        color: 'var(--text)',
                      }}
                    />
                    <Button
                      size="sm"
                      variant="primary"
                      icon="plus"
                      loading={addingStep}
                      onClick={async () => {
                        if (!newStepText.trim() || !taskId) return;
                        setAddingStep(true);
                        try {
                          await addStep(gateway, taskId, newStepText.trim(), details.steps.length);
                          setNewStepText('');
                          await load({ silent: true });
                        } catch (err) {
                          setError(err instanceof Error ? err.message : 'تعذّر إضافة المهمة');
                        } finally {
                          setAddingStep(false);
                        }
                      }}
                    >
                      إضافة مهمة
                    </Button>
                  </div>
                ) : null}
              </div>
            </Card>
          ) : null}

          {/* بطاقة موحدة: تفاصيل وبيانات ومسؤولو الجولة */}
          <Card>
            <CardHeader
              title={
                <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                  <Icon name="info" size={17} style={{ color: 'var(--primary)' }} />
                  <span>{task.templateId ? 'تفاصيل وبيانات الجولة' : 'تفاصيل وبيانات المهمة'}</span>
                </div>
              }
              actions={
                <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                  {task.approvalState === 'approved' ? (
                    <Badge tone="success">معتمدة ✓</Badge>
                  ) : null}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={toggleDetailsExpanded}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      fontWeight: 600,
                      fontSize: 12.5,
                      padding: '4px 10px',
                      background: 'var(--surface-2, var(--bg-muted))',
                      borderRadius: 6,
                    }}
                  >
                    <Icon name={detailsExpanded ? 'chevron-up' : 'chevron-down'} size={15} />
                    <span>{detailsExpanded ? 'إخفاء التفاصيل' : 'إظهار التفاصيل'}</span>
                  </Button>
                </div>
              }
            />

            {!detailsExpanded ? (
              <div
                className="card-body row wrap spread small muted"
                style={{
                  padding: '12px 16px',
                  background: 'var(--surface-2, var(--bg-muted))',
                  cursor: 'pointer',
                  fontSize: 13,
                  gap: 10,
                }}
                onClick={toggleDetailsExpanded}
              >
                <div className="row wrap" style={{ gap: 14, alignItems: 'center' }}>
                  <span><strong>المسؤولون:</strong> {details.assignees.length > 0 ? details.assignees.map((a) => getMemberName(a.membershipId)).filter(Boolean).join('، ') : 'بدون'}</span>
                  <span><strong>المنشئ:</strong> {details.creatorName ?? (task.createdByMembershipId ? getMemberName(task.createdByMembershipId) : task.createdByUserId ? 'المنصة' : null) ?? '—'}</span>
                  <span><strong>الفرع:</strong> {getBranchName(task.branchId)}</span>
                </div>
                <span className="row" style={{ gap: 4, alignItems: 'center', color: 'var(--primary)', fontWeight: 600 }}>
                  عرض التفاصيل بالكامل <Icon name="chevron-down" size={14} />
                </span>
              </div>
            ) : null}

            {detailsExpanded ? (
              <div className="card-body col" style={{ gap: 16 }}>
                {/* 1. المسؤولون المكلفون */}
                <div>
                  <div className="label" style={{ marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700 }}>
                    <Icon name="users" size={15} /> المسؤولون المكلفون ({details.assignees.length})
                  </div>
                  {details.assignees.length === 0 ? (
                    <span className="muted small">لا يوجد مسؤولون محددون.</span>
                  ) : (
                    <div className="col" style={{ gap: 8 }}>
                      {details.assignees.map((assignee) => {
                        const name = getMemberName(assignee.membershipId);
                        const isMe = actor?.membershipId === assignee.membershipId;
                        return (
                          <div
                            key={assignee.id}
                            className="row spread"
                            style={{
                              padding: '8px 12px',
                              borderRadius: 8,
                              background: 'var(--surface-2, var(--bg-muted))',
                              border: '1px solid var(--border)',
                              alignItems: 'center',
                            }}
                          >
                            <div className="row" style={{ gap: 10, alignItems: 'center' }}>
                              <Avatar
                                name={name ?? 'ع'}
                                src={getMemberAvatar(assignee.membershipId)}
                              />
                              <div>
                                <div className="small strong" style={{ fontSize: 14 }}>
                                  {name} {isMe ? <span style={{ color: 'var(--primary)', fontWeight: 700 }}>(أنت)</span> : null}
                                </div>
                                <div className="tiny muted">
                                  {assignee.state === 'completed'
                                    ? (assignee.completedAt ? `أنجز · ${formatTime(assignee.completedAt, timeZone)}` : 'أنجز')
                                    : 'بانتظار الإنجاز'}
                                </div>
                              </div>
                            </div>
                            <div>
                              {assignee.state === 'completed' ? (
                                <Badge tone="success">أنجز ✓</Badge>
                              ) : (
                                <Badge tone="muted">بانتظار الإنجاز</Badge>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div style={{ height: 1, background: 'var(--border)' }} />

                {/* 2. التعليمات والمواعيد */}
                <div className="col" style={{ gap: 10 }}>
                  <div>
                    <div className="label" style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 3 }}>الوصف</div>
                    <p className="small" style={{ whiteSpace: 'pre-wrap', color: 'var(--text-2)', margin: 0 }}>
                      {task.description || 'لا يوجد وصف.'}
                    </p>
                  </div>

                  {task.instructions && task.instructions.trim() && task.instructions.trim() !== 'لا توجد تعليمات إضافية.' ? (
                    <div>
                      <div className="label" style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 3 }}>تعليمات التنفيذ</div>
                      <p className="small" style={{ whiteSpace: 'pre-wrap', color: 'var(--text-2)', margin: 0 }}>
                        {task.instructions}
                      </p>
                    </div>
                  ) : null}

                  {task.returnedReason ? (
                    <div
                      style={{
                        background: 'var(--danger-soft)',
                        color: 'var(--danger)',
                        borderRadius: 'var(--radius-sm)',
                        padding: 10,
                        fontSize: 13,
                      }}
                    >
                      <strong>سبب الإرجاع:</strong> {task.returnedReason}
                    </div>
                  ) : null}

                  <div className="row wrap small muted" style={{ gap: 14, paddingTop: 4 }}>
                    <span className="row" style={{ gap: 6, alignItems: 'center' }}>
                      <Icon name="calendar" size={14} /> تبدأ {formatDateTime(task.startAt, timeZone)}
                    </span>
                    <span className={`row ${overdue ? 'danger-text strong' : ''}`} style={{ gap: 6, alignItems: 'center' }}>
                      <Icon name="clock" size={14} /> تستحق {task.dueAt ? formatDateTime(task.dueAt, timeZone) : 'بدون موعد'}
                    </span>
                  </div>
                </div>

                <div style={{ height: 1, background: 'var(--border)' }} />

                {/* 3. البيانات التشغيلية */}
                <div>
                  <div className="label" style={{ marginBottom: 8, fontSize: 12.5, fontWeight: 700 }}>البيانات التشغيلية</div>
                  <div className="meta-list">
                    <div className="meta-row">
                      <span className="meta-label">الفرع</span>
                      <span className="meta-value strong">{getBranchName(task.branchId)}</span>
                    </div>
                    <div className="meta-row">
                      <span className="meta-label">العلامة</span>
                      <span className="meta-value strong">{getBrandName(task.brandId)}</span>
                    </div>
                    <div className="meta-row">
                      <span className="meta-label">الفئة</span>
                      <span className="meta-value">{details.category?.name ?? '—'}</span>
                    </div>
                    <div className="meta-row">
                      <span className="meta-label">المنشئ</span>
                      <span className="meta-value">{details.creatorName ?? (task.createdByMembershipId ? getMemberName(task.createdByMembershipId) : task.createdByUserId ? getMemberName(null, task.createdByUserId) ?? 'المنصة' : null) ?? '—'}</span>
                    </div>
                    <div className="meta-row">
                      <span className="meta-label">قاعدة الإنجاز</span>
                      <span className="meta-value">{COMPLETION_RULE_LABELS[task.completionRule] ?? task.completionRule}</span>
                    </div>
                    <div className="meta-row">
                      <span className="meta-label">الاعتماد</span>
                      <span className="meta-value">
                        {task.requiresApproval ? (task.approverMembershipId ? getMemberName(task.approverMembershipId) ?? 'معتمد' : 'حسب سلسلة الإشراف') : 'غير مطلوب'}
                      </span>
                    </div>
                    <div className="meta-row">
                      <span className="meta-label">الإثبات</span>
                      <span className="meta-value">{task.requiresProof ? 'مطلوب' : 'غير مطلوب'}</span>
                    </div>
                    <div className="meta-row">
                      <span className="meta-label">آخر تحديث</span>
                      <span className="meta-value small">{formatDateTime(task.updatedAt, timeZone)}</span>
                    </div>
                  </div>
                </div>

                {task.approvalState === 'approved' ? (
                  <div
                    className="row small"
                    style={{
                      background: 'var(--success-soft)',
                      color: 'var(--success)',
                      padding: '8px 12px',
                      borderRadius: 8,
                      gap: 8,
                      alignItems: 'center',
                    }}
                  >
                    <Icon name="check-circle" size={16} />
                    <span>
                      اعتمدها {task.approvedByMembershipId ? getMemberName(task.approvedByMembershipId) ?? 'المعتمد' : 'المعتمد'}
                      {task.approvedAt ? ` في ${formatDateTime(task.approvedAt, timeZone)}` : ''}
                    </span>
                  </div>
                ) : null}
              </div>
            ) : null}
          </Card>
        </div>

        {/* العمود الثاني: المرفقات والتعليقات */}
        <div className="col" style={{ gap: 16 }}>

          {/* بطاقة المرفقات: مصغرة وخفيفة */}
          <Card>
            <CardHeader
              title={`المرفقات (${details.attachments.length})`}
              actions={
                active && can('attachment.upload') ? (
                  <div className="row" style={{ gap: 6 }}>
                    <Button size="sm" variant="ghost" icon="edit" onClick={() => setNoteOpen(true)}>
                      ملاحظة
                    </Button>
                    <label
                      className={`btn btn-sm btn-outline ${uploadingFiles ? 'disabled' : ''}`}
                      style={{ cursor: uploadingFiles ? 'not-allowed' : 'pointer' }}
                    >
                      <Icon name={uploadingFiles ? 'refresh' : 'upload'} size={14} className={uploadingFiles ? 'spin' : ''} />{' '}
                      {uploadingFiles
                        ? 'جارٍ الرفع...'
                        : settings?.operationalFeatures.cameraOnlyProof
                          ? 'تصوير مباشر'
                          : 'رفع مرفقات'}
                      <input
                        type="file"
                        hidden
                        disabled={uploadingFiles}
                        multiple={!settings?.operationalFeatures.cameraOnlyProof}
                        accept={
                          settings?.operationalFeatures.cameraOnlyProof
                            ? 'image/*'
                            : UPLOAD_ACCEPT_ATTRIBUTE
                        }
                        capture={
                          settings?.operationalFeatures.cameraOnlyProof ? 'environment' : undefined
                        }
                        onChange={(event) => {
                          const files = Array.from(event.target.files ?? []);
                          event.target.value = '';
                          void handleUploadAttachmentFiles(files);
                        }}
                      />
                    </label>
                  </div>
                ) : null
              }
            />
            <div className="card-body" style={{ padding: details.attachments.length === 0 ? '12px 14px' : undefined }}>
              {details.attachments.length === 0 ? (
                <div className="row spread wrap" style={{ alignItems: 'center', gap: 8 }}>
                  <span className="small muted row" style={{ gap: 6, alignItems: 'center' }}>
                    <Icon name="paperclip" size={14} /> لا توجد مرفقات لهذه الجولة بعد.
                  </span>
                  {active && can('attachment.upload') ? (
                    <label className="btn btn-sm btn-soft" style={{ cursor: 'pointer', padding: '3px 10px', fontSize: 12 }}>
                      <Icon name="upload" size={13} /> إضافة مرفق
                      <input
                        type="file"
                        hidden
                        multiple={!settings?.operationalFeatures.cameraOnlyProof}
                        accept={settings?.operationalFeatures.cameraOnlyProof ? 'image/*' : UPLOAD_ACCEPT_ATTRIBUTE}
                        capture={settings?.operationalFeatures.cameraOnlyProof ? 'environment' : undefined}
                        onChange={(event) => {
                          const files = Array.from(event.target.files ?? []);
                          event.target.value = '';
                          void handleUploadAttachmentFiles(files);
                        }}
                      />
                    </label>
                  ) : null}
                </div>
              ) : (
                <div className="attachment-list">
                  {details.attachments.map((attachment) => (
                    <div key={attachment.id} className="attachment-item">
                      <div className="file-icon">
                        <Icon name={mimeMeta(attachment.mimeType).icon} size={16} />
                      </div>
                      <div className="grow">
                        <div className="file-name">{attachment.fileName}</div>
                        <div className="tiny muted">
                          {mimeMeta(attachment.mimeType).label} · {formatBytes(attachment.sizeBytes)} ·{' '}
                          {formatDateTime(attachment.createdAt, timeZone)}
                        </div>
                      </div>
                      {attachment.mimeType.startsWith('image/') ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          icon="sparkles"
                          aria-label="فحص الذكاء الاصطناعي"
                          onClick={() => {
                            setAiInspectionAttachment(attachment);
                            setAiInspectionOpen(true);
                          }}
                        >
                          فحص AI
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant="ghost"
                        icon="external"
                        aria-label="فتح المرفق"
                        onClick={async () => {
                          try {
                            const url = await attachmentUrl(gateway, attachment.id, 300);
                            setPreview({
                              id: attachment.id,
                              name: attachment.fileName,
                              mime: attachment.mimeType,
                              url,
                            });
                          } catch (cause) {
                            setError(cause instanceof Error ? cause.message : 'تعذّر إنشاء رابط المرفق');
                          }
                        }}
                      >
                        عرض
                      </Button>
                      {can('attachment.delete') ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          icon="trash"
                          aria-label="حذف المرفق"
                          title="حذف المرفق فوراً"
                          onClick={() => void handleDeleteAttachment(attachment)}
                        />
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>

          {/* التعليقات والملاحظات الصوتية */}
          {settings?.operationalFeatures.taskCommentsEnabled !== false ? (
            <Card>
              <CardHeader title={`التعليقات والملاحظات الصوتية (${comments.length})`} />
              <div className="card-body col" style={{ gap: 12 }}>
                {comments.length === 0 ? (
                  <p className="small muted" style={{ margin: 0 }}>
                    لا توجد تعليقات بعد. يمكنك كتابة تعليق أو تسجيل ملاحظة صوتية للمشرف أو للمنفذ.
                  </p>
                ) : (
                  <div className="col" style={{ gap: 8 }}>
                    {comments.map((c) => {
                      const canDelComment =
                        c.senderUserId === snapshot?.session.userId ||
                        can('attachment.delete') ||
                        can('company.manage');
                      return (
                        <div
                          key={c.id}
                          style={{
                            padding: '10px 12px',
                            borderRadius: 10,
                            background: 'var(--surface-2)',
                            border: '1px solid var(--border)',
                          }}
                        >
                          <div className="row spread" style={{ marginBottom: 4 }}>
                            <div className="row" style={{ gap: 6 }}>
                              <span className="small strong">{c.senderName}</span>
                              <Badge tone="muted">{c.senderRoleLabel}</Badge>
                            </div>
                            <div className="row" style={{ gap: 6 }}>
                              <span className="tiny muted">
                                {formatDateTime(c.createdAt, timeZone)}
                              </span>
                              {canDelComment ? (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  icon="trash"
                                  onClick={async () => {
                                    if (!actor) return;
                                    await deleteTaskComment(gateway, actor, c);
                                    setComments((prev) => prev.filter((item) => item.id !== c.id));
                                  }}
                                />
                              ) : null}
                            </div>
                          </div>
                          {c.text ? (
                            <div className="small" style={{ whiteSpace: 'pre-wrap' }}>
                              {c.text}
                            </div>
                          ) : null}
                          {c.mediaAttachmentId ? (
                            <Button
                              size="sm"
                              variant="outline"
                              icon={c.mediaKind === 'audio' ? 'play' : 'paperclip'}
                              onClick={async () => {
                                try {
                                  const url = await attachmentUrl(gateway, c.mediaAttachmentId!, 600);
                                  setPreview({
                                    id: c.mediaAttachmentId!,
                                    name: c.mediaFileName ?? 'مرفق تعليق',
                                    mime: c.mediaMimeType ?? 'audio/webm',
                                    url,
                                  });
                                } catch {
                                  setError('تعذّر فتح مرفق التعليق');
                                }
                              }}
                            >
                              {c.mediaKind === 'audio'
                                ? 'تشغيل التسجيل الصوتي'
                                : `فتح المرفق: ${c.mediaFileName ?? 'ملف'}`}
                            </Button>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                )}

                {commentFile ? (
                  <div className="row spread small" style={{ padding: '6px 10px', background: 'var(--surface-2)', borderRadius: 8 }}>
                    <span>📎 جاهز للإرسال: {commentFile.name}</span>
                    <Button size="sm" variant="ghost" icon="close" onClick={() => setCommentFile(null)}>
                      إزالة
                    </Button>
                  </div>
                ) : null}

                <form
                  className="row wrap"
                  style={{ gap: 8 }}
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!actor || (!commentText.trim() && !commentFile)) return;
                    setCommentSending(true);
                    try {
                      const currentMembership = snapshot?.memberships.find(
                        (m) => m.companyId === task.companyId,
                      );
                      const created = await addTaskComment(gateway, actor, {
                        taskId: task.id,
                        senderName:
                          snapshot?.membershipProfile?.fullName ??
                          snapshot?.profile?.fullName ??
                          snapshot?.session.email ??
                          'عضو',
                        senderRoleLabel: currentMembership?.isCompanyOwner
                          ? 'مالك المنشأة'
                          : currentMembership?.jobTitle || 'عضو',
                        text: commentText.trim() || (commentFile ? `مرفق: ${commentFile.name}` : ''),
                        file: commentFile,
                      });
                      setComments((prev) => [...prev, created]);
                      setCommentText('');
                      setCommentFile(null);
                    } catch (cause) {
                      setError(cause instanceof Error ? cause.message : 'تعذّر إرسال التعليق');
                    } finally {
                      setCommentSending(false);
                    }
                  }}
                >
                  {recordingVoice ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="danger"
                      icon="pause"
                      onClick={() => {
                        if (voiceRecorderRef.current && voiceRecorderRef.current.state !== 'inactive') {
                          voiceRecorderRef.current.stop();
                        }
                      }}
                    >
                      إيقاف التسجيل
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      icon="play"
                      onClick={async () => {
                        if (!navigator.mediaDevices?.getUserMedia) return;
                        try {
                          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                          const rec = new MediaRecorder(stream);
                          voiceChunksRef.current = [];
                          rec.ondataavailable = (ev) => {
                            if (ev.data.size > 0) voiceChunksRef.current.push(ev.data);
                          };
                          rec.onstop = () => {
                            stream.getTracks().forEach((t) => t.stop());
                            setRecordingVoice(false);
                            if (voiceChunksRef.current.length > 0) {
                              const mime = rec.mimeType || 'audio/webm';
                              const blob = new Blob(voiceChunksRef.current, { type: mime });
                              setCommentFile(
                                new File([blob], `voice-comment-${Date.now()}.webm`, { type: mime }),
                              );
                            }
                          };
                          rec.start();
                          voiceRecorderRef.current = rec;
                          setRecordingVoice(true);
                        } catch {
                          setError('تعذّر الوصول إلى الميكروفون.');
                        }
                      }}
                    >
                      صوت
                    </Button>
                  )}

                  <input
                    type="text"
                    className="input grow"
                    placeholder="اكتب تعليقًا أو ملاحظة على هذه المهمة…"
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                  />
                  <Button
                    type="submit"
                    size="sm"
                    variant="primary"
                    icon="send"
                    loading={commentSending}
                    disabled={commentSending || (!commentText.trim() && !commentFile)}
                  >
                    إرسال
                  </Button>
                </form>
              </div>
            </Card>
          ) : null}
        </div>
      </div>

      {/* سجل التنفيذ والحالات في أسفل الصفحة تماماً وبشكل متوازي */}
      <div style={{ marginTop: 16 }}>
        <Card>
          <CardHeader title={`سجل التنفيذ والحالات (${details.history.length})`} />
          <div className="card-body">
            {details.history.length === 0 ? (
              <span className="tiny muted">لا يوجد سجل تاريخي بعد.</span>
            ) : (
              <div className="timeline">
                {[...details.history].reverse().map((entry) => (
                  <div key={entry.id} className="timeline-item">
                    <span className="timeline-dot" />
                    <div className="timeline-content">
                      <div>
                        <strong>{statusTransitionLabel(entry.fromStatus, entry.toStatus)}</strong>
                        {entry.fromApproval !== entry.toApproval ? (
                          <span className="muted">
                            {' '}
                            — الاعتماد: {approvalTransitionLabel(entry.fromApproval, entry.toApproval)}
                          </span>
                        ) : null}
                      </div>
                      <div className="tiny muted">
                        {formatDateTime(entry.createdAt, timeZone)}
                        {actor?.isPlatformSupport && entry.actorUserId === actor.userId
                          ? ' · المنصة'
                          : entry.actorMembershipId
                            ? ` · ${getMemberName(entry.actorMembershipId) ?? 'عضو'}`
                            : ''}
                      </div>
                      {entry.reason ? <div className="small">السبب: {entry.reason}</div> : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* إكمال المهمة */}
      <Modal
        open={completeOpen}
        title="تسجيل إنجاز المهمة"
        onClose={() => setCompleteOpen(false)}
        footer={
          <>
            <Button onClick={() => setCompleteOpen(false)}>إلغاء</Button>
            <Button variant="primary" icon="check" loading={busy} onClick={() => void submitCompletion()}>
              {task.requiresApproval ? 'إرسال للاعتماد' : 'تأكيد الإنجاز'}
            </Button>
          </>
        }
      >
        <p className="small muted">
          {task.requiresApproval
            ? 'سيُسجَّل الإنجاز وتنتقل المهمة للمعتمد. لن تُغلق نهائيًا حتى يُعتمد.'
            : 'سيُسجَّل الإنجاز نهائيًا. يمكن إعادة فتحها لاحقًا بصلاحية إعادة الفتح.'}
        </p>
        <TextArea
          label="ملاحظة الإنجاز"
          value={proofNote}
          onChange={(event) => setProofNote(event.target.value)}
          placeholder="ما الذي تم تنفيذه؟ أي ملاحظات للمعتمد؟"
        />
        {task.requiresProof || proofFiles.length > 0 ? (
          <div className="field">
            <span className="label">ملفات الإثبات {task.requiresProof ? <span className="req">*</span> : null}</span>
            <label className="file-drop">
              <input
                type="file"
                multiple={!settings?.operationalFeatures.cameraOnlyProof}
                accept={
                  settings?.operationalFeatures.cameraOnlyProof ? 'image/*' : UPLOAD_ACCEPT_ATTRIBUTE
                }
                capture={settings?.operationalFeatures.cameraOnlyProof ? 'environment' : undefined}
                onChange={(event) => {
                  setProofFiles([...proofFiles, ...Array.from(event.target.files ?? [])]);
                  event.target.value = '';
                }}
              />
              <Icon name="upload" size={22} />
              <div className="small">
                {settings?.operationalFeatures.cameraOnlyProof
                  ? 'اضغط لالتقاط صورة مباشرة من الكاميرا (وضع إلزام الكاميرا المباشرة مفعّل)'
                  : `اضغط لاختيار صور أو فيديو أو PDF أو مستندات (حتى ${DEFAULT_UPLOAD_POLICY.maxSizeMb}MB للملف)`}
              </div>
            </label>
            {proofFiles.map((file, index) => (
              <div key={`${file.name}-${index}`} className="row small">
                <Icon name="paperclip" size={14} />
                <span className="grow">{file.name}</span>
                <span className="muted">{formatBytes(file.size)}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  icon="close"
                  aria-label="إزالة"
                  onClick={() => setProofFiles(proofFiles.filter((_, position) => position !== index))}
                />
              </div>
            ))}
          </div>
        ) : null}
      </Modal>

      {/* الاعتماد */}
      <Modal
        open={approveOpen}
        title="مراجعة الإنجاز"
        onClose={() => setApproveOpen(false)}
        footer={
          <>
            <Button onClick={() => setApproveOpen(false)}>إلغاء</Button>
            <Button
              variant={decision === 'return' ? 'danger' : 'primary'}
              loading={busy}
              icon={decision === 'return' ? 'undo' : 'check'}
              onClick={() => {
                if (!actor) return;
                if (decision === 'return' && decisionReason.trim().length < 3) {
                  setError('سبب الإرجاع مطلوب (3 أحرف على الأقل).');
                  return;
                }
                void run(
                  () =>
                    decideApproval(gateway, actor, {
                      taskId: task.id,
                      decision,
                      reason: decisionReason.trim() || null,
                    }),
                  decision === 'approve' ? 'تم اعتماد المهمة.' : 'تم إرجاع المهمة للتصحيح.',
                );
              }}
            >
              {decision === 'approve' ? 'اعتماد' : 'إرجاع للتصحيح'}
            </Button>
          </>
        }
      >
        <p className="small muted">
          راجع الإثباتات والخطوات وسجل التنفيذ. لا يمكن اعتماد إنجازك بنفسك.
        </p>
        <div className="row">
          <Button
            variant={decision === 'approve' ? 'soft' : 'outline'}
            icon="check"
            onClick={() => setDecision('approve')}
          >
            اعتماد
          </Button>
          <Button
            variant={decision === 'return' ? 'soft' : 'outline'}
            icon="undo"
            onClick={() => setDecision('return')}
          >
            إرجاع للتصحيح
          </Button>
        </div>
        {decision === 'return' ? (
          <TextArea
            label="سبب الإرجاع"
            required
            value={decisionReason}
            onChange={(event) => setDecisionReason(event.target.value)}
            placeholder="ما الذي يحتاج تصحيحًا؟"
          />
        ) : (
          <TextArea
            label="ملاحظة الاعتماد (اختياري)"
            value={decisionReason}
            onChange={(event) => setDecisionReason(event.target.value)}
          />
        )}
      </Modal>

      <ConfirmDialog
        open={reopenOpen}
        title="إعادة فتح المهمة"
        message={
          <div className="col">
            <p>ستعود المهمة إلى قيد التنفيذ وتُسجَّل العملية في السجل.</p>
            <TextArea label="السبب" value={reason} onChange={(event) => setReason(event.target.value)} />
          </div>
        }
        confirmLabel="إعادة الفتح"
        loading={busy}
        onClose={() => setReopenOpen(false)}
        onConfirm={() =>
          actor && void run(() => reopenTask(gateway, actor, task.id, reason.trim() || null), 'أُعيد فتح المهمة.')
        }
      />

      <ConfirmDialog
        open={cancelOpen}
        title="إلغاء المهمة"
        message={
          <div className="col">
            <p>الإلغاء لا يحذف المهمة أو سجلها. تُستثنى الملغاة من مقام معدل الإنجاز.</p>
            <TextArea label="سبب الإلغاء" value={reason} onChange={(event) => setReason(event.target.value)} />
          </div>
        }
        confirmLabel="تأكيد الإلغاء"
        danger
        loading={busy}
        onClose={() => setCancelOpen(false)}
        onConfirm={() =>
          actor && void run(() => cancelTask(gateway, actor, task.id, reason.trim() || null), 'تم إلغاء المهمة.')
        }
      />

      <ConfirmDialog
        open={deleteOpen}
        title="حذف المهمة نهائيًا"
        message={
          <div className="col" style={{ gap: 8 }}>
            <p>
              سيتم حذف المهمة <strong>«{task.title}»</strong> ومرفقاتها وسجلها نهائيًا لتوفير المساحة وتقليل الازدحام.
            </p>
            {task.status === 'completed' && (settings?.completedTaskRetention?.preserveCompletedCount ?? true) ? (
              <p className="tiny muted">
                ملاحظة: لأن المهمة مكتملة وخيار الاحتفاظ بعدّاد الإنجاز مفعّل، سيظل رقمها محسوبًا في بطاقة المهام المكتملة.
              </p>
            ) : null}
          </div>
        }
        confirmLabel="حذف المهمة نهائيًا"
        danger
        loading={busy}
        onClose={() => setDeleteOpen(false)}
        onConfirm={async () => {
          if (!actor) return;
          setBusy(true);
          setError(null);
          try {
            await deleteTask(gateway, actor, task.id);
            await refresh();
            navigate('/tasks/assigned');
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'تعذّر حذف المهمة');
          } finally {
            setBusy(false);
            setDeleteOpen(false);
          }
        }}
      />

      <Modal
        open={noteOpen}
        title="إضافة ملاحظة"
        onClose={() => setNoteOpen(false)}
        footer={
          <>
            <Button onClick={() => setNoteOpen(false)}>إلغاء</Button>
            <Button
              variant="primary"
              icon="check"
              loading={busy}
              onClick={async () => {
                const text = noteText.trim();
                if (!text) {
                  setError('اكتب نص الملاحظة أولًا.');
                  return;
                }
                if (!actor) return;
                const file = new File(
                  [text],
                  `ملاحظة-${new Date().toISOString().slice(0, 10)}.txt`,
                  { type: 'text/plain' },
                );
                const ok = await run(
                  () =>
                    uploadAttachment(gateway, actor, {
                      companyId: task.companyId,
                      taskId: task.id,
                      file,
                      kind: 'note',
                    }),
                  'أُضيفت الملاحظة كمرفق.',
                );
                if (ok) {
                  setNoteOpen(false);
                  setNoteText('');
                }
              }}
            >
              إضافة
            </Button>
          </>
        }
      >
        <p className="small muted">
          تُحفظ الملاحظة كمرفق نصي (txt) مع المهمة، ويمكن فتحها أو حذفها كأي مرفق آخر.
        </p>
        <TextArea
          label="نص الملاحظة"
          value={noteText}
          onChange={(event) => setNoteText(event.target.value)}
          placeholder="تفاصيل إضافية، تعليمات، أو ملاحظة للمعتمد…"
        />
      </Modal>

      <Modal
        open={preview !== null}
        title={preview?.name ?? 'معاينة المرفق'}
        wide
        onClose={() => setPreview(null)}
        footer={
          preview ? (
            <>
              <Button onClick={() => setPreview(null)}>إغلاق</Button>
              <Button
                variant="primary"
                icon="external"
                onClick={() => window.open(preview.url, '_blank', 'noopener,noreferrer')}
              >
                فتح في تبويب جديد
              </Button>
            </>
          ) : null
        }
      >
        {preview ? (
          preview.mime.startsWith('image/') ? (
            <img className="attachment-preview" src={preview.url} alt={preview.name} />
          ) : preview.mime.startsWith('video/') ? (
            <video className="attachment-preview" src={preview.url} controls playsInline />
          ) : preview.mime.startsWith('audio/') ? (
            <audio src={preview.url} controls style={{ width: '100%' }} />
          ) : preview.mime === 'application/pdf' ? (
            <iframe className="attachment-frame" src={preview.url} title={preview.name} />
          ) : (
            <p className="small">لا تتوفر معاينة لهذا النوع. استخدم زر «فتح في تبويب جديد».</p>
          )
        ) : null}
        <p className="hint">الرابط موقّع ومؤقت لمدة قصيرة، ولا يمكن مشاركته بشكل دائم.</p>
      </Modal>

      {aiInspectionOpen && aiInspectionAttachment && task && (
        <AiInspectionModal
          open={aiInspectionOpen}
          attachment={aiInspectionAttachment}
          task={task}
          onClose={() => {
            setAiInspectionOpen(false);
            setAiInspectionAttachment(null);
          }}
          onAutoApprove={
            canApprove
              ? () => {
                  if (!actor || !task) return;
                  void run(
                    () =>
                      decideApproval(gateway, actor, {
                        taskId: task.id,
                        decision: 'approve',
                        reason: 'تم الاعتماد آليًا بواسطة الفحص الذكي (AI Auto-Inspection)',
                      }),
                    'تم اعتماد المهمة بنجاح بناءً على الفحص الذكي!',
                  );
                  setAiInspectionOpen(false);
                  setAiInspectionAttachment(null);
                }
              : undefined
          }
        />
      )}

      <CloneTaskModal
        task={cloneOpen ? task : null}
        gateway={gateway}
        actor={actor}
        branches={lookups.branches}
        members={lookups.members}
        branchNames={lookups.branchNames}
        memberNames={lookups.memberNames}
        onClose={() => setCloneOpen(false)}
        onSuccess={(created) => {
          setCloneOpen(false);
          setNotice(`تم نسخ المهمة بنجاح (${created.length} مهمة).`);
          if (created.length === 1 && created[0]) {
            navigate(`/tasks/${created[0].id}`);
          }
        }}
      />
    </div>
  );
}

function mimeMeta(mime: string): { icon: IconName; label: string } {
  if (mime.startsWith('image/')) return { icon: 'file', label: 'صورة' };
  if (mime.startsWith('video/')) return { icon: 'play', label: 'فيديو' };
  if (mime.startsWith('audio/')) return { icon: 'play', label: 'صوت' };
  if (mime === 'application/pdf') return { icon: 'file', label: 'PDF' };
  return { icon: 'file', label: 'مستند' };
}

function statusTransitionLabel(from: TaskStatus | null, to: TaskStatus): string {
  const labels: Record<TaskStatus, string> = {
    scheduled: 'جدولة',
    pending: 'انتظار',
    in_progress: 'بدء التنفيذ',
    completed: 'إنجاز',
    cancelled: 'إلغاء',
  };
  if (!from) return `إنشاء المهمة (${labels[to]})`;
  return `تغيير الحالة: ${labels[from]} ← ${labels[to]}`;
}

function approvalTransitionLabel(from: string | null, to: string): string {
  const labels: Record<string, string> = {
    not_required: 'غير مطلوب',
    pending: 'بانتظار الاعتماد',
    approved: 'معتمد',
    returned: 'معاد',
  };
  return `${from ? labels[from] ?? from : '—'} ← ${labels[to] ?? to}`;
}
