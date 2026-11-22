import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth, useActor } from '@/app/auth';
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
  SelectInput,
  Switch,
  SwitchField,
  TextInput,
} from '@/components/ui';
import { Icon } from '@/components/Icons';
import {
  formatBytes,
  listDeletions,
} from '@/services/attachment-service';
import { saveSetting } from '@/services/settings-service';
import { listBranches } from '@/services/org-service';
import {
  DEFAULT_COMPLETED_TASK_RETENTION,
  DEFAULT_MEDIA_HUB_POLICY,
  SETTING_KEYS,
  type CompletedTaskRetentionPolicy,
  type MediaHubRetentionPolicy,
} from '@/domain/settings';
import { purgeCompletedTasks } from '@/services/task-service';
import {
  exportCompanyBackupJson,
  exportTasksCsv,
  getStorageDiagnostics,
  runSelectiveMediaRetention,
  type SelectiveRetentionResult,
  type StorageDiagnostics,
} from '@/services/operations-hub-service';
import { invalidateDataCache } from '@/app/data-cache';
import { formatDateTime } from '@/lib/format';
import { useToast } from '@/app/toast';
import type { AttachmentDeletion, Branch } from '@/domain/types';

const RETENTION_DIAG_CACHE = new Map<string, StorageDiagnostics>();
const RETENTION_DEL_CACHE = new Map<string, AttachmentDeletion[]>();
const EMPTY_DIAGNOSTICS: StorageDiagnostics = {
  gatewayKind: 'supabase',
  cloudTotalBytes: 0,
  cloudFilesCount: 0,
  bySource: {
    task_proof: { count: 0, bytes: 0 },
    chat_media: { count: 0, bytes: 0 },
    bulletin_media: { count: 0, bytes: 0 },
    manual_media: { count: 0, bytes: 0 },
    branding: { count: 0, bytes: 0 },
  },
  byType: {
    image: { count: 0, bytes: 0 },
    video: { count: 0, bytes: 0 },
    audio: { count: 0, bytes: 0 },
    document: { count: 0, bytes: 0 },
  },
  chatBreakdown: {
    images: { count: 0, bytes: 0 },
    videos: { count: 0, bytes: 0 },
    documents: { count: 0, bytes: 0 },
    audioClips: { count: 0, bytes: 0 },
    voiceNotes: { count: 0, bytes: 0 },
    textMessages: 0,
    generalChannelMsgs: 0,
    branchChannelMsgs: 0,
    directMsgs: 0,
  },
  counts: {
    tasks: 0,
    completedTasks: 0,
    templates: 0,
    branches: 0,
    members: 0,
    chatMessages: 0,
    taskComments: 0,
    bulletins: 0,
    handovers: 0,
    manualItems: 0,
  },
  localStorageBytes: 0,
  localUsageBytes: null,
  localQuotaBytes: null,
};

function normalizePolicy(raw?: Partial<MediaHubRetentionPolicy> | null): MediaHubRetentionPolicy {
  const base = { ...DEFAULT_MEDIA_HUB_POLICY, ...(raw ?? {}) };
  return {
    ...base,
    minFileSizeKb: Number(base.minFileSizeKb) || 0,
    targetBranchId: base.targetBranchId || 'all',
    taskDeleteImages: base.taskDeleteImages ?? base.deleteImages ?? true,
    taskDeleteVideos: base.taskDeleteVideos ?? base.deleteVideos ?? true,
    taskDeleteDocuments: base.taskDeleteDocuments ?? base.deleteDocuments ?? false,
    taskDeleteAudioClips: base.taskDeleteAudioClips ?? base.deleteAudio ?? true,
    taskDeleteVoiceNotes: base.taskDeleteVoiceNotes ?? base.deleteAudio ?? true,
    taskDeleteComments: base.taskDeleteComments ?? false,
    chatDeleteImages: base.chatDeleteImages ?? base.deleteImages ?? true,
    chatDeleteVideos: base.chatDeleteVideos ?? base.deleteVideos ?? true,
    chatDeleteDocuments: base.chatDeleteDocuments ?? base.deleteDocuments ?? false,
    chatDeleteAudioClips: base.chatDeleteAudioClips ?? base.deleteAudio ?? true,
    chatDeleteVoiceNotes: base.chatDeleteVoiceNotes ?? base.deleteAudio ?? true,
    chatDeleteTextMessages: base.chatDeleteTextMessages ?? false,
    chatScopeGeneral: base.chatScopeGeneral ?? true,
    chatScopeBranches: base.chatScopeBranches ?? true,
    chatScopeDirect: base.chatScopeDirect ?? true,
    bulletinDeleteImages: base.bulletinDeleteImages ?? base.deleteImages ?? true,
    bulletinDeleteVideos: base.bulletinDeleteVideos ?? base.deleteVideos ?? true,
    bulletinDeleteDocuments: base.bulletinDeleteDocuments ?? base.deleteDocuments ?? false,
    bulletinDeleteAudio: base.bulletinDeleteAudio ?? base.deleteAudio ?? true,
    deleteBulletinRecords: base.deleteBulletinRecords ?? false,
    deleteHandoverRecords: base.deleteHandoverRecords ?? false,
    deleteStoreManualMedia: base.deleteStoreManualMedia ?? false,
    manualDeleteImages: base.manualDeleteImages ?? false,
    manualDeleteDocuments: base.manualDeleteDocuments ?? false,
    manualDeleteSpreadsheets: base.manualDeleteSpreadsheets ?? false,
    preserveBranding: true,
  };
}

const LIST_CONTAINER_STYLE: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  borderRadius: 10,
  border: '1px solid var(--border)',
  background: 'var(--surface)',
  overflow: 'hidden',
};

function getListRowStyle(checked: boolean, isLast = false): React.CSSProperties {
  return {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    padding: '9px 12px',
    borderBottom: isLast ? 'none' : '1px solid var(--border)',
    background: checked ? 'rgba(56, 189, 248, 0.06)' : 'transparent',
    cursor: 'pointer',
    userSelect: 'none',
    transition: 'background 0.12s ease',
  };
}

function ToggleListRow({
  checked,
  onChange,
  title,
  description,
  badge,
  isLast = false,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  title: string;
  description?: string;
  badge?: React.ReactNode;
  isLast?: boolean;
}) {
  return (
    <div style={getListRowStyle(checked, isLast)} onClick={() => onChange(!checked)}>
      <div className="row wrap" style={{ gap: 12, alignItems: 'center' }}>
        <Switch
          size="sm"
          checked={checked}
          onChange={onChange}
          label={title}
          showLabel={false}
        />
        <span className="small strong" style={{ minWidth: 175, display: 'inline-block' }}>
          {title}
        </span>
        {description ? <span className="tiny muted">{description}</span> : null}
      </div>
      {badge ? <div style={{ flexShrink: 0 }}>{badge}</div> : null}
    </div>
  );
}

