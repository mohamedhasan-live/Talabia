import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useActor, useAuth } from '@/app/auth';
import { useToast } from '@/app/toast';
import { getCachedData, setCachedData, type MediaHubCachedData } from '@/app/data-cache';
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
} from '@/components/ui';
import { Icon } from '@/components/Icons';
import type { Branch } from '@/domain/types';
import { formatDateTime } from '@/lib/format';
import { attachmentUrl, deleteAttachment, formatBytes } from '@/services/attachment-service';
import { listBranches } from '@/services/org-service';
import {
  listMediaHubItems,
  type MediaFileType,
  type MediaHubItem,
  type MediaSourceCategory,
} from '@/services/operations-hub-service';

export function MediaHubPage() {
  const { gateway, snapshot, settings, can } = useAuth();
  const actor = useActor();
  const toast = useToast();
  const navigate = useNavigate();

  const [sourceFilter, setSourceFilter] = useState<'all' | MediaSourceCategory>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | MediaFileType | 'voice_note' | 'audio_clip'>('all');
  const [branchFilter, setBranchFilter] = useState<string>('all');
  const [minAgeDays, setMinAgeDays] = useState<number>(0);
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [confirmBulkOpen, setConfirmBulkOpen] = useState(false);
  const [previewItem, setPreviewItem] = useState<{ item: MediaHubItem; url: string } | null>(null);

  const activeCompanyId = snapshot?.activeCompanyId ?? null;
  const cacheKey = activeCompanyId ? `media-hub:${activeCompanyId}` : '';
  const cached = cacheKey ? getCachedData<MediaHubCachedData>(cacheKey) : undefined;

  const [items, setItems] = useState<MediaHubItem[]>(() => cached?.items ?? []);
  const [branches, setBranches] = useState<Branch[]>(() => cached?.branches ?? []);
  const [loading, setLoading] = useState<boolean>(() => !cached);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canDelete = can('attachment.delete') || can('attachment.retention.manage') || can('company.manage');
  const canManagePolicy = can('company.settings.manage') || can('attachment.retention.manage') || can('company.manage');

  const load = useCallback(async (isSilent = false) => {
    if (!activeCompanyId) return;
    const currentCached = cacheKey ? getCachedData<MediaHubCachedData>(cacheKey) : undefined;
    if (!isSilent && !currentCached) {
      setLoading(true);
    }
    setError(null);
    try {
      const [hubItems, branchRows] = await Promise.all([
        listMediaHubItems(gateway, activeCompanyId),
        listBranches(gateway, activeCompanyId).catch(() => [] as Branch[]),
      ]);
      const validBranches = branchRows.filter((b) => !b.deletedAt);
      setItems(hubItems);
      setBranches(validBranches);
      setSelectedIds(new Set());
      if (cacheKey) {
        setCachedData(cacheKey, { items: hubItems, branches: validBranches });
      }
    } catch (cause) {
      if (!currentCached) {
        setError(cause instanceof Error ? cause.message : 'تعذّر تحميل الملفات والوسائط');
      }
    } finally {
      setLoading(false);
    }
  }, [activeCompanyId, cacheKey, gateway]);

  useEffect(() => {
    const existing = cacheKey ? getCachedData<MediaHubCachedData>(cacheKey) : undefined;
    if (existing) {
      setItems(existing.items);
      setBranches(existing.branches);
      setLoading(false);
      void load(true);
    } else {
      void load(false);
    }
  }, [cacheKey, load]);

  const filteredItems = useMemo(() => {
    const now = Date.now();
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (sourceFilter !== 'all' && item.sourceCategory !== sourceFilter) return false;
      if (typeFilter !== 'all') {
        if (typeFilter === 'voice_note') {
          if (item.mediaType !== 'audio' || !item.isVoiceNote) return false;
        } else if (typeFilter === 'audio_clip') {
          if (item.mediaType !== 'audio' || item.isVoiceNote) return false;
        } else if (item.mediaType !== typeFilter) {
          return false;
        }
      }
      if (branchFilter !== 'all' && item.branchId !== branchFilter) return false;
      if (minAgeDays > 0) {
        const ageDays = (now - new Date(item.attachment.createdAt).getTime()) / 86_400_000;
        if (ageDays < minAgeDays) return false;
      }
      if (q) {
        const hay = `${item.attachment.fileName} ${item.taskTitle ?? ''} ${item.uploaderName} ${item.branchName ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [branchFilter, items, minAgeDays, search, sourceFilter, typeFilter]);

  const stats = useMemo(() => {
    let totalBytes = 0;
    let taskBytes = 0;
    let chatBytes = 0;
    let taskCount = 0;
    let chatCount = 0;
    for (const item of items) {
      const b = item.attachment.sizeBytes || 0;
      totalBytes += b;
      if (item.sourceCategory === 'task_proof') {
        taskBytes += b;
        taskCount += 1;
      } else if (item.sourceCategory === 'chat_media') {
        chatBytes += b;
        chatCount += 1;
      }
    }
    return { totalBytes, taskBytes, chatBytes, taskCount, chatCount };
  }, [items]);

  const selectedSummary = useMemo(() => {
    let bytes = 0;
    let count = 0;
    for (const item of items) {
      if (selectedIds.has(item.attachment.id)) {
        count += 1;
        bytes += item.attachment.sizeBytes || 0;
      }
    }
    return { count, bytes };
  }, [items, selectedIds]);

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectAllFiltered() {
    if (selectedIds.size === filteredItems.length && filteredItems.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredItems.map((i) => i.attachment.id)));
    }
  }

  async function handleOpenPreview(item: MediaHubItem) {
    try {
      const url = await attachmentUrl(gateway, item.attachment.id, 900);
      setPreviewItem({ item, url });
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'تعذّر فتح معاينة الملف');
    }
  }

  async function handleBulkDelete() {
    if (!actor || selectedIds.size === 0) return;
    setBusy(true);
    setError(null);
    let deletedCount = 0;
    let freedBytes = 0;
    try {
      for (const item of items) {
        if (!selectedIds.has(item.attachment.id)) continue;
        try {
          await deleteAttachment(gateway, actor, item.attachment.id);
          deletedCount += 1;
          freedBytes += item.attachment.sizeBytes || 0;
        } catch {
          // نستمر بحذف البقية
        }
      }
      setConfirmBulkOpen(false);
      toast.success(`تم حذف ${deletedCount} ملف وتوفير ${formatBytes(freedBytes)} من المساحة.`);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر إتمام الحذف');
    } finally {
      setBusy(false);
    }
  }

  if (settings && !settings.operationalFeatures.mediaHubEnabled) {
    return (
      <div className="page">
        <EmptyState
          icon="lock"
          title="قسم الملفات والوسائط متوقف حاليًا"
          description="يمكن لمسؤول المنشأة تفعيله من تبويب «الإعدادات»."
        />
      </div>
    );
  }

  return (
    <div className="page">
      <PageHeader
        title="معرض الملفات والوسائط"
        subtitle="استعراض ومعاينة وتنزيل كافة مرفقات المهام ووسائط الشات والتعليقات والتعليمات الإدارية."
        actions={
          <div className="row wrap" style={{ gap: 8 }}>
            <Button icon="refresh" onClick={() => void load()}>
              تحديث
            </Button>
            {canManagePolicy ? (
              <Button
                variant="primary"
                icon="database"
                onClick={() => navigate('/retention')}
              >
                مركز التحكم الموحّد في الحذف والتخزين
              </Button>
            ) : null}
          </div>
        }
      />

      {error ? <ErrorAlert message={error} /> : null}

      {/* بطاقات ملخص استهلاك الذاكرة والمساحة */}
      <div className="stat-grid pe-stagger" style={{ marginBottom: 4 }}>
        <Card>
          <div className="card-body row spread">
            <div>
              <div className="tiny muted">إجمالي الملفات والوسائط</div>
              <div className="stat-value">{items.length}</div>
              <div className="tiny strong" style={{ color: 'var(--primary)' }}>
                المساحة الكلية: {formatBytes(stats.totalBytes)}
              </div>
            </div>
            <div className="stat-icon"><Icon name="database" size={20} /></div>
          </div>
        </Card>
        <Card>
          <div className="card-body row spread">
            <div>
              <div className="tiny muted">إثباتات ومرفقات المهام</div>
              <div className="stat-value">{stats.taskCount}</div>
              <div className="tiny muted">{formatBytes(stats.taskBytes)}</div>
            </div>
            <div className="stat-icon"><Icon name="check-circle" size={20} /></div>
          </div>
        </Card>
        <Card>
          <div className="card-body row spread">
            <div>
              <div className="tiny muted">وسائط الشات والتعليقات</div>
              <div className="stat-value">{stats.chatCount}</div>
              <div className="tiny muted">{formatBytes(stats.chatBytes)}</div>
            </div>
            <div className="stat-icon"><Icon name="send" size={20} /></div>
          </div>
        </Card>
      </div>

      {/* فلاتر البحث والتصنيف والاختيار المتعدد */}
      <Card style={{ marginBottom: 16 }}>
        <div className="card-body col" style={{ gap: 12 }}>
          <div className="form-grid">
            <SelectInput
              label="المصدر"
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value as 'all' | MediaSourceCategory)}
            >
              <option value="all">كل المصادر</option>
              <option value="task_proof">إثباتات ومرفقات المهام</option>
              <option value="chat_media">وسائط الشات والتعليقات</option>
              <option value="bulletin_media">مرفقات التعليمات والبيانات</option>
            </SelectInput>

            <SelectInput
              label="نوع الوسائط"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
            >
              <option value="all">كل الأنواع</option>
              <option value="image">صور</option>
              <option value="video">فيديوهات</option>
              <option value="voice_note">تسجيلات صوتية مباشرة</option>
              <option value="audio_clip">مقاطع صوتية مرفقة</option>
              <option value="document">مستندات (PDF / Word / Excel)</option>
            </SelectInput>

            <SelectInput
              label="الفرع"
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
            >
              <option value="all">جميع الفروع</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  فرع {b.name}
                </option>
              ))}
            </SelectInput>

            <SelectInput
              label="عمر الملف"
              value={String(minAgeDays)}
              onChange={(e) => setMinAgeDays(Number(e.target.value) || 0)}
            >
              <option value="0">كل الأوقات</option>
              <option value="3">أقدم من 3 أيام</option>
              <option value="7">أقدم من 7 أيام</option>
              <option value="14">أقدم من 14 يومًا</option>
              <option value="30">أقدم من 30 يومًا</option>
            </SelectInput>
          </div>

          <div className="row spread wrap" style={{ gap: 10 }}>
            <input
              type="search"
              className="input grow"
              placeholder="ابحث باسم الملف، أو عنوان المهمة، أو اسم الموظف…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />

            {canDelete && filteredItems.length > 0 ? (
              <div className="row wrap" style={{ gap: 8 }}>
                <Button size="sm" variant="outline" onClick={selectAllFiltered}>
                  {selectedIds.size === filteredItems.length && filteredItems.length > 0
                    ? 'إلغاء تحديد الكل'
                    : `تحديد كل المعروض (${filteredItems.length})`}
                </Button>
                {selectedSummary.count > 0 ? (
                  <Button
                    size="sm"
                    variant="danger"
                    icon="trash"
                    onClick={() => setConfirmBulkOpen(true)}
                  >
                    حذف المحدد نهائيًا ({selectedSummary.count} ملف — {formatBytes(selectedSummary.bytes)})
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </Card>

      {/* قائمة الملفات والوسائط */}
      {loading && filteredItems.length === 0 ? (
        <LoadingBlock />
      ) : filteredItems.length === 0 ? (
        <EmptyState
          icon="archive"
          title="لا توجد ملفات أو وسائط مطابقة"
          description="ستظهر هنا كل الصور والملفات والتسجيلات الصوتية المرفوعة في المهام أو الشات."
        />
      ) : (
        <Card>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  {canDelete ? <th style={{ width: 38 }}>تحديد</th> : null}
                  <th>الملف</th>
                  <th>المصدر</th>
                  <th>النوع</th>
                  <th>المهمة / الفرع</th>
                  <th>رفع بواسطة</th>
                  <th>الحجم</th>
                  <th>التاريخ</th>
                  <th>إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((item) => {
                  const checked = selectedIds.has(item.attachment.id);
                  return (
                    <tr key={item.attachment.id}>
                      {canDelete ? (
                        <td>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSelect(item.attachment.id)}
                          />
                        </td>
                      ) : null}
                      <td>
                        <div className="col" style={{ gap: 2 }}>
                          <span className="small strong">{item.attachment.fileName}</span>
                          <span className="tiny muted">{item.attachment.mimeType}</span>
                        </div>
                      </td>
                      <td>
                        <Badge
                          tone={
                            item.sourceCategory === 'task_proof'
                              ? 'primary'
                              : item.sourceCategory === 'chat_media'
                                ? 'info'
                                : 'warning'
                          }
                        >
                          {item.sourceLabel}
                        </Badge>
                      </td>
                      <td>
                        <Badge tone="muted">{item.mediaTypeLabel}</Badge>
                      </td>
                      <td className="small">
                        {item.attachment.taskId ? (
                          <div className="col" style={{ gap: 2 }}>
                            <Link to={`/tasks/${item.attachment.taskId}`} className="strong">
                              {item.taskTitle ?? 'مهمة مرتبطة'}
                            </Link>
                            {item.branchName ? (
                              <span className="tiny muted">📍 {item.branchName}</span>
                            ) : null}
                          </div>
                        ) : (
                          <span className="tiny muted">
                            {item.branchName ? `📍 ${item.branchName}` : 'عام / محادثة'}
                          </span>
                        )}
                      </td>
                      <td className="small">{item.uploaderName}</td>
                      <td className="small strong">{formatBytes(item.attachment.sizeBytes)}</td>
                      <td className="small">
                        {formatDateTime(item.attachment.createdAt, settings?.timeZone)}
                      </td>
                      <td>
                        <div className="row" style={{ gap: 6 }}>
                          <Button
                            size="sm"
                            variant="outline"
                            icon="eye"
                            onClick={() => void handleOpenPreview(item)}
                          >
                            معاينة
                          </Button>
                          {canDelete ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              icon="trash"
                              onClick={async () => {
                                if (!actor) return;
                                try {
                                  await deleteAttachment(gateway, actor, item.attachment.id);
                                  toast.success(
                                    `تم حذف «${item.attachment.fileName}» وتوفير ${formatBytes(item.attachment.sizeBytes)}.`,
                                  );
                                  await load();
                                } catch (cause) {
                                  toast.error(
                                    cause instanceof Error ? cause.message : 'تعذّر حذف الملف',
                                  );
                                }
                              }}
                            >
                              حذف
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
        </Card>
      )}

      {/* نافذة معاينة الوسائط */}
      <Modal
        open={Boolean(previewItem)}
        title={previewItem?.item.attachment.fileName ?? 'معاينة الملف'}
        onClose={() => setPreviewItem(null)}
      >
        {previewItem ? (
          <div className="col" style={{ gap: 14, alignItems: 'center' }}>
            {previewItem.item.mediaType === 'image' ? (
              <img
                src={previewItem.url}
                alt={previewItem.item.attachment.fileName}
                style={{ maxWidth: '100%', maxHeight: '65vh', borderRadius: 12 }}
              />
            ) : previewItem.item.mediaType === 'video' ? (
              <video
                controls
                src={previewItem.url}
                style={{ maxWidth: '100%', maxHeight: '65vh', borderRadius: 12 }}
              />
            ) : previewItem.item.mediaType === 'audio' ? (
              <audio controls src={previewItem.url} style={{ width: '100%' }} />
            ) : (
              <p className="small muted">يمكنك فتح أو تنزيل المستند مباشرة من الزر أدناه.</p>
            )}
            <div className="row spread" style={{ width: '100%' }}>
              <span className="tiny muted">
                الحجم: {formatBytes(previewItem.item.attachment.sizeBytes)} •{' '}
                {previewItem.item.sourceLabel}
              </span>
              <a
                href={previewItem.url}
                target="_blank"
                rel="noreferrer"
                className="btn btn-primary"
              >
                <Icon name="download" size={15} /> فتح / تنزيل الملف الأصلي
              </a>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* تأكيد الحذف الجماعي اليدوي */}
      <ConfirmDialog
        open={confirmBulkOpen}
        title="تأكيد الحذف النهائي للملفات المحددة"
        message={
          <div className="col" style={{ gap: 8 }}>
            <p>
              سيتم حذف <strong>{selectedSummary.count}</strong> ملف نهائيًا من الموقع ومن مساحة تخزين{' '}
              <strong>Supabase Storage</strong>، مما يوفّر{' '}
              <strong>{formatBytes(selectedSummary.bytes)}</strong>.
            </p>
            <p className="small muted">
              ملاحظة: حذف صور أو ملفات الإثبات لا يحذف سجل المهمة نفسه ولا ينقص من عدّاد المهام المكتملة.
            </p>
          </div>
        }
        confirmLabel="حذف نهائي وتوفير المساحة"
        danger
        loading={busy}
        onClose={() => setConfirmBulkOpen(false)}
        onConfirm={() => void handleBulkDelete()}
      />
    </div>
  );
}
