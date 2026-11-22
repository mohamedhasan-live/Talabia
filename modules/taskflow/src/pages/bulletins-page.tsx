import { useCallback, useEffect, useMemo, useState } from 'react';
import { useActor, useAuth } from '@/app/auth';
import { useToast } from '@/app/toast';
import { getCachedData, setCachedData, type BulletinsCachedData } from '@/app/data-cache';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorAlert,
  CardsGridSkeleton,
  Modal,
  PageHeader,
  SelectInput,
  SwitchField,
  TextArea,
  TextInput,
} from '@/components/ui';
import { Icon } from '@/components/Icons';
import { UPLOAD_ACCEPT_ATTRIBUTE } from '@/domain/settings';
import type { Branch } from '@/domain/types';
import { formatDateTime } from '@/lib/format';
import { attachmentUrl } from '@/services/attachment-service';
import { listBranches } from '@/services/org-service';
import {
  acknowledgeBulletin,
  createBulletin,
  deleteBulletin,
  listBulletins,
  type BulletinPriority,
  type BulletinRecord,
} from '@/services/operations-hub-service';

function BulletinAttachmentView({
  attachmentId,
  attachmentName,
  mimeType,
}: {
  attachmentId: string;
  attachmentName: string | null;
  mimeType: string | null;
}) {
  const { gateway } = useAuth();
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void attachmentUrl(gateway, attachmentId, 900)
      .then((signed) => {
        if (active) setUrl(signed);
      })
      .catch(() => {
        if (active) setUrl(null);
      });
    return () => {
      active = false;
    };
  }, [attachmentId, gateway]);

  if (!url) return null;

  if (mimeType?.startsWith('image/')) {
    return (
      <a href={url} target="_blank" rel="noreferrer" style={{ display: 'block', marginTop: 8 }}>
        <img
          src={url}
          alt={attachmentName ?? 'مرفق البيان'}
          style={{
            maxWidth: '100%',
            maxHeight: 320,
            borderRadius: 12,
            border: '1px solid var(--border)',
          }}
        />
      </a>
    );
  }

  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="btn btn-sm btn-outline"
      style={{ marginTop: 8, width: 'fit-content' }}
    >
      <Icon name="download" size={14} /> تنزيل المرفق: {attachmentName ?? 'ملف مرفق'}
    </a>
  );
}