export function RetentionPage() {
  const { gateway, snapshot, can, settings, refresh } = useAuth();
  const actor = useActor();
  const navigate = useNavigate();
  const toast = useToast();

  const company = snapshot?.companies.find((c) => c.id === snapshot.activeCompanyId) ?? null;

  // السياسة الموحّدة الشاملة (تُستخدم للحذف اليدوي الفوري وللحفظ كسياسة تلقائية دورية معاً بدون أي تكرار)
  const [policy, setPolicy] = useState<MediaHubRetentionPolicy>(() =>
    normalizePolicy(settings?.mediaHubPolicy),
  );
  const [preview, setPreview] = useState<SelectiveRetentionResult | null>(null);
  const [confirmExecuteOpen, setConfirmExecuteOpen] = useState(false);

  // سياسة المهام المكتملة وعدّاد الإنجاز
  const [completedRetention, setCompletedRetention] = useState<CompletedTaskRetentionPolicy>(
    settings?.completedTaskRetention ?? DEFAULT_COMPLETED_TASK_RETENTION,
  );
  const [tasksPreview, setTasksPreview] = useState<{
    tasksCount: number;
    filesCount: number;
    bytesFreed: number;
  } | null>(null);

  // قراءات وتشخيصات وفروع
  const [diagnostics, setDiagnostics] = useState<StorageDiagnostics>(
    () => (actor?.companyId && RETENTION_DIAG_CACHE.get(actor.companyId)) || EMPTY_DIAGNOSTICS,
  );
  const [deletions, setDeletions] = useState<AttachmentDeletion[]>(
    () => (actor?.companyId && RETENTION_DEL_CACHE.get(actor.companyId)) || [],
  );
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(
    () => !(actor?.companyId && RETENTION_DIAG_CACHE.has(actor.companyId)),
  );
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const [delRows, diag, branchRows] = await Promise.all([
        listDeletions(gateway, actor.companyId).catch(() => [] as AttachmentDeletion[]),
        getStorageDiagnostics(gateway, actor.companyId),
        listBranches(gateway, actor.companyId).catch(() => [] as Branch[]),
      ]);
      RETENTION_DEL_CACHE.set(actor.companyId, delRows);
      RETENTION_DIAG_CACHE.set(actor.companyId, diag);
      setDeletions(delRows);
      setDiagnostics(diag);
      setBranches(branchRows.filter((b) => !b.deletedAt));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر تحميل بيانات التخزين');
    } finally {
      setLoading(false);
    }
  }, [actor, gateway]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (settings) {
      if (settings.mediaHubPolicy) {
        setPolicy(normalizePolicy(settings.mediaHubPolicy));
      }
      setCompletedRetention(settings.completedTaskRetention ?? DEFAULT_COMPLETED_TASK_RETENTION);
    }
  }, [settings]);

  if (!can('attachment.retention.manage') && !can('company.manage') && !can('company.settings.manage')) {
    return <ErrorAlert message="لا تملك صلاحية الوصول إلى إعدادات التخزين والبيانات." />;
  }

  function updatePolicy(patch: Partial<MediaHubRetentionPolicy>) {
    setPolicy((prev) => {
      const next = { ...prev, ...patch };
      next.deleteImages = Boolean(
        next.chatDeleteImages || next.taskDeleteImages || next.bulletinDeleteImages,
      );
      next.deleteVideos = Boolean(
        next.chatDeleteVideos || next.taskDeleteVideos || next.bulletinDeleteVideos,
      );
      next.deleteDocuments = Boolean(
        next.chatDeleteDocuments || next.taskDeleteDocuments || next.bulletinDeleteDocuments,
      );
      next.deleteAudio = Boolean(
        next.chatDeleteAudioClips ||
          next.chatDeleteVoiceNotes ||
          next.taskDeleteAudioClips ||
          next.taskDeleteVoiceNotes ||
          next.bulletinDeleteAudio,
      );
      return next;
    });
    setPreview(null);
  }

  // قوالب التحديد السريع بضغطة واحدة
  function applyPreset(
    preset: 'wipe_all' | 'chat_all' | 'media_heavy' | 'completed_tasks' | 'balanced' | 'clear_all',
  ) {
    if (preset === 'wipe_all') {
      updatePolicy({
        autoDeleteAfterDays: 0,
        minFileSizeKb: 0,
        targetBranchId: 'all',
        deleteTaskProofMedia: true,
        completedTasksOnly: false,
        taskDeleteImages: true,
        taskDeleteVideos: true,
        taskDeleteDocuments: true,
        taskDeleteAudioClips: true,
        taskDeleteVoiceNotes: true,
        taskDeleteComments: true,
        deleteChatMedia: true,
        chatDeleteImages: true,
        chatDeleteVideos: true,
        chatDeleteDocuments: true,
        chatDeleteAudioClips: true,
        chatDeleteVoiceNotes: true,
        chatDeleteTextMessages: true,
        chatScopeGeneral: true,
        chatScopeBranches: true,
        chatScopeDirect: true,
        deleteBulletinMedia: true,
        bulletinDeleteImages: true,
        bulletinDeleteVideos: true,
        bulletinDeleteDocuments: true,
        bulletinDeleteAudio: true,
        deleteBulletinRecords: true,
        deleteHandoverRecords: true,
        preserveBranding: true,
      });
      toast.info('تم تحديد جميع الوسائط والسجلات (عمر 0 يوم - تفريغ شامل مع حماية شعار المنشأة).');
    } else if (preset === 'chat_all') {
      updatePolicy({
        autoDeleteAfterDays: 0,
        minFileSizeKb: 0,
        targetBranchId: 'all',
        deleteTaskProofMedia: false,
        deleteChatMedia: true,
        chatDeleteImages: true,
        chatDeleteVideos: true,
        chatDeleteDocuments: true,
        chatDeleteAudioClips: true,
        chatDeleteVoiceNotes: true,
        chatDeleteTextMessages: true,
        chatScopeGeneral: true,
        chatScopeBranches: true,
        chatScopeDirect: true,
        deleteBulletinMedia: false,
        deleteBulletinRecords: false,
        deleteHandoverRecords: false,
        preserveBranding: true,
      });
      toast.info('تم تحديد جميع عناصر الشات والمحادثات فقط (صور، فيديو، مستندات، صوتيات، تسجيلات، ورسائل نصية).');
    } else if (preset === 'media_heavy') {
      updatePolicy({
        deleteTaskProofMedia: true,
        taskDeleteImages: false,
        taskDeleteVideos: true,
        taskDeleteDocuments: false,
        taskDeleteAudioClips: true,
        taskDeleteVoiceNotes: true,
        taskDeleteComments: false,
        deleteChatMedia: true,
        chatDeleteImages: false,
        chatDeleteVideos: true,
        chatDeleteDocuments: false,
        chatDeleteAudioClips: true,
        chatDeleteVoiceNotes: true,
        chatDeleteTextMessages: false,
        deleteBulletinMedia: false,
        deleteBulletinRecords: false,
        deleteHandoverRecords: false,
        preserveBranding: true,
      });
      toast.info('تم تحديد الفيديوهات والمقاطع الصوتية والتسجيلات الصوتية فقط لتوفير أكبر مساحة ممكنة.');
    } else if (preset === 'completed_tasks') {
      updatePolicy({
        deleteTaskProofMedia: true,
        completedTasksOnly: true,
        taskDeleteImages: true,
        taskDeleteVideos: true,
        taskDeleteDocuments: false,
        taskDeleteAudioClips: true,
        taskDeleteVoiceNotes: true,
        taskDeleteComments: true,
        deleteChatMedia: false,
        deleteBulletinMedia: false,
        deleteBulletinRecords: false,
        deleteHandoverRecords: false,
        preserveBranding: true,
      });
      toast.info('تم تحديد مرفقات وتعليقات المهام المكتملة فقط مع استثناء المستندات.');
    } else if (preset === 'balanced') {
      setPolicy(normalizePolicy(DEFAULT_MEDIA_HUB_POLICY));
      setPreview(null);
      toast.info('تمت استعادة الإعدادات الافتراضية المتوازنة (14 يومًا).');
    } else if (preset === 'clear_all') {
      updatePolicy({
        deleteTaskProofMedia: false,
        taskDeleteImages: false,
        taskDeleteVideos: false,
        taskDeleteDocuments: false,
        taskDeleteAudioClips: false,
        taskDeleteVoiceNotes: false,
        taskDeleteComments: false,
        deleteChatMedia: false,
        chatDeleteImages: false,
        chatDeleteVideos: false,
        chatDeleteDocuments: false,
        chatDeleteAudioClips: false,
        chatDeleteVoiceNotes: false,
        chatDeleteTextMessages: false,
        deleteBulletinMedia: false,
        bulletinDeleteImages: false,
        bulletinDeleteVideos: false,
        bulletinDeleteDocuments: false,
        bulletinDeleteAudio: false,
        deleteBulletinRecords: false,
        deleteHandoverRecords: false,
        preserveBranding: true,
      });
      toast.info('تم إلغاء تحديد كافة الفئات لتبدأ التخصيص كما تحب.');
    }
  }

  // معاينة تفصيلية للمطابق الآن
  async function handleRunPreview() {
    if (!actor) return;
    setBusy(true);
    setError(null);
    setPreview(null);
    try {
      const res = await runSelectiveMediaRetention(gateway, actor, policy, { dryRun: true });
      setPreview(res);
      if (res.totalRemovedCount === 0) {
        toast.info('لا توجد ملفات أو سجلات مطابقة لشروط التخصيص المحددة حالياً.');
      } else {
        toast.success(
          `تم العثور على ${res.filesCount} ملف و ${res.recordsCount} سجل نصي مطابق (المساحة المتوفرة: ${formatBytes(res.bytesFreed)}).`,
        );
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّرت معاينة العناصر المطابقة');
    } finally {
      setBusy(false);
    }
  }

  // تنفيذ الحذف الفوري بناءً على التخصيص الحالي
  async function handleExecuteNow() {
    if (!actor) return;
    setBusy(true);
    setError(null);
    try {
      const res = await runSelectiveMediaRetention(gateway, actor, policy, { dryRun: false });
      invalidateDataCache();
      if (typeof caches !== 'undefined') {
        try {
          const keys = await caches.keys();
          await Promise.all(keys.map((k) => caches.delete(k)));
        } catch {
          // تجاهل
        }
      }
      await refresh();
      await load();
      setConfirmExecuteOpen(false);
      setPreview(null);
      toast.success(
        res.totalRemovedCount > 0
          ? `تم تنفيذ الحذف المخصص بنجاح: حُذف ${res.filesCount} ملف و ${res.recordsCount} سجل نصي وتوفير ${formatBytes(res.bytesFreed)}.`
          : 'لا توجد عناصر مطابقة للحذف.',
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر تنفيذ الحذف المخصص');
    } finally {
      setBusy(false);
    }
  }

  // حفظ التخصيص الحالي كسياسة احتفاظ (تلقائية أو يدوية محفوظة)
  async function handleSaveUnifiedPolicy() {
    if (!actor) return;
    setBusy(true);
    setError(null);
    try {
      await saveSetting(gateway, actor, {
        scopeType: 'company',
        scopeId: actor.companyId,
        key: SETTING_KEYS.mediaHubPolicy,
        value: policy,
      });

      await saveSetting(gateway, actor, {
        scopeType: 'company',
        scopeId: actor.companyId,
        key: SETTING_KEYS.retentionPolicy,
        value: {
          mode: policy.autoDeleteEnabled ? 'by_age' : 'indefinite',
          days: policy.autoDeleteAfterDays,
          imagesOnly: policy.deleteImages && !policy.deleteAudio && !policy.deleteDocuments,
          completedTasksOnly: policy.completedTasksOnly,
        },
      });

      await refresh();
      toast.success(
        policy.autoDeleteEnabled
          ? 'تم حفظ وتفعيل سياسة الحذف التلقائي الدوري وفق تخصيصك الدقيق.'
          : 'تم حفظ تفضيلات التخصيص بنجاح (الوضع الحالي: حذف يدوي عند الطلب).',
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر حفظ السياسة');
    } finally {
      setBusy(false);
    }
  }

  // تفريغ الذاكرة المؤقتة للجهاز
  async function handleClearLocalCache() {
    try {
      invalidateDataCache();
      if (typeof caches !== 'undefined') {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      await load();
      toast.success('تم تفريغ الذاكرة المؤقتة (الكاش) لهذا الجهاز بنجاح.');
    } catch {
      toast.error('تعذّر تفريغ بعض بيانات الكاش المحلية');
    }
  }

  // تصدير النسخة الاحتياطية
  async function handleExportJson() {
    if (!actor) return;
    setExporting(true);
    try {
      await exportCompanyBackupJson(gateway, actor.companyId, company?.name ?? 'TaskFlow');
      toast.success('تم تصدير النسخة الاحتياطية الكاملة للمنشأة بصيغة JSON.');
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'تعذّر تصدير النسخة الاحتياطية');
    } finally {
      setExporting(false);
    }
  }

  async function handleExportCsv() {
    if (!actor) return;
    setExporting(true);
    try {
      await exportTasksCsv(gateway, actor.companyId, company?.slug ?? 'company');
      toast.success('تم تصدير جدول المهام بصيغة CSV متوافقة مع Excel.');
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'تعذّر تصدير ملف CSV');
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="page">
      <PageHeader
        title="مركز التحكم الموحّد في التخزين والحذف الشامل"
        subtitle="مكان واحد موحّد للتحكم الكامل والحر في حذف وتصفية كافة وسائط ورسائل الشات ومرفقات المهام والتعليمات (يدوياً فوراً أو تلقائياً دورياً)."
        actions={
          <div className="row wrap" style={{ gap: 8 }}>
            <Button icon="archive" variant="outline" onClick={() => navigate('/media')}>
              استعراض معرض الملفات والوسائط
            </Button>
            <Button icon="refresh" onClick={() => void load()}>
              تحديث القراءات
            </Button>
          </div>
        }
      />

      {error ? <ErrorAlert message={error} /> : null}

      {/* 1) بطاقات إحصائيات التخزين السحابي والتخزين المحلي */}
      <div
        className="form-grid"
        style={{
          gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
          alignItems: 'start',
          marginBottom: 18,
        }}
      >
        <Card>
          <CardHeader
            title="☁️ إحصائيات التخزين السحابي وتفصيل الشات والمهام"
            actions={
              <Badge tone={diagnostics.gatewayKind === 'supabase' ? 'success' : 'info'}>
                {diagnostics.gatewayKind === 'supabase' ? 'متصل بالسحابة' : 'وضع محلي'}
              </Badge>
            }
          />
          <div className="card-body col" style={{ gap: 12 }}>
            <div className="row spread">
              <div>
                <div className="tiny muted">إجمالي مساحة المرفقات والوسائط المرفوعة</div>
                <div className="stat-value" style={{ color: 'var(--primary)' }}>
                  {formatBytes(diagnostics.cloudTotalBytes)}
                </div>
                <div className="tiny muted">
                  إجمالي الملفات المرفوعة: {diagnostics.cloudFilesCount} ملف
                </div>
              </div>
              <Icon name="database" size={32} />
            </div>

            <div className="dropdown-sep" />

            <div className="small strong">تفصيل محتويات الشات والمحادثات حالياً:</div>
            <div className="row wrap" style={{ gap: 6 }}>
              <Badge tone="info">
                🖼️ صور الشات: {diagnostics.chatBreakdown.images.count} ({formatBytes(diagnostics.chatBreakdown.images.bytes)})
              </Badge>
              <Badge tone="info">
                🎬 فيديوهات الشات: {diagnostics.chatBreakdown.videos.count} ({formatBytes(diagnostics.chatBreakdown.videos.bytes)})
              </Badge>
              <Badge tone="info">
                📄 مستندات الشات: {diagnostics.chatBreakdown.documents.count} ({formatBytes(diagnostics.chatBreakdown.documents.bytes)})
              </Badge>
              <Badge tone="info">
                🎵 مقاطع صوتية: {diagnostics.chatBreakdown.audioClips.count} ({formatBytes(diagnostics.chatBreakdown.audioClips.bytes)})
              </Badge>
              <Badge tone="info">
                🎙️ تسجيلات صوتية: {diagnostics.chatBreakdown.voiceNotes.count} ({formatBytes(diagnostics.chatBreakdown.voiceNotes.bytes)})
              </Badge>
              <Badge tone="muted">
                ✉️ رسائل نصية: {diagnostics.chatBreakdown.textMessages}
              </Badge>
            </div>

            <div className="small strong">توزيع المساحة حسب المصدر العام:</div>
            <div className="row wrap" style={{ gap: 8 }}>
              <Badge tone="primary">
                إثباتات المهام: {diagnostics.bySource.task_proof.count} ({formatBytes(diagnostics.bySource.task_proof.bytes)})
              </Badge>
              <Badge tone="info">
                وسائط الشات والتعليقات: {diagnostics.bySource.chat_media.count} ({formatBytes(diagnostics.bySource.chat_media.bytes)})
              </Badge>
              <Badge tone="warning">
                مرفقات التعليمات: {diagnostics.bySource.bulletin_media.count} ({formatBytes(diagnostics.bySource.bulletin_media.bytes)})
              </Badge>
            </div>

            <div className="dropdown-sep" />

            <div className="small strong">سجلات قاعدة البيانات للمنشأة:</div>
            <div className="row wrap" style={{ gap: 8 }}>
              <Badge tone="info">المهام: {diagnostics.counts.tasks}</Badge>
              <Badge tone="success">المكتملة: {diagnostics.counts.completedTasks}</Badge>
              <Badge tone="muted">تعليقات المهام: {diagnostics.counts.taskComments}</Badge>
              <Badge tone="muted">التعليمات الإدارية: {diagnostics.counts.bulletins}</Badge>
              <Badge tone="muted">تقارير الورديات: {diagnostics.counts.handovers}</Badge>
            </div>
          </div>
        </Card>

        <div className="col" style={{ gap: 18 }}>
          <Card>
            <CardHeader title="💻 معلومات التخزين المحلي (ذاكرة المتصفح والجهاز)" />
            <div className="card-body col" style={{ gap: 12 }}>
              <div className="row spread">
                <div>
                  <div className="tiny muted">المساحة المستخدمة على هذا الجهاز</div>
                  <div className="stat-value">
                    {diagnostics.localUsageBytes !== null
                      ? formatBytes(diagnostics.localUsageBytes)
                      : formatBytes(diagnostics.localStorageBytes)}
                  </div>
                  {diagnostics.localQuotaBytes ? (
                    <div className="tiny muted">
                      من إجمالي الحصة المتاحة للمتصفح: {formatBytes(diagnostics.localQuotaBytes)}
                    </div>
                  ) : null}
                </div>
                <Icon name="monitor" size={30} />
              </div>
              <div className="row wrap" style={{ gap: 8 }}>
                <Badge tone="muted">
                  حجم تفضيلات الجلسة: {formatBytes(diagnostics.localStorageBytes)}
                </Badge>
              </div>
              <p className="tiny muted" style={{ margin: 0 }}>
                تخزين تفضيلات العرض والكاش المؤقت. تفريغ الذاكرة يوفر المساحة فوراً دون المساس ببياناتك المحفوظة سحابياً.
              </p>
              <div>
                <Button variant="outline" icon="trash" size="sm" onClick={() => void handleClearLocalCache()}>
                  تفريغ الذاكرة المؤقتة والكاش للجهاز
                </Button>
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader title="📦 النسخ الاحتياطي وتصدير البيانات" />
            <div className="card-body col" style={{ gap: 12 }}>
              <p className="small muted" style={{ margin: 0 }}>
                احتفظ بنسخة احتياطية كاملة لبيانات المنشأة على جهازك في أي وقت، أو صدّر جداول المهام بصيغة متوافقة مع الجداول الحسابية.
              </p>
              <div className="row wrap" style={{ gap: 10 }}>
                <Button
                  variant="primary"
                  icon="download"
                  loading={exporting}
                  onClick={() => void handleExportJson()}
                >
                  تصدير نسخة احتياطية كاملة
                </Button>
                <Button
                  variant="outline"
                  icon="file"
                  loading={exporting}
                  onClick={() => void handleExportCsv()}
                >
                  تصدير سجل المهام والتقارير
                </Button>
              </div>
            </div>
          </Card>
        </div>
      </div>

      {/* 2) 🎛️ مركز التحكم الموحّد في الحذف والتخصيص الشامل (قائمة مرتبة بأزرار تشغيل وإيقاف متناسقة) */}
      <Card
        style={{
          marginBottom: 18,
          border: '1px solid var(--primary)',
          boxShadow: '0 8px 28px rgba(0, 0, 0, 0.14)',
        }}
      >
        <CardHeader
          title="🎛️ مركز التحكم الموحّد في الحذف والتخصيص الشامل"
          actions={
            <Badge tone={policy.autoDeleteEnabled ? 'success' : 'info'}>
              {policy.autoDeleteEnabled
                ? `الحذف التلقائي الدوري مفعّل (كل ${policy.autoDeleteAfterDays} يوم)`
                : 'وضع التحكم اليدوي الحر'}
            </Badge>
          }
        />

        <div className="card-body col" style={{ gap: 16 }}>
          <p className="small muted" style={{ margin: 0 }}>
            فعّل أو أوقف ما تريد حذفه وما تريد الاحتفاظ به من القوائم المرتبة أدناه، ثم نفّذ الحذف فوراً أو احفظ اختياراتك كسياسة تلقائية دورية.
          </p>

          {/* شريط قوالب التحديد السريع بضغطة واحدة */}
          <div
            className="col"
            style={{
              gap: 8,
              padding: '10px 12px',
              borderRadius: 10,
              background: 'var(--surface-2)',
              border: '1px solid var(--border)',
            }}
          >
            <div className="row spread wrap" style={{ gap: 8 }}>
              <span className="small strong">⚡ قوالب التحديد السريع بضغطة واحدة:</span>
              <span className="tiny muted">اختر قالباً جاهزاً أو خصّص القائمة بنفسك بالأسفل</span>
            </div>
            <div className="row wrap" style={{ gap: 6 }}>
              <Button size="sm" variant="danger" icon="trash" onClick={() => applyPreset('wipe_all')}>
                تحديد الكل (تفريغ شامل - 0 يوم)
              </Button>
              <Button size="sm" variant="outline" icon="send" onClick={() => applyPreset('chat_all')}>
                تنظيف الشات بالكامل
              </Button>
              <Button size="sm" variant="outline" icon="zap" onClick={() => applyPreset('media_heavy')}>
                الفيديوهات والصوتيات فقط
              </Button>
              <Button size="sm" variant="outline" icon="check-circle" onClick={() => applyPreset('completed_tasks')}>
                مرفقات المهام المكتملة فقط
              </Button>
              <Button size="sm" variant="outline" icon="refresh" onClick={() => applyPreset('balanced')}>
                الوضع المتوازن (14 يومًا)
              </Button>
              <Button size="sm" variant="ghost" onClick={() => applyPreset('clear_all')}>
                إيقاف الكل
              </Button>
            </div>
          </div>

          {/* درع الحصانة المطلقة للهوية والشخصية والبراند */}
          <div
            className="row wrap"
            style={{
              alignItems: 'center',
              gap: 12,
              padding: '12px 16px',
              borderRadius: 12,
              background: 'rgba(16, 185, 129, 0.08)',
              border: '1px solid rgba(16, 185, 129, 0.28)',
            }}
          >
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: '50%',
                background: 'rgba(16, 185, 129, 0.18)',
                color: 'var(--success, #10b981)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                fontSize: 18,
              }}
            >
              🛡️
            </div>
            <div className="col" style={{ gap: 2, flex: 1, minWidth: 260 }}>
              <div className="small strong" style={{ color: 'var(--success, #10b981)' }}>
                حصانة مطلقة وغير قابلة للمساس (الهوية والبراند والصور الشخصية):
              </div>
              <div className="tiny muted">
                الصور الشخصية للملف الشخصي (Avatars)، شعار المنشأة، هوية وشعارات البراند، صور وشعارات الفروع، وهوية المنصة
                مستثناة نهائياً ومحمية برمجياً بنسبة 100%. لا تطبق عليها أي قواعد حذف دوري أو مجدول أو تفريغ شامل.
              </div>
            </div>
            <Badge tone="success">محمية بالكامل 100%</Badge>
          </div>

          {/* القسم الأول: 💬 قائمة وسائط ومحتويات الشات والمحادثات */}
          <div
            className="col"
            style={{
              gap: 10,
              padding: 14,
              borderRadius: 12,
              background: 'var(--surface-2)',
              border: policy.deleteChatMedia ? '1px solid var(--primary)' : '1px solid var(--border)',
            }}
          >
            <div className="row spread wrap" style={{ gap: 10, alignItems: 'center', paddingInline: 13 }}>
              <SwitchField
                label="💬 قسم الشات والمحادثات"
                checked={policy.deleteChatMedia}
                onChange={(checked) => updatePolicy({ deleteChatMedia: checked })}
                hint="تحديد أنواع المحتوى والقنوات المشمولة بالحذف داخل المحادثات."
              />
              {policy.deleteChatMedia ? (
                <div className="row wrap" style={{ gap: 6 }}>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      updatePolicy({
                        chatDeleteImages: true,
                        chatDeleteVideos: true,
                        chatDeleteDocuments: true,
                        chatDeleteAudioClips: true,
                        chatDeleteVoiceNotes: true,
                        chatDeleteTextMessages: true,
                      })
                    }
                  >
                    تشغيل الكل
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      updatePolicy({
                        chatDeleteImages: false,
                        chatDeleteVideos: false,
                        chatDeleteDocuments: false,
                        chatDeleteAudioClips: false,
                        chatDeleteVoiceNotes: false,
                        chatDeleteTextMessages: false,
                      })
                    }
                  >
                    إيقاف الكل
                  </Button>
                </div>
              ) : null}
            </div>

            {policy.deleteChatMedia ? (
              <div className="col" style={{ gap: 10 }}>
                <div className="tiny strong" style={{ color: 'var(--primary)', paddingInline: 13 }}>
                  أنواع الوسائط والمحتوى المراد حذفها من الشات:
                </div>

                <div style={LIST_CONTAINER_STYLE}>
                  <ToggleListRow
                    checked={policy.chatDeleteImages}
                    onChange={(checked) => updatePolicy({ chatDeleteImages: checked })}
                    title="🖼️ صور"
                    description="صور الكاميرا والمعرض المرسلة في الشات"
                    badge={
                      <Badge tone="info">
                        {diagnostics.chatBreakdown.images.count} ({formatBytes(diagnostics.chatBreakdown.images.bytes)})
                      </Badge>
                    }
                  />
                  <ToggleListRow
                    checked={policy.chatDeleteVideos}
                    onChange={(checked) => updatePolicy({ chatDeleteVideos: checked })}
                    title="🎬 فيديوهات"
                    description="مقاطع الفيديو المرفوعة في المحادثات"
                    badge={
                      <Badge tone="info">
                        {diagnostics.chatBreakdown.videos.count} ({formatBytes(diagnostics.chatBreakdown.videos.bytes)})
                      </Badge>
                    }
                  />
                  <ToggleListRow
                    checked={policy.chatDeleteDocuments}
                    onChange={(checked) => updatePolicy({ chatDeleteDocuments: checked })}
                    title="📄 مستندات"
                    description="ملفات الوثائق والجداول والملفات النصية"
                    badge={
                      <Badge tone="info">
                        {diagnostics.chatBreakdown.documents.count} ({formatBytes(diagnostics.chatBreakdown.documents.bytes)})
                      </Badge>
                    }
                  />
                  <ToggleListRow
                    checked={policy.chatDeleteAudioClips}
                    onChange={(checked) => updatePolicy({ chatDeleteAudioClips: checked })}
                    title="🎵 مقاطع صوتية"
                    description="الملفات الصوتية المرفوعة من الجهاز"
                    badge={
                      <Badge tone="info">
                        {diagnostics.chatBreakdown.audioClips.count} ({formatBytes(diagnostics.chatBreakdown.audioClips.bytes)})
                      </Badge>
                    }
                  />
                  <ToggleListRow
                    checked={policy.chatDeleteVoiceNotes}
                    onChange={(checked) => updatePolicy({ chatDeleteVoiceNotes: checked })}
                    title="🎙️ تسجيلات صوتية"
                    description="الملاحظات الصوتية المسجلة مباشرة بالميكروفون"
                    badge={
                      <Badge tone="info">
                        {diagnostics.chatBreakdown.voiceNotes.count} ({formatBytes(diagnostics.chatBreakdown.voiceNotes.bytes)})
                      </Badge>
                    }
                  />
                  <ToggleListRow
                    checked={policy.chatDeleteTextMessages}
                    onChange={(checked) => updatePolicy({ chatDeleteTextMessages: checked })}
                    title="✉️ رسائل نصية"
                    description="سجل الرسائل النصية المكتوبة في المحادثات"
                    badge={<Badge tone="muted">{diagnostics.chatBreakdown.textMessages} رسالة</Badge>}
                    isLast
                  />
                </div>

                <div className="tiny strong" style={{ color: 'var(--primary)', marginTop: 4, paddingInline: 13 }}>
                  نطاق قنوات الشات المشمولة بالحذف:
                </div>

                <div style={LIST_CONTAINER_STYLE}>
                  <ToggleListRow
                    checked={policy.chatScopeGeneral}
                    onChange={(checked) => updatePolicy({ chatScopeGeneral: checked })}
                    title="🏢 القناة العامة للمنشأة"
                    badge={<Badge tone="muted">{diagnostics.chatBreakdown.generalChannelMsgs} رسالة</Badge>}
                  />
                  <ToggleListRow
                    checked={policy.chatScopeBranches}
                    onChange={(checked) => updatePolicy({ chatScopeBranches: checked })}
                    title="📍 قنوات الفروع"
                    badge={<Badge tone="muted">{diagnostics.chatBreakdown.branchChannelMsgs} رسالة</Badge>}
                  />
                  <ToggleListRow
                    checked={policy.chatScopeDirect}
                    onChange={(checked) => updatePolicy({ chatScopeDirect: checked })}
                    title="🔒 المحادثات الخاصة المباشرة"
                    badge={<Badge tone="muted">{diagnostics.chatBreakdown.directMsgs} رسالة</Badge>}
                    isLast
                  />
                </div>
              </div>
            ) : null}
          </div>

          {/* القسم الثاني: 📋 قائمة مرفقات وإثباتات وتعليقات المهام */}
          <div
            className="col"
            style={{
              gap: 10,
              padding: 14,
              borderRadius: 12,
              background: 'var(--surface-2)',
              border: policy.deleteTaskProofMedia ? '1px solid var(--primary)' : '1px solid var(--border)',
            }}
          >
            <div className="row spread wrap" style={{ gap: 10, alignItems: 'center', paddingInline: 13 }}>
              <SwitchField
                label="📋 قسم مرفقات وإثباتات وتعليقات المهام والجولات"
                checked={policy.deleteTaskProofMedia}
                onChange={(checked) => updatePolicy({ deleteTaskProofMedia: checked })}
                hint="تحديد أنواع مرفقات المهام والتعليقات المشمولة بالحذف."
              />
              {policy.deleteTaskProofMedia ? (
                <div className="row wrap" style={{ gap: 6 }}>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      updatePolicy({
                        taskDeleteImages: true,
                        taskDeleteVideos: true,
                        taskDeleteDocuments: true,
                        taskDeleteAudioClips: true,
                        taskDeleteVoiceNotes: true,
                        taskDeleteComments: true,
                      })
                    }
                  >
                    تشغيل الكل
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      updatePolicy({
                        taskDeleteImages: false,
                        taskDeleteVideos: false,
                        taskDeleteDocuments: false,
                        taskDeleteAudioClips: false,
                        taskDeleteVoiceNotes: false,
                        taskDeleteComments: false,
                      })
                    }
                  >
                    إيقاف الكل
                  </Button>
                </div>
              ) : null}
            </div>

            {policy.deleteTaskProofMedia ? (
              <div style={LIST_CONTAINER_STYLE}>
                <ToggleListRow
                  checked={policy.completedTasksOnly}
                  onChange={(checked) => updatePolicy({ completedTasksOnly: checked })}
                  title="✅ قصر الحذف على «المهام المكتملة فقط»"
                  description="حماية مرفقات وتعليقات المهام الجارية والمجدولة"
                  badge={
                    <Badge tone={policy.completedTasksOnly ? 'success' : 'warning'}>
                      {policy.completedTasksOnly ? 'حماية النشطة مفعّلة' : 'يشمل كافة المهام'}
                    </Badge>
                  }
                />
                <ToggleListRow
                  checked={policy.taskDeleteImages}
                  onChange={(checked) => updatePolicy({ taskDeleteImages: checked })}
                  title="🖼️ صور إثبات المهام"
                  description="صور الكاميرا والتوثيق الميداني للمهام"
                />
                <ToggleListRow
                  checked={policy.taskDeleteVideos}
                  onChange={(checked) => updatePolicy({ taskDeleteVideos: checked })}
                  title="🎬 فيديوهات المهام"
                  description="مقاطع فيديو التوثيق والجولات"
                />
                <ToggleListRow
                  checked={policy.taskDeleteDocuments}
                  onChange={(checked) => updatePolicy({ taskDeleteDocuments: checked })}
                  title="📄 مستندات المهام"
                  description="الملفات والتقارير المرفقة بالمهام"
                />
                <ToggleListRow
                  checked={policy.taskDeleteAudioClips}
                  onChange={(checked) => updatePolicy({ taskDeleteAudioClips: checked })}
                  title="🎵 مقاطع صوتية بالمهام"
                  description="الملفات الصوتية المرفوعة داخل المهام"
                />
                <ToggleListRow
                  checked={policy.taskDeleteVoiceNotes}
                  onChange={(checked) => updatePolicy({ taskDeleteVoiceNotes: checked })}
                  title="🎙️ تسجيلات صوتية بالمهام"
                  description="الملاحظات الصوتية المسجلة داخل تعليقات المهام"
                />
                <ToggleListRow
                  checked={policy.taskDeleteComments}
                  onChange={(checked) => updatePolicy({ taskDeleteComments: checked })}
                  title="💬 تعليقات المهام النصية"
                  description="سجل النقاشات والتعليقات المكتوبة داخل المهام"
                  badge={<Badge tone="muted">{diagnostics.counts.taskComments} تعليق</Badge>}
                  isLast
                />
              </div>
            ) : null}
          </div>

          {/* القسم الثالث: 📖 قسم الدليل التشغيلي للمتجر (Store Manual) */}
          <div
            className="col"
            style={{
              gap: 10,
              padding: 14,
              borderRadius: 12,
              background: 'var(--surface-2)',
              border: policy.deleteStoreManualMedia ? '1px solid var(--primary)' : '1px solid var(--border)',
            }}
          >
            <div className="row spread wrap" style={{ gap: 10, alignItems: 'center', paddingInline: 13 }}>
              <SwitchField
                label="📖 قسم الدليل التشغيلي للمتجر (Store Manual)"
                checked={policy.deleteStoreManualMedia}
                onChange={(checked) => updatePolicy({ deleteStoreManualMedia: checked })}
                hint="حرية كاملة في تحديد أو استثناء الملفات والكتيبات المرفوعة في الدليل التشغيلي أثناء الحذف."
              />
              {policy.deleteStoreManualMedia ? (
                <div className="row wrap" style={{ gap: 6 }}>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      updatePolicy({
                        manualDeleteImages: true,
                        manualDeleteDocuments: true,
                        manualDeleteSpreadsheets: true,
                      })
                    }
                  >
                    تشغيل الكل
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      updatePolicy({
                        manualDeleteImages: false,
                        manualDeleteDocuments: false,
                        manualDeleteSpreadsheets: false,
                      })
                    }
                  >
                    إيقاف الكل
                  </Button>
                </div>
              ) : (
                <Badge tone="success">محمي ومستثنى تلقائياً</Badge>
              )}
            </div>

            {policy.deleteStoreManualMedia ? (
              <div style={LIST_CONTAINER_STYLE}>
                <ToggleListRow
                  checked={policy.manualDeleteImages}
                  onChange={(checked) => updatePolicy({ manualDeleteImages: checked })}
                  title="🖼️ صور ورسومات الدليل التشغيلي"
                  description="الصور التوضيحية لخطوات العمل والمنتجات ومعايير الجودة"
                />
                <ToggleListRow
                  checked={policy.manualDeleteDocuments}
                  onChange={(checked) => updatePolicy({ manualDeleteDocuments: checked })}
                  title="📄 مستندات وكتيبات PDF والملفات"
                  description="ملفات السياسات التشغيلية والمستندات والكتيبات المرفقة"
                />
                <ToggleListRow
                  checked={policy.manualDeleteSpreadsheets}
                  onChange={(checked) => updatePolicy({ manualDeleteSpreadsheets: checked })}
                  title="📊 جداول وبيانات الإكسيل التشغيلية"
                  description="نماذج الجداول ومستندات إكسيل التشغيلية"
                  badge={<Badge tone="muted">{diagnostics.counts.manualItems} مادة</Badge>}
                  isLast
                />
              </div>
            ) : null}
          </div>

          {/* القسم الرابع: 📢 قسم التعميمات والقرارات الإدارية وتقارير الورديات */}
          <div
            className="col"
            style={{
              gap: 10,
              padding: 14,
              borderRadius: 12,
              background: 'var(--surface-2)',
              border:
                policy.deleteBulletinMedia || policy.deleteBulletinRecords || policy.deleteHandoverRecords
                  ? '1px solid var(--primary)'
                  : '1px solid var(--border)',
            }}
          >
            <div className="row spread wrap" style={{ gap: 10, alignItems: 'center', paddingInline: 13 }}>
              <SwitchField
                label="📢 قسم التعميمات والقرارات الإدارية وتقارير الورديات"
                checked={
                  policy.deleteBulletinMedia ||
                  policy.deleteBulletinRecords ||
                  policy.deleteHandoverRecords
                }
                onChange={(checked) => {
                  if (checked) {
                    updatePolicy({
                      deleteBulletinMedia: true,
                      bulletinDeleteImages: true,
                      bulletinDeleteVideos: true,
                      bulletinDeleteDocuments: false,
                      bulletinDeleteAudio: true,
                    });
                  } else {
                    updatePolicy({
                      deleteBulletinMedia: false,
                      deleteBulletinRecords: false,
                      deleteHandoverRecords: false,
                    });
                  }
                }}
                hint="حرية كاملة في تحديد ما يشمله الحذف من وسائط التعاميم، أو نصوص القرارات، أو تقارير تسليم الورديات."
              />
              {policy.deleteBulletinMedia || policy.deleteBulletinRecords || policy.deleteHandoverRecords ? (
                <div className="row wrap" style={{ gap: 6 }}>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      updatePolicy({
                        deleteBulletinMedia: true,
                        bulletinDeleteImages: true,
                        bulletinDeleteVideos: true,
                        bulletinDeleteDocuments: true,
                        bulletinDeleteAudio: true,
                        deleteBulletinRecords: true,
                        deleteHandoverRecords: true,
                      })
                    }
                  >
                    تشغيل الكل
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      updatePolicy({
                        deleteBulletinMedia: false,
                        bulletinDeleteImages: false,
                        bulletinDeleteVideos: false,
                        bulletinDeleteDocuments: false,
                        bulletinDeleteAudio: false,
                        deleteBulletinRecords: false,
                        deleteHandoverRecords: false,
                      })
                    }
                  >
                    إيقاف الكل
                  </Button>
                </div>
              ) : (
                <Badge tone="success">محمية ومستثناة تلقائياً</Badge>
              )}
            </div>

            {policy.deleteBulletinMedia || policy.deleteBulletinRecords || policy.deleteHandoverRecords ? (
              <div style={LIST_CONTAINER_STYLE}>
                <ToggleListRow
                  checked={policy.bulletinDeleteImages}
                  onChange={(checked) => updatePolicy({ bulletinDeleteImages: checked })}
                  title="🖼️ صور التعميمات والقرارات الإدارية"
                  description="الصور المرفقة بالتعاميم والقرارات الإدارية"
                />
                <ToggleListRow
                  checked={policy.bulletinDeleteVideos}
                  onChange={(checked) => updatePolicy({ bulletinDeleteVideos: checked })}
                  title="🎬 فيديوهات التعميمات والقرارات"
                  description="المقاطع التوضيحية المرفقة بالتعميمات"
                />
                <ToggleListRow
                  checked={policy.bulletinDeleteDocuments}
                  onChange={(checked) => updatePolicy({ bulletinDeleteDocuments: checked })}
                  title="📄 مستندات وملفات التعميمات الإدارية"
                  description="ملفات الـ PDF والقرارات والمستندات الرسمية"
                />
                <ToggleListRow
                  checked={policy.bulletinDeleteAudio}
                  onChange={(checked) => updatePolicy({ bulletinDeleteAudio: checked })}
                  title="🎵 تسجيلات ومقاطع صوت التعميمات"
                  description="التسجيلات والملفات الصوتية التوضيحية للتعاميم"
                />
                <ToggleListRow
                  checked={policy.deleteBulletinRecords}
                  onChange={(checked) => updatePolicy({ deleteBulletinRecords: checked })}
                  title="📌 نصوص وسجلات التعميمات القديمة"
                  description="حذف منشورات التعاميم الإدارية القديمة نفسها"
                  badge={<Badge tone="muted">{diagnostics.counts.bulletins} منشور</Badge>}
                />
                <ToggleListRow
                  checked={policy.deleteHandoverRecords}
                  onChange={(checked) => updatePolicy({ deleteHandoverRecords: checked })}
                  title="🔄 سجلات تقارير تسليم الورديات"
                  description="سجل تقارير تسليم واستلام الورديات بين الموظفين"
                  badge={<Badge tone="muted">{diagnostics.counts.handovers} تقرير</Badge>}
                  isLast
                />
              </div>
            ) : null}
          </div>

          {/* القسم الرابع: ⏱️ شروط العمر والفرع والحجم */}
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
            <div className="small strong">
              ⏱️ شروط العمر الزمني، والفرع، وحجم الملف:
            </div>

            <div className="col" style={{ gap: 6 }}>
              <span className="tiny muted">
                اختيار سريع لعمر الملفات والسجلات المراد حذفها (0 يوم = حذف فوري لكل الأوقات بدون قيد زمني):
              </span>
              <div className="row wrap" style={{ gap: 6 }}>
                {[
                  { days: 0, label: 'فوري (0 يوم - كل الأوقات)' },
                  { days: 1, label: 'أقدم من يوم واحد' },
                  { days: 3, label: 'أقدم من 3 أيام' },
                  { days: 7, label: 'أقدم من 7 أيام' },
                  { days: 14, label: 'أقدم من 14 يومًا' },
                  { days: 30, label: 'أقدم من 30 يومًا' },
                  { days: 60, label: 'أقدم من 60 يومًا' },
                  { days: 90, label: 'أقدم من 90 يومًا' },
                ].map((opt) => (
                  <Button
                    key={opt.days}
                    size="sm"
                    variant={policy.autoDeleteAfterDays === opt.days ? 'primary' : 'outline'}
                    onClick={() => updatePolicy({ autoDeleteAfterDays: opt.days })}
                  >
                    {opt.label}
                  </Button>
                ))}
              </div>
            </div>

            <div className="form-grid">
              <TextInput
                label="أو اكتب عدد الأيام المخصص (0 = فوري بدون قيد عمر)"
                type="number"
                min={0}
                max={3650}
                value={policy.autoDeleteAfterDays}
                onChange={(e) =>
                  updatePolicy({
                    autoDeleteAfterDays: Math.max(0, Number(e.target.value) || 0),
                  })
                }
              />

              <SelectInput
                label="تصفية حسب الفرع"
                value={policy.targetBranchId}
                onChange={(e) => updatePolicy({ targetBranchId: e.target.value })}
              >
                <option value="all">جميع الفروع والقنوات العامة</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    فرع {b.name} فقط
                  </option>
                ))}
              </SelectInput>

              <SelectInput
                label="الحد الأدنى لحجم الملف المحذوف"
                value={String(policy.minFileSizeKb)}
                onChange={(e) => updatePolicy({ minFileSizeKb: Number(e.target.value) || 0 })}
              >
                <option value="0">كل الأحجام (بدون حد أدنى)</option>
                <option value="100">الأكبر من 100 كيلوبايت فقط</option>
                <option value="500">الأكبر من 500 كيلوبايت فقط</option>
                <option value="1024">الأكبر من 1 ميجابايت فقط</option>
                <option value="5120">الأكبر من 5 ميجابايت فقط</option>
              </SelectInput>
            </div>
          </div>

          {/* القسم الخامس: ⚡ شريط التنفيذ الموحّد */}
          <div
            className="col"
            style={{
              gap: 12,
              padding: 14,
              borderRadius: 12,
              background: 'var(--surface)',
              border: '1px solid var(--primary)',
            }}
          >
            <SwitchField
              label="تفعيل التشغيل التلقائي الدوري في الخلفية وفق هذا التخصيص"
              checked={policy.autoDeleteEnabled}
              onChange={(checked) =>
                updatePolicy({
                  autoDeleteEnabled: checked,
                  autoDeleteAfterDays:
                    checked && policy.autoDeleteAfterDays === 0 ? 7 : policy.autoDeleteAfterDays,
                })
              }
              hint="عند التفعيل والضغط على «حفظ السياسة»، سيقوم النظام بتطبيق هذه التفضيلات دورياً بشكل تلقائي."
            />

            {preview ? (
              <div
                className="col"
                style={{
                  gap: 8,
                  padding: 12,
                  borderRadius: 10,
                  background: 'var(--surface-2)',
                  border: '1px solid var(--border)',
                }}
              >
                <div className="row spread wrap" style={{ gap: 8 }}>
                  <span className="small strong">📊 نتيجة المعاينة التفصيلية لما ينطبق عليه التخصيص الآن:</span>
                  <div className="row wrap" style={{ gap: 8 }}>
                    <Badge tone="primary">إجمالي الملفات: {preview.filesCount} ملف</Badge>
                    <Badge tone="info">إجمالي السجلات النصية: {preview.recordsCount} سجل</Badge>
                    <Badge tone="warning">المساحة التي ستتوفر: {formatBytes(preview.bytesFreed)}</Badge>
                  </div>
                </div>
                <div className="row wrap" style={{ gap: 6 }}>
                  {preview.breakdown.chatImages > 0 ? (
                    <Badge tone="info">🖼️ صور شات: {preview.breakdown.chatImages}</Badge>
                  ) : null}
                  {preview.breakdown.chatVideos > 0 ? (
                    <Badge tone="info">🎬 فيديوهات شات: {preview.breakdown.chatVideos}</Badge>
                  ) : null}
                  {preview.breakdown.chatDocuments > 0 ? (
                    <Badge tone="info">📄 مستندات شات: {preview.breakdown.chatDocuments}</Badge>
                  ) : null}
                  {preview.breakdown.chatAudioClips > 0 ? (
                    <Badge tone="info">🎵 مقاطع صوتية: {preview.breakdown.chatAudioClips}</Badge>
                  ) : null}
                  {preview.breakdown.chatVoiceNotes > 0 ? (
                    <Badge tone="info">🎙️ تسجيلات صوتية: {preview.breakdown.chatVoiceNotes}</Badge>
                  ) : null}
                  {preview.breakdown.chatTextMessages > 0 ? (
                    <Badge tone="info">✉️ رسائل نصية: {preview.breakdown.chatTextMessages}</Badge>
                  ) : null}
                  {preview.breakdown.taskMedia > 0 ? (
                    <Badge tone="primary">📋 مرفقات مهام: {preview.breakdown.taskMedia}</Badge>
                  ) : null}
                  {preview.breakdown.taskComments > 0 ? (
                    <Badge tone="primary">💬 تعليقات مهام: {preview.breakdown.taskComments}</Badge>
                  ) : null}
                  {preview.breakdown.bulletinMedia > 0 ? (
                    <Badge tone="warning">📎 مرفقات تعليمات: {preview.breakdown.bulletinMedia}</Badge>
                  ) : null}
                  {preview.breakdown.bulletinRecords > 0 ? (
                    <Badge tone="warning">📌 سجلات تعليمات: {preview.breakdown.bulletinRecords}</Badge>
                  ) : null}
                  {preview.breakdown.handoverRecords > 0 ? (
                    <Badge tone="warning">🔄 تقارير ورديات: {preview.breakdown.handoverRecords}</Badge>
                  ) : null}
                  {preview.breakdown.manualMedia > 0 ? (
                    <Badge tone="warning">📖 مواد الدليل التشغيلي: {preview.breakdown.manualMedia}</Badge>
                  ) : null}
                  <Badge tone="success">🛡️ الهوية والبراند: مستثناة ومحمية تماماً (0)</Badge>
                  {preview.totalRemovedCount === 0 ? (
                    <span className="tiny muted">لا توجد عناصر مطابقة حالياً لهذه الشروط.</span>
                  ) : null}
                </div>
              </div>
            ) : null}

            <div className="row spread wrap" style={{ gap: 10 }}>
              <div className="row wrap" style={{ gap: 8 }}>
                <Button icon="eye" variant="outline" loading={busy} onClick={() => void handleRunPreview()}>
                  معاينة تفصيلية للمطابق الآن
                </Button>
                <Button
                  variant="danger"
                  icon="trash"
                  loading={busy}
                  onClick={() => setConfirmExecuteOpen(true)}
                >
                  حذف المحدد فوراً الآن
                </Button>
              </div>
              <Button
                variant="primary"
                icon="check"
                loading={busy}
                onClick={() => void handleSaveUnifiedPolicy()}
              >
                {policy.autoDeleteEnabled
                  ? 'حفظ وتفعيل كسياسة حذف تلقائي دوري'
                  : 'حفظ تفضيلات التخصيص'}
              </Button>
            </div>
          </div>
        </div>
      </Card>

      {/* 3) الحذف التلقائي للمهام المكتملة وعدّاد الإنجاز */}
      <Card style={{ marginBottom: 18 }}>
        <CardHeader title="✅ إدارة سجل المهام المكتملة وعدّاد الإنجاز التراكمي" />
        <div className="card-body form-grid">
          <div className="full">
            <SwitchField
              label="الاحتفاظ برقم المهام المكتملة في البطاقة حتى بعد حذفها"
              checked={completedRetention.preserveCompletedCount}
              onChange={(checked) =>
                setCompletedRetention((current) => ({ ...current, preserveCompletedCount: checked }))
              }
              hint={`يظل إجمالي المهام المكتملة محسوبًا في بطاقة لوحة التحكم (المحفوظ حاليًا من مهام محذوفة: ${completedRetention.archivedCompletedCount}).`}
            />
          </div>
          <div className="full">
            <SwitchField
              label="تفعيل الحذف التلقائي لسجلات المهام المكتملة القديمة"
              checked={completedRetention.autoDeleteEnabled}
              onChange={(checked) =>
                setCompletedRetention((current) => ({ ...current, autoDeleteEnabled: checked }))
              }
              hint="تُحذف سجلات المهام المكتملة ومرفقاتها نهائيًا بعد مرور المدة المحددة لتوفير المساحة."
            />
          </div>
          <TextInput
            label="حذف المهام المكتملة بعد مرور (أيام)"
            type="number"
            min={1}
            max={3650}
            value={completedRetention.autoDeleteAfterDays}
            onChange={(event) =>
              setCompletedRetention((current) => ({
                ...current,
                autoDeleteAfterDays: Math.max(1, Number(event.target.value) || 1),
              }))
            }
          />
          <div className="full row wrap" style={{ justifyContent: 'space-between', gap: 8 }}>
            <div className="row wrap" style={{ gap: 8 }}>
              <Button
                icon="eye"
                loading={busy}
                onClick={async () => {
                  if (!actor) return;
                  setBusy(true);
                  setError(null);
                  try {
                    const res = await purgeCompletedTasks(
                      gateway,
                      { companyId: actor.companyId, userId: actor.userId },
                      { olderThanDays: completedRetention.autoDeleteAfterDays, dryRun: true },
                    );
                    setTasksPreview(res);
                    if (res.tasksCount === 0) {
                      toast.info('لا توجد مهام مكتملة تجاوزت هذه المدة حاليًا.');
                    }
                  } catch (cause) {
                    setError(cause instanceof Error ? cause.message : 'تعذّرت معاينة المهام المكتملة');
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                معاينة المكتملة الأقدم من {completedRetention.autoDeleteAfterDays} يوم
              </Button>
              <Button
                variant="danger"
                icon="trash"
                loading={busy}
                onClick={async () => {
                  if (!actor) return;
                  setBusy(true);
                  setError(null);
                  try {
                    const res = await purgeCompletedTasks(
                      gateway,
                      { companyId: actor.companyId, userId: actor.userId },
                      { olderThanDays: completedRetention.autoDeleteAfterDays, dryRun: false },
                    );
                    setTasksPreview(null);
                    await refresh();
                    await load();
                    toast.success(
                      res.tasksCount > 0
                        ? `تم حذف ${res.tasksCount} مهمة مكتملة وتوفير ${formatBytes(res.bytesFreed)}.`
                        : 'لا توجد مهام مكتملة مطابقة للحذف.',
                    );
                  } catch (cause) {
                    setError(cause instanceof Error ? cause.message : 'تعذّر حذف المهام المكتملة');
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                حذف المكتملة الآن
              </Button>
            </div>
            <Button
              variant="primary"
              icon="check"
              loading={busy}
              onClick={async () => {
                if (!actor) return;
                setBusy(true);
                setError(null);
                try {
                  await saveSetting(gateway, actor, {
                    scopeType: 'company',
                    scopeId: actor.companyId,
                    key: SETTING_KEYS.completedTaskRetention,
                    value: completedRetention,
                  });
                  await refresh();
                  toast.success('تم حفظ إعدادات المهام المكتملة وعدّاد الإنجاز.');
                } catch (cause) {
                  setError(cause instanceof Error ? cause.message : 'تعذّر حفظ الإعدادات');
                } finally {
                  setBusy(false);
                }
              }}
            >
              حفظ إعدادات المهام المكتملة
            </Button>
          </div>
          {tasksPreview ? (
            <div className="full row wrap" style={{ gap: 8 }}>
              <Badge tone="info">{tasksPreview.tasksCount} مهمة مكتملة</Badge>
              <Badge tone="info">{tasksPreview.filesCount} مرفق</Badge>
              <Badge tone="warning">{formatBytes(tasksPreview.bytesFreed)}</Badge>
            </div>
          ) : null}
        </div>
      </Card>

      {/* 4) سجل عمليات الحذف السابقة — جدول كامل العرض وواضح */}
      <Card style={{ marginBottom: 18 }}>
        <CardHeader title={`سجل عمليات تنظيف وحذف الملفات (${deletions.length})`} />
        {loading ? (
          <LoadingBlock />
        ) : deletions.length === 0 ? (
          <EmptyState
            icon="archive"
            title="لا عمليات حذف مسجلة"
            description="سيظهر هنا كل حذف يدوي أو وفق سياسة الاحتفاظ أو تفريغ شامل."
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>التاريخ</th>
                  <th>النمط</th>
                  <th>الملفات</th>
                  <th>المساحة</th>
                  <th>الحالة</th>
                </tr>
              </thead>
              <tbody>
                {deletions.map((deletion) => (
                  <tr key={deletion.id}>
                    <td className="small">{formatDateTime(deletion.createdAt, settings?.timeZone)}</td>
                    <td className="small">
                      {deletion.mode === 'manual' ? 'يدوي / مخصص' : 'سياسة احتفاظ'}
                    </td>
                    <td className="small">{deletion.filesCount}</td>
                    <td className="small">{formatBytes(deletion.bytesFreed)}</td>
                    <td>
                      <Badge
                        tone={
                          deletion.status === 'completed'
                            ? 'success'
                            : deletion.status === 'failed'
                              ? 'danger'
                              : 'warning'
                        }
                      >
                        {deletion.status === 'completed'
                          ? 'مكتمل بنجاح'
                          : deletion.status === 'failed'
                            ? 'فشل'
                            : 'قيد التنفيذ'}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* نافذة تأكيد تنفيذ الحذف الفوري وفق التخصيص الموحّد */}
      <ConfirmDialog
        open={confirmExecuteOpen}
        title="تأكيد تنفيذ الحذف الفوري وفق تخصيصك"
        message={
          <div className="col" style={{ gap: 8 }}>
            <p>
              سيتم الآن حذف العناصر المطابقة لتخصيصك المحدد من السحابة والتخزين المحلي فوراً:
            </p>
            <div className="row wrap" style={{ gap: 8 }}>
              <Badge tone="info">
                العمر المحدد: {policy.autoDeleteAfterDays === 0 ? 'فوري (كل الأوقات)' : `الأقدم من ${policy.autoDeleteAfterDays} يوم`}
              </Badge>
              {preview ? (
                <>
                  <Badge tone="danger">الملفات المطابقة: {preview.filesCount}</Badge>
                  <Badge tone="info">السجلات النصية: {preview.recordsCount}</Badge>
                  <Badge tone="warning">المساحة المتوفرة: {formatBytes(preview.bytesFreed)}</Badge>
                </>
              ) : null}
              {policy.preserveBranding ? (
                <Badge tone="success">شعار المنشأة: محمي</Badge>
              ) : (
                <Badge tone="danger">شعار المنشأة: مشمول بالحذف</Badge>
              )}
            </div>
            <p className="danger-text small" style={{ margin: 0, fontWeight: 700 }}>
              ⚠️ تنبيه: لا يمكن التراجع عن العناصر المحذوفة بعد التنفيذ. هل أنت متأكد من المتابعة؟
            </p>
          </div>
        }
        confirmLabel="نعم، نفّذ الحذف المخصص الآن"
        danger
        loading={busy}
        onClose={() => setConfirmExecuteOpen(false)}
        onConfirm={() => void handleExecuteNow()}
      />
    </div>
  );
}
