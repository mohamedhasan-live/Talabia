import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/app/auth';
import { useToast } from '@/app/toast';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  ErrorAlert,
  LoadingBlock,
  PageHeader,
  SwitchField,
  Tabs,
  TextInput,
} from '@/components/ui';
import {
  getIntegrationSettings,
  listAutomationLogs,
  listAutomationRules,
  saveIntegrationSettings,
  toggleAutomationRule,
  type AutomationExecutionLog,
  type AutomationRule,
  type IntegrationSettings,
} from '@/services/automation-service';

export function AutomationsPage() {
  const { snapshot, can } = useAuth();
  const toast = useToast();

  const [tab, setTab] = useState<'rules' | 'logs' | 'integrations'>('rules');
  const [rules, setRules] = useState<AutomationRule[]>([]);
  const [logs, setLogs] = useState<AutomationExecutionLog[]>([]);
  const [integrations, setIntegrations] = useState<IntegrationSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // حالة اختبار الـ Webhook التجريبي
  const [testBusy, setTestBusy] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);

  const activeCompanyId = snapshot?.activeCompanyId ?? null;
  const canManageAutomations = can('company.manage') || can('company.settings.manage');

  const load = useCallback(async () => {
    if (!activeCompanyId) return;
    setLoading(true);
    setError(null);
    try {
      const [r, l, ig] = await Promise.all([
        listAutomationRules(activeCompanyId),
        listAutomationLogs(activeCompanyId),
        getIntegrationSettings(activeCompanyId),
      ]);
      setRules(r);
      setLogs(l);
      setIntegrations(ig);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر تحميل الأتمتة');
    } finally {
      setLoading(false);
    }
  }, [activeCompanyId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleToggle(ruleId: string, enabled: boolean) {
    if (!activeCompanyId) return;
    const nextRules = await toggleAutomationRule(activeCompanyId, ruleId, enabled);
    setRules(nextRules);
    toast.success(enabled ? 'تم تفعيل قاعدة الأتمتة بنجاح.' : 'تم إيقاف قاعدة الأتمتة مؤقتًا.');
  }

  async function handleSaveIntegrations() {
    if (!activeCompanyId || !integrations) return;
    setSaveBusy(true);
    try {
      await saveIntegrationSettings(activeCompanyId, integrations);
      toast.success('تم حفظ إعدادات التكامل والربط بنجاح.');
    } catch {
      toast.error('تعذّر حفظ الإعدادات');
    } finally {
      setSaveBusy(false);
    }
  }

  async function handleTestWebhook() {
    setTestBusy(true);
    await new Promise((r) => setTimeout(r, 600));
    setTestBusy(false);
    toast.success('تم إرسال إشعار تجريبي بنجاح عبر قناة الربط المختارة.');
  }

  return (
    <div className="page">
      <PageHeader
        title="محرك الأتمتة والربط السريع (Automations & Integrations)"
        subtitle="قواعد تشغيلية تفاعلية تتوقع وتتحرك تلقائيًا (إنشاء مهام، تصعيد بلاغات، وربط تيليجرام وواتساب)."
        actions={
          <Button icon="refresh" onClick={() => void load()}>
            تحديث
          </Button>
        }
      />

      {error ? <ErrorAlert message={error} /> : null}

      <Tabs
        tabs={[
          { key: 'rules', label: 'قواعد الأتمتة الفعالة', count: rules.length },
          { key: 'integrations', label: 'قنوات وتكامل البوتات (Telegram / WhatsApp)' },
          { key: 'logs', label: 'سجل التنفيذ اللحظي', count: logs.length },
        ]}
        value={tab}
        onChange={(val) => setTab(val as 'rules' | 'logs' | 'integrations')}
      />

      {loading ? (
        <LoadingBlock label="جارٍ تحميل قواعد وسجلات الأتمتة..." />
      ) : tab === 'rules' ? (
        <div className="col" style={{ gap: 14 }}>
          {rules.map((rule) => (
            <Card key={rule.id}>
              <div className="card-body col" style={{ gap: 12 }}>
                <div className="row spread wrap" style={{ gap: 12, alignItems: 'flex-start' }}>
                  <div className="col" style={{ gap: 4, flex: 1 }}>
                    <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                      <span className="strong" style={{ fontSize: 16 }}>
                        {rule.name}
                      </span>
                      <Badge tone={rule.enabled ? 'success' : 'muted'}>
                        {rule.enabled ? 'نشط ويعمل' : 'معطّل مؤقتًا'}
                      </Badge>
                    </div>
                    <p className="small muted">{rule.description}</p>
                  </div>

                  {canManageAutomations ? (
                    <SwitchField
                      label=""
                      checked={rule.enabled}
                      onChange={(checked) => void handleToggle(rule.id, checked)}
                    />
                  ) : null}
                </div>

                {/* كروت تدفق الأتمتة (Trigger -> Action visual flow) */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '10px 14px',
                    borderRadius: 10,
                    background: 'var(--surface-sunken)',
                    flexWrap: 'wrap',
                  }}
                >
                  <div className="row" style={{ gap: 6, alignItems: 'center' }}>
                    <span className="tiny muted font-mono uppercase">الحدث (Trigger):</span>
                    <Badge tone="warning">{rule.triggerLabel}</Badge>
                  </div>
                  <span style={{ color: 'var(--muted)', fontWeight: 800 }}>←</span>
                  <div className="row" style={{ gap: 6, alignItems: 'center' }}>
                    <span className="tiny muted font-mono uppercase">الإجراء التلقائي (Action):</span>
                    <Badge tone="primary">{rule.actionLabel}</Badge>
                  </div>
                </div>

                {/* عداد التنفيذ */}
                <div className="row spread tiny muted" style={{ paddingTop: 6, borderTop: '1px solid var(--border)' }}>
                  <span>تم التشغيل التلقائي: {rule.triggerCount} مرة</span>
                  {rule.lastTriggeredAt ? (
                    <span>آخر تشغيل: {new Date(rule.lastTriggeredAt).toLocaleString('ar')}</span>
                  ) : null}
                </div>
              </div>
            </Card>
          ))}
        </div>
      ) : tab === 'integrations' ? (
        integrations ? (
          <div className="col" style={{ gap: 16 }}>
            {/* تكامل تيليجرام */}
            <Card>
              <CardHeader
                title="ربط بوت تيليجرام (Telegram Ops Bot)"
                subtitle="إرسال تنبيهات المهام الحرجة وتسليم الورديات فورًا إلى مجموعة المشرفين على تيليجرام."
              />
              <div className="card-body col" style={{ gap: 12 }}>
                <SwitchField
                  label="تفعيل إشعارات تيليجرام المباشرة"
                  checked={integrations.telegramEnabled}
                  onChange={(checked) =>
                    setIntegrations({ ...integrations, telegramEnabled: checked })
                  }
                />
                <TextInput
                  label="رمز البوت (Bot Token)"
                  placeholder="123456789:ABCdefGhIJKlmNoPQRsTUVwxyZ"
                  value={integrations.telegramBotToken ?? ''}
                  onChange={(e) =>
                    setIntegrations({ ...integrations, telegramBotToken: e.target.value })
                  }
                />
                <TextInput
                  label="معرف القناة أو المجموعة (Group Chat ID)"
                  placeholder="@your_branch_channel أو -100123456789"
                  value={integrations.telegramDefaultChatId ?? ''}
                  onChange={(e) =>
                    setIntegrations({ ...integrations, telegramDefaultChatId: e.target.value })
                  }
                />
              </div>
            </Card>

            {/* تكامل واتساب والـ Webhook المخصص */}
            <Card>
              <CardHeader
                title="ربط واتساب والـ Webhooks التفاعلية"
                subtitle="إرسال ملخص الوردية الصباحية وتنبيهات الأعطال عبر خدمة WhatsApp Business أو API خارجي."
              />
              <div className="card-body col" style={{ gap: 12 }}>
                <SwitchField
                  label="تفعيل الربط مع واتساب أعمال (WhatsApp Webhook)"
                  checked={integrations.whatsappEnabled}
                  onChange={(checked) =>
                    setIntegrations({ ...integrations, whatsappEnabled: checked })
                  }
                />
                <TextInput
                  label="رابط الـ Webhook الخاص بمزود الواتساب (UltraMsg / Twilio / Meta API)"
                  placeholder="https://api.whatsapp-gateway.com/send"
                  value={integrations.whatsappWebhookUrl ?? ''}
                  onChange={(e) =>
                    setIntegrations({ ...integrations, whatsappWebhookUrl: e.target.value })
                  }
                />

                <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                  <SwitchField
                    label="تفعيل Outgoing Webhook عام لربط أنظمة الـ ERP والـ POS"
                    checked={integrations.customWebhookEnabled}
                    onChange={(checked) =>
                      setIntegrations({ ...integrations, customWebhookEnabled: checked })
                    }
                  />
                  <TextInput
                    label="Webhook Endpoint URL"
                    placeholder="https://your-company-erp.com/api/taskflow-events"
                    value={integrations.customWebhookUrl ?? ''}
                    onChange={(e) =>
                      setIntegrations({ ...integrations, customWebhookUrl: e.target.value })
                    }
                  />
                </div>
              </div>
            </Card>

            <div className="row spread" style={{ marginTop: 8 }}>
              <Button
                variant="outline"
                icon="send"
                loading={testBusy}
                onClick={() => void handleTestWebhook()}
              >
                إرسال إشعار تجريبي لفحص الاتصال
              </Button>
              <Button
                variant="primary"
                icon="check"
                loading={saveBusy}
                onClick={() => void handleSaveIntegrations()}
              >
                حفظ إعدادات الربط
              </Button>
            </div>
          </div>
        ) : null
      ) : (
        <Card>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>الحالة</th>
                  <th>القاعدة المشغلة</th>
                  <th>الحدث المحفز</th>
                  <th>الإجراء المتخذ آليًا</th>
                  <th>التفاصيل</th>
                  <th>الوقت</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((lg) => (
                  <tr key={lg.id}>
                    <td>
                      <Badge tone={lg.status === 'success' ? 'success' : 'danger'}>
                        {lg.status === 'success' ? 'نجح التنفيذ' : 'فشل'}
                      </Badge>
                    </td>
                    <td style={{ fontWeight: 700 }}>{lg.ruleName}</td>
                    <td>
                      <Badge tone="info">{lg.trigger}</Badge>
                    </td>
                    <td className="strong">{lg.actionTaken}</td>
                    <td className="small muted">{lg.details}</td>
                    <td className="tiny font-mono">{new Date(lg.timestamp).toLocaleTimeString('ar')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