export function BulletinsPage() {
  const { gateway, snapshot, settings, can, canAny } = useAuth();
  const actor = useActor();
  const toast = useToast();

  const activeCompanyId = snapshot?.activeCompanyId ?? null;
  const cacheKey = activeCompanyId ? `bulletins:${activeCompanyId}` : '';
  const cached = cacheKey ? getCachedData<BulletinsCachedData>(cacheKey) : undefined;

  const [bulletins, setBulletins] = useState<BulletinRecord[]>(() => cached?.bulletins ?? []);
  const [branches, setBranches] = useState<Branch[]>(() => cached?.branches ?? []);
  const [branchFilter, setBranchFilter] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [ackFilter, setAckFilter] = useState<'all' | 'unread' | 'read'>('all');
  const [expandedAckId, setExpandedAckId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [loading, setLoading] = useState<boolean>(() => !cached);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // حقول إنشاء البيان الجديد
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [categoryLabel, setCategoryLabel] = useState('تعليمات تشغيل');
  const [priority, setPriority] = useState<BulletinPriority>('important');
  const [pinned, setPinned] = useState(true);
  const [targetBranchId, setTargetBranchId] = useState<string>('');
  const [requiresAck, setRequiresAck] = useState(true);
  const [file, setFile] = useState<File | null>(null);

  const currentMembership = snapshot?.memberships.find((m) => m.companyId === activeCompanyId) ?? null;
  const currentUserName =
    snapshot?.membershipProfile?.fullName ??
    snapshot?.profile?.fullName ??
    snapshot?.session.email ??
    'عضو';
  const currentRoleLabel = currentMembership?.isCompanyOwner
    ? 'مالك المنشأة'
    : currentMembership?.jobTitle?.trim() || 'مسؤول';

  const canPublish = Boolean(
    currentMembership?.isCompanyOwner ||
      canAny([
        'company.manage',
        'company.settings.manage',
        'branch.manage',
        'supervision.manage',
        'task.template.manage',
        'task.create',
      ]),
  );

  const load = useCallback(async (isSilent = false) => {
    if (!activeCompanyId) return;
    const currentCached = cacheKey ? getCachedData<BulletinsCachedData>(cacheKey) : undefined;
    if (!isSilent && !currentCached) {
      setLoading(true);
    }
    setError(null);
    try {
      const [bulletinRows, branchRows] = await Promise.all([
        listBulletins(gateway, activeCompanyId),
        listBranches(gateway, activeCompanyId).catch(() => [] as Branch[]),
      ]);
      const validBranches = branchRows.filter((b) => !b.deletedAt && b.status === 'active');
      setBulletins(bulletinRows);
      setBranches(validBranches);
      if (cacheKey) {
        setCachedData(cacheKey, { bulletins: bulletinRows, branches: validBranches });
      }
    } catch (cause) {
      if (!currentCached) {
        setError(cause instanceof Error ? cause.message : 'تعذّر تحميل التعليمات والبيانات');
      }
    } finally {
      setLoading(false);
    }
  }, [activeCompanyId, cacheKey, gateway]);

  useEffect(() => {
    const existing = cacheKey ? getCachedData<BulletinsCachedData>(cacheKey) : undefined;
    if (existing) {
      setBulletins(existing.bulletins);
      setBranches(existing.branches);
      setLoading(false);
      void load(true);
    } else {
      void load(false);
    }
  }, [cacheKey, load]);

  const filteredBulletins = useMemo(() => {
    return bulletins.filter((item) => {
      if (branchFilter !== 'all' && item.branchId && item.branchId !== branchFilter) {
        return false;
      }
      if (priorityFilter !== 'all' && item.priority !== priorityFilter) {
        return false;
      }
      const hasAcked = item.acknowledgments.some((a) => a.userId === snapshot?.session.userId);
      if (ackFilter === 'unread' && hasAcked) return false;
      if (ackFilter === 'read' && !hasAcked) return false;
      return true;
    });
  }, [ackFilter, branchFilter, bulletins, priorityFilter, snapshot?.session.userId]);

  const unreadCount = useMemo(() => {
    return bulletins.filter(
      (b) =>
        b.requiresAck &&
        !b.acknowledgments.some((a) => a.userId === snapshot?.session.userId),
    ).length;
  }, [bulletins, snapshot?.session.userId]);

  async function handlePublish(event: React.FormEvent) {
    event.preventDefault();
    if (!actor || !title.trim() || !body.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const branchObj = branches.find((b) => b.id === targetBranchId) ?? null;
      await createBulletin(gateway, actor, {
        title: title.trim(),
        body: body.trim(),
        categoryLabel,
        priority,
        pinned,
        branchId: branchObj?.id ?? null,
        branchName: branchObj?.name ?? null,
        requiresAck,
        authorName: currentUserName,
        authorRoleLabel: currentRoleLabel,
        file,
      });
      toast.success('تم نشر التعليمات / البيان الإداري بنجاح.');
      setCreateOpen(false);
      setTitle('');
      setBody('');
      setFile(null);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر نشر البيان');
    } finally {
      setBusy(false);
    }
  }

  async function handleAcknowledge(bulletin: BulletinRecord) {
    if (!actor) return;
    setBusy(true);
    try {
      await acknowledgeBulletin(gateway, actor, {
        bulletinId: bulletin.id,
        userName: currentUserName,
        branchId: currentMembership?.primaryBranchId ?? null,
      });
      toast.success('تم تسجيل إقرارك بالاطلاع والالتزام بالتعليمات.');
      await load();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'تعذّر تسجيل الاطلاع');
    } finally {
      setBusy(false);
    }
  }

  if (settings && !settings.operationalFeatures.bulletinsEnabled) {
    return (
      <div className="page">
        <EmptyState
          icon="lock"
          title="تبويبة التعليمات والبيانات متوقفة حاليًا"
          description="يمكن لمسؤول المنشأة تفعيل تبويبة التعليمات والبيانات من صفحة «الإعدادات»."
        />
      </div>
    );
  }

  return (
    <div className="page">
      <PageHeader
        title="التعليمات والبيانات الإدارية"
        subtitle="التعاميم، القرارات الإدارية، وتعليمات التشغيل المعتمدة للمنشأة والفروع مع توثيق اطلاع الموظفين."
        actions={
          <div className="row wrap" style={{ gap: 8 }}>
            <Button icon="refresh" onClick={() => void load()}>
              تحديث
            </Button>
            {canPublish ? (
              <Button variant="primary" icon="plus" onClick={() => setCreateOpen(true)}>
                نشر تعليمات / بيان جديد
              </Button>
            ) : null}
          </div>
        }
      />

      {error ? <ErrorAlert message={error} /> : null}

      {/* شريط إحصائي وفلترة */}
      <div className="stat-grid pe-stagger" style={{ marginBottom: 4 }}>
        <Card>
          <div className="card-body row spread">
            <div>
              <div className="tiny muted">إجمالي البيانات والتعليمات</div>
              <div className="stat-value">{bulletins.length}</div>
            </div>
            <div className="stat-icon"><Icon name="book" size={20} /></div>
          </div>
        </Card>
        <Card>
          <div className="card-body row spread">
            <div>
              <div className="tiny muted">المثبّتة والعاجلة</div>
              <div className="stat-value">
                {bulletins.filter((b) => b.pinned || b.priority === 'urgent').length}
              </div>
            </div>
            <div className="stat-icon"><Icon name="flag" size={20} /></div>
          </div>
        </Card>
        <Card>
          <div className="card-body row spread">
            <div>
              <div className="tiny muted">بانتظار تأكيد قراءتك</div>
              <div className="stat-value" style={{ color: unreadCount > 0 ? 'var(--warning)' : 'var(--success)' }}>
                {unreadCount}
              </div>
            </div>
            <div className="stat-icon" style={{ background: unreadCount > 0 ? 'var(--warning-soft)' : 'var(--success-soft)', color: unreadCount > 0 ? 'var(--warning)' : 'var(--success)' }}><Icon name="check-circle" size={20} /></div>
          </div>
        </Card>
      </div>

      <Card>
        <div className="card-body form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
          <SelectInput
            label="الفرع المستهدف"
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
          >
            <option value="all">جميع الفروع والتعاميم العامة</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                فرع {b.name}
              </option>
            ))}
          </SelectInput>
          <SelectInput
            label="درجة الأهمية"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
          >
            <option value="all">كل الدرجات</option>
            <option value="urgent">عاجل جدًا</option>
            <option value="important">هام</option>
            <option value="normal">عادي</option>
          </SelectInput>
          <SelectInput
            label="حالة القراءة والاطلاع"
            value={ackFilter}
            onChange={(e) => setAckFilter(e.target.value as 'all' | 'unread' | 'read')}
          >
            <option value="all">الكل</option>
            <option value="unread">لم أؤكد قراءتها بعد</option>
            <option value="read">تم الاطلاع عليها</option>
          </SelectInput>
        </div>
      </Card>

      {loading && filteredBulletins.length === 0 ? (
        <CardsGridSkeleton count={3} />
      ) : filteredBulletins.length === 0 ? (
        <EmptyState
          icon="book"
          title="لا توجد تعليمات أو بيانات مطابقة"
          description={
            canPublish
              ? 'اضغط على «نشر تعليمات / بيان جديد» لإصدار تعميم أو تعليمات للفروع والموظفين.'
              : 'لم يتم نشر تعليمات جديدة في هذا النطاق بعد.'
          }
        />
      ) : (
        <div className="col pe-stagger" style={{ gap: 14 }}>
          {filteredBulletins.map((item) => {
            const myAck = item.acknowledgments.find((a) => a.userId === snapshot?.session.userId);
            const canDelete =
              item.authorUserId === snapshot?.session.userId ||
              can('company.manage') ||
              can('attachment.delete');
            return (
              <Card key={item.id} className="card-interactive">
                <CardHeader
                  title={
                    <div className="row wrap" style={{ gap: 8 }}>
                      {item.pinned ? <Badge tone="warning">📌 مثبّت</Badge> : null}
                      <Badge
                        tone={
                          item.priority === 'urgent'
                            ? 'danger'
                            : item.priority === 'important'
                              ? 'warning'
                              : 'info'
                        }
                      >
                        {item.priority === 'urgent'
                          ? 'عاجل'
                          : item.priority === 'important'
                            ? 'هام'
                            : 'اعتيادي'}
                      </Badge>
                      <Badge tone="muted">{item.categoryLabel}</Badge>
                      <Badge tone="primary">
                        {item.branchName ? `📍 فرع ${item.branchName}` : '🏢 كل المنشأة والفروع'}
                      </Badge>
                      <span>{item.title}</span>
                    </div>
                  }
                  actions={
                    canDelete ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        icon="trash"
                        onClick={async () => {
                          if (!actor) return;
                          try {
                            await deleteBulletin(gateway, actor, item);
                            toast.success('تم حذف البيان.');
                            await load();
                          } catch {
                            toast.error('تعذّر حذف البيان.');
                          }
                        }}
                      >
                        حذف
                      </Button>
                    ) : null
                  }
                />
                <div className="card-body col" style={{ gap: 12 }}>
                  <div
                    style={{
                      whiteSpace: 'pre-wrap',
                      lineHeight: 1.7,
                      fontSize: 15,
                      padding: '10px 14px',
                      background: 'var(--surface-2)',
                      borderRadius: 10,
                      borderInlineStart: '4px solid var(--primary)',
                    }}
                  >
                    {item.body}
                  </div>

                  {item.attachmentId ? (
                    <BulletinAttachmentView
                      attachmentId={item.attachmentId}
                      attachmentName={item.attachmentName}
                      mimeType={item.attachmentMimeType}
                    />
                  ) : null}

                  <div className="row spread wrap" style={{ gap: 10, paddingTop: 6 }}>
                    <div className="tiny muted">
                      صدر بواسطة: <strong>{item.authorName}</strong> ({item.authorRoleLabel}) •{' '}
                      {formatDateTime(item.createdAt, settings?.timeZone)}
                    </div>

                    <div className="row wrap" style={{ gap: 8 }}>
                      <Button
                        size="sm"
                        variant="ghost"
                        icon="users"
                        onClick={() =>
                          setExpandedAckId((cur) => (cur === item.id ? null : item.id))
                        }
                      >
                        المطلعون ({item.acknowledgments.length})
                      </Button>

                      {item.requiresAck ? (
                        myAck ? (
                          <Badge tone="success">
                            ✓ قرأت وألتزم ({formatDateTime(myAck.acknowledgedAt, settings?.timeZone)})
                          </Badge>
                        ) : (
                          <Button
                            size="sm"
                            variant="primary"
                            icon="check"
                            loading={busy}
                            onClick={() => void handleAcknowledge(item)}
                          >
                            قرأت وألتزم بالتعليمات ✓
                          </Button>
                        )
                      ) : null}
                    </div>
                  </div>

                  {expandedAckId === item.id ? (
                    <div
                      style={{
                        padding: 12,
                        borderRadius: 10,
                        background: 'var(--surface-2)',
                        border: '1px solid var(--border)',
                      }}
                    >
                      <div className="small strong" style={{ marginBottom: 8 }}>
                        سجل الموظفين الموقعين بالعلم والاطلاع ({item.acknowledgments.length}):
                      </div>
                      {item.acknowledgments.length === 0 ? (
                        <p className="tiny muted" style={{ margin: 0 }}>
                          لم يؤكد أي موظف قراءة هذا البيان حتى الآن.
                        </p>
                      ) : (
                        <div className="row wrap" style={{ gap: 8 }}>
                          {item.acknowledgments.map((ack) => (
                            <Badge key={ack.id} tone="success">
                              ✓ {ack.userName} ({formatDateTime(ack.acknowledgedAt, settings?.timeZone)})
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : null}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        open={createOpen}
        title="نشر تعليمات أو بيان إداري جديد"
        onClose={() => setCreateOpen(false)}
      >
        <form className="col" style={{ gap: 12 }} onSubmit={(e) => void handlePublish(e)}>
          <TextInput
            label="عنوان البيان أو التعليمات"
            required
            placeholder="مثال: تعليمات فحص النظافة والجودة اليومية قبل فتح الفرع"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <div className="form-grid">
            <SelectInput
              label="تصنيف البيان"
              value={categoryLabel}
              onChange={(e) => setCategoryLabel(e.target.value)}
            >
              <option value="تعليمات تشغيل">تعليمات تشغيل</option>
              <option value="قرار إداري">قرار إداري</option>
              <option value="تعميم داخلي">تعميم داخلي</option>
              <option value="تنبيه سلامة وجودة">تنبيه سلامة وجودة</option>
            </SelectInput>
            <SelectInput
              label="درجة الأهمية"
              value={priority}
              onChange={(e) => setPriority(e.target.value as BulletinPriority)}
            >
              <option value="urgent">عاجل جدًا</option>
              <option value="important">هام</option>
              <option value="normal">اعتيادي</option>
            </SelectInput>
          </div>

          <SelectInput
            label="النطاق المستهدف"
            value={targetBranchId}
            onChange={(e) => setTargetBranchId(e.target.value)}
          >
            <option value="">كل المنشأة وجميع الفروع</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                فرع {b.name} فقط
              </option>
            ))}
          </SelectInput>

          <TextArea
            label="نص التعليمات / القرار بالتفصيل"
            required
            rows={5}
            placeholder="اكتب بنود التعليمات أو القرار بوضوح…"
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />

          <SwitchField
            label="تثبيت البيان في أعلى الصفحة"
            checked={pinned}
            onChange={setPinned}
          />
          <SwitchField
            label="طلب تأكيد قراءة والتزام («قرأت وألتزم ✓») من الموظفين"
            checked={requiresAck}
            onChange={setRequiresAck}
          />

          <div className="row wrap" style={{ gap: 10 }}>
            <label className="btn btn-sm btn-outline" style={{ cursor: 'pointer' }}>
              <Icon name="paperclip" size={14} /> إرفاق ملف أو صورة توضيحية
              <input
                type="file"
                accept={UPLOAD_ACCEPT_ATTRIBUTE}
                hidden
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  e.target.value = '';
                }}
              />
            </label>
            {file ? <span className="tiny strong">{file.name}</span> : null}
          </div>

          <div className="row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
            <Button type="button" variant="ghost" onClick={() => setCreateOpen(false)}>
              إلغاء
            </Button>
            <Button type="submit" variant="primary" icon="check" loading={busy}>
              نشر البيان الآن
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
