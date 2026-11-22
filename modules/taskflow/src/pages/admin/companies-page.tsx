import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/app/auth';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorAlert,
  LoadingBlock,
  Modal,
  PageHeader,
  SelectInput,
  Tabs,
  TextInput,
} from '@/components/ui';
import { Icon } from '@/components/Icons';
import {
  listCompanies,
  listOrgArchive,
  manageOrgEntity,
} from '@/services/org-service';
import { OrgLifecycleDialog, type OrgLifecycleRequest } from '@/components/org-lifecycle';
import { useToast } from '@/app/toast';
import type { Company } from '@/domain/types';
import type { ArchivedOrgRecord } from '@/data/types';
import { companyAvailability, availabilityLabel, availabilityTone } from '@/domain/org-status';
import { createCompanyInvite, inviteUrl } from '@/services/billing-service';

type Tab = 'active' | 'deleted';

export function CompaniesPage() {
  const { gateway, snapshot, can, refresh, switchCompany, beginPlatformSupportAccess } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('active');
  const [companies, setCompanies] = useState<Company[]>([]);
  const [archived, setArchived] = useState<ArchivedOrgRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lifecycle, setLifecycle] = useState<OrgLifecycleRequest | null>(null);
  const [form, setForm] = useState({ name: '', slug: '', timeZone: 'Asia/Riyadh', currency: 'SAR' });
  const [inviteCompany, setInviteCompany] = useState<Company | null>(null);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteResult, setInviteResult] = useState<{ url: string; expiresAt: string } | null>(null);
  const [supportCompany, setSupportCompany] = useState<Company | null>(null);
  const [supportReason, setSupportReason] = useState('');
  const [supportBusy, setSupportBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (tab === 'active') {
        setCompanies(await listCompanies(gateway));
      } else {
        setArchived(
          await listOrgArchive(gateway, {
            entityType: 'company',
            scopeType: 'platform',
            scopeId: null,
          }),
        );
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر تحميل المنشآت');
    } finally {
      setLoading(false);
    }
  }, [gateway, tab]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!can('platform.company.manage') && !snapshot?.isPlatformOwner) {
    return <ErrorAlert message="إدارة المنشآت متاحة لمالك المنصة أو من يملك صلاحية إدارة المنصة." />;
  }

  function membershipFor(companyId: string) {
    return snapshot?.memberships.find((membership) => membership.companyId === companyId) ?? null;
  }

  async function enterCompany(companyId: string) {
    if (!membershipFor(companyId)) {
      toast.error('لا تملك عضوية في هذه المنشأة. أضف نفسك كعضو من داخلها أولًا.');
      return;
    }
    try {
      if (companyId !== snapshot?.activeCompanyId) await switchCompany(companyId);
      navigate('/');
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'تعذّر الدخول إلى المنشأة');
    }
  }

  async function createCompany() {
    if (!snapshot) return;
    setBusy(true);
    setError(null);
    try {
      await gateway.commands.createCompany({
        company: {
          name: form.name.trim(),
          slug: form.slug,
          status: 'active',
          timeZone: form.timeZone,
          locale: 'ar',
          currency: form.currency,
          phone: null,
          logoAttachmentId: null,
          settings: {},
          limits: { maxBrands: null, maxBranches: null, maxMembers: null, maxStorageBytes: null },
          createdBy: snapshot.session.userId,
        },
        seedDefaults: true,
        createOwnerMembership: false,
        actorUserId: snapshot.session.userId,
      });
      toast.success('تم إنشاء المنشأة دون إنشاء عضوية لمالك المنصة. أرسل دعوة لمسؤول المنشأة ليكمل الإعدادات التشغيلية.');
      setCreateOpen(false);
      setForm({ name: '', slug: '', timeZone: 'Asia/Riyadh', currency: 'SAR' });
      await load();
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر إنشاء المنشأة');
    } finally {
      setBusy(false);
    }
  }

  async function startSupportAccess() {
    if (!supportCompany) return;
    if (supportReason.trim().length < 5) { setError('اكتب سببًا واضحًا لا يقل عن 5 أحرف.'); return; }
    setSupportBusy(true);
    setError(null);
    try {
      await beginPlatformSupportAccess(supportCompany.id, supportReason.trim());
      setSupportCompany(null);
      setSupportReason('');
      navigate('/');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر بدء جلسة دعم المنصة.');
    } finally { setSupportBusy(false); }
  }
  async function sendInvite() {
    if (!inviteCompany) return;
    setInviteBusy(true);
    setError(null);
    try {
      const result = await createCompanyInvite(gateway, {
        companyId: inviteCompany.id,
        email: inviteEmail.trim(),
      });
      setInviteResult({ url: inviteUrl(result.token), expiresAt: result.expiresAt });
      toast.success('أُنشئت دعوة المسؤول. انسخ الرابط الآن؛ لن يُعرض مرة أخرى.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر إنشاء الدعوة');
    } finally {
      setInviteBusy(false);
    }
  }

  async function copyInviteLink() {
    if (!inviteResult) return;
    try {
      await navigator.clipboard.writeText(inviteResult.url);
      toast.success('نُسخ رابط الدعوة.');
    } catch {
      toast.error('تعذّر النسخ التلقائي. حدد الرابط وانسخه يدويًا.');
    }
  }

  async function runLifecycle(request: OrgLifecycleRequest, reason: string, confirmation: string) {
    await manageOrgEntity(gateway, {
      entityType: request.entityType,
      entityId: request.entityId,
      action: request.action,
      scopeType: request.scopeType ?? 'company',
      scopeId: request.scopeId ?? null,
      reason,
      confirmation,
    });
    toast.success(
      request.action === 'delete'
        ? 'تم حذف المنشأة منطقيًا. يمكن استعادتها من تبويب المحذوفات.'
        : request.action === 'restore'
          ? 'تمت استعادة المنشأة مع بقاء حالتها كما كانت.'
          : request.action === 'purge'
            ? 'تم الحذف النهائي بعد التأكيد.'
            : request.action === 'suspend'
              ? 'تم إيقاف المنشأة.'
              : 'تم تفعيل المنشأة.',
    );
    await load();
    await refresh();
  }

  return (
    <div className="page">
      <PageHeader
        title="المنشآت"
        subtitle="التسلسل الإداري: المنصة ← المنشأة ← العلامات التجارية ← الفروع ← الموظفون والمهام. إيقاف المنشأة أو حذفها يخفي كل ما تحتها تشغيليًا دون فقدان البيانات."
        actions={
          <div className="row wrap" style={{ gap: 8 }}>
            <Button icon="settings" onClick={() => navigate('/platform/settings')}>
              إعدادات المنصة
            </Button>
            <Button variant="primary" icon="plus" onClick={() => setCreateOpen(true)}>
              منشأة جديدة
            </Button>
          </div>
        }
      />

      {error ? <ErrorAlert message={error} /> : null}

      <Tabs
        tabs={[
          { key: 'active', label: 'المنشآت', count: companies.length },
          { key: 'deleted', label: 'المحذوفات', count: archived.length },
        ]}
        value={tab}
        onChange={setTab}
      />

      <Card>
        {loading ? (
          <LoadingBlock />
        ) : tab === 'active' ? (
          companies.length === 0 ? (
            <EmptyState icon="building" title="لا توجد منشآت" description="ابدأ بإنشاء أول منشأة." />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>المنشأة</th>
                    <th>المعرّف</th>
                    <th>الحالة</th>
                    <th>المنطقة الزمنية</th>
                    <th>العملة</th>
                    <th>الإجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {companies.map((company) => {
                    const availability = companyAvailability(company);
                    return (
                      <tr key={company.id}>
                        <td>
                          <div className="strong">{company.name}</div>
                          <div className="tiny muted mono">{company.id.slice(0, 8)}</div>
                        </td>
                        <td className="mono" dir="ltr">{company.slug}</td>
                        <td>
                          <Badge tone={availabilityTone(availability)}>
                            {availabilityLabel(availability)}
                          </Badge>
                        </td>
                        <td className="small">{company.timeZone}</td>
                        <td className="small">{company.currency ?? '—'}</td>
                        <td>
                          <div className="actions">
                            <Button
                              size="sm"
                              variant="outline"
                              icon="building"
                              onClick={() => { setSupportCompany(company); setSupportReason(''); setError(null); }}
                            >
                              دخول الدعم
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              icon="mail"
                              onClick={() => {
                                setInviteCompany(company);
                                setInviteEmail('');
                                setInviteResult(null);
                              }}
                            >
                              دعوة مسؤول
                            </Button>
                            {company.status === 'active' ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                icon="pause"
                                onClick={() =>
                                  setLifecycle({
                                    entityType: 'company',
                                    entityId: company.id,
                                    action: 'suspend',
                                    name: company.name,
                                  })
                                }
                              >
                                إيقاف
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                variant="ghost"
                                icon="play"
                                onClick={() =>
                                  setLifecycle({
                                    entityType: 'company',
                                    entityId: company.id,
                                    action: 'activate',
                                    name: company.name,
                                  })
                                }
                              >
                                تنشيط
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="danger"
                              icon="trash"
                              onClick={() =>
                                setLifecycle({
                                  entityType: 'company',
                                  entityId: company.id,
                                  action: 'delete',
                                  name: company.name,
                                  description: 'يمكن استعادة المنشأة لاحقًا، وتبقى علاماتها وفروعها وموظفوها محفوظين.',
                                })
                              }
                            >
                              حذف
                            </Button>
                            {membershipFor(company.id) ? (
                              <Button
                                size="sm"
                                variant="outline"
                                icon="arrow-left"
                                onClick={() => void enterCompany(company.id)}
                              >
                                دخول
                              </Button>
                            ) : (
                              <span className="tiny muted">لا عضوية</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : archived.length === 0 ? (
          <EmptyState
            icon="archive"
            title="لا توجد منشآت محذوفة"
            description="أي منشأة تُحذف منطقيًا ستظهر هنا مع سبب الحذف ومنفذه، ويمكن استعادتها."
          />
        ) : (
          <div className="stack">
            {archived.map((record) => (
              <div key={record.id} className="list-row">
                <div className="grow">
                  <div className="row wrap" style={{ gap: 8 }}>
                    <strong>{record.name}</strong>
                    <Badge tone="danger">محذوفة</Badge>
                  </div>
                  <div className="small muted">
                    {record.subtitle}
                    {record.deletedAt ? ` · حُذفت في ${new Date(record.deletedAt).toLocaleString('ar')}` : ''}
                    {record.deletedReason ? ` · السبب: ${record.deletedReason}` : ''}
                  </div>
                </div>
                <div className="actions">
                  <Button
                    size="sm"
                    icon="undo"
                    onClick={() =>
                      setLifecycle({
                        entityType: 'company',
                        entityId: record.id,
                        action: 'restore',
                        name: record.name,
                      })
                    }
                  >
                    استعادة
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    icon="trash"
                    onClick={() =>
                      setLifecycle({
                        entityType: 'company',
                        entityId: record.id,
                        action: 'purge',
                        name: record.name,
                        description:
                          'الحذف النهائي متاح فقط عندما لا توجد مهام أو قوالب أو مرفقات أو سجلات احتفاظ. سجل التدقيق يبقى محفوظًا.',
                      })
                    }
                  >
                    حذف نهائي
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <div className="hint">
        <Icon name="shield" size={13} /> الحذف العادي منطقي وقابل للاستعادة. الحذف النهائي منفصل، ويتطلب
        تأكيدًا بكتابة الاسم، ويُرفض عند وجود تاريخ تشغيلي يجب حفظه.
      </div>

      <Modal
        open={createOpen}
        title="منشأة جديدة"
        onClose={() => setCreateOpen(false)}
        footer={
          <>
            <Button onClick={() => setCreateOpen(false)}>إلغاء</Button>
            <Button variant="primary" loading={busy} onClick={() => void createCompany()}>
              إنشاء
            </Button>
          </>
        }
      >
        <form onSubmit={(event) => { event.preventDefault(); void createCompany(); }} className="col" style={{ gap: 12 }}>
          <TextInput
            label="اسم المنشأة"
            required
            value={form.name}
            onChange={(event) => {
              const name = event.target.value;
              setForm((current) => ({
                ...current,
                name,
                slug:
                  current.slug ||
                  name
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, '-')
                    .replace(/^-|-$/g, ''),
              }));
            }}
          />
          <TextInput
            label="المعرّف"
            required
            dir="ltr"
            value={form.slug}
            onChange={(event) => setForm((current) => ({ ...current, slug: event.target.value.toLowerCase() }))}
          />
          <SelectInput
            label="المنطقة الزمنية"
            value={form.timeZone}
            onChange={(event) => setForm((current) => ({ ...current, timeZone: event.target.value }))}
          >
            <option value="Asia/Riyadh">Asia/Riyadh</option>
            <option value="Asia/Dubai">Asia/Dubai</option>
            <option value="Asia/Kuwait">Asia/Kuwait</option>
            <option value="Asia/Qatar">Asia/Qatar</option>
            <option value="Africa/Cairo">Africa/Cairo</option>
            <option value="Europe/London">Europe/London</option>
          </SelectInput>
          <SelectInput
            label="العملة"
            value={form.currency}
            onChange={(event) => setForm((current) => ({ ...current, currency: event.target.value }))}
          >
            <option value="SAR">SAR</option>
            <option value="AED">AED</option>
            <option value="KWD">KWD</option>
            <option value="QAR">QAR</option>
            <option value="EGP">EGP</option>
            <option value="USD">USD</option>
          </SelectInput>
        </form>
      </Modal>

      <Modal
        open={Boolean(inviteCompany)}
        title={`دعوة مسؤول إلى ${inviteCompany?.name ?? ''}`}
        onClose={() => {
          setInviteCompany(null);
          setInviteResult(null);
          setInviteBusy(false);
        }}
        footer={
          <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
            <Button
              onClick={() => {
                setInviteCompany(null);
                setInviteResult(null);
              }}
            >
              إغلاق
            </Button>
            {!inviteResult ? (
              <Button
                variant="primary"
                icon="mail"
                loading={inviteBusy}
                disabled={!inviteEmail.trim()}
                onClick={() => void sendInvite()}
              >
                إنشاء رابط الدعوة
              </Button>
            ) : (
              <Button variant="primary" icon="link" onClick={() => void copyInviteLink()}>
                نسخ الرابط
              </Button>
            )}
          </div>
        }
      >
        {inviteResult ? (
          <div className="col" style={{ gap: 12 }}>
            <p className="small" style={{ margin: 0 }}>
              أرسل هذا الرابط إلى بريد <strong dir="ltr">{inviteEmail.trim()}</strong> عبر قناة
              آمنة. الرابط لمرة واحدة، ويُخزَّن على الخادم كتجزئة فقط.
            </p>
            <TextInput
              label="رابط الدعوة"
              value={inviteResult.url}
              readOnly
              dir="ltr"
              onFocus={(event) => event.currentTarget.select()}
            />
            <p className="hint" style={{ margin: 0 }}>
              تنتهي الصلاحية في {new Date(inviteResult.expiresAt).toLocaleString('ar')}. إذا
              أغلقت النافذة فلن تتمكن من رؤية الرابط مرة أخرى؛ أنشئ دعوة جديدة عند الحاجة.
            </p>
          </div>
        ) : (
          <form
            className="col"
            style={{ gap: 12 }}
            onSubmit={(event) => {
              event.preventDefault();
              void sendInvite();
            }}
          >
            <p className="hint" style={{ margin: 0 }}>
              تُنشئ الدعوة عضوية إدارية مقيدة بهذه المنشأة فقط بعد قبولها. لا تُنشأ كلمة مرور
              افتراضية، ولا يمكن قبول الدعوة بحساب بريد آخر.
            </p>
            <TextInput
              label="بريد مسؤول المنشأة"
              type="email"
              required
              value={inviteEmail}
              onChange={(event) => setInviteEmail(event.target.value)}
              placeholder="admin@example.com"
              dir="ltr"
            />
          </form>
        )}
      </Modal>

      <Modal
        open={Boolean(supportCompany)}
        title={`دخول دعم المنصة — ${supportCompany?.name ?? ''}`}
        onClose={() => { if (!supportBusy) setSupportCompany(null); }}
        footer={<div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
          <Button onClick={() => setSupportCompany(null)} disabled={supportBusy}>إلغاء</Button>
          <Button variant="primary" icon="building" loading={supportBusy} onClick={() => void startSupportAccess()}>بدء جلسة الدعم</Button>
        </div>}
      >
        <div className="col" style={{ gap: 12 }}>
          <p className="hint" style={{ margin: 0 }}>يمنحك هذا وصولًا إداريًا للمنشأة دون إنشاء عضوية أو انتحال حساب موظف. يُطلب سبب، وتُسجّل العمليات في سجل تدقيق محمي، ولا تُرسل إشعارات للموظفين. تنتهي الجلسة عند اختيار «إنهاء الدعم»؛ لا يوجد حد زمني تلقائي.</p>
          <TextInput label="سبب الدخول (إلزامي)" required minLength={5} maxLength={500} value={supportReason} onChange={(event) => setSupportReason(event.target.value)} placeholder="مثل: معالجة تعذّر إنشاء رابط الدعوة" />
        </div>
      </Modal>
      <OrgLifecycleDialog
        request={lifecycle}
        onClose={() => setLifecycle(null)}
        onConfirm={(reason, confirmation) => {
          if (!lifecycle) return Promise.resolve();
          return runLifecycle(lifecycle, reason, confirmation);
        }}
      />
    </div>
  );
}
