import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/app/auth';
import { useOrgLookups } from '@/app/lookups';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorAlert,
  LoadingBlock,
  Modal,
  PageHeader,
  Tabs,
} from '@/components/ui';
import { Icon } from '@/components/Icons';
import {
  calculateOperationalLeaderboards,
  OPERATIONAL_BADGES,
  type BranchRank,
  type EmployeeRank,
} from '@/services/gamification-service';

export function LeaderboardPage() {
  const { gateway, snapshot } = useAuth();
  // actor omitted
  const lookups = useOrgLookups();

  const [tab, setTab] = useState<'branches' | 'employees'>('branches');
  const [branches, setBranches] = useState<BranchRank[]>([]);
  const [employees, setEmployees] = useState<EmployeeRank[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [badgesModalOpen, setBadgesModalOpen] = useState(false);

  const activeCompanyId = snapshot?.activeCompanyId ?? null;

  const load = useCallback(async () => {
    if (!activeCompanyId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await calculateOperationalLeaderboards(
        gateway,
        activeCompanyId,
        lookups.memberNames,
      );
      setBranches(data.branches);
      setEmployees(data.employees);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر احتساب لوحات الصدارة');
    } finally {
      setLoading(false);
    }
  }, [activeCompanyId, gateway, lookups.memberNames]);

  useEffect(() => {
    void load();
  }, [load]);

  const topBranches = branches.slice(0, 3);
  const topEmployees = employees.slice(0, 3);

  return (
    <div className="page">
      <PageHeader
        title="لوحة الصدارة والتحفيز التشغيلي"
        subtitle="مكافأة الفروع والموظفين الأكثر التزامًا بالمعايير وسرعة الإنجاز وتحفيز روح المنافسة الإيجابية."
        actions={
          <div className="row" style={{ gap: 8 }}>
            <Button icon="award" variant="outline" onClick={() => setBadgesModalOpen(true)}>
              دليل الأوسمة والشارات
            </Button>
            <Button icon="refresh" onClick={() => void load()}>
              تحديث
            </Button>
          </div>
        }
      />

      {error ? <ErrorAlert message={error} /> : null}

      {/* منصة التتويج للمراكز الثلاثة الأولى (Podium) */}
      {!loading && (tab === 'branches' ? topBranches.length > 0 : topEmployees.length > 0) ? (
        <Card style={{ marginBottom: 20, background: 'linear-gradient(180deg, var(--surface) 0%, var(--surface-sunken) 100%)' }}>
          <div className="card-body">
            <div style={{ textAlign: 'center', marginBottom: 16 }}>
              <span className="tiny muted uppercase" style={{ letterSpacing: 1.5, fontWeight: 700 }}>
                🏆 المتصدرون لهذا الأسبوع
              </span>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                gap: 16,
                alignItems: 'end',
              }}
            >
              {tab === 'branches'
                ? topBranches.map((b, idx) => (
                    <div
                      key={b.branchId}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        padding: 16,
                        borderRadius: 16,
                        background:
                          idx === 0
                            ? 'rgba(234, 179, 8, 0.12)'
                            : idx === 1
                              ? 'rgba(148, 163, 184, 0.12)'
                              : 'rgba(217, 119, 6, 0.12)',
                        border: `1px solid ${
                          idx === 0
                            ? 'rgba(234, 179, 8, 0.35)'
                            : idx === 1
                              ? 'rgba(148, 163, 184, 0.35)'
                              : 'rgba(217, 119, 6, 0.35)'
                        }`,
                        textAlign: 'center',
                        position: 'relative',
                      }}
                    >
                      <div
                        style={{
                          fontSize: 28,
                          marginBottom: 4,
                        }}
                      >
                        {idx === 0 ? '🥇' : idx === 1 ? '🥈' : '🥉'}
                      </div>
                      <div style={{ fontWeight: 800, fontSize: 16 }}>{b.branchName}</div>
                      <div className="small muted" style={{ marginTop: 2 }}>
                        {b.points} نقطة تشغيل
                      </div>
                      <div className="row wrap" style={{ gap: 6, justifyContent: 'center', marginTop: 10 }}>
                        <Badge tone="success">{b.completionRate}% إنجاز</Badge>
                        <Badge tone="info">🔥 {b.streakDays} أيام التزام</Badge>
                      </div>
                    </div>
                  ))
                : topEmployees.map((e, idx) => (
                    <div
                      key={e.membershipId}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        padding: 16,
                        borderRadius: 16,
                        background:
                          idx === 0
                            ? 'rgba(234, 179, 8, 0.12)'
                            : idx === 1
                              ? 'rgba(148, 163, 184, 0.12)'
                              : 'rgba(217, 119, 6, 0.12)',
                        border: `1px solid ${
                          idx === 0
                            ? 'rgba(234, 179, 8, 0.35)'
                            : idx === 1
                              ? 'rgba(148, 163, 184, 0.35)'
                              : 'rgba(217, 119, 6, 0.35)'
                        }`,
                        textAlign: 'center',
                      }}
                    >
                      <div style={{ fontSize: 28, marginBottom: 4 }}>
                        {idx === 0 ? '🥇' : idx === 1 ? '🥈' : '🥉'}
                      </div>
                      <div style={{ fontWeight: 800, fontSize: 16 }}>{e.name}</div>
                      <div className="tiny muted">{e.roleTitle} · {e.branchName}</div>
                      <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--primary)', marginTop: 6 }}>
                        {e.points} نقطة
                      </div>
                      <div className="row wrap" style={{ gap: 4, justifyContent: 'center', marginTop: 8 }}>
                        {e.badges.map((bg) => (
                          <span
                            key={bg.id}
                            title={`${bg.name}: ${bg.description}`}
                            style={{
                              padding: '2px 8px',
                              borderRadius: 12,
                              fontSize: 11,
                              background: 'var(--surface-sunken)',
                              fontWeight: 600,
                            }}
                          >
                            🎖️ {bg.name}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
            </div>
          </div>
        </Card>
      ) : null}

      <Tabs
        tabs={[
          { key: 'branches', label: 'صدارة الفروع والمتاجر', count: branches.length },
          { key: 'employees', label: 'صدارة الموظفين وفرق العمل', count: employees.length },
        ]}
        value={tab}
        onChange={(val) => setTab(val as 'branches' | 'employees')}
      />

      {loading ? (
        <LoadingBlock label="جارٍ احتساب نقاط ومعدلات التميز التشغيلي..." />
      ) : tab === 'branches' ? (
        branches.length === 0 ? (
          <EmptyState icon="award" title="لا توجد بيانات فروع كافية" description="سيتم احتساب الصدارة فور إنجاز المهام." />
        ) : (
          <Card>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th style={{ width: 60 }}>الترتيب</th>
                    <th>الفرع</th>
                    <th>نقاط التميز</th>
                    <th>نسبة إنجاز المهام</th>
                    <th>المهام المنجزة</th>
                    <th>سلسلة الالتزام</th>
                    <th>التقييم</th>
                  </tr>
                </thead>
                <tbody>
                  {branches.map((b) => (
                    <tr key={b.branchId}>
                      <td style={{ fontWeight: 800 }}>
                        {b.rank === 1 ? '🥇 1' : b.rank === 2 ? '🥈 2' : b.rank === 3 ? '🥉 3' : `#${b.rank}`}
                      </td>
                      <td style={{ fontWeight: 700 }}>{b.branchName}</td>
                      <td style={{ fontWeight: 800, color: 'var(--primary)' }}>{b.points} نقطة</td>
                      <td>
                        <div className="row" style={{ alignItems: 'center', gap: 8 }}>
                          <div
                            style={{
                              width: 80,
                              height: 6,
                              borderRadius: 4,
                              background: 'var(--surface-sunken)',
                              overflow: 'hidden',
                            }}
                          >
                            <div
                              style={{
                                width: `${b.completionRate}%`,
                                height: '100%',
                                background: b.completionRate >= 90 ? 'var(--success)' : 'var(--warning)',
                              }}
                            />
                          </div>
                          <span>{b.completionRate}%</span>
                        </div>
                      </td>
                      <td>{b.completedTasksCount} مهمة</td>
                      <td>
                        <Badge tone="info">🔥 {b.streakDays} أيام متتالية</Badge>
                      </td>
                      <td>
                        <Badge tone={b.completionRate >= 90 ? 'success' : 'warning'}>{b.statusBadge}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )
      ) : employees.length === 0 ? (
        <EmptyState icon="users" title="لا موظفين في الصدارة بعد" description="تظهر أسماء الموظفين تلقائيًا بمجرد إكمال المهام." />
      ) : (
        <Card>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th style={{ width: 60 }}>الترتيب</th>
                  <th>الموظف</th>
                  <th>الفرع والدور</th>
                  <th>النقاط</th>
                  <th>المهام المنجزة</th>
                  <th>الالتزام بالموعد</th>
                  <th>الأوسمة المكتسبة</th>
                </tr>
              </thead>
              <tbody>
                {employees.map((e) => (
                  <tr key={e.membershipId}>
                    <td style={{ fontWeight: 800 }}>
                      {e.rank === 1 ? '🥇 1' : e.rank === 2 ? '🥈 2' : e.rank === 3 ? '🥉 3' : `#${e.rank}`}
                    </td>
                    <td style={{ fontWeight: 700 }}>{e.name}</td>
                    <td className="small muted">
                      {e.roleTitle} · {e.branchName}
                    </td>
                    <td style={{ fontWeight: 800, color: 'var(--primary)' }}>{e.points} نقطة</td>
                    <td>{e.completedTasksCount} مهمة</td>
                    <td>
                      <Badge tone={e.onTimeRate >= 90 ? 'success' : 'warning'}>{e.onTimeRate}% بالموعد</Badge>
                    </td>
                    <td>
                      <div className="row wrap" style={{ gap: 4 }}>
                        {e.badges.length > 0
                          ? e.badges.map((b) => (
                              <Badge key={b.id} tone={b.tone}>
                                {b.name}
                              </Badge>
                            ))
                          : <span className="tiny muted">في الطريق للأول</span>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* نافذة دليل الأوسمة */}
      <Modal open={badgesModalOpen} onClose={() => setBadgesModalOpen(false)} title="دليل الأوسمة والتحفيز التشغيلي">
        <div className="col" style={{ gap: 12 }}>
          <p className="small muted">
            تُمنح هذه الأوسمة آليًا للموظفين والفروع بناءً على دقة وسرعة الإنجاز وسجلات الالتزام بدون أي محسوبية:
          </p>
          <div className="col" style={{ gap: 10 }}>
            {Object.values(OPERATIONAL_BADGES).map((b) => (
              <Card key={b.id}>
                <div className="card-body row" style={{ gap: 14, alignItems: 'center' }}>
                  <div
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 12,
                      display: 'grid',
                      placeItems: 'center',
                      background: 'var(--surface-sunken)',
                      fontSize: 22,
                    }}
                  >
                    <Icon name={b.icon as any} size={22} />
                  </div>
                  <div className="grow">
                    <div className="row spread" style={{ alignItems: 'center' }}>
                      <span className="strong">{b.name}</span>
                      <Badge tone={b.tone}>وسام تميز</Badge>
                    </div>
                    <p className="small muted" style={{ marginTop: 2 }}>{b.description}</p>
                  </div>
                </div>
              </Card>
            ))}
          </div>
          <div className="row justify-end" style={{ marginTop: 8 }}>
            <Button variant="primary" onClick={() => setBadgesModalOpen(false)}>
              فهمت، العودة للوحة الصدارة
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
