import type { Instant, LocalDate, LocalTime, TimeZone, UUID } from './ids';
import type { PermissionKey } from './permissions';

/* =============================================================================
 * 1) الهوية والمنصة
 * ========================================================================== */

export type ProfileStatus = 'active' | 'suspended' | 'invited';

/** مرآة لبيانات المستخدم في نظام المصادقة. المعرّف يأتي من مزوّد المصادقة. */
export interface Profile {
  id: UUID;
  email: string;
  fullName: string;
  fullNameEn?: string | null;
  phone: string | null;
  avatarAttachmentId: UUID | null;
  /** صورة شخصية مصغّرة (data URL) تُعرض للأعضاء وفق سياسات القراءة. */
  avatarDataUrl: string | null;
  locale: string;
  status: ProfileStatus;
  lastSeenAt: Instant | null;
  createdAt: Instant;
  updatedAt: Instant;
}

/** ملف عرض مستقل داخل منشأة واحدة، ولا يشارك بيانات ملف الحساب العالمي. */
export interface MembershipProfile {
  /** يساوي membershipId لتسهيل الوصول إلى الملف النشط. */
  id: UUID;
  membershipId: UUID;
  userId: UUID;
  companyId: UUID;
  fullName: string;
  fullNameEn?: string | null;
  phone: string | null;
  avatarDataUrl: string | null;
  createdAt: Instant;
  updatedAt: Instant;
}

/** تفويض إداري مستقل على مستوى المنصة، دون إنشاء عضوية في أي منشأة. */
export interface PlatformMember {
  id: UUID;
  userId: UUID;
  roleName?: string;
  status: 'active' | 'suspended';
  createdBy: UUID | null;
  createdAt: Instant;
  updatedAt: Instant;
}

export interface PlatformMemberPermission {
  id: UUID;
  userId: UUID;
  permissionKey: PermissionKey;
}

/**
 * مالك المنصة. لا يُستنتج من أي قيمة في الواجهة، بل من وجود صف فعّال
 * في جدول مفروض بسياسات RLS خاصة، ولا يمكن إضافته إلا بإجراء محمي.
 */
export interface PlatformOwner {
  /** يساوي userId — موجود لتوحيد التعامل مع المخزن */
  id: UUID;
  userId: UUID;
  grantedBy: UUID | null;
  grantedAt: Instant;
  revokedAt: Instant | null;
  note: string | null;
}

export interface PlatformSettings {
  key: string;
  value: unknown;
  updatedAt: Instant;
  updatedBy: UUID | null;
}

/* =============================================================================
 * 2) الشركات والبراندات والفروع
 * ========================================================================== */

export type EntityStatus = 'active' | 'disabled' | 'archived';

export interface Company {
  id: UUID;
  name: string;
  nameEn?: string | null;
  slug: string;
  status: EntityStatus;
  timeZone: TimeZone;
  locale: string;
  currency: string | null;
  /** رقم التواصل الخاص بالمنشأة، مستقل عن أرقام ملفات الأعضاء. */
  phone: string | null;
  logoAttachmentId: UUID | null;
  settings: Record<string, unknown>;
  /** حدود تشغيلية قابلة للتوسع، لا أرقام ثابتة في الكود */
  limits: CompanyLimits;
  createdBy: UUID | null;
  createdAt: Instant;
  updatedAt: Instant;
  deletedAt: Instant | null;
  deletedBy?: UUID | null;
  deletedReason?: string | null;
}

export interface CompanyLimits {
  maxBrands: number | null;
  maxBranches: number | null;
  maxMembers: number | null;
  maxStorageBytes: number | null;
}

export interface Brand {
  id: UUID;
  companyId: UUID;
  name: string;
  nameEn?: string | null;
  code: string;
  description: string | null;
  /** رقم التواصل الخاص بالعلامة، مستقل عن المنشأة وفروعها. */
  phone: string | null;
  logoAttachmentId: UUID | null;
  status: EntityStatus;
  settings: Record<string, unknown>;
  sortOrder: number;
  createdAt: Instant;
  updatedAt: Instant;
  deletedAt: Instant | null;
  deletedBy?: UUID | null;
  deletedReason?: string | null;
}

