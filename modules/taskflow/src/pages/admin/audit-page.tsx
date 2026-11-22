import { Fragment, useCallback, useEffect, useState } from 'react';
import { useAuth, useActor } from '@/app/auth';
import { useOrgLookups } from '@/app/lookups';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorAlert,
  LoadingBlock,
  Modal,
  PageHeader,
  SelectInput,
  TextInput,
} from '@/components/ui';
import { Icon } from '@/components/Icons';
import { formatDateTime } from '@/lib/format';
import type { AuditLog, AuditSeverity } from '@/domain/types';
import { toUserMessage } from '@/domain/errors';
import { useToast } from '@/app/toast';
import { auditActionLabel as actionLabel, auditEntityLabel } from './audit-action-labels';

const PURGE_CONFIRMATION = 'حذف سجل نشاط المنشأة نهائيًا';

const SEVERITY_LABELS: Record<AuditSeverity, string> = {
  info: 'معلومة',
  warning: 'تحذير',
  critical: 'حرج',
};

export function AuditPage() {
  const { gateway, can, settings } = useAuth();
  const actor = useActor();
  const lookups = useOrgLookups();
  const toast = useToast();
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [severity, setSeverity] = useState('');
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [purgeOpen, setPurgeOpen] = useState(false);
  const [purgeConfirmation, setPurgeConfirmation] = useState('');
  const [purging, setPurging] = useState(false);

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    setError(null);
    try {
      const rows = await gateway.table('audit_logs').list({
        filter: {
          companyId: { op: 'eq', value: actor.companyId },
          ...(severity ? { severity: { op: 'eq', value: severity } } : {}),
        },
        orderBy: [{ field: 'createdAt', direction: 'desc' }],
        limit: 300,
      });
      setLogs(rows);
    } catch (cause) {
      setError(toUserMessage(cause));
    } finally {
      setLoading(false);
    }
  }, [actor, gateway, severity]);

  async function purgeLogs() {
    if (!actor || (!actor.isPlatformSupport && !can('company.manage'))) return;
    if (purgeConfirmation !== PURGE_CONFIRMATION) {
      setError('اكتب عبارة التأكيد كما تظهر حرفيًا.');
      return;
    }
    setPurging(true);
    setError(null);
    try {
      const result = await gateway.commands.purgeCompanyActivityLogs({
        companyId: actor.companyId,
        confirmation: purgeConfirmation,
      });
      toast.success(`تم حذف ${result.auditLogsDeleted} سجل نشاط من هذه المنشأة.`);
      if (result.supportAuditRetained > 0) toast.info(`بقي ${result.supportAuditRetained} سجل دعم محمي في سجل المنصة.`);
      setPurgeOpen(false);
      setPurgeConfirmation('');
      setExpanded(null);
      await load();
    } catch (cause) {
      setError(toUserMessage(cause));
    } finally {
      setPurging(false);
    }
  }

  useEffect(() => {
    void load();
  }, [load]);

  if (!can('audit.view') && !can('platform.audit.view')) {
    return <ErrorAlert message="لا تملك صلاحية عرض سجل النشاط." />;
  }

  const visible = logs.filter((log) => {
    const term = search.trim().toLowerCase();
    if (!term) return true;
    return (
      log.action.toLowerCase().includes(term) ||
      log.entityType.toLowerCase().includes(term) ||
      actionLabel(log.action).includes(term) ||
      (log.actorMembershipId ? lookups.memberNames.get(log.actorMembershipId) ?? '' : '').includes(term)
    );
  });

  return (
    <div className="page">
      <PageHeader
        title="سجل النشاط"
        subtitle="الأحداث الإدارية والتشغيلية المسجلة لهذه المنشأة، دون أسرار أو كلمات مرور."
        actions={
          <div className="row wrap" style={{ gap: 8 }}>
            {actor && (actor.isPlatformSupport || can('company.manage')) ? (
              <Button
                variant="danger"
                icon="trash"
                onClick={() => {
                  setPurgeConfirmation('');
                  setPurgeOpen(true);
                }}
              >
                حذف سجل النشاط
              </Button>
            ) : null}
            <Button icon="refresh" onClick={() => void load()}>تحديث</Button>
          </div>
        }
      />

      {error ? <ErrorAlert message={error} /> : null}

      <Card>
        <CardHeader
          title={`الأحداث (${visible.length})`}
          actions={
            <div className="row wrap">
              <TextInput
                aria-label="بحث في السجل"
                placeholder="بحث بالإجراء أو المنفذ…"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              <SelectInput
                aria-label="الخطورة"
                value={severity}
                onChange={(event) => setSeverity(event.target.value)}
              >
                <option value="">كل المستويات</option>
                <option value="info">معلومة</option>
                <option value="warning">تحذير</option>
                <option value="critical">حرج</option>
              </SelectInput>
            </div>
          }
        />
        {loading ? (
          <LoadingBlock />
        ) : visible.length === 0 ? (
          <EmptyState icon="book" title="لا توجد أحداث" description="ستظهر هنا عمليات الإدارة والمهام المسجلة لهذه المنشأة." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>الوقت</th>
                  <th>الإجراء</th>
                  <th>الكيان</th>
                  <th>المنفذ</th>
                  <th>الخطورة</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {visible.map((log) => (
                  <Fragment key={log.id}>
                    <tr>
                      <td className="small">{formatDateTime(log.createdAt, settings?.timeZone)}</td>
                      <td>
                        <div className="strong small">{actionLabel(log.action)}</div>
                      </td>
                      <td className="small">
                        {auditEntityLabel(log.entityType)}
                        {log.entityId ? <span className="tiny muted mono" dir="ltr"> · {log.entityId.slice(0, 8)}</span> : null}
                      </td>
                      <td className="small">
                        {log.action.startsWith('platform.support.')
                          ? 'المنصة — دعم إداري'
                          : log.actorMembershipId
                            ? lookups.memberNames.get(log.actorMembershipId) ?? 'عضوية محذوفة'
                            : 'النظام'}
                      </td>
                      <td>
                        <Badge
                          tone={
                            log.severity === 'critical'
                              ? 'danger'
                              : log.severity === 'warning'
                                ? 'warning'
                                : 'muted'
                          }
                        >
                          {SEVERITY_LABELS[log.severity]}
                        </Badge>
                      </td>
                      <td>
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={expanded === log.id ? 'chevron-up' : 'chevron-down'}
                          aria-label="تفاصيل"
                          onClick={() => setExpanded(expanded === log.id ? null : log.id)}
                        />
                      </td>
                    </tr>
                    {expanded === log.id ? (
                      <tr>
                        <td colSpan={6}>
                          <div className="col" style={{ gap: 8, background: 'var(--surface-2)', padding: 12, borderRadius: 8 }}>
                            {log.requestId ? (
                              <div className="tiny muted">
                                معرّف الطلب: <span className="mono" dir="ltr">{log.requestId}</span>
                              </div>
                            ) : null}
                            <div>
                              <div className="label">قبل</div>
                              <pre className="code-block" dir="ltr">
                                {JSON.stringify(log.before ?? null, null, 2)}
                              </pre>
                            </div>
                            <div>
                              <div className="label">بعد</div>
                              <pre className="code-block" dir="ltr">
                                {JSON.stringify(log.after ?? null, null, 2)}
                              </pre>
                            </div>
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={purgeOpen}
        title="تأكيد حذف سجل نشاط المنشأة"
        onClose={() => {
          if (!purging) setPurgeOpen(false);
        }}
        footer={
          <>
            <Button disabled={purging} onClick={() => setPurgeOpen(false)}>إلغاء</Button>
            <Button
              variant="danger"
              loading={purging}
              disabled={purgeConfirmation !== PURGE_CONFIRMATION}
              onClick={() => void purgeLogs()}
            >
              حذف نهائي
            </Button>
          </>
        }
      >
        <div className="col" style={{ gap: 12 }}>
          <p className="small">
            سيُحذف نهائيًا سجل النشاط العادي لهذه المنشأة فقط. الإجراء غير قابل للاستعادة.
            تبقى سجلات دعم المنصة المحمية محفوظة في سجل نشاط المنصة.
          </p>
          <p className="hint">
            يُحفظ في Supabase ملخص صيانة مختصر خارج سجل الأحداث. لا تُحذف سجلات المنشآت الأخرى.
          </p>
          <TextInput
            label={`اكتب العبارة: ${PURGE_CONFIRMATION}`}
            value={purgeConfirmation}
            onChange={(event) => setPurgeConfirmation(event.target.value)}
            autoComplete="off"
          />
        </div>
      </Modal>

      <div className="hint">
        <Icon name="lock" size={13} /> الحذف متاح لمدير المنشأة أو لمالك المنصة داخل جلسة دعم موثقة؛
        وسجل الدعم المحمي لا يُحذف من هذه الشاشة.
      </div>
    </div>
  );
}
