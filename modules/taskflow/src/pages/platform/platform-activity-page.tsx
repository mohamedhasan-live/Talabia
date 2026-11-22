import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/app/auth';
import { useToast } from '@/app/toast';
import {
  Button,
  Card,
  CardHeader,
  Checkbox,
  EmptyState,
  ErrorAlert,
  LoadingBlock,
  Modal,
  PageHeader,
  TextInput,
} from '@/components/ui';
import { Icon } from '@/components/Icons';
import type { PlatformActivityEvent } from '@/data/types';
import { toUserMessage } from '@/domain/errors';
import { auditActionLabel, auditEntityLabel } from '@/pages/admin/audit-action-labels';
import { formatDateTime } from '@/lib/format';

const PLATFORM_PURGE_CONFIRMATION = 'حذف سجل نشاط المنصة نهائيًا';
const SEVERITY_LABELS = { info: 'معلومة', warning: 'تحذير', critical: 'حرج' } as const;
const SOURCE_LABELS = { organization: 'نشاط المنشأة', support: 'دعم المنصة', maintenance: 'صيانة السجلات' } as const;
export function PlatformActivityPage() {
  const { gateway, snapshot, settings } = useAuth();
  const toast = useToast();
  const [events, setEvents] = useState<PlatformActivityEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [retentionEnabled, setRetentionEnabled] = useState(false);
  const [retentionDays, setRetentionDays] = useState('90');
  const [savingRetention, setSavingRetention] = useState(false);
  const [purgeOpen, setPurgeOpen] = useState(false);
  const [purgeConfirmation, setPurgeConfirmation] = useState('');
  const [purging, setPurging] = useState(false);

  const load = useCallback(async () => {
    if (!snapshot?.isPlatformOwner) {
      setLoading(false);
      setError('سجل نشاط المنصة متاح لمالك المنصة فقط.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [rows, retention] = await Promise.all([
        gateway.commands.listPlatformActivity({ limit: 500 }),
        gateway.commands.getPlatformActivityRetention(),
      ]);
      setEvents(rows);
      setRetentionEnabled(retention.enabled);
      if (retention.retentionDays) setRetentionDays(String(retention.retentionDays));
    } catch (cause) {
      setError(toUserMessage(cause));
    } finally {
      setLoading(false);
    }
  }, [gateway, snapshot?.isPlatformOwner]);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('ar');
    if (!term) return events;
    return events.filter((event) =>
      [
        auditActionLabel(event.action),
        event.companyName ?? '',
        event.actorName,
        auditEntityLabel(event.entityType),
        event.entityId ?? '',
      ].some((value) => value.toLocaleLowerCase('ar').includes(term)),
    );
  }, [events, search]);

  async function saveRetention() {
    const days = Number(retentionDays);
    if (!Number.isInteger(days) || days < 1 || days > 3650) {
      setError('أدخل مدة صحيحة من يوم واحد إلى 3650 يومًا.');
      return;
    }
    setSavingRetention(true);
    setError(null);
    try {
      await gateway.commands.setPlatformActivityRetention({ enabled: retentionEnabled, retentionDays: days });
      toast.success(
        retentionEnabled
          ? `تم تفعيل الحذف التلقائي للسجلات الأقدم من ${days} يومًا.`
          : 'تم حفظ مدة الاحتفاظ وإيقاف الحذف التلقائي.',
      );
      await load();
    } catch (cause) {
      setError(toUserMessage(cause));
    } finally {
      setSavingRetention(false);
    }
  }

  async function purgeLogs() {
    if (!snapshot?.isPlatformOwner) return;
    if (purgeConfirmation !== PLATFORM_PURGE_CONFIRMATION) {
      setError('اكتب عبارة التأكيد كما تظهر حرفيًا.');
      return;
    }
    setPurging(true);
    setError(null);
    try {
      const result = await gateway.commands.purgeAuditLogs({ confirmation: purgeConfirmation });
      toast.success(
        `تم حذف ${result.auditLogsDeleted} سجلًا تشغيليًا و${result.supportAuditDeleted} سجل دعم و${result.supportSessionsDeleted} جلسة منتهية.`,
      );
      if (result.activeSupportSessionsRetained > 0) {
        toast.info(`أُبقيت ${result.activeSupportSessionsRetained} جلسة دعم نشطة كما هي.`);
      }
      setPurgeOpen(false);
      setPurgeConfirmation('');
      await load();
    } catch (cause) {
      setError(toUserMessage(cause));
    } finally {
      setPurging(false);
    }
  }

  return (
    <div className="page">
      <PageHeader
        title="سجل نشاط المنصة"
        subtitle="الأحداث المسجلة عبر المنشآت والمنصة، مع اسم المنفذ والوقت والإجراء. تظهر سجلات دعم المنصة هنا بصفتها المحمية."
        actions={(
          <div className="row wrap" style={{ gap: 8 }}>
            <Button variant="danger" icon="trash" onClick={() => { setPurgeConfirmation(''); setPurgeOpen(true); }}>
              حذف السجل نهائيًا
            </Button>
            <Button icon="refresh" onClick={() => void load()}>تحديث</Button>
          </div>
        )}
      />

      {error ? <ErrorAlert message={error} /> : null}

      <Card>
        <CardHeader title="الحذف التلقائي" />
        <div className="card-body col" style={{ gap: 12 }}>
          <Checkbox
            checked={retentionEnabled}
            onChange={(event) => setRetentionEnabled(event.target.checked)}
            label="تفعيل حذف السجلات تلقائيًا بعد مدة الاحتفاظ"
            hint="تُحذف السجلات التشغيلية وسجلات الدعم والجلسات المنتهية الأقدم من المدة المحددة. لا تُحذف جلسة دعم نشطة."
          />
          <div className="row wrap" style={{ alignItems: 'end', gap: 10 }}>
            <TextInput
              label="مدة الاحتفاظ بالأيام"
              type="number"
              min={1}
              max={3650}
              step={1}
              value={retentionDays}
              onChange={(event) => setRetentionDays(event.target.value)}
              hint="من يوم واحد إلى 3650 يومًا."
            />
            <Button variant="primary" loading={savingRetention} onClick={() => void saveRetention()}>
              حفظ الإعداد
            </Button>
          </div>
          <div className="hint">
            <Icon name="lock" size={13} /> في Supabase تُنفّذ المراجعة يوميًا عند 03:15 UTC. وفي الوضع المحلي
            تُطبّق عند فتح سجل المنصة لأن التخزين يعمل على الجهاز.
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader
          title={`الأحداث (${visible.length})`}
          actions={(
            <TextInput
              aria-label="بحث في سجل النشاط"
              placeholder="بحث بالمنشأة أو المنفذ أو الإجراء…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          )}
        />
        {loading ? (
          <LoadingBlock />
        ) : visible.length === 0 ? (
          <EmptyState icon="book" title="لا توجد أحداث" description="ستظهر هنا أحداث المنصة والمنشآت بعد تسجيلها." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>التاريخ والوقت</th>
                  <th>الإجراء</th>
                  <th>المنشأة</th>
                  <th>المنفذ</th>
                  <th>نوع السجل</th>
                  <th>الكيان</th>
                  <th>الخطورة</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((event) => (
                  <tr key={event.id}>
                    <td className="small">{formatDateTime(event.createdAt, settings?.timeZone)}</td>
                    <td className="small">{auditActionLabel(event.action)}</td>
                    <td className="small">{event.companyName ?? 'المنصة'}</td>
                    <td className="small">{event.actorName}</td>
                    <td className="small">{SOURCE_LABELS[event.source]}</td>
                    <td className="small">
                      {auditEntityLabel(event.entityType)}
                      {event.entityId ? <span className="tiny muted mono" dir="ltr"> · {event.entityId.slice(0, 8)}</span> : null}
                    </td>
                    <td className="small">{SEVERITY_LABELS[event.severity]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={purgeOpen}
        title="تأكيد الحذف النهائي لسجل نشاط المنصة"
        onClose={() => { if (!purging) setPurgeOpen(false); }}
        footer={(
          <>
            <Button disabled={purging} onClick={() => setPurgeOpen(false)}>إلغاء</Button>
            <Button
              variant="danger"
              loading={purging}
              disabled={purgeConfirmation !== PLATFORM_PURGE_CONFIRMATION}
              onClick={() => void purgeLogs()}
            >
              حذف نهائي
            </Button>
          </>
        )}
      >
        <div className="col" style={{ gap: 12 }}>
          <p className="small">
            سيُحذف سجل النشاط التشغيلي للمنشآت وسجل دعم المنصة والجلسات المنتهية من Supabase نهائيًا.
            لا يُحذف أي شيء من ملفات GitHub أو Cloudflare؛ فهي تستضيف الشيفرة والواجهة ولا تخزن سجلات النشاط.
            تبقى جلسات الدعم النشطة.
          </p>
          <p className="hint">يُحفظ ملخص صيانة مختصر خارج سجل الأحداث، ولا يتضمن محتوى السجلات المحذوفة.</p>
          <TextInput
            label={`اكتب العبارة: ${PLATFORM_PURGE_CONFIRMATION}`}
            value={purgeConfirmation}
            onChange={(event) => setPurgeConfirmation(event.target.value)}
            autoComplete="off"
          />
        </div>
      </Modal>
    </div>
  );
}