export interface Branch {
  id: UUID;
  companyId: UUID;
  /** قد يكون الفرع مشتركًا بين عدة براندات فيُترك فارغًا ويُربط في brand_branches */
  brandId: UUID | null;
  name: string;
  nameEn?: string | null;
  code: string;
  address: string | null;
  /** رقم التواصل الخاص بالفرع. */
  phone: string | null;
  timeZone: TimeZone | null;
  logoAttachmentId: UUID | null;
  /** عند التفعيل يعرض الفرع صورة العلامة المحددة بدل صورته الخاصة. */
  inheritBrandLogo: boolean;
  status: EntityStatus;
  settings: Record<string, unknown>;
  createdAt: Instant;
  updatedAt: Instant;
  deletedAt: Instant | null;
  deletedBy?: UUID | null;
  deletedReason?: string | null;
}

/** ربط مرن: فرع واحد يمكن أن يخدم أكثر من براند، وبراند بأكثر من فرع. */
export interface BrandBranchLink {
  id: UUID;
  companyId: UUID;
  brandId: UUID;
  branchId: UUID;
  isPrimary: boolean;
  createdAt: Instant;
}

/* =============================================================================
 * 3) العضويات والأدوار والصلاحيات ونطاقات الوصول
 * ========================================================================== */

export type MembershipStatus = 'active' | 'invited' | 'suspended' | 'ended';

/** عضوية المستخدم في شركة معيّنة. */
export interface Membership {
  id: UUID;
  companyId: UUID;
  userId: UUID;
  employeeNo: string | null;
  jobTitle: string | null;
  status: MembershipStatus;
  isCompanyOwner: boolean;
  primaryBranchId: UUID | null;
  /** جدول العمل: أيام الأسبوع 0=الأحد .. 6=السبت */
  workingDays: number[];
  joinedAt: Instant | null;
  endedAt: Instant | null;
  createdAt: Instant;
  updatedAt: Instant;
  /** حذف منطقي لعضوية الموظف داخل المنشأة؛ لا يمس الحساب ولا عضوياته الأخرى. */
  deletedAt?: Instant | null;
  deletedBy?: UUID | null;
  deletedReason?: string | null;
  /** نطاق الحذف الذي بادر به المستخدم (فرع/علامة/منشأة). */
  deletedScopeType?: 'company' | 'brand' | 'branch' | null;
  deletedScopeId?: UUID | null;
}

/**
 * ارتباط تنظيمي بين الموظف وفرع أو علامة. يُحذف ويُستعاد مستقلًا عن العضوية
 * وعن بقية الارتباطات، ويُستخدم لتحديد «محذوفات الموظفين» داخل كل نطاق.
 */
export interface MembershipPlacement {
  id: UUID;
  companyId: UUID;
  membershipId: UUID;
  scopeType: 'branch' | 'brand';
  scopeId: UUID;
  isPrimary: boolean;
  createdAt: Instant;
  deletedAt: Instant | null;
  deletedBy: UUID | null;
  deletedReason: string | null;
}

export type OrgEntityType = 'company' | 'brand' | 'branch' | 'membership' | 'placement';
export type OrgLifecycleAction = 'suspend' | 'activate' | 'delete' | 'restore' | 'purge';

/** دور (منصب). companyId = null تعني دورًا على مستوى المنصة (قالب). */
export interface Role {
  id: UUID;
  companyId: UUID | null;
  key: string;
  name: string;
  nameEn?: string | null;
  description: string | null;
  /** الأدوار التي يجوز للأعضاء بهذا الدور الإشراف عليها. */
  supervisesRoleIds?: UUID[];
  /** قيمة ترتيب تنازلي تُستخدم عند تعارض القواعد: الأقل = الأقوى */
  priority: number;
  isSystem: boolean;
  isPlatformRole: boolean;
  createdAt: Instant;
  updatedAt: Instant;
  deletedAt: Instant | null;
}

export interface RolePermission {
  /** يُولَّد تلقائيًا؛ المفتاح الفريد الفعلي هو (roleId, permissionKey) */
  id: string;
  roleId: UUID;
  permissionKey: PermissionKey;
}

export type ScopeType = 'company' | 'brand' | 'branch' | 'supervised' | 'self' | 'all_platform';

/**
 * نطاق وصول مرتبط بدور. targetId يُحدَّد لـ brand/branch.
 * 'supervised' تعني: كل من يشرف عليه صاحب العضوية عبر supervision_relations.
 * 'self' تعني: العضوية نفسها فقط.
 */
export interface RoleScope {
  id: UUID;
  roleId: UUID;
  scopeType: ScopeType;
  targetId: UUID | null;
}

export interface MembershipRole {
  id: UUID;
  membershipId: UUID;
  roleId: UUID;
  assignedBy: UUID | null;
  assignedAt: Instant;
  expiresAt: Instant | null;
}

/**
 * منح نطاق وصول مباشر لعضوية (خارج الأدوار)، مثل منح HR مراقبة مدراء فروع
 * محددين. المنح يقتصر على التوسيع داخل حدود الشركة ولا يمنح صلاحيات جديدة.
 */
