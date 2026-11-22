/**
 * خدمة إدارة الأصول والمعدات التشغيلية وجواز الجهاز (Asset & Equipment Passport).
 * تتيح توليد رموز QR ملصقة على المعدات، وسجل الصيانة الوقائية، والإبلاغ السريع عن الأعطال.
 */

import type { DataGateway } from '@/data/types';

export type AssetCategory = 'refrigeration' | 'cooking_prep' | 'pos_it' | 'hvac_cooling' | 'general_facility';
export type AssetStatus = 'operational' | 'needs_maintenance' | 'out_of_order';

export interface AssetMaintenanceLog {
  id: string;
  date: string;
  technicianName: string;
  actionTaken: string;
  cost?: number;
  nextScheduledDate?: string;
}

export interface OperationalAsset {
  id: string;
  companyId: string;
  branchId: string | null;
  tagCode: string; // e.g. TF-FR-01
  name: string; // e.g. ثلاجة العرض الرئيسية
  category: AssetCategory;
  modelNumber?: string;
  serialNumber?: string;
  locationInStore?: string; // e.g. صالة البيع - الواجهة
  status: AssetStatus;
  installationDate?: string;
  warrantyExpiryDate?: string;
  operatingManualNotes?: string;
  qrCodeData: string;
  maintenanceLogs: AssetMaintenanceLog[];
  createdAt: string;
  updatedAt: string;
}

const ASSET_STORAGE_PREFIX = 'taskflow_assets:';

function getCompanyAssetsKey(companyId: string): string {
  return `${ASSET_STORAGE_PREFIX}${companyId}`;
}

export function defaultInitialAssets(companyId: string, branchId: string | null): OperationalAsset[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'ast-1',
      companyId,
      branchId,
      tagCode: 'AST-REF-01',
      name: 'ثلاجة الألبان والعصائر المفتوحة',
      category: 'refrigeration',
      modelNumber: 'CoolMaster Pro-500',
      serialNumber: 'SN-99482-B',
      locationInStore: 'الممر 2 - صالة العرض',
      status: 'operational',
      installationDate: '2025-01-10',
      warrantyExpiryDate: '2027-01-10',
      operatingManualNotes: 'يجب تنظيف فلاتر المكثف أسبوعياً، وضبط المؤشر بين 2°C إلى 4°C.',
      qrCodeData: `https://taskflow.app/asset/ast-1?tag=AST-REF-01`,
      maintenanceLogs: [
        {
          id: 'log-1',
          date: '2026-09-15',
          technicianName: 'م. أحمد الشامي (شركة الصيانة)',
          actionTaken: 'فحص غاز التبريد وتنظيف المراوح الخلفية',
          nextScheduledDate: '2026-12-15',
        },
      ],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ast-2',
      companyId,
      branchId,
      tagCode: 'AST-OVEN-01',
      name: 'فرن المخبوزات الحراري السريع',
      category: 'cooking_prep',
      modelNumber: 'BakePro Convection 4T',
      serialNumber: 'BK-10294-X',
      locationInStore: 'منطقة التحضير والمطبخ',
      status: 'operational',
      installationDate: '2025-02-01',
      operatingManualNotes: 'يُحظر استخدام الكيماويات الحارقة لتنظيف الزجاج، يُشطف بماء فاتر وقطعة ناعمة.',
      qrCodeData: `https://taskflow.app/asset/ast-2?tag=AST-OVEN-01`,
      maintenanceLogs: [
        {
          id: 'log-2',
          date: '2026-08-20',
          technicianName: 'سعيد التميمي',
          actionTaken: 'معايرة درجات الحرارة وتغيير عازل الباب المطاطي',
        },
      ],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ast-3',
      companyId,
      branchId,
      tagCode: 'AST-POS-01',
      name: 'نقطة البيع الرئيسية وطابعة الفواتير',
      category: 'pos_it',
      modelNumber: 'TouchStation T10',
      serialNumber: 'POS-88310',
      locationInStore: 'الكاشير رقم 1',
      status: 'operational',
      operatingManualNotes: 'إعادة تشغيل الجهاز يومياً مع بداية الوردية الصباحية لضمان سرعة معالجة المدفوعات.',
      qrCodeData: `https://taskflow.app/asset/ast-3?tag=AST-POS-01`,
      maintenanceLogs: [],
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export async function listAssets(
  _gateway: DataGateway,
  companyId: string,
): Promise<OperationalAsset[]> {
  try {
    const raw = localStorage.getItem(getCompanyAssetsKey(companyId));
    if (raw) {
      return JSON.parse(raw);
    }
  } catch {
    // fallback
  }

  // إذا لم تكن موجودة، نهيئ أصولاً نموذجية للمنشأة
  const defaults = defaultInitialAssets(companyId, null);
  saveAssetsLocally(companyId, defaults);
  return defaults;
}

export function saveAssetsLocally(companyId: string, assets: OperationalAsset[]): void {
  try {
    localStorage.setItem(getCompanyAssetsKey(companyId), JSON.stringify(assets));
  } catch {
    // ignore
  }
}

export async function createAsset(
  gateway: DataGateway,
  companyId: string,
  assetInput: Omit<OperationalAsset, 'id' | 'companyId' | 'qrCodeData' | 'maintenanceLogs' | 'createdAt' | 'updatedAt'>,
): Promise<OperationalAsset> {
  const assets = await listAssets(gateway, companyId);
  const now = new Date().toISOString();
  const id = `ast-${Date.now()}`;
  const newAsset: OperationalAsset = {
    ...assetInput,
    id,
    companyId,
    qrCodeData: `https://taskflow.app/asset/${id}?tag=${encodeURIComponent(assetInput.tagCode)}`,
    maintenanceLogs: [],
    createdAt: now,
    updatedAt: now,
  };

  assets.unshift(newAsset);
  saveAssetsLocally(companyId, assets);
  return newAsset;
}

export async function updateAssetStatus(
  gateway: DataGateway,
  companyId: string,
  assetId: string,
  status: AssetStatus,
  actionNote?: string,
  technicianName = 'فني الصيانة',
): Promise<OperationalAsset | null> {
  const assets = await listAssets(gateway, companyId);
  const target = assets.find((a) => a.id === assetId);
  if (!target) return null;

  target.status = status;
  target.updatedAt = new Date().toISOString();

  if (actionNote) {
    target.maintenanceLogs.unshift({
      id: `log-${Date.now()}`,
      date: new Date().toISOString().slice(0, 10),
      technicianName,
      actionTaken: actionNote,
    });
  }

  saveAssetsLocally(companyId, assets);
  return target;
}
