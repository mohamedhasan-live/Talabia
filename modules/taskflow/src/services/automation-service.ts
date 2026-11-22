/**
 * محرك الأتمتة المعتمد على الأحداث وتكامل القنوات (Event-Driven Automations & Integrations Engine).
 * ينفذ مهام وإجراءات تفاعلية تلقائية فور وقوع أحداث تشغيلية، ويدعم ربط تيليجرام وواتساب وWebhooks.
 */


export type AutomationTrigger =
  | 'shift_handover_urgent'
  | 'task_overdue_critical'
  | 'ai_inspection_warning'
  | 'task_completed_proof';

export type AutomationAction =
  | 'create_maintenance_task'
  | 'escalate_notification'
  | 'dispatch_telegram_alert'
  | 'dispatch_webhook';

export interface AutomationRule {
  id: string;
  companyId: string;
  name: string;
  description: string;
  enabled: boolean;
  trigger: AutomationTrigger;
  triggerLabel: string;
  action: AutomationAction;
  actionLabel: string;
  config: {
    targetRoleOrUser?: string;
    taskTitleTemplate?: string;
    webhookUrl?: string;
    telegramChatId?: string;
  };
  triggerCount: number;
  lastTriggeredAt?: string;
}

export interface AutomationExecutionLog {
  id: string;
  ruleId: string;
  ruleName: string;
  trigger: AutomationTrigger;
  actionTaken: string;
  details: string;
  timestamp: string;
  status: 'success' | 'failed';
}

export interface IntegrationSettings {
  telegramBotToken?: string;
  telegramDefaultChatId?: string;
  telegramEnabled: boolean;
  whatsappWebhookUrl?: string;
  whatsappEnabled: boolean;
  customWebhookUrl?: string;
  customWebhookSecret?: string;
  customWebhookEnabled: boolean;
}

const AUTOMATION_RULES_KEY = 'taskflow_automations:';
const AUTOMATION_LOGS_KEY = 'taskflow_automation_logs:';
const INTEGRATIONS_KEY = 'taskflow_integrations:';

export function defaultInitialAutomations(companyId: string): AutomationRule[] {
  return [
    {
      id: 'rule-1',
      companyId,
      name: 'إنشاء تذكرة صيانة تلقائية عند وجود عطل حرج في تسليم الوردية',
      description: 'إذا سجّل مسؤول الوردية عطلاً أو مشكلة حرجة، يتم فوراً فتح مهمة صيانة عاجلة وإسنادها للمسؤول.',
      enabled: true,
      trigger: 'shift_handover_urgent',
      triggerLabel: 'تسجيل مشكلة حرجة في تسليم الوردية',
      action: 'create_maintenance_task',
      actionLabel: 'إنشاء مهمة صيانة عاجلة تلقائيًا',
      config: {
        taskTitleTemplate: 'صيانة طارئة: معالجة عطل تقرير تسليم الوردية',
      },
      triggerCount: 8,
      lastTriggeredAt: new Date(Date.now() - 3600000 * 5).toISOString(),
    },
    {
      id: 'rule-2',
      companyId,
      name: 'تصعيد فوري للمشرف عند تأخر مهمة ذات أولوية قصوى',
      description: 'يرسل إشعار تنبيه عالي الأولوية للمشرف العام في حال تجاوز موعد مهمة حرجة.',
      enabled: true,
      trigger: 'task_overdue_critical',
      triggerLabel: 'تأخر مهمة حرجة عن موعد استحقاقها',
      action: 'escalate_notification',
      actionLabel: 'تصعيد إشعار فوري لمشرف الفرع',
      config: {},
      triggerCount: 14,
      lastTriggeredAt: new Date(Date.now() - 3600000 * 24).toISOString(),
    },
    {
      id: 'rule-3',
      companyId,
      name: 'إرسال تنبيه في مجموعة تيليجرام / واتساب عند اكتمال جولة التفتيش',
      description: 'بث ملخص الجولة ونسبة المطابقة إلى قناة الإدارة التشغيلية لحظيًا.',
      enabled: false,
      trigger: 'task_completed_proof',
      triggerLabel: 'اكتمال مهمة معتمدة بإثبات مصور',
      action: 'dispatch_telegram_alert',
      actionLabel: 'إرسال تنبيه فوري عبر بوت تيليجرام / واتساب',
      config: {
        telegramChatId: '@taskflow_ops_alerts',
      },
      triggerCount: 0,
    },
  ];
}

export async function listAutomationRules(companyId: string): Promise<AutomationRule[]> {
  try {
    const raw = localStorage.getItem(`${AUTOMATION_RULES_KEY}${companyId}`);
    if (raw) return JSON.parse(raw);
  } catch {}
  const defaults = defaultInitialAutomations(companyId);
  try {
    localStorage.setItem(`${AUTOMATION_RULES_KEY}${companyId}`, JSON.stringify(defaults));
  } catch {}
  return defaults;
}

export function saveAutomationRules(companyId: string, rules: AutomationRule[]): void {
  try {
    localStorage.setItem(`${AUTOMATION_RULES_KEY}${companyId}`, JSON.stringify(rules));
  } catch {}
}

export async function toggleAutomationRule(companyId: string, ruleId: string, enabled: boolean): Promise<AutomationRule[]> {
  const rules = await listAutomationRules(companyId);
  const target = rules.find((r) => r.id === ruleId);
  if (target) {
    target.enabled = enabled;
    saveAutomationRules(companyId, rules);
  }
  return rules;
}

export async function listAutomationLogs(companyId: string): Promise<AutomationExecutionLog[]> {
  try {
    const raw = localStorage.getItem(`${AUTOMATION_LOGS_KEY}${companyId}`);
    if (raw) return JSON.parse(raw);
  } catch {}
  return [
    {
      id: 'log-1',
      ruleId: 'rule-1',
      ruleName: 'إنشاء تذكرة صيانة تلقائية',
      trigger: 'shift_handover_urgent',
      actionTaken: 'إنشاء مهمة: صيانة طارئة لوحدة التبريد',
      details: 'تم رصد ملاحظة: تسريب مياه أسفل ثلاجة العرض -> تم توليد مهمة وإسنادها لمسؤول الصيانة بنجاح.',
      timestamp: new Date(Date.now() - 3600000 * 5).toISOString(),
      status: 'success',
    },
    {
      id: 'log-2',
      ruleId: 'rule-2',
      ruleName: 'تصعيد فوري للمشرف',
      trigger: 'task_overdue_critical',
      actionTaken: 'إشعار تصعيد',
      details: 'تأخرت مهمة قياس درجات الحرارة الصباحية -> تم إرسال تنبيه للمشرف المناوب.',
      timestamp: new Date(Date.now() - 3600000 * 24).toISOString(),
      status: 'success',
    },
  ];
}

export async function getIntegrationSettings(companyId: string): Promise<IntegrationSettings> {
  try {
    const raw = localStorage.getItem(`${INTEGRATIONS_KEY}${companyId}`);
    if (raw) return JSON.parse(raw);
  } catch {}
  return {
    telegramEnabled: false,
    telegramBotToken: '',
    telegramDefaultChatId: '',
    whatsappEnabled: false,
    whatsappWebhookUrl: '',
    customWebhookEnabled: false,
    customWebhookUrl: '',
    customWebhookSecret: '',
  };
}

export async function saveIntegrationSettings(companyId: string, settings: IntegrationSettings): Promise<void> {
  try {
    localStorage.setItem(`${INTEGRATIONS_KEY}${companyId}`, JSON.stringify(settings));
  } catch {}
}