export interface MembershipAccessGrant {
  id: UUID;
  companyId: UUID;
  membershipId: UUID;
  scopeType: Exclude<ScopeType, 'all_platform'>;
  targetId: UUID | null;
  note: string | null;
  grantedBy: UUID | null;
  grantedAt: Instant;
  revokedAt: Instant | null;
}

/**
 * علاقة إشراف إدارية قابلة للتخصيص. لا تُحدَّث بالحذف بل بـ revokedAt/endedAt
 * للحفاظ على التسلسل التاريخي.
 */
export interface SupervisionRelation {
  id: UUID;
  companyId: UUID;
  supervisorMembershipId: UUID;
  subordinateMembershipId: UUID;
  canViewTasks: boolean;
  canAssignTasks: boolean;
  canApproveTasks: boolean;
  canViewReports: boolean;
  startsAt: Instant;
  endsAt: Instant | null;
  createdBy: UUID | null;
  createdAt: Instant;
  note: string | null;
}

/* =============================================================================
 * 4) فئات المهام
 * ========================================================================== */

export type CategoryKind = 'work' | 'personal' | 'other';

export interface TaskCategory {
  id: UUID;
  companyId: UUID;
  key: string;
  name: string;
  nameEn?: string | null;
  description: string | null;
  kind: CategoryKind;
  color: string | null;
  icon: string | null;
  isSystem: boolean;
  sortOrder: number;
  status: EntityStatus;
  createdAt: Instant;
  updatedAt: Instant;
}

/* =============================================================================
 * 5) المهام: القوالب، السجلات، الإسناد، الخطوات، الحالات
 * ========================================================================== */

export type TaskType = 'personal' | 'operational' | 'administrative';
export type TaskPriority = 'low' | 'normal' | 'high' | 'urgent';

/**
 * حالة المهمة الأساسية. حالة الاعتماد منفصلة تمامًا لتجنّب الالتباس بين
 * "أُنجزت" و"تم اعتمادها".
 */
export type TaskStatus = 'scheduled' | 'pending' | 'in_progress' | 'completed' | 'cancelled';

export type ApprovalState = 'not_required' | 'pending' | 'approved' | 'returned';

/** قاعدة الإنجاز للمهام الجماعية. */
export type CompletionRule = 'each' | 'any' | 'each_with_approval' | 'any_with_approval';

export type AssignmentMode = 'single' | 'multi' | 'group' | 'scope';

export type TaskVisibility = 'private' | 'assignees' | 'company';

/** بيانات التكرار تُخزَّن كـ jsonb في القالب أو المهمة. */
export type RecurrenceFrequency =
  | 'once'
  | 'daily'
  | 'weekly'
  | 'interval_days'
  | 'interval_weeks'
  | 'monthly_day'
  | 'custom'
  | 'flexible';

export interface RecurrenceWindow {
  weekdays: number[];
  startTime: LocalTime;
  endTime: LocalTime;
  intervalMinutes: number;
}

export interface RecurrenceRule {
  frequency: RecurrenceFrequency;
  /** لأيام الأسبوع: 0=الأحد .. 6=السبت */
  weekdays: number[];
  interval: number;
  /** يوم الشهر 1..31 */
  monthDay: number | null;
  /** تواريخ استثناء محلية YYYY-MM-DD */
  excludeDates: LocalDate[];
  /** نهاية التكرار (تاريخ محلي) أو null للاستمرار */
  untilDate: LocalDate | null;
  /** عدد مرات التكرار كحد أقصى أو null للاستمرار */
  maxOccurrences: number | null;
  windows?: RecurrenceWindow[];
}

export interface TaskTemplate {
  id: UUID;
  companyId: UUID;
  brandId: UUID | null;
  branchId: UUID | null;
  categoryId: UUID;
  title: string;
  titleEn?: string | null;
  description: string | null;
  instructions: string | null;
  taskType: TaskType;
  priority: TaskPriority;
  recurrence: RecurrenceRule;
  /** تاريخ أول موعد محلي YYYY-MM-DD */
  startDate: LocalDate;
  /** وقت البدء المحلي لكل موعد */
  startTime: LocalTime;
  /** مدة المهمة بالدقائق لحساب الموعد النهائي */
  durationMinutes: number;
  timeZone: TimeZone;
  assignmentMode: AssignmentMode;
  completionRule: CompletionRule;
  /** لقطة نطاق الإسناد التي يُولَّد بها كل موعد */
  assigneeScope: AssigneeScopeSnapshot;
  requiresProof: boolean;
  requiresApproval: boolean;
  approverMembershipId: UUID | null;
  isPersonal: boolean;
  visibility: TaskVisibility;
  status: EntityStatus;
  /** آخر تاريخ محلي تم توليد مواعيده */
  generatedThrough: LocalDate | null;
  createdByMembershipId: UUID | null;
  createdByUserId?: UUID | null;
  createdAt: Instant;
  updatedAt: Instant;
  deletedAt: Instant | null;
}

