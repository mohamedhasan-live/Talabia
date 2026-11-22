import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth, useActor } from '@/app/auth';
import { useOrgLookups } from '@/app/lookups';
import { getCachedData, setCachedData, type ReportsCachedData } from '@/app/data-cache';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  ErrorAlert,
  Skeleton,
  PageHeader,
  SelectInput,
  TextInput,
} from '@/components/ui';
import { Icon } from '@/components/Icons';
import {
  downloadCsv,
  fetchReportTasks,
  summarizeReport,
  tasksToCsv,
  type ReportFilters,
  type ReportSummary,
} from '@/services/report-service';
import { addDaysLocal, formatPercent, todayInZone } from '@/lib/format';
import { translate } from '@/app/i18n';

export function ReportsPage() {
  const { gateway, settings, can } = useAuth();
  const actor = useActor();
  const lookups = useOrgLookups();
  const timeZone = settings?.timeZone ?? 'Asia/Riyadh';
  const today = todayInZone(timeZone);
  const [filters, setFilters] = useState<ReportFilters>({
    companyId: actor?.companyId ?? '',
    from: addDaysLocal(today, -29),
    to: today,
    branchId: null,
    brandId: null,
    assigneeMembershipId: null,
  });

  const isDefaultQuery = !filters.branchId && !filters.brandId && !filters.assigneeMembershipId;
  const cacheKey = (actor?.companyId && isDefaultQuery) ? `reports:${actor.companyId}` : '';
  const cached = cacheKey ? getCachedData<ReportsCachedData>(cacheKey) : undefined;

  const [summary, setSummary] = useState<ReportSummary | null>(() => cached?.summary ?? null);
  const [rawTasks, setRawTasks] = useState<Awaited<ReturnType<typeof fetchReportTasks>>['tasks']>(() => cached?.tasks ?? []);
  const [rawAssignees, setRawAssignees] = useState<Awaited<ReturnType<typeof fetchReportTasks>>['assignees']>(() => cached?.assignees ?? []);
  const [loading, setLoading] = useState<boolean>(() => !cached);
  const [error, setError] = useState<string | null>(null);
  const branchLeaderboardEnabled = settings?.operationalFeatures.branchLeaderboardEnabled !== false;

  useEffect(() => {
    if (actor && filters.companyId !== actor.companyId) {
      setFilters((current) => ({ ...current, companyId: actor.companyId }));
    }
  }, [actor, filters.companyId]);

  const load = useCallback(async (isSilent = false) => {
    if (!actor) return;
    const currentCached = cacheKey ? getCachedData<ReportsCachedData>(cacheKey) : undefined;
    if (!isSilent && !currentCached) {
      setLoading(true);
    }
    setError(null);
    try {
      const data = await fetchReportTasks(gateway, { ...filters, companyId: actor.companyId });
      const nextSummary = summarizeReport(data.tasks, data.assignees, lookups.memberNames);
      setRawTasks(data.tasks);
      setRawAssignees(data.assignees);
      setSummary(nextSummary);
      if (cacheKey) {
        setCachedData(cacheKey, { tasks: data.tasks, assignees: data.assignees, summary: nextSummary });
      }
    } catch (cause) {
      if (!currentCached) {
        setError(cause instanceof Error ? cause.message : 'تعذّر تحميل التقرير');
      }
    } finally {
      setLoading(false);
    }
  }, [actor, cacheKey, filters, gateway, lookups.memberNames]);

  useEffect(() => {
    const existing = cacheKey ? getCachedData<ReportsCachedData>(cacheKey) : undefined;
    if (existing) {
      setRawTasks(existing.tasks);
      setRawAssignees(existing.assignees);
      setSummary(existing.summary);
      setLoading(false);
      void load(true);
    } else {
      void load(false);
    }
  }, [cacheKey, load]);

  const branchLeaderboard = useMemo(() => {
    const map = new Map<
      string,
      { branchId: string; name: string; total: number; completed: number; onTime: number; overdue: number }
    >();
    const nowMs = Date.now();
    for (const task of rawTasks) {
      if (task.status === 'cancelled') continue;
      const bId = task.branchId ?? '__general__';
      const bName = task.branchId ? (lookups.branchNames.get(task.branchId) ?? 'فرع') : 'عام / المنشأة';
      const entry = map.get(bId) ?? { branchId: bId, name: bName, total: 0, completed: 0, onTime: 0, overdue: 0 };
      entry.total += 1;
      if (task.status === 'completed') {
        entry.completed += 1;
        if (!task.dueAt || (task.completedAt && task.completedAt <= task.dueAt)) {
          entry.onTime += 1;
        }
      } else if (task.dueAt && new Date(task.dueAt).getTime() < nowMs) {
        entry.overdue += 1;
      }
      map.set(bId, entry);
    }
    return Array.from(map.values())
      .map((row) => {
        const completionRate = row.total > 0 ? row.completed / row.total : 0;
        const onTimeRate = row.completed > 0 ? row.onTime / row.completed : 0;
        const score = Math.round((completionRate * 0.7 + onTimeRate * 0.3) * 100);
        return { ...row, completionRate, onTimeRate, score };
      })
      .sort((a, b) => b.score - a.score || b.completed - a.completed);
  }, [lookups.branchNames, rawTasks]);

  const employeeScorecard = useMemo(() => {
    const taskMap = new Map(rawTasks.map((t) => [t.id, t]));
    const map = new Map<
      string,
      { membershipId: string; name: string; total: number; completed: number; approved: number }
    >();
    for (const a of rawAssignees) {
      const task = taskMap.get(a.taskId);
      if (!task || task.status === 'cancelled') continue;
      const name = lookups.memberNames.get(a.membershipId) ?? a.membershipId.slice(0, 8);
      const entry = map.get(a.membershipId) ?? {
        membershipId: a.membershipId,
        name,
        total: 0,
        completed: 0,
        approved: 0,
      };
      entry.total += 1;
      if (a.state === 'completed' || task.status === 'completed') {
        entry.completed += 1;
        if (task.approvalState === 'approved' || task.approvalState === 'not_required') {
          entry.approved += 1;
        }
      }
      map.set(a.membershipId, entry);
    }
    return Array.from(map.values())
      .map((row) => {
        const rate = row.total > 0 ? row.completed / row.total : 0;
        const score = Math.round(rate * 100);
        return { ...row, rate, score };
      })
      .sort((a, b) => b.score - a.score || b.completed - a.completed);
  }, [lookups.memberNames, rawAssignees, rawTasks]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!can('report.view')) return <ErrorAlert message="لا تملك صلاحية عرض التقارير." />;

  return (
    <div className="page">
      <PageHeader
        title="التقارير والأداء"
        subtitle="أرقام مبنية على نفس المهام التي تملك صلاحية رؤيتها، وبنفس قواعد النطاق. الملغاة لا تدخل في مقام معدل الإنجاز."
        actions={
          <>
            <Button icon="refresh" onClick={() => void load()}>
              تحديث
            </Button>
            {can('report.export') ? (
              <Button
                variant="primary"
                icon="download"
                onClick={() =>
                  downloadCsv(
                    `tasks-${filters.from}-${filters.to}.csv`,
                    tasksToCsv(rawTasks, lookups.memberNames),
                  )
                }
              >
                تصدير CSV
              </Button>
            ) : null}
          </>
        }
      />

      <Card>
        <div className="card-body filters">
          <TextInput
            label="من تاريخ"
            type="date"
            value={filters.from}
            onChange={(event) => setFilters((current) => ({ ...current, from: event.target.value }))}
          />
          <TextInput
            label="إلى تاريخ"
            type="date"
            value={filters.to}
            onChange={(event) => setFilters((current) => ({ ...current, to: event.target.value }))}
          />
          <SelectInput
            label="الفرع"
            value={filters.branchId ?? ''}
            onChange={(event) => setFilters((current) => ({ ...current, branchId: event.target.value || null }))}
          >
            <option value="">كل الفروع</option>
            {lookups.branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name}
              </option>
            ))}
          </SelectInput>
          <SelectInput
            label="العلامة"
            value={filters.brandId ?? ''}
            onChange={(event) => setFilters((current) => ({ ...current, brandId: event.target.value || null }))}
          >
            <option value="">كل العلامات</option>
            {lookups.brands.map((brand) => (
              <option key={brand.id} value={brand.id}>
                {brand.name}
              </option>
            ))}
          </SelectInput>
          <SelectInput
            label="المسؤول"
            value={filters.assigneeMembershipId ?? ''}
            onChange={(event) =>
              setFilters((current) => ({ ...current, assigneeMembershipId: event.target.value || null }))
            }
          >
            <option value="">كل المسؤولين</option>
            {lookups.members.map((member) => (
              <option key={member.id} value={member.id}>
                {lookups.memberNames.get(member.id) ?? member.id.slice(0, 8)}
              </option>
            ))}
          </SelectInput>
        </div>
      </Card>

      {error ? <ErrorAlert message={error} /> : null}
      {loading && !summary ? (
        <div className="stat-grid pe-stagger">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="stat pe-skeleton-stat col" style={{ justifyContent: 'center', gap: 10, padding: 16 }}>
              <Skeleton variant="text" width="50%" height={12} />
              <Skeleton variant="title" width="60%" height={26} />
              <Skeleton variant="text" width="70%" height={10} />
            </div>
          ))}
        </div>
      ) : null}

      {summary ? (
        <>
          <div className="stat-grid pe-stagger">
            <div className="stat">
              <span className="stat-label">إجمالي المهام</span>
              <span className="stat-value">{summary.total}</span>
              <span className="tiny muted">خلال الفترة المحددة</span>
            </div>
            <div className="stat">
              <span className="stat-label">معدل الإنجاز</span>
              <span className="stat-value">{formatPercent(summary.completionRate)}</span>
              <span className="tiny muted">المكتملة ÷ (الكل − الملغاة)</span>
            </div>
            <div className="stat">
              <span className="stat-label">الإنجاز في الوقت</span>
              <span className="stat-value">{formatPercent(summary.onTimeRate)}</span>
              <span className="tiny muted">من المكتملة ذات موعد استحقاق</span>
            </div>
            <div className="stat">
              <span className="stat-label">متأخرة حاليًا</span>
              <span className="stat-value danger-text">{summary.overdue}</span>
              <span className="tiny muted">حالة مشتقة، غير مخزّنة</span>
            </div>
            <div className="stat">
              <span className="stat-label">ملغاة</span>
              <span className="stat-value">{summary.cancelled}</span>
              <span className="tiny muted">مستثناة من المقام</span>
            </div>
            <div className="stat">
              <span className="stat-label">متوسط زمن الإنجاز</span>
              <span className="stat-value">
                {summary.averageCompletionHours === null
                  ? '—'
                  : `${summary.averageCompletionHours.toFixed(1)} س`}
              </span>
              <span className="tiny muted">من البدء حتى الإكمال</span>
            </div>
          </div>

          <div className="form-grid">
            <Card>
              <CardHeader title="حسب الحالة" />
              <div className="card-body bar-chart">
                {summary.byStatus.map((bucket) => (
                  <div key={bucket.key} className="bar-row">
                    <span>{bucket.label}</span>
                    <div className="bar-track">
                      <div
                        className="bar-fill"
                        style={{ width: `${summary.total ? (bucket.total / summary.total) * 100 : 0}%` }}
                      />
                    </div>
                    <span className="strong">{bucket.total}</span>
                  </div>
                ))}
                {summary.byStatus.length === 0 ? <p className="muted small">{translate('لا بيانات.')}</p> : null}
              </div>
            </Card>

            <Card>
              <CardHeader title="حسب الأولوية" />
              <div className="card-body bar-chart">
                {summary.byPriority.map((bucket) => (
                  <div key={bucket.key} className="bar-row">
                    <span>{bucket.label}</span>
                    <div className="bar-track">
                      <div
                        className="bar-fill"
                        style={{
                          width: `${summary.total ? (bucket.total / summary.total) * 100 : 0}%`,
                          background: bucket.key === 'urgent' ? 'var(--danger)' : 'var(--primary)',
                        }}
                      />
                    </div>
                    <span className="strong">{bucket.total}</span>
                  </div>
                ))}
                {summary.byPriority.length === 0 ? <p className="muted small">{translate('لا بيانات.')}</p> : null}
              </div>
            </Card>

            <Card>
              <CardHeader title={translate("حسب الفرع")} />
              <div className="card-body bar-chart">
                {summary.byBranch.map((bucket) => (
                  <div key={bucket.key} className="bar-row">
                    <span>{lookups.branchNames.get(bucket.key) ?? bucket.label}</span>
                    <div className="bar-track">
                      <div
                        className="bar-fill"
                        style={{ width: `${summary.total ? (bucket.total / summary.total) * 100 : 0}%` }}
                      />
                    </div>
                    <span className="strong">{bucket.total}</span>
                  </div>
                ))}
                {summary.byBranch.length === 0 ? <p className="muted small">{translate('لا بيانات.')}</p> : null}
              </div>
            </Card>

            <Card>
              <CardHeader title={translate("حسب المسؤول")} />
              <div className="card-body bar-chart">
                {summary.byAssignee.slice(0, 8).map((bucket) => (
                  <div key={bucket.key} className="bar-row">
                    <span>{bucket.label}</span>
                    <div className="bar-track">
                      <div
                        className="bar-fill"
                        style={{ width: `${summary.total ? (bucket.total / summary.total) * 100 : 0}%` }}
                      />
                    </div>
                    <span className="strong">{bucket.total}</span>
                  </div>
                ))}
                {summary.byAssignee.length === 0 ? <p className="muted small">{translate('لا بيانات.')}</p> : null}
              </div>
            </Card>
          </div>

          {branchLeaderboardEnabled ? (
            <div className="form-grid">
              <Card>
                <CardHeader
                  title={"🏆 " + translate("لوحة ترتيب التزام الفروع (Leaderboard)")}
                  subtitle={translate("ترتيب تنافسي للفروع حسب نسبة الإنجاز والالتزام بالوقت")}
                />
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>{translate('الترتيب')}</th>
                        <th>{translate('الفرع')}</th>
                        <th>{translate('المهام')}</th>
                        <th>{translate('المكتملة')}</th>
                        <th>{translate('متأخرة')}</th>
                        <th>{translate('نقاط الالتزام')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {branchLeaderboard.map((row, idx) => (
                        <tr key={row.branchId}>
                          <td>
                            <span className="strong">
                              {idx === 0 ? '🥇 1' : idx === 1 ? '🥈 2' : idx === 2 ? '🥉 3' : `#${idx + 1}`}
                            </span>
                          </td>
                          <td className="strong">{row.name}</td>
                          <td>{row.total}</td>
                          <td>{row.completed}</td>
                          <td className={row.overdue > 0 ? 'danger-text strong' : 'muted'}>
                            {row.overdue}
                          </td>
                          <td>
                            <Badge
                              tone={
                                row.score >= 85
                                  ? 'success'
                                  : row.score >= 60
                                    ? 'warning'
                                    : 'danger'
                              }
                            >
                              {row.score}%
                            </Badge>
                          </td>
                        </tr>
                      ))}
                      {branchLeaderboard.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="center muted small">
                            {translate('لا توجد بيانات فروع كافية في هذه الفترة.')}
                          </td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
              </Card>

              <Card>
                <CardHeader
                  title={"⭐ " + translate("بطاقة تقييم التزام الموظفين (Scorecard)")}
                  subtitle={translate("ترتيب الموظفين حسب سرعة وجودة إنجاز المهام المسندة")}
                />
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>{translate('الترتيب')}</th>
                        <th>{translate('الموظف')}</th>
                        <th>{translate('المسندة')}</th>
                        <th>{translate('المكتملة')}</th>
                        <th>{translate('التقييم')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {employeeScorecard.slice(0, 12).map((row, idx) => (
                        <tr key={row.membershipId}>
                          <td>
                            <span className="strong">
                              {idx === 0 ? '🥇 1' : idx === 1 ? '🥈 2' : idx === 2 ? '🥉 3' : `#${idx + 1}`}
                            </span>
                          </td>
                          <td className="strong">{row.name}</td>
                          <td>{row.total}</td>
                          <td>{row.completed}</td>
                          <td>
                            <Badge
                              tone={
                                row.score >= 85
                                  ? 'success'
                                  : row.score >= 60
                                    ? 'warning'
                                    : 'danger'
                              }
                            >
                              {row.score}%
                            </Badge>
                          </td>
                        </tr>
                      ))}
                      {employeeScorecard.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="center muted small">
                            {translate('لا توجد بيانات إسناد للموظفين في هذه الفترة.')}
                          </td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
              </Card>
            </div>
          ) : null}

          <div className="hint">
            <Icon name="info" size={13} /> التصدير يخضع لنفس صلاحية البيانات؛ لا يمكن تصدير مهام خارج
            نطاقك. عدد صفوف المهمة في تقرير المسؤولين يُحتسب لكل إسناد فعّال، وقد يزيد عن إجمالي
            المهام عند تعدد المسؤولين.
          </div>
        </>
      ) : null}
    </div>
  );
}
