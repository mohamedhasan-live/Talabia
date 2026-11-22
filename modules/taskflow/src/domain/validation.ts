/**
 * مخططات التحقق من المدخلات (zod).
 *
 * تُستخدم في الواجهة للتحقق الفوري، وفي الخدمات قبل الكتابة، وفي الاختبارات.
 * قاعدة: التحقق هنا ليس بديلًا عن قيود قاعدة البيانات؛ كل قيد مهم له مقابل
 * في schema SQL (NOT NULL / CHECK / UNIQUE / FK).
 */

import { z } from 'zod';

export const localDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'صيغة التاريخ يجب أن تكون YYYY-MM-DD');

export const localTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'صيغة الوقت يجب أن تكون HH:mm');

export const timeZoneSchema = z
  .string()
  .min(3)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }, 'منطقة زمنية غير معروفة');

export const hexColorSchema = z.string().regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, 'لون غير صالح');

export const uuidSchema = z.string().uuid('معرّف غير صالح');

/* ------------------------------- الشركات ------------------------------- */

export const companyLimitsSchema = z.object({
  maxBrands: z.number().int().positive().nullable(),
  maxBranches: z.number().int().positive().nullable(),
  maxMembers: z.number().int().positive().nullable(),
  maxStorageBytes: z.number().int().positive().nullable(),
});

export const companyInputSchema = z.object({
  name: z.string().trim().min(2, 'اسم المنشأة قصير جدًا').max(120),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9][a-z0-9-]*$/, 'المعرّف يقبل الأحرف اللاتينية الصغيرة والأرقام والشرطة'),
  timeZone: timeZoneSchema,
  locale: z.string().min(2).max(10),
  currency: z.string().max(8).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  limits: companyLimitsSchema.partial().optional(),
});

export type CompanyInput = z.infer<typeof companyInputSchema>;

/* --------------------------- البراندات والفروع --------------------------- */

export const brandInputSchema = z.object({
  name: z.string().trim().min(1, 'اسم البراند مطلوب').max(120),
  code: z
    .string()
    .trim()
    .min(1, 'رمز البراند مطلوب')
    .max(30)
    .regex(/^[A-Za-z0-9_-]+$/, 'الرمز يقبل الأحرف والأرقام والشرطة فقط'),
  description: z.string().max(500).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  logoAttachmentId: uuidSchema.nullable().optional(),
});

export const branchInputSchema = z.object({
  name: z.string().trim().min(1, 'اسم الفرع مطلوب').max(120),
  code: z
    .string()
    .trim()
    .min(1, 'رمز الفرع مطلوب')
    .max(30)
    .regex(/^[A-Za-z0-9_-]+$/, 'الرمز يقبل الأحرف والأرقام والشرطة فقط'),
  brandId: uuidSchema.nullable().optional(),
  address: z.string().max(300).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  timeZone: timeZoneSchema.nullable().optional(),
  logoAttachmentId: uuidSchema.nullable().optional(),
  inheritBrandLogo: z.boolean().optional(),
  additionalBrandIds: z.array(uuidSchema).max(50).optional(),
});

/* ------------------------------- المستخدمون ------------------------------- */

export const membershipInputSchema = z.object({
  userId: uuidSchema,
  employeeNo: z.string().trim().max(40).nullable().optional(),
  jobTitle: z.string().trim().max(80).nullable().optional(),
  primaryBranchId: uuidSchema.nullable().optional(),
  roleIds: z.array(uuidSchema).min(1, 'اختر دورًا واحدًا على الأقل'),
  workingDays: z.array(z.number().int().min(0).max(6)).max(7),
});

export const roleInputSchema = z.object({
  name: z.string().trim().min(2, 'اسم المنصب قصير جدًا').max(80),
  key: z
    .string()
    .trim()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9][a-z0-9_]*$/, 'المفتاح يقبل الأحرف اللاتينية الصغيرة والأرقام والشرطة السفلية'),
  description: z.string().max(300).nullable().optional(),
  priority: z.number().int().min(0).max(1000),
  supervisesRoleIds: z.array(uuidSchema).optional(),
  permissions: z.array(z.string().min(3)),
  scopes: z.array(
    z.object({
      scopeType: z.enum(['company', 'brand', 'branch', 'supervised', 'self', 'all_platform']),
      targetId: uuidSchema.nullable(),
    }),
  ),
});