export interface TaskTemplateAssignee {
  id: UUID;
  templateId: UUID;
  membershipId: UUID | null;
  scopeType: ScopeType | null;
  scopeTargetId: UUID | null;
  assignedAt: Instant;
}

/** سجل تنفيذ (occurrence) لمهمة مستقلة أو مولّدة من قالب. */
export interface Task {
  id: UUID;
  companyId: UUID;
  brandId: UUID | null;
  branchId: UUID | null;
  categoryId: UUID;
  templateId: UUID | null;
  /** مفتاح منع التكرار: templateId:localDate أو uid للمهام المستقلة */
  occurrenceKey: string;
  title: string;
  titleEn?: string | null;
  description: string | null;
  instructions: string | null;
  taskType: TaskType;
  priority: TaskPriority;
  status: TaskStatus;
  approvalState: ApprovalState;
  assignmentMode: AssignmentMode;
  completionRule: CompletionRule;
  requiresProof: boolean;
  requiresApproval: boolean;
  approverMembershipId: UUID | null;
  createdByMembershipId: UUID | null;
  createdByUserId?: UUID | null;
  isPersonal: boolean;
  visibility: TaskVisibility;
  /** snapshot لنطاق الإسناد عند الإنشاء، لا يمنح صلاحية بحد ذاته */
  assigneeScope: AssigneeScopeSnapshot;
  startAt: Instant;
  dueAt: Instant | null;
  completedAt: Instant | null;
  approvedAt: Instant | null;
  approvedByMembershipId: UUID | null;
  returnedAt: Instant | null;
  returnedByMembershipId: UUID | null;
  returnedReason: string | null;
  cancelledAt: Instant | null;
  cancelledByMembershipId: UUID | null;
  localDate: LocalDate;
  timeZone: TimeZone;
  /** للتحكم في التعارض بتحديث متزامن */
  version: number;
  createdAt: Instant;
  updatedAt: Instant;
  deletedAt: Instant | null;
}

export interface AssigneeScopeSnapshot {
  branchIds: UUID[];
  brandIds: UUID[];
  membershipIds: UUID[];
  includeSupervised: boolean;
}

/** إسناد المهمة لعضو معين، مع الحفاظ على تاريخ التغيير. */
export interface TaskAssignee {
  id: UUID;
  taskId: UUID;
  membershipId: UUID;
  state: 'pending' | 'completed';
  assignedAt: Instant;
  assignedByMembershipId: UUID | null;
  unassignedAt: Instant | null;
  unassignedReason: string | null;
  completedAt: Instant | null;
  completedByMembershipId: UUID | null;
  proofNote: string | null;
}

export interface TaskStep {
  id: UUID;
  taskId: UUID;
  title: string;
  sortOrder: number;
  isDone: boolean;
  doneByMembershipId: UUID | null;
  doneAt: Instant | null;
}

export interface TaskStatusHistory {
  id: UUID;
  taskId: UUID;
  fromStatus: TaskStatus | null;
  toStatus: TaskStatus;
  fromApproval: ApprovalState | null;
  toApproval: ApprovalState;
  actorMembershipId: UUID | null;
  actorUserId: UUID | null;
  reason: string | null;
  createdAt: Instant;
}

/* =============================================================================
 * 6) المرفقات وسياسات الاحتفاظ
 * ========================================================================== */

export type AttachmentKind = 'image' | 'document' | 'note' | 'logo' | 'avatar';
export type UploadState = 'pending' | 'uploaded' | 'failed' | 'deleted';

export interface Attachment {
  id: UUID;
  companyId: UUID;
  taskId: UUID | null;
  taskAssigneeId: UUID | null;
  /** المسار داخل مساحة التخزين، يبدأ دائمًا بمعرّف الشركة */
  storagePath: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  kind: AttachmentKind;
  uploadState: UploadState;
  uploadedByUserId: UUID;
  /** بصمة لمنع الرفع المكرر لنفس الملف من نفس العميل */
  checksum: string | null;
  clientRef: string | null;
  retentionUntil: Instant | null;
  deletedAt: Instant | null;
  deletionId: UUID | null;
  createdAt: Instant;
  updatedAt: Instant;
}

