import { BrandIcon } from '@/components/BrandIcon';
import { DeveloperCredit } from '@/components/DeveloperCredit';
import { Icon } from '@/components/Icons';
import { Badge, Card, PageHeader } from '@/components/ui';
import { APP_VERSION } from '@/app/app-version';

export function AboutPage() {
  return (
    <div className="page">
      <PageHeader
        title="عن التطبيق"
        subtitle="نبذة شاملة عن منصة TaskFlow ورؤيتها في تنظيم العمليات الميدانية"
      />

      <div className="col" style={{ gap: 24, maxWidth: 960, margin: '0 auto' }}>
        {/* الكرت التعريفي الرئيسي */}
        <Card>
          <div
            className="card-body col"
            style={{
              padding: '36px 28px',
              alignItems: 'center',
              textAlign: 'center',
              gap: 16,
              background: 'radial-gradient(ellipse at top, color-mix(in srgb, var(--primary) 12%, transparent), transparent 70%)',
            }}
          >
            <div
              style={{
                width: 88,
                height: 88,
                borderRadius: 24,
                background: 'linear-gradient(135deg, color-mix(in srgb, var(--primary) 22%, transparent), color-mix(in srgb, var(--surface) 90%, transparent))',
                border: '1px solid color-mix(in srgb, var(--primary) 35%, transparent)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 8px 32px -8px color-mix(in srgb, var(--primary) 40%, transparent)',
              }}
            >
              <BrandIcon size={56} />
            </div>

            <div className="col" style={{ gap: 6, alignItems: 'center' }}>
              <div className="row" style={{ gap: 10, alignItems: 'center' }}>
                <h1 style={{ fontSize: 28, fontWeight: 800, margin: 0, letterSpacing: '-0.02em' }}>
                  TaskFlow
                </h1>
                <Badge tone="primary">v{APP_VERSION}</Badge>
              </div>
              <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--primary)' }}>
                تنظيم أوضح · إنجاز أسرع · رقابة تشغيلية متكاملة
              </div>
            </div>

            {/* وصف قصير للتطبيق */}
            <p
              style={{
                maxWidth: 720,
                fontSize: 15,
                lineHeight: 1.8,
                color: 'var(--text-2)',
                margin: 0,
              }}
            >
              <strong>TaskFlow</strong> هي منصة سحابية متقدمة ومصممة خصيصاً لإدارة وتنظيم العمليات اليومية والمهام الميدانية في المتاجر، المطاعم، الفروع، والمؤسسات التشغيلية. تدمج المنصة بين الرقابة اللحظية على الأداء، التوثيق الميداني المعتمد بالصور والمرفقات، الفحص الذكي لدرجات الحرارة والنظافة عبر الذكاء الاصطناعي (AI)، تسليم الورديات دون فقد للمعلومات، تحفيز الكوادر بلوحات الصدارة والتنافسية، وأتمتة التنبيهات الفورية عبر تيليجرام وواتساب لضمان أعلى معايير الجودة والامتثال في كل فرع.
            </p>
          </div>
        </Card>

        {/* المزايا والأركان الأساسية */}
        <div className="col" style={{ gap: 14 }}>
          <h2 style={{ fontSize: 18, fontWeight: 700, margin: 0, color: 'var(--text)' }}>
            ركائز المنصة ومميزاتها الرئيسية
          </h2>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
              gap: 16,
            }}
          >
            <Card>
              <div className="card-body col" style={{ gap: 10, padding: 20 }}>
                <div className="row" style={{ gap: 10, alignItems: 'center' }}>
                  <span style={{ color: 'var(--primary)' }}>
                    <Icon name="check-circle" size={22} />
                  </span>
                  <strong style={{ fontSize: 15 }}>إدارة وتكليف المهام</strong>
                </div>
                <p className="small muted" style={{ lineHeight: 1.6, margin: 0 }}>
                  توزيع المهام بوضوح حسب الفروع والأدوار، مع قوالب دورية متكررة، ومسارات اعتماد محكمة تضمن جودة التنفيذ الميداني.
                </p>
              </div>
            </Card>

            <Card>
              <div className="card-body col" style={{ gap: 10, padding: 20 }}>
                <div className="row" style={{ gap: 10, alignItems: 'center' }}>
                  <span style={{ color: 'var(--primary)' }}>
                    <Icon name="sparkles" size={22} />
                  </span>
                  <strong style={{ fontSize: 15 }}>فحص الذكاء الاصطناعي (AI)</strong>
                </div>
                <p className="small muted" style={{ lineHeight: 1.6, margin: 0 }}>
                  تحليل الصور الملتقطة وقراءة شاشات الثلاجات وأجهزة التبريد بالـ OCR آلياً، والتأكد من مطابقة شروط النظافة والسلامة.
                </p>
              </div>
            </Card>

            <Card>
              <div className="card-body col" style={{ gap: 10, padding: 20 }}>
                <div className="row" style={{ gap: 10, alignItems: 'center' }}>
                  <span style={{ color: 'var(--primary)' }}>
                    <Icon name="award" size={22} />
                  </span>
                  <strong style={{ fontSize: 15 }}>التنافسية ولوحة الصدارة</strong>
                </div>
                <p className="small muted" style={{ lineHeight: 1.6, margin: 0 }}>
                  نظام نقاط تشغيلي محفز، دوري ترتيب الفروع، وأوسمة استثنائية (بطل السرعة، حارس الجودة، ومنقذ الوردية).
                </p>
              </div>
            </Card>

            <Card>
              <div className="card-body col" style={{ gap: 10, padding: 20 }}>
                <div className="row" style={{ gap: 10, alignItems: 'center' }}>
                  <span style={{ color: 'var(--primary)' }}>
                    <Icon name="layers" size={22} />
                  </span>
                  <strong style={{ fontSize: 15 }}>جواز الأصول وباركود QR</strong>
                </div>
                <p className="small muted" style={{ lineHeight: 1.6, margin: 0 }}>
                  سجل رقمي لكل معدة وآلة، بطاقات QR جاهزة للطباعة، وسجل صيانة وقائية وإبلاغ فوري عن الأعطال الميدانية.
                </p>
              </div>
            </Card>

            <Card>
              <div className="card-body col" style={{ gap: 10, padding: 20 }}>
                <div className="row" style={{ gap: 10, alignItems: 'center' }}>
                  <span style={{ color: 'var(--primary)' }}>
                    <Icon name="book" size={22} />
                  </span>
                  <strong style={{ fontSize: 15 }}>التأهيل والتدريب السريع</strong>
                </div>
                <p className="small muted" style={{ lineHeight: 1.6, margin: 0 }}>
                  مسارات تدريبية مصغرة (3-5 دقائق) قبل بدء الشفت، مع اختبارات تفاعلية فورية وشهادات إلكترونية للموظفين.
                </p>
              </div>
            </Card>

            <Card>
              <div className="card-body col" style={{ gap: 10, padding: 20 }}>
                <div className="row" style={{ gap: 10, alignItems: 'center' }}>
                  <span style={{ color: 'var(--primary)' }}>
                    <Icon name="zap" size={22} />
                  </span>
                  <strong style={{ fontSize: 15 }}>محرك الأتمتة والتكاملات</strong>
                </div>
                <p className="small muted" style={{ lineHeight: 1.6, margin: 0 }}>
                  تدفقات تفاعلية آلية عند حدوث الأعطال أو تأخر المهام، مع تكامل مباشر مع قنوات تيليجرام وواتساب وWebhooks.
                </p>
              </div>
            </Card>
          </div>
        </div>

        {/* كرت التوقيع وحقوق الملكية الفكرية */}
        <Card>
          <div
            className="card-body col"
            style={{
              padding: '28px 24px',
              alignItems: 'center',
              textAlign: 'center',
              gap: 14,
            }}
          >
            <div
              style={{
                width: 48,
                height: 48,
                borderRadius: '50%',
                background: 'color-mix(in srgb, var(--primary) 14%, transparent)',
                color: 'var(--primary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Icon name="shield" size={24} />
            </div>

            <div style={{ fontSize: 13, fontWeight: 700, letterSpacing: '0.05em', color: 'var(--muted)', textTransform: 'uppercase' }}>
              حقوق الملكية الفكرية والتطوير
            </div>

            <DeveloperCredit />
          </div>
        </Card>
      </div>
    </div>
  );
}
