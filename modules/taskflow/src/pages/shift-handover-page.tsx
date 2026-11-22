import { useCallback, useEffect, useMemo, useState } from 'react';
import { useActor, useAuth } from '@/app/auth';
import { useToast } from '@/app/toast';
import { getCachedData, setCachedData, type ShiftHandoverCachedData } from '@/app/data-cache';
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
  TextArea,
} from '@/components/ui';
import type { Branch, Task } from '@/domain/types';
import { formatDateTime } from '@/lib/format';
import { listBranches } from '@/services/org-service';
import {
  createShiftHandover,
  deleteShiftHandover,
  listShiftHandovers,
  type ShiftHandoverRecord,
} from '@/services/operations-hub-service';

export function ShiftHandoverPage() {
  const { gateway, snapshot, settings, can } = useAuth();
  const actor = useActor();
  const toast = useToast();

  const activeCompanyId = snapshot?.activeCompanyId ?? null;
  const cacheKey = activeCompanyId ? `shift-handovers:${activeCompanyId}` : '';
  const cached = cacheKey ? getCachedData<ShiftHandoverCachedData>(cacheKey) : undefined;

  const [handovers, setHandovers] = useState<ShiftHandoverRecord[]>(() => cached?.handovers ?? []);
  const [branches, setBranches] = useState<Branch[]>(() => cached?.branches ?? []);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [branchFilter, setBranchFilter] = useState<string>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [loading, setLoading] = useState<boolean>(() => !cached);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // نموذج تسليم وردية جديدة
  const [selectedBranchId, setSelectedBranchId] = useState<string>('');
  const [shiftLabel, setShiftLabel] = useState<string>('الوردية الصباحية');
  const [summaryNotes, setSummaryNotes] = useState<string>('');
  const [urgentIssues, setUrgentIssues] = useState<string>('');
  const [nextShiftNotes, setNextShiftNotes] = useState<string>('');

  const currentUserName =
    snapshot?.membershipProfile?.fullName ??
    snapshot?.profile?.fullName ??
    snapshot?.session.email ??
    'مسؤول الوردية';

  const load = useCallback(async (isSilent = false) => {
    if (!activeCompanyId) return;
    const currentCached = cacheKey ? getCachedData<ShiftHandoverCachedData>(cacheKey) : undefined;
    if (!isSilent && !currentCached) {
      setLoading(true);
    }
    setError(null);
    try {
      const [rows, branchRows, taskRows] = await Promise.all([
        listShiftHandovers(gateway, activeCompanyId),
        listBranches(gateway, activeCompanyId).catch(() => [] as Branch[]),
        gateway
          .table('tasks')
          .list({
            filter: { companyId: { op: 'eq', value: activeCompanyId }, deletedAt: { op: 'isNull' } },
          })
          .catch(() => [] as Task[]),
      ]);
      const validBranches = branchRows.filter((b) => !b.deletedAt && b.status === 'active');
      setHandovers(rows);
      setBranches(validBranches);
      setTasks(taskRows);
      if (cacheKey) {
        setCachedData(cacheKey, { handovers: rows, branches: validBranches });
      }
    } catch (cause) {
      if (!currentCached) {
        setError(cause instanceof Error ? cause.message : 'تعذّر تحميل تقارير تسليم الورديات');
      }
    } finally {
      setLoading(false);
    }
  }, [activeCompanyId, cacheKey, gateway]);

  useEffect(() => {
    const existing = cacheKey ? getCachedData<ShiftHandoverCachedData>(cacheKey) : undefined;
    if (existing) {
      setHandovers(existing.handovers);
      setBranches(existing.branches);
      setLoading(false);
      void load(true);
    } else {
      void load(false);
    }
  }, [cacheKey, load]);

  const branchLiveStats = useMemo(() => {
    const now = Date.now();
    const scoped = selectedBranchId
      ? tasks.filter((t) => t.branchId === selectedBranchId)
      : tasks;
    const completedCount = scoped.filter((t) => t.status === 'completed').length;
    const pendingCount = scoped.filter(
      (t) => t.status === 'pending' || t.status === 'in_progress' || t.status === 'scheduled',
    ).length;
    const overdueCount = scoped.filter(
      (t) =>
        (t.status === 'pending' || t.status === 'in_progress') &&
        t.dueAt &&
        new Date(t.dueAt).getTime() < now,
    ).length;
    return { completedCount, pendingCount, overdueCount };
  }, [selectedBranchId, tasks]);

  const filteredHandovers = useMemo(() => {
    if (branchFilter === 'all') return handovers;
    return handovers.filter((h) => h.branchId === branchFilter);
  }, [branchFilter, handovers]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!actor || !summaryNotes.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const branchObj = branches.find((b) => b.id === selectedBranchId) ?? null;
      await createShiftHandover(gateway, actor, {
        branchId: branchObj?.id ?? null,
        branchName: branchObj?.name ?? 'جميع الفروع / عام',
        shiftLabel,
        completedCount: branchLiveStats.completedCount,
        pendingCount: branchLiveStats.pendingCount,
        overdueCount: branchLiveStats.overdueCount,
        summaryNotes: summaryNotes.trim(),
        urgentIssues: urgentIssues.trim(),
        nextShiftNotes: nextShiftNotes.trim(),
        authorName: currentUserName,
      });
      toast.success('تم حفظ وإرسال تقرير تسليم الوردية بنجاح.');
      setCreateOpen(false);
      setSummaryNotes('');
      setUrgentIssues('');
      setNextShiftNotes('');
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر حفظ التقرير');
    } finally {
      setBusy(false);
    }
  }

  if (settings && !settings.operationalFeatures.shiftHandoverEnabled) {
    return (
      <div className="page">
        <EmptyState
          icon="lock"
          title="تقرير تسليم الوردية متوقف حاليًا"
          description="يمكن تفعيله من تبويب «الإعدادات»."
        />
      </div>
    );
  }

  return (
    <div className="page">
      <PageHeader
        title="تقارير تسليم الوردية"
        subtitle="توثيق حالة الفرع عند نهاية كل وردية (المهام المكتملة، المتبقية، والملاحظات الهامة للوردية القادمة)."
        actions={
          <div className="row wrap" style={{ gap: 8 }}>
            <Button icon="refresh" onClick={() => void load()}>
              تحديث
            </Button>
            <Button variant="primary" icon="plus" onClick={() => setCreateOpen(true)}>
              تسجيل تسليم وردية جديد
            </Button>
          </div>
        }
      />

      {error ? <ErrorAlert message={error} /> : null}

      <Card style={{ marginBottom: 16 }}>
        <div className="card-body row spread wrap" style={{ gap: 12 }}>
          <div style={{ minWidth: 240 }}>
            <SelectInput
              label="تصفية حسب الفرع"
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
          </div>
          <Badge tone="info">إجمالي التقارير المسجلة: {filteredHandovers.length}</Badge>
        </div>
      </Card>

      {loading && filteredHandovers.length === 0 ? (
        <CardsGridSkeleton count={2} />
      ) : filteredHandovers.length === 0 ? (
        <EmptyState
          icon="clock"
          title="لا توجد تقارير تسليم وردية مسجلة بعد"
          description="اضغط على «تسجيل تسليم وردية جديد» عند انتهاء الوردية لتوثيق الإنجاز والملاحظات للوردية التالية."
        />
      ) : (
        <div className="col pe-stagger" style={{ gap: 14 }}>
          {filteredHandovers.map((item) => {
            const canDelete =
              item.authorUserId === snapshot?.session.userId ||
              can('company.manage') ||
              can('attachment.delete');
            return (
              <Card key={item.id} className="card-interactive">
                <CardHeader
                  title={
                    <div className="row wrap" style={{ gap: 8 }}>
                      <Badge tone="primary">📍 {item.branchName}</Badge>
                      <Badge tone="info">🕒 {item.shiftLabel}</Badge>
                      <span>مسؤول التسليم: {item.authorName}</span>
                    </div>
                  }
                  actions={
                    <div className="row" style={{ gap: 8 }}>
                      <span className="tiny muted">
                        {formatDateTime(item.createdAt, settings?.timeZone)}
                      </span>
                      {canDelete ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          icon="trash"
                          onClick={async () => {
                            try {
                              await deleteShiftHandover(gateway, item.id);
                              toast.success('تم حذف التقرير.');
                              await load();
                            } catch {
                              toast.error('تعذّر حذف التقرير.');
                            }
                          }}
                        >
                          حذف
                        </Button>
                      ) : null}
                    </div>
                  }
                />
                <div className="card-body col" style={{ gap: 12 }}>
                  <div className="row wrap" style={{ gap: 8 }}>
                    <Badge tone="success">✓ مكتملة: {item.completedCount}</Badge>
                    <Badge tone="warning">⏳ قيد التنفيذ / متبقية: {item.pendingCount}</Badge>
                    <Badge tone={item.overdueCount > 0 ? 'danger' : 'muted'}>
                      ⚠️ متأخرة: {item.overdueCount}
                    </Badge>
                  </div>

                  <div className="detail-grid">
                    <div
                      style={{
                        padding: 12,
                        borderRadius: 10,
                        background: 'var(--surface-2)',
                        border: '1px solid var(--border)',
                      }}
                    >
                      <div className="tiny strong muted" style={{ marginBottom: 4 }}>
                        ملخص حالة الوردية:
                      </div>
                      <div className="small" style={{ whiteSpace: 'pre-wrap' }}>
                        {item.summaryNotes}
                      </div>
                    </div>

                    {item.urgentIssues ? (
                      <div
                        style={{
                          padding: 12,
                          borderRadius: 10,
                          background: 'rgba(239, 68, 68, 0.08)',
                          border: '1px solid var(--danger)',
                        }}
                      >
                        <div className="tiny strong danger-text" style={{ marginBottom: 4 }}>
                          أعطال أو ملاحظات عاجلة:
                        </div>
                        <div className="small" style={{ whiteSpace: 'pre-wrap' }}>
                          {item.urgentIssues}
                        </div>
                      </div>
                    ) : null}

                    {item.nextShiftNotes ? (
                      <div
                        style={{
                          padding: 12,
                          borderRadius: 10,
                          background: 'rgba(29, 111, 214, 0.08)',
                          border: '1px solid var(--primary)',
                        }}
                      >
                        <div className="tiny strong" style={{ marginBottom: 4, color: 'var(--primary)' }}>
                          توصيات للوردية القادمة:
                        </div>
                        <div className="small" style={{ whiteSpace: 'pre-wrap' }}>
                          {item.nextShiftNotes}
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        open={createOpen}
        title="تسجيل تقرير تسليم وردية جديد"
        onClose={() => setCreateOpen(false)}
      >
        <form className="col" style={{ gap: 12 }} onSubmit={(e) => void handleSubmit(e)}>
          <div className="form-grid">
            <SelectInput
              label="الفرع"
              value={selectedBranchId}
              onChange={(e) => setSelectedBranchId(e.target.value)}
            >
              <option value="">جميع الفروع / عام</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  فرع {b.name}
                </option>
              ))}
            </SelectInput>
            <SelectInput
              label="الوردية"
              value={shiftLabel}
              onChange={(e) => setShiftLabel(e.target.value)}
            >
              <option value="الوردية الصباحية">الوردية الصباحية</option>
              <option value="الوردية المسائية">الوردية المسائية</option>
              <option value="الوردية الليلية">الوردية الليلية</option>
            </SelectInput>
          </div>

          <div
            className="row wrap"
            style={{
              gap: 8,
              padding: 10,
              borderRadius: 10,
              background: 'var(--surface-2)',
              border: '1px solid var(--border)',
            }}
          >
            <span className="tiny strong">الإحصاء التلقائي الحالي للفرع:</span>
            <Badge tone="success">مكتملة: {branchLiveStats.completedCount}</Badge>
            <Badge tone="warning">متبقية: {branchLiveStats.pendingCount}</Badge>
            <Badge tone="danger">متأخرة: {branchLiveStats.overdueCount}</Badge>
          </div>

          <TextArea
            label="ملخص ما تم إنجازه في الوردية"
            required
            rows={3}
            placeholder="مثال: تم استلام البضاعة وإتمام جولات النظافة؛ تبقى جولة الجرد المسائية…"
            value={summaryNotes}
            onChange={(e) => setSummaryNotes(e.target.value)}
          />
          <TextArea
            label="أعطال أو مشاكل طارئة (اختياري)"
            rows={2}
            placeholder="مثال: ثلاجة العرض رقم 2 تحتاج مراجعة صيانة…"
            value={urgentIssues}
            onChange={(e) => setUrgentIssues(e.target.value)}
          />
          <TextArea
            label="توصيات وملاحظات لمسؤول الوردية القادمة (اختياري)"
            rows={2}
            placeholder="مثال: يرجى متابعة طلبية المورد الساعة 6 مساءً…"
            value={nextShiftNotes}
            onChange={(e) => setNextShiftNotes(e.target.value)}
          />

          <div className="row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
            <Button type="button" variant="ghost" onClick={() => setCreateOpen(false)}>
              إلغاء
            </Button>
            <Button type="submit" variant="primary" icon="check" loading={busy}>
              حفظ تقرير التسليم
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
