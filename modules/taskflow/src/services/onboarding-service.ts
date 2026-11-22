/**
 * خدمة التأهيل والتدريب السريع للموظفين الجدد (Micro-Learning & Employee Onboarding).
 * توفر مسارات تدريبية تفاعلية مدعومة باختبارات سريعة قبل استلام مهام الوردية.
 */


export interface OnboardingQuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctOptionIndex: number;
}

export interface OnboardingModule {
  id: string;
  title: string;
  durationMinutes: number;
  summary: string;
  guidePoints: string[];
  quiz: OnboardingQuizQuestion[];
}

export interface OnboardingTrack {
  id: string;
  companyId: string;
  roleTarget: string; // e.g. كاشير، باريستا، مشرف
  title: string;
  description: string;
  modules: OnboardingModule[];
  createdAt: string;
}

export interface EmployeeOnboardingProgress {
  membershipId: string;
  trackId: string;
  completedModuleIds: string[];
  quizScores: Record<string, number>; // moduleId -> score%
  certified: boolean;
  certifiedAt?: string;
}

const ONBOARDING_TRACKS_KEY = 'taskflow_onboarding_tracks:';
const ONBOARDING_PROGRESS_KEY = 'taskflow_onboarding_progress:';

export function defaultInitialTracks(companyId: string): OnboardingTrack[] {
  return [
    {
      id: 'trk-cashier',
      companyId,
      roleTarget: 'كاشير / خدمة العملاء',
      title: 'برنامج تأهيل الكاشير وخدمة العملاء',
      description: 'أساسيات بدء الوردية، فحص الصندوق النقدي، التعامل مع المدفوعات، وإغلاق اليومية بدقة.',
      createdAt: '2026-01-01',
      modules: [
        {
          id: 'mod-1',
          title: 'استلام الصندوق النقدي وعد العهدة',
          durationMinutes: 4,
          summary: 'التحقق من صحة المبلغ الافتتاحي وتأكيد استلام أجهزة الدفع الإلكتروني.',
          guidePoints: [
            'عد العهدة النقدية في مكان غير مكشوف للعملاء ومطابقتها مع الرقم المسجل.',
            'التأكد من توفر ورق الفواتير الاحتياطي قبل فتح الكاشير للعملاء.',
            'فحص عمل شبكة نقاط البيع وطباعة عملية تجريبية سريعة.',
          ],
          quiz: [
            {
              id: 'q1',
              question: 'أين يجب عد العهدة النقدية الافتتاحية؟',
              options: ['أمام العملاء في الطابور', 'في منطقة آمنة وغير مكشوفة', 'بعد انتهاء الوردية فقط'],
              correctOptionIndex: 1,
            },
            {
              id: 'q2',
              question: 'ما هو أول إجراء عند وجود نقص في العهدة الافتتاحية؟',
              options: ['تجاهله والبدء بالبيع', 'إبلاغ مشرف الوردية فورًا قبل تسجيل الدخول', 'تعويضه من جيبك الشخصي'],
              correctOptionIndex: 1,
            },
          ],
        },
        {
          id: 'mod-2',
          title: 'معايير الترحيب بالعميل والسرعة في المحاسبة',
          durationMinutes: 3,
          summary: 'قواعد الترحيب، السؤال عن برامج الولاء، وتجنب طوابير الانتظار.',
          guidePoints: [
            'الابتسامة والترحيب بالعميل بعبارة المنشأة المعتمدة خلال 3 ثوانٍ.',
            'تمرير المنتجات والمسح الضوئي بلباقة وسرعة.',
            'تسليم الفاتورة وشكر العميل وتمني يوم سعيد له.',
          ],
          quiz: [
            {
              id: 'q3',
              question: 'ما المدة المثالية لبدء الترحيب بالعميل عند وصوله للكاشير؟',
              options: ['خلال أول 3 ثوانٍ', 'بعد إنهاء المحاسبة فقط', 'حين يسأل العميل أولاً'],
              correctOptionIndex: 0,
            },
          ],
        },
      ],
    },
    {
      id: 'trk-hygiene',
      companyId,
      roleTarget: 'جميع موظفي التشغيل والتحضير',
      title: 'دليل سلامة الغذاء والنظافة والهايجين',
      description: 'اشتراطات غسيل الأيدي، النطاقات الحرارية الآمنة للأغذية، وفصل الأغذية لمنع التلوث التبادلي.',
      createdAt: '2026-01-01',
      modules: [
        {
          id: 'mod-3',
          title: 'بروتوكول غسيل الأيدي وارتداء القفازات',
          durationMinutes: 3,
          summary: 'الطريقة الصحيحة لغسيل الأيدي لمدة 20 ثانية وتبديل القفازات بانتظام.',
          guidePoints: [
            'غسيل الأيدي بالماء الدافئ والصابون لمدة لا تقل عن 20 ثانية.',
            'تبديل القفازات بعد كل مهمة تنظيف أو ملامسة للنفايات أو كل ساعتين.',
            'يمنع استخدام الهاتف أثناء ارتداء قفازات التعامل مع الأطعمة.',
          ],
          quiz: [
            {
              id: 'q4',
              question: 'ما هو الوقت القياسي المعتمد لغسيل الأيدي بالصابون؟',
              options: ['5 ثوانٍ', '20 ثانية على الأقل', 'دقيقة كاملة مع كحول فقط'],
              correctOptionIndex: 1,
            },
          ],
        },
      ],
    },
  ];
}

export async function listOnboardingTracks(companyId: string): Promise<OnboardingTrack[]> {
  try {
    const raw = localStorage.getItem(`${ONBOARDING_TRACKS_KEY}${companyId}`);
    if (raw) return JSON.parse(raw);
  } catch {}
  const defaults = defaultInitialTracks(companyId);
  try {
    localStorage.setItem(`${ONBOARDING_TRACKS_KEY}${companyId}`, JSON.stringify(defaults));
  } catch {}
  return defaults;
}

export async function getEmployeeProgress(companyId: string, membershipId: string): Promise<EmployeeOnboardingProgress> {
  const key = `${ONBOARDING_PROGRESS_KEY}${companyId}:${membershipId}`;
  try {
    const raw = localStorage.getItem(key);
    if (raw) return JSON.parse(raw);
  } catch {}

  const initial: EmployeeOnboardingProgress = {
    membershipId,
    trackId: 'trk-cashier',
    completedModuleIds: [],
    quizScores: {},
    certified: false,
  };
  return initial;
}

export async function completeModuleQuiz(
  companyId: string,
  membershipId: string,
  _trackId: string,
  moduleId: string,
  score: number,
  allModuleIds: string[],
): Promise<EmployeeOnboardingProgress> {
  const current = await getEmployeeProgress(companyId, membershipId);
  if (!current.completedModuleIds.includes(moduleId)) {
    current.completedModuleIds.push(moduleId);
  }
  current.quizScores[moduleId] = score;

  const allCompleted = allModuleIds.every((id) => current.completedModuleIds.includes(id));
  if (allCompleted) {
    current.certified = true;
    current.certifiedAt = new Date().toISOString();
  }

  const key = `${ONBOARDING_PROGRESS_KEY}${companyId}:${membershipId}`;
  try {
    localStorage.setItem(key, JSON.stringify(current));
  } catch {}
  return current;
}
