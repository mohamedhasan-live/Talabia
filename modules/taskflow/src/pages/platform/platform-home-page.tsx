import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/app/auth';
import { usePlatformBranding } from '@/app/platform-branding';
import { Badge, Button, Card, CardHeader, PageHeader } from '@/components/ui';
import { Icon } from '@/components/Icons';

export function PlatformHomePage() {
  const { snapshot, can } = useAuth();
  const { branding } = usePlatformBranding();
  const navigate = useNavigate();

  const companies = snapshot?.companies ?? [];
  const activeCompanies = companies.filter((company) => company.status === 'active').length;
  const disabledCompanies = companies.filter((company) => company.status !== 'active').length;
  const canManageCompanies = Boolean(snapshot?.isPlatformOwner || can('platform.company.manage'));
  const canManagePlatform = Boolean(snapshot?.isPlatformOwner || can('platform.settings.manage'));

  return (
    <div className="page">
      <PageHeader
        title="لوحة المنصة"
        subtitle="مساحة مستقلة لإدارة المنصة والمنشآت المسجلة فيها. إعدادات كل منشأة وفروعها وأعضاؤها لا تظهر هنا."
        actions={
          canManageCompanies ? (
            <Button variant="primary" icon="building" onClick={() => navigate('/platform/companies')}>
              إدارة المنشآت
            </Button>
          ) : undefined
        }
      />

      <div className="detail-grid">
        <Card>
          <CardHeader title="نطاق المنصة" />
          <div className="card-body col" style={{ gap: 12 }}>
            <div>
              <div className="strong">{branding.productName}</div>
              <p className="hint" style={{ margin: '6px 0 0' }}>
                {branding.eyebrow}
              </p>
            </div>
            <div className="row wrap" style={{ gap: 8 }}>
              <Badge tone="success">{activeCompanies} منشأة نشطة</Badge>
              <Badge tone="muted">{disabledCompanies} غير نشطة</Badge>
              <Badge tone="primary">{snapshot?.memberships.length ?? 0} عضوية لك</Badge>
            </div>
            <p className="small muted" style={{ margin: 0 }}>
              ملكية المنصة لا تمنح وصولًا تلقائيًا إلى بيانات منشأة. الدخول إلى مساحة المنشأة يتطلب
              عضوية نشطة فيها.
            </p>
          </div>
        </Card>

        <Card>
          <CardHeader title="الوصول السريع" />
          <div className="card-body col" style={{ gap: 10 }}>
            {canManageCompanies ? (
              <Button icon="building" onClick={() => navigate('/platform/companies')}>
                المنشآت وإنشاء منشأة جديدة
              </Button>
            ) : null}
            {canManagePlatform ? (
              <Button icon="settings" onClick={() => navigate('/platform/settings')}>
                إعدادات المنصة وهوية الدخول
              </Button>
            ) : null}
            {snapshot?.isPlatformOwner ? (
              <Button icon="users" onClick={() => navigate('/platform/members')}>
                إدارة أعضاء المنصة وصلاحياتهم
              </Button>
            ) : null}
            {(snapshot?.isPlatformOwner || can('platform.audit.view')) ? (
              <Button icon="book" onClick={() => navigate('/platform/activity')}>
                سجل نشاط المنصة والاحتفاظ
              </Button>
            ) : null}
            <Button icon="user" onClick={() => navigate('/platform/profile')}>
              الملف الشخصي والعضويات
            </Button>
            <Button icon="settings" onClick={() => navigate('/platform/preferences')}>
              إعدادات الحساب والجهاز
            </Button>
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader title="حدود الفصل بين المساحات" />
        <div className="card-body col" style={{ gap: 14 }}>
          <div className="row" style={{ alignItems: 'flex-start', gap: 10 }}>
            <Icon name="shield" size={18} />
            <div className="grow">
              <div className="strong small">المنصة</div>
              <div className="tiny muted">
                إدارة المنشآت، هوية صفحة الدخول، وإعدادات المنصة العامة. لا تعرض مهام المنشآت أو
                أعضاءها.
              </div>
            </div>
          </div>
          <div className="row" style={{ alignItems: 'flex-start', gap: 10 }}>
            <Icon name="building" size={18} />
            <div className="grow">
              <div className="strong small">المنشأة</div>
              <div className="tiny muted">
                إعدادات المنشأة، الأعضاء والأدوار، المهام والتقارير، والعلامات التجارية. كل منشأة
                معزولة بصلاحياتها وبياناتها.
              </div>
            </div>
          </div>
          <div className="row" style={{ alignItems: 'flex-start', gap: 10 }}>
            <Icon name="branch" size={18} />
            <div className="grow">
              <div className="strong small">الفروع</div>
              <div className="tiny muted">
                داخل كل منشأة قسم مستقل للفروع: إضافة فرع وتعديله وربطه بالعلامة، مع ربط الأعضاء
                بالفرع الأساسي.
              </div>
            </div>
          </div>
          <div className="row" style={{ alignItems: 'flex-start', gap: 10 }}>
            <Icon name="user" size={18} />
            <div className="grow">
              <div className="strong small">الحساب الشخصي</div>
              <div className="tiny muted">
                الملف الشخصي، الصورة، الأمان، وتفضيلات الجهاز. لا تظهر هنا تفضيلات المهام الخاصة
                بالمنشآت.
              </div>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}