export type DeletionMode = 'manual' | 'retention_policy';
export type DeletionStatus = 'pending' | 'in_progress' | 'completed' | 'failed';

export interface AttachmentDeletion {
  id: UUID;
  companyId: UUID;
  mode: DeletionMode;
  requestedByUserId: UUID;
  scope: Record<string, unknown>;
  filesCount: number;
  bytesFreed: number;
  status: DeletionStatus;
  errors: Array<{ attachmentId: UUID; message: string }>;
  startedAt: Instant | null;
  finishedAt: Instant | null;
  createdAt: Instant;
}

/* =============================================================================
 * 7) الإشعارات
 * ========================================================================== */

export type NotificationType =
  | 'task.assigned'
  | 'task.due_soon'
  | 'task.overdue'
  | 'task.completed'
  | 'task.awaiting_approval'
  | 'task.returned'
  | 'task.approved'
  | 'attachment.upload_failed'
  | 'sync.failed'
  | 'membership.added';

export interface AppNotification {
  id: UUID;
  companyId: UUID;
  recipientUserId: UUID;
  type: NotificationType;
  title: string;
  body: string | null;
  taskId: UUID | null;
  payload: Record<string, unknown>;
  readAt: Instant | null;
  createdAt: Instant;
}

export interface NotificationPreference {
  id: UUID;
  companyId: UUID;
  userId: UUID;
  type: NotificationType;
  inApp: boolean;
  browser: boolean;
  email: boolean;
  /** دقائق قبل الموعد النهائي لإرسال تذكير */
  leadMinutes: number | null;
}

/* =============================================================================
 * 8) الإعدادات والوحدات
 * ========================================================================== */

export type SettingsScope = 'platform' | 'company' | 'brand' | 'branch' | 'user';

export interface SettingRecord {
  id: UUID;
  scopeType: SettingsScope;
  scopeId: string;
  key: string;
  value: unknown;
  updatedBy: UUID | null;
  updatedAt: Instant;
}

export interface ThemeTokens {
  primary: string;
  accent: string;
  radius: 'sm' | 'md' | 'lg';
  mode: 'light' | 'dark' | 'system';
  fontFamily: string;
  logoAttachmentId: UUID | null;
  /** شعار مضمّن (data URL) يُستخدم في الواجهة وصفحة الدخول. */
  logoDataUrl?: string | null;
  /** حجم الخط الأساسي بالبكسل (14–20). */
  fontScale?: number;
  /** ألوان مخصّصة اختيارية؛ إن غابت تُستخدم ألوان الوضع الافتراضي. */
  backgroundLight?: string;
  backgroundDark?: string;
  surfaceLight?: string;
  surfaceDark?: string;
  textLight?: string;
  textDark?: string;
  /** نغمة الشريط الجانبي: بلون السطح، أو مصبوغ بالأساسي، أو داكن بالأساسي. */
  sidebarTone?: 'surface' | 'tinted' | 'primary';
  /** عمق الأسطح: ناعم بظلال، مسطّح، أو محدد بإطار واضح. */
  surfaceStyle?: 'soft' | 'flat' | 'outlined' | 'glass';
  /** خلفية التطبيق: سادة، تدرّج علوي، شبكة إضاءة خفيفة، أو تدرّج متعدد الألوان. */
  bgStyle?: 'plain' | 'gradient' | 'mesh' | 'spectrum';
  /** ألوان خلفية التدرّج المتعدد في الوضع الفاتح (2–4 ألوان). */
  gradientLight?: string[];
  /** ألوان خلفية التدرّج المتعدد في الوضع الداكن (2–4 ألوان). */
  gradientDark?: string[];
}

export interface CompanyModule {
  id: UUID;
  companyId: UUID;
  moduleKey: ModuleKey;
  enabled: boolean;
  settings: Record<string, unknown>;
  enabledAt: Instant | null;
  enabledBy: UUID | null;
}

export type ModuleKey = 'core_tasks' | 'reports' | 'attachments' | 'chat' | 'advanced_reports' | 'integrations';

/* =============================================================================
 * 9) سجل التدقيق
 * ========================================================================== */

export type AuditSeverity = 'info' | 'warning' | 'critical';

export interface AuditLog {
  id: UUID;
  companyId: UUID | null;
  actorUserId: UUID | null;
  actorMembershipId: UUID | null;
  action: string;
  entityType: string;
  entityId: string | null;
  before: unknown;
  after: unknown;
  severity: AuditSeverity;
  requestId: string | null;
  createdAt: Instant;
}