export const supervisionInputSchema = z.object({
  supervisorMembershipIds: z.array(uuidSchema).min(1, 'اختر مشرفًا واحدًا على الأقل'),
  subordinateMembershipIds: z.array(uuidSchema).min(1, 'اختر شخصًا واحدًا على الأقل'),
  canViewTasks: z.boolean(),
  canAssignTasks: z.boolean(),
  canApproveTasks: z.boolean(),
  canViewReports: z.boolean(),
  note: z.string().max(300).nullable().optional(),
});

/* --------------------------------- المهام --------------------------------- */

export const recurrenceRuleSchema = z.object({
  frequency: z.enum([
    'once',
    'daily',
    'weekly',
    'interval_days',
    'interval_weeks',
    'monthly_day',
    'custom',
    'flexible',
  ]),
  weekdays: z.array(z.number().int().min(0).max(6)).max(7),
  interval: z.number().int().min(1).max(365),
  monthDay: z.number().int().min(1).max(31).nullable(),
  excludeDates: z.array(localDateSchema).max(200),
  untilDate: localDateSchema.nullable(),
  maxOccurrences: z.number().int().min(1).max(1000).nullable(),
  windows: z.array(z.object({
    weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7),
    startTime: localTimeSchema,
    endTime: localTimeSchema,
    intervalMinutes: z.number().int().min(1).max(1440),
  })).max(100).optional(),
});

export const assigneeScopeSchema = z.object({
  branchIds: z.array(uuidSchema).max(500),
  brandIds: z.array(uuidSchema).max(500),
  membershipIds: z.array(uuidSchema).max(2000),
  includeSupervised: z.boolean(),
});

export const taskInputSchema = z
  .object({
    title: z.string().trim().min(2, 'عنوان المهمة مطلوب').max(200),
    description: z.string().max(4000).nullable().optional(),
    instructions: z.string().max(4000).nullable().optional(),
    categoryId: uuidSchema,
    taskType: z.enum(['personal', 'operational', 'administrative']),
    priority: z.enum(['low', 'normal', 'high', 'urgent']),
    brandId: uuidSchema.nullable().optional(),
    branchId: uuidSchema.nullable().optional(),
    startAt: z.string().datetime({ offset: true }),
    dueAt: z.string().datetime({ offset: true }).nullable().optional(),
    assignmentMode: z.enum(['single', 'multi', 'group', 'scope']),
    completionRule: z.enum(['each', 'any', 'each_with_approval', 'any_with_approval']),
    requiresProof: z.boolean(),
    requiresApproval: z.boolean(),
    approverMembershipId: uuidSchema.nullable().optional(),
    isPersonal: z.boolean(),
    visibility: z.enum(['private', 'assignees', 'company']),
    assigneeScope: assigneeScopeSchema,
    steps: z
      .array(z.object({ title: z.string().trim().min(1).max(200), sortOrder: z.number().int().min(0) }))
      .max(50)
      .optional(),
  })
  .superRefine((value, ctx) => {
    if (value.assignmentMode !== 'scope' && value.assigneeScope.membershipIds.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['assigneeScope', 'membershipIds'],
        message: 'اختر مسؤولًا واحدًا على الأقل',
      });
    }
    if (value.requiresApproval && !value.approverMembershipId) {
      // مسموح: يُشتق المعتمد من التسلسل الإداري عند الحفظ
    }
    if (value.dueAt && new Date(value.dueAt).getTime() < new Date(value.startAt).getTime()) {
      ctx.addIssue({
        code: 'custom',
        path: ['dueAt'],
        message: 'الموعد النهائي قبل وقت البدء',
      });
    }
    if (value.taskType === 'personal' && value.assignmentMode === 'scope') {
      ctx.addIssue({
        code: 'custom',
        path: ['assignmentMode'],
        message: 'المهمة الشخصية لا تُسند إلى نطاق كامل',
      });
    }
  });

export type TaskInput = z.infer<typeof taskInputSchema>;

export const taskTemplateInputSchema = z
  .object({
    title: z.string().trim().min(2).max(200),
    description: z.string().max(4000).nullable().optional(),
    instructions: z.string().max(4000).nullable().optional(),
    categoryId: uuidSchema,
    taskType: z.enum(['personal', 'operational', 'administrative']),
    priority: z.enum(['low', 'normal', 'high', 'urgent']),
    brandId: uuidSchema.nullable().optional(),
    branchId: uuidSchema.nullable().optional(),
    recurrence: recurrenceRuleSchema,
    startDate: localDateSchema,
    startTime: localTimeSchema,
    durationMinutes: z.number().int().min(5).max(24 * 60),
    timeZone: timeZoneSchema,
    assignmentMode: z.enum(['single', 'multi', 'group', 'scope']),
    completionRule: z.enum(['each', 'any', 'each_with_approval', 'any_with_approval']),
    requiresProof: z.boolean(),
    requiresApproval: z.boolean(),
    approverMembershipId: uuidSchema.nullable().optional(),
    isPersonal: z.boolean(),
    visibility: z.enum(['private', 'assignees', 'company']),
    assigneeScope: assigneeScopeSchema,
    generateThroughDate: localDateSchema,
  })
  .superRefine((value, ctx) => {
    if (value.recurrence.frequency !== 'once' && value.recurrence.weekdays.length === 0) {
      const needsWeekdays =
        value.recurrence.frequency === 'weekly' || value.recurrence.frequency === 'interval_weeks';
      if (needsWeekdays) {
        ctx.addIssue({
          code: 'custom',
          path: ['recurrence', 'weekdays'],
          message: 'اختر أيام الأسبوع',
        });
      }
    }
    if (value.recurrence.frequency === 'flexible' && !value.recurrence.windows?.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['recurrence', 'windows'],
        message: 'أضف فترة واحدة على الأقل للجدول المرن',
      });
    }
  });

export type TaskTemplateInput = z.infer<typeof taskTemplateInputSchema>;

export const categoryInputSchema = z.object({
  name: z.string().trim().min(1, 'اسم الفئة مطلوب').max(80),
  key: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .regex(/^[a-z0-9][a-z0-9_]*$/, 'المفتاح يقبل أحرفًا لاتينية صغيرة وأرقامًا وشرطة سفلية'),
  kind: z.enum(['work', 'personal', 'other']),
  color: hexColorSchema.nullable().optional(),
  icon: z.string().max(40).nullable().optional(),
  description: z.string().max(300).nullable().optional(),
  sortOrder: z.number().int().min(0).max(999),
});

/* -------------------------------- المرفقات -------------------------------- */

export const retentionPolicySchema = z.object({
  mode: z.enum(['indefinite', 'by_age']),
  days: z.number().int().min(1).max(3650).nullable(),
  imagesOnly: z.boolean(),
  completedTasksOnly: z.boolean(),
}).superRefine((value, ctx) => {
  if (value.mode === 'by_age' && !value.days) {
    ctx.addIssue({ code: 'custom', path: ['days'], message: 'حدد مدة الاحتفاظ بالأيام' });
  }
});

export const themeSchema = z.object({
  primary: hexColorSchema,
  accent: hexColorSchema,
  radius: z.enum(['sm', 'md', 'lg']),
  mode: z.enum(['light', 'dark', 'system']),
  fontFamily: z.string().min(3).max(200),
  logoAttachmentId: uuidSchema.nullable(),
});

export const notificationPolicySchema = z.object({
  dueSoonLeadMinutes: z.number().int().min(0).max(10080),
  overdueEnabled: z.boolean(),
  escalateToSupervisor: z.boolean(),
  escalateAfterHours: z.number().int().min(1).max(720),
  maxEscalationLevels: z.number().int().min(0).max(10),
});

export const approvalPolicySchema = z.object({
  defaultRequiresApproval: z.boolean(),
  allowSelfApproval: z.boolean(),
  autoApproveAfterHours: z.number().int().min(1).max(8760).nullable(),
});

/* ------------------------------ التهيئة الأولية ------------------------------ */

export const bootstrapInputSchema = z.object({
  bootstrapToken: z.string().min(16, 'رمز التهيئة قصير جدًا'),
  email: z.string().email('بريد إلكتروني غير صالح'),
  fullName: z.string().trim().min(2, 'الاسم مطلوب').max(120),
  password: z
    .string()
    .min(10, 'كلمة المرور يجب أن تكون 10 أحرف على الأقل')
    .max(200)
    .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), 'أضف حرفًا ورقمًا على الأقل'),
});

export type BootstrapInput = z.infer<typeof bootstrapInputSchema>;

/* ------------------------------ تغيير كلمة المرور ---------------------------- */

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'أدخل كلمة المرور الحالية'),
  newPassword: z
    .string()
    .min(10, 'كلمة المرور يجب أن تكون 10 أحرف على الأقل')
    .max(200)
    .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), 'أضف حرفًا ورقمًا على الأقل'),
});

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

/** تحويل أخطاء zod إلى خريطة حقول → رسائل بالعربية. */
export function zodFieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '_';
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}
