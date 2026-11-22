import { useCallback, useEffect, useMemo, useState } from 'react';
import { useActor, useAuth } from '@/app/auth';
import { useToast } from '@/app/toast';
import { getCachedData, setCachedData, type StoreManualCachedData } from '@/app/data-cache';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorAlert,
  Field,
  IconButton,
  LoadingBlock,
  Modal,
  PageHeader,
  SearchInput,
  SelectInput,
  TextArea,
  TextInput,
} from '@/components/ui';
import { Icon } from '@/components/Icons';
import { formatDateTime } from '@/lib/format';
import type { Brand } from '@/domain/types';
import { attachmentUrl } from '@/services/attachment-service';
import { listBrands } from '@/services/org-service';
import {
  createDefaultSheet,
  createManualItem,
  createSpreadsheet,
  deleteManualItem,
  deleteSpreadsheet,
  exportSpreadsheetToCsv,
  exportSpreadsheetToXlsx,
  extractPdfContent,
  listManualItems,
  listSpreadsheets,
  parseExcelFile,
  updateManualItem,
  updateSpreadsheet,
  uploadOriginalDocumentFile,
  type CreateManualItemInput,
  type ManualItemCategory,
  type ManualItemRecord,
  type OpeningClosingChecklistItem,
  type ProductStorageData,
  type SpreadsheetDocument,
} from '@/services/store-manual-service';
import { SpreadsheetEditor } from '@/components/spreadsheet-editor';

function ManualAttachmentView({
  attachmentId,
  attachmentName,
  mimeType,
}: {
  attachmentId: string;
  attachmentName: string | null;
  mimeType: string | null;
}) {
  const { gateway } = useAuth();
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void attachmentUrl(gateway, attachmentId, 900)
      .then((signed) => {
        if (active) setUrl(signed);
      })
      .catch(() => {
        if (active) setUrl(null);
      });
    return () => {
      active = false;
    };
  }, [attachmentId, gateway]);

  if (!url) return null;

  if (mimeType?.startsWith('image/')) {
    return (
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        style={{ display: 'block', marginTop: 10 }}
        title="عرض الصورة بالحجم الكامل"
      >
        <img
          src={url}
          alt={attachmentName ?? 'مرفق الدليل التشغيلي'}
          style={{
            maxWidth: '100%',
            maxHeight: 280,
            borderRadius: 10,
            border: '1px solid var(--border)',
            objectFit: 'cover',
          }}
        />
      </a>
    );
  }

  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="btn btn-sm btn-outline"
      style={{ marginTop: 10, width: 'fit-content' }}
    >
      <Icon name="download" size={14} /> تنزيل المرفق: {attachmentName ?? 'ملف إرشادي'}
    </a>
  );
}

// عارض PDF منبثق
function PdfPreviewModal({
  open,
  onClose,
  attachmentId,
  title,
}: {
  open: boolean;
  onClose: () => void;
  attachmentId: string | null;
  title: string;
}) {
  const { gateway } = useAuth();
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!open || !attachmentId) return;
    setLoading(true);
    let active = true;
    void attachmentUrl(gateway, attachmentId, 1800)
      .then((signed) => {
        if (active) {
          setUrl(signed);
          setLoading(false);
        }
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, attachmentId, gateway]);

  if (!open) return null;

  return (
    <Modal open={open} onClose={onClose} title={`معاينة مستند PDF: ${title}`}>
      <div style={{ display: 'flex', flexDirection: 'column', height: '75vh', gap: 10 }}>
        {loading ? (
          <LoadingBlock label="جارٍ تحميل المستند..." />
        ) : url ? (
          <>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <a href={url} download={title} className="btn btn-sm btn-outline">
                <Icon name="download" size={14} /> تنزيل ملف PDF الأصلي
              </a>
            </div>
            <iframe
              src={url}
              title={title}
              style={{
                width: '100%',
                flex: 1,
                border: '1px solid var(--border)',
                borderRadius: 8,
              }}
            />
          </>
        ) : (
          <p className="muted">تعذّر إنشاء رابط المعاينة للملف</p>
        )}
      </div>
    </Modal>
  );
}

export function StoreManualPage() {
  const { gateway, snapshot, settings, canAny } = useAuth();
  const actor = useActor();
  const toast = useToast();
  const activeCompanyId = snapshot?.activeCompanyId;

  const cacheKey = activeCompanyId ? `store-manual:${activeCompanyId}` : '';
  const cached = cacheKey ? getCachedData<StoreManualCachedData>(cacheKey) : undefined;

  const [loading, setLoading] = useState<boolean>(() => !cached);
  const [error, setError] = useState<string | null>(null);

  const [brands, setBrands] = useState<Brand[]>(() => cached?.brands ?? []);
  const [manualItems, setManualItems] = useState<ManualItemRecord[]>(() => (cached?.manualItems as any) ?? []);
  const [spreadsheets, setSpreadsheets] = useState<SpreadsheetDocument[]>(() => (cached?.spreadsheets as any) ?? []);

  // التبويب النشط للنطاق: 'shared' (التشغيل المشترك) أو 'brand:<brandId>'
  const [activeTab, setActiveTab] = useState<string>('shared');

  // القسم التشغيلي المعروض:
  // 'opening_closing' | 'products_storage' | 'spreadsheet' | 'backup_articles'
  const [activeSection, setActiveSection] = useState<
    'opening_closing' | 'products_storage' | 'spreadsheet' | 'backup_articles'
  >('opening_closing');

  // تصفيات المواد الاحتياطية
  const [backupCategoryFilter, setBackupCategoryFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // نافذة محرر الجداول المتقدم
  const [editorDoc, setEditorDoc] = useState<SpreadsheetDocument | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);

  // استيراد PDF - خيارات التعامل مع الملف
  const [pdfPendingFile, setPdfPendingFile] = useState<File | null>(null);
  const [pdfOptionsModalOpen, setPdfOptionsModalOpen] = useState(false);
  const [pdfProcessing, setPdfProcessing] = useState(false);

  // عارض PDF الأصلي
  const [pdfViewer, setPdfViewer] = useState<{
    open: boolean;
    attachmentId: string | null;
    title: string;
  }>({ open: false, attachmentId: null, title: '' });

  // نافذة إضافة / تعديل بند فتح أو إغلاق
  const [openCloseModalOpen, setOpenCloseModalOpen] = useState(false);
  const [openCloseType, setOpenCloseType] = useState<'opening' | 'closing'>('opening');
  const [openCloseForm, setOpenCloseForm] = useState<{
    id?: string;
    title: string;
    details: string;
    timeWindow: string;
    isMandatory: boolean;
    roleTitle: string;
  }>({
    title: '',
    details: '',
    timeWindow: '',
    isMandatory: true,
    roleTitle: '',
  });

  // نافذة إضافة / تعديل منتج وتخزين
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProductItem, setEditingProductItem] = useState<ManualItemRecord | null>(null);
  const [productForm, setProductForm] = useState<{
    productName: string;
    sku: string;
    category: string;
    shelfLifeValue: number;
    shelfLifeUnit: 'hours' | 'days' | 'months';
    shelfLifeCondition: string;
    openedShelfLifeValue: number;
    openedShelfLifeUnit: 'hours' | 'days';
    openedShelfLifeCondition: string;
    storageMethod: 'ambient' | 'refrigerated' | 'frozen' | 'dry' | 'custom';
    temperatureRange: string;
    storageInstructions: string;
    handlingAlerts: string;
    file: File | null;
  }>({
    productName: '',
    sku: '',
    category: '',
    shelfLifeValue: 3,
    shelfLifeUnit: 'days',
    shelfLifeCondition: 'مبرد',
    openedShelfLifeValue: 24,
    openedShelfLifeUnit: 'hours',
    openedShelfLifeCondition: 'في الثلاجة مغطى',
    storageMethod: 'refrigerated',
    temperatureRange: '2°C إلى 5°C',
    storageInstructions: '',
    handlingAlerts: '',
    file: null,
  });

  // نافذة إضافة / تعديل مادة تشغيلية عامة (الاحتياطي)
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ManualItemRecord | null>(null);
  const [itemForm, setItemForm] = useState<CreateManualItemInput>({
    title: '',
    category: 'instruction',
    scope: 'shared',
    brandId: null,
    summary: '',
    content: '',
    status: 'active',
    sortOrder: 0,
    file: null,
  });
  const [savingItem, setSavingItem] = useState(false);

  // تأكيد الحذف
  const [deleteConfirm, setDeleteConfirm] = useState<{
    open: boolean;
    type: 'manual_item' | 'spreadsheet';
    id: string;
    title: string;
  }>({
    open: false,
    type: 'manual_item',
    id: '',
    title: '',
  });

  const isCompanyOwner = Boolean(
    snapshot?.memberships.some(
      (m) => m.companyId === activeCompanyId && m.isCompanyOwner,
    ),
  );
  const canManage =
    isCompanyOwner ||
    canAny([
      'company.manage',
      'company.settings.manage',
      'brand.manage',
      'task.template.manage',
    ]);

  const loadData = useCallback(async (isSilent = false) => {
    if (!activeCompanyId) return;
    const currentCached = cacheKey ? getCachedData<StoreManualCachedData>(cacheKey) : undefined;
    if (!isSilent && !currentCached) {
      setLoading(true);
    }
    setError(null);
    try {
      const [brandList, items, sheets] = await Promise.all([
        listBrands(gateway, activeCompanyId).catch(() => [] as Brand[]),
        listManualItems(gateway, activeCompanyId),
        listSpreadsheets(gateway, activeCompanyId),
      ]);
      setBrands(brandList.filter((b) => (b as { status?: string }).status !== 'archived'));
      setManualItems(items);
      setSpreadsheets(sheets);
      if (cacheKey) {
        setCachedData(cacheKey, { brands: brandList, manualItems: items, spreadsheets: sheets });
      }
    } catch (err: unknown) {
      if (!currentCached) {
        setError(err instanceof Error ? err.message : 'تعذّر تحميل بيانات الدليل التشغيلي');
      }
    } finally {
      setLoading(false);
    }
  }, [activeCompanyId, cacheKey, gateway]);

  useEffect(() => {
    const existing = cacheKey ? getCachedData<StoreManualCachedData>(cacheKey) : undefined;
    if (existing) {
      setBrands(existing.brands);
      setManualItems(existing.manualItems as any);
      setSpreadsheets(existing.spreadsheets as any);
      setLoading(false);
      void loadData(true);
    } else {
      void loadData(false);
    }
  }, [cacheKey, loadData]);

  // التحقق من ميزة التعطيل من الإعدادات
  if (settings && settings.operationalFeatures.manualEnabled === false) {
    return (
      <div className="page">
        <PageHeader
          title={
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Icon name="book" size={24} /> الدليل التشغيلي
            </span>
          }
        />
        <Card>
          <div
            className="col"
            style={{ padding: 48, alignItems: 'center', textAlign: 'center', gap: 14 }}
          >
            <span style={{ color: 'var(--muted)' }}>
              <Icon name="lock" size={44} />
            </span>
            <h2 style={{ fontSize: 20 }}>ميزة الدليل التشغيلي معطلة</h2>
            <p className="small muted" style={{ maxWidth: 440 }}>
              تم تعطيل تبويبة الدليل التشغيلي من إعدادات المنشأة. إذا كنت تملك صلاحية
              إدارة الإعدادات، يمكنك تفعيلها مجددًا من صفحة إعدادات المنشأة.
            </p>
          </div>
        </Card>
      </div>
    );
  }

  // تصفية المواد حسب البراند / النطاق
  const currentScopeFilteredItems = useMemo(() => {
    let list = manualItems;
    if (activeTab === 'shared') {
      list = list.filter((i) => i.scope === 'shared');
    } else if (activeTab.startsWith('brand:')) {
      const bId = activeTab.slice(6);
      list = list.filter((i) => i.scope === 'brand' && i.brandId === bId);
    }
    return list;
  }, [manualItems, activeTab]);

  // تصفية الجداول حسب البراند / النطاق
  const currentScopeSpreadsheets = useMemo(() => {
    let list = spreadsheets;
    if (activeTab === 'shared') {
      list = list.filter((s) => s.scope === 'shared');
    } else if (activeTab.startsWith('brand:')) {
      const bId = activeTab.slice(6);
      list = list.filter((s) => s.scope === 'brand' && s.brandId === bId);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(
        (s) =>
          s.title.toLowerCase().includes(q) ||
          (s.description && s.description.toLowerCase().includes(q)),
      );
    }
    return list;
  }, [spreadsheets, activeTab, searchQuery]);

  // بنود فتح وإغلاق الفرع
  const openCloseItems = useMemo(() => {
    let list = currentScopeFilteredItems.filter((i) => i.category === 'opening_closing');
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(
        (i) => i.title.toLowerCase().includes(q) || i.content.toLowerCase().includes(q),
      );
    }
    return list;
  }, [currentScopeFilteredItems, searchQuery]);

  const openingChecklist = useMemo(() => {
    return openCloseItems.filter((i) => i.summary === 'opening' || !i.summary);
  }, [openCloseItems]);

  const closingChecklist = useMemo(() => {
    return openCloseItems.filter((i) => i.summary === 'closing');
  }, [openCloseItems]);

  // منتجات الصلاحية والتخزين
  const productStorageItems = useMemo(() => {
    let list = currentScopeFilteredItems.filter((i) => i.category === 'products_storage');
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(
        (i) =>
          i.title.toLowerCase().includes(q) ||
          i.summary.toLowerCase().includes(q) ||
          i.content.toLowerCase().includes(q),
      );
    }
    return list;
  }, [currentScopeFilteredItems, searchQuery]);

  // المواد الاحتياطية (الوصفات والمعايير السابقة)
  const backupArticles = useMemo(() => {
    let list = currentScopeFilteredItems.filter(
      (i) => i.category !== 'opening_closing' && i.category !== 'products_storage',
    );
    if (backupCategoryFilter !== 'all') {
      list = list.filter((i) => i.category === backupCategoryFilter);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(
        (i) =>
          i.title.toLowerCase().includes(q) ||
          i.summary.toLowerCase().includes(q) ||
          i.content.toLowerCase().includes(q),
      );
    }
    return list;
  }, [currentScopeFilteredItems, backupCategoryFilter, searchQuery]);

  /* ============================================================================
   * معالجة محرر الجداول واستيراد Excel و PDF
   * ========================================================================== */

  // إنشاء جدول جديد من الصفر
  const handleCreateNewSpreadsheet = () => {
    const isBrand = activeTab.startsWith('brand:');
    const brandId = isBrand ? activeTab.slice(6) : null;
    const authorName =
      snapshot?.membershipProfile?.fullName || snapshot?.profile?.fullName || 'عضو مسؤول';

    const newDoc: SpreadsheetDocument = {
      id: '',
      companyId: activeCompanyId || '',
      title: 'جدول بيانات جديد',
      description: '',
      sheets: [createDefaultSheet('ورقة 1', 30, 12)],
      activeSheetIndex: 0,
      scope: isBrand ? 'brand' : 'shared',
      brandId,
      sourceType: 'manual',
      authorUserId: actor?.userId || '',
      authorName,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    setEditorDoc(newDoc);
    setEditorOpen(true);
  };

  // استيراد ملف Excel
  const handleUploadExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !actor) return;
    setLoading(true);
    try {
      // 1. رفع وتخزين ملف Excel الأصلي بدون تعديل
      const orig = await uploadOriginalDocumentFile(gateway, actor, file);

      // 2. تحليل الأوراق والخلايا والصيغ والدمج
      const parsed = await parseExcelFile(file);

      // 3. إنشاء سجل الجدول التفاعلي
      const isBrand = activeTab.startsWith('brand:');
      const authorName =
        snapshot?.membershipProfile?.fullName || snapshot?.profile?.fullName || 'عضو مسؤول';

      const docName = file.name.replace(/\.[^/.]+$/, '');
      const created = await createSpreadsheet(
        gateway,
        actor,
        {
          title: docName,
          description: `تم استيراد الملف الأصلي (${file.name}) بدقة عالية مع إمكانية التعديل والتصدير`,
          sheets: parsed.sheets,
          scope: isBrand ? 'brand' : 'shared',
          brandId: isBrand ? activeTab.slice(6) : null,
          sourceType: 'excel',
          originalAttachmentId: orig.id,
          originalFileName: file.name,
          originalFileType: 'xlsx',
        },
        authorName,
      );

      setSpreadsheets((prev) => [created, ...prev]);
      toast.success('تم استيراد ملف Excel بنجاح مع الاحتفاظ بالملف الأصلي');

      // فتح الجدول فوراً في المحرر
      setEditorDoc(created);
      setEditorOpen(true);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'تعذّر استيراد ملف Excel');
    } finally {
      setLoading(false);
      e.target.value = '';
    }
  };

  // بدء استيراد ملف PDF
  const handleSelectPdfFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPdfPendingFile(file);
    setPdfOptionsModalOpen(true);
    e.target.value = '';
  };

  // تنفيذ خيار استيراد PDF المختار
  const handleConfirmPdfOption = async (option: 'view_only' | 'extract_table' | 'both') => {
    if (!pdfPendingFile || !actor) return;
    setPdfProcessing(true);
    try {
      const file = pdfPendingFile;
      const isBrand = activeTab.startsWith('brand:');
      const authorName =
        snapshot?.membershipProfile?.fullName || snapshot?.profile?.fullName || 'عضو مسؤول';

      // 1. رفع وتخزين ملف PDF الأصلي كاملاً
      const orig = await uploadOriginalDocumentFile(gateway, actor, file);
      const docTitle = file.name.replace(/\.[^/.]+$/, '');

      if (option === 'view_only') {
        // الخيار الأول: حفظ كملف PDF أصلي للعرض والتنزيل فقط
        const created = await createSpreadsheet(
          gateway,
          actor,
          {
            title: docTitle,
            description: `مستند PDF أصلي محفوظ للمعاينة والتحميل (${file.name})`,
            sheets: [createDefaultSheet('مستند PDF')],
            scope: isBrand ? 'brand' : 'shared',
            brandId: isBrand ? activeTab.slice(6) : null,
            sourceType: 'pdf',
            originalAttachmentId: orig.id,
            originalFileName: file.name,
            originalFileType: 'pdf',
          },
          authorName,
        );
        setSpreadsheets((prev) => [created, ...prev]);
        toast.success('تم حفظ ملف PDF الأصلي بنجاح ويمكن معاينته وتنزيله');
      } else {
        // الخيار الثاني أو الثالث: استخراج النصوص والجداول
        const extracted = await extractPdfContent(file);

        const created = await createSpreadsheet(
          gateway,
          actor,
          {
            title: docTitle,
            description:
              option === 'both'
                ? `جدول تفاعلي مستخرج من PDF مع الاحتفاظ بالملف الأصلي (${file.name})`
                : `جدول تفاعلي مستخرج من مستند PDF (${file.name})`,
            sheets: extracted.sheets,
            scope: isBrand ? 'brand' : 'shared',
            brandId: isBrand ? activeTab.slice(6) : null,
            sourceType: 'pdf',
            originalAttachmentId: option === 'both' ? orig.id : null,
            originalFileName: file.name,
            originalFileType: 'pdf',
          },
          authorName,
        );

        setSpreadsheets((prev) => [created, ...prev]);
        toast.success(
          option === 'both'
            ? 'تم استخراج الجداول بنجاح والاحتفاظ بملف PDF الأصلي'
            : 'تم استخراج الجداول وتحويلها لجدول قابل للتحرير',
        );

        // فتح الجدول فوراً في المحرر
        setEditorDoc(created);
        setEditorOpen(true);
      }

      setPdfOptionsModalOpen(false);
      setPdfPendingFile(null);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'تعذّر استخراج محتوى ملف PDF');
    } finally {
      setPdfProcessing(false);
    }
  };

  // حفظ التعديلات من محرر الجداول
  const handleSaveSpreadsheet = async (updatedDoc: SpreadsheetDocument) => {
    if (!actor) return;
    try {
      if (!updatedDoc.id) {
        // إنشاء جديد
        const created = await createSpreadsheet(
          gateway,
          actor,
          {
            title: updatedDoc.title,
            description: updatedDoc.description,
            sheets: updatedDoc.sheets,
            scope: updatedDoc.scope,
            brandId: updatedDoc.brandId,
            sourceType: updatedDoc.sourceType,
            originalAttachmentId: updatedDoc.originalAttachmentId,
            originalFileName: updatedDoc.originalFileName,
            originalFileType: updatedDoc.originalFileType,
          },
          updatedDoc.authorName,
        );
        setSpreadsheets((prev) => [created, ...prev]);
        setEditorDoc(created);
        toast.success('تم حفظ جدول البيانات بنجاح');
      } else {
        // تحديث موجود
        const updated = await updateSpreadsheet(gateway, actor, updatedDoc.id, updatedDoc);
        setSpreadsheets((prev) =>
          prev.map((s) => (s.id === updated.id ? updated : s)),
        );
        setEditorDoc(updated);
        toast.success('تم تحديث جدول البيانات بنجاح');
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'تعذّر حفظ جدول البيانات');
      throw err;
    }
  };

  /* ============================================================================
   * إدارة بنود فتح وإغلاق الفرع
   * ========================================================================== */

  const handleOpenAddOpenClose = (type: 'opening' | 'closing') => {
    setOpenCloseType(type);
    setOpenCloseForm({
      title: '',
      details: '',
      timeWindow: type === 'opening' ? 'قبل فتح الفرع بـ 30 دقيقة' : 'فور انتهاء ساعات العمل',
      isMandatory: true,
      roleTitle: '',
    });
    setOpenCloseModalOpen(true);
  };

  const handleSaveOpenClose = async () => {
    if (!actor || !openCloseForm.title.trim()) {
      toast.info('عنوان البند مطلوب');
      return;
    }
    setSavingItem(true);
    try {
      const isBrand = activeTab.startsWith('brand:');
      const authorName =
        snapshot?.membershipProfile?.fullName || snapshot?.profile?.fullName || 'عضو مسؤول';

      const payload: OpeningClosingChecklistItem = {
        id: openCloseForm.id || `item_${Date.now()}`,
        title: openCloseForm.title.trim(),
        details: openCloseForm.details.trim(),
        timeWindow: openCloseForm.timeWindow.trim(),
        isMandatory: openCloseForm.isMandatory,
        roleTitle: openCloseForm.roleTitle.trim(),
      };

      if (openCloseForm.id) {
        // تعديل
        const updated = await updateManualItem(gateway, actor, openCloseForm.id, {
          title: payload.title,
          summary: openCloseType,
          content: payload.details || payload.title,
          extraData: JSON.stringify(payload),
        });
        setManualItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
        toast.success('تم تحديث البند بنجاح');
      } else {
        // إضافة جديد
        const created = await createManualItem(
          gateway,
          actor,
          {
            title: payload.title,
            category: 'opening_closing',
            scope: isBrand ? 'brand' : 'shared',
            brandId: isBrand ? activeTab.slice(6) : null,
            summary: openCloseType,
            content: payload.details || payload.title,
            extraData: JSON.stringify(payload),
          },
          authorName,
        );
        setManualItems((prev) => [created, ...prev]);
        toast.success(
          openCloseType === 'opening'
            ? 'تمت إضافة بند فتح الفرع بنجاح'
            : 'تمت إضافة بند إغلاق الفرع بنجاح',
        );
      }
      setOpenCloseModalOpen(false);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'تعذّر حفظ البند');
    } finally {
      setSavingItem(false);
    }
  };

  /* ============================================================================
   * إدارة المنتجات والصلاحية والتخزين
   * ========================================================================== */

  const handleOpenAddProduct = () => {
    setEditingProductItem(null);
    setProductForm({
      productName: '',
      sku: '',
      category: '',
      shelfLifeValue: 3,
      shelfLifeUnit: 'days',
      shelfLifeCondition: 'مبرد بدرجة 4 مئوية',
      openedShelfLifeValue: 24,
      openedShelfLifeUnit: 'hours',
      openedShelfLifeCondition: 'مغطى في الثلاجة',
      storageMethod: 'refrigerated',
      temperatureRange: '2°C إلى 5°C',
      storageInstructions: '',
      handlingAlerts: '',
      file: null,
    });
    setProductModalOpen(true);
  };

  const handleOpenEditProduct = (item: ManualItemRecord) => {
    setEditingProductItem(item);
    let parsedData: Partial<ProductStorageData> = {};
    try {
      if (item.extraData) parsedData = JSON.parse(item.extraData);
    } catch {
      // تجاهل
    }

    setProductForm({
      productName: item.title,
      sku: parsedData.sku || '',
      category: parsedData.category || '',
      shelfLifeValue: parsedData.shelfLife?.value || 3,
      shelfLifeUnit: parsedData.shelfLife?.unit || 'days',
      shelfLifeCondition: parsedData.shelfLife?.condition || '',
      openedShelfLifeValue: parsedData.openedShelfLife?.value || 0,
      openedShelfLifeUnit: parsedData.openedShelfLife?.unit || 'hours',
      openedShelfLifeCondition: parsedData.openedShelfLife?.condition || '',
      storageMethod: parsedData.storageMethod || 'refrigerated',
      temperatureRange: parsedData.temperatureRange || '',
      storageInstructions: parsedData.storageInstructions || item.content,
      handlingAlerts: parsedData.handlingAlerts || '',
      file: null,
    });
    setProductModalOpen(true);
  };

  const handleSaveProduct = async () => {
    if (!actor || !productForm.productName.trim()) {
      toast.info('اسم المنتج مطلوب');
      return;
    }
    setSavingItem(true);
    try {
      const isBrand = activeTab.startsWith('brand:');
      const authorName =
        snapshot?.membershipProfile?.fullName || snapshot?.profile?.fullName || 'عضو مسؤول';

      const payload: ProductStorageData = {
        productName: productForm.productName.trim(),
        sku: productForm.sku.trim(),
        category: productForm.category.trim(),
        shelfLife: {
          value: productForm.shelfLifeValue,
          unit: productForm.shelfLifeUnit,
          condition: productForm.shelfLifeCondition.trim(),
        },
        openedShelfLife: productForm.openedShelfLifeValue
          ? {
              value: productForm.openedShelfLifeValue,
              unit: productForm.openedShelfLifeUnit,
              condition: productForm.openedShelfLifeCondition.trim(),
            }
          : undefined,
        storageMethod: productForm.storageMethod,
        temperatureRange: productForm.temperatureRange.trim(),
        storageInstructions: productForm.storageInstructions.trim(),
        handlingAlerts: productForm.handlingAlerts.trim(),
      };

      const summaryText = `الصلاحية: ${payload.shelfLife.value} ${
        payload.shelfLife.unit === 'days'
          ? 'أيام'
          : payload.shelfLife.unit === 'hours'
            ? 'ساعات'
            : 'أشهر'
      } • التخزين: ${
        payload.storageMethod === 'refrigerated'
          ? 'تبريد (ثلاجة)'
          : payload.storageMethod === 'frozen'
            ? 'تجميد (فريزر)'
            : payload.storageMethod === 'ambient'
              ? 'درجة حرارة الغرفة'
              : 'تخزين جاف'
      } (${payload.temperatureRange || 'معياري'})`;

      if (editingProductItem) {
        const updated = await updateManualItem(gateway, actor, editingProductItem.id, {
          title: payload.productName,
          summary: summaryText,
          content: payload.storageInstructions || summaryText,
          extraData: JSON.stringify(payload),
          file: productForm.file,
        });
        setManualItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
        toast.success('تم تحديث بيانات تخزين وصلاحية المنتج');
      } else {
        const created = await createManualItem(
          gateway,
          actor,
          {
            title: payload.productName,
            category: 'products_storage',
            scope: isBrand ? 'brand' : 'shared',
            brandId: isBrand ? activeTab.slice(6) : null,
            summary: summaryText,
            content: payload.storageInstructions || summaryText,
            extraData: JSON.stringify(payload),
            file: productForm.file,
          },
          authorName,
        );
        setManualItems((prev) => [created, ...prev]);
        toast.success('تمت إضافة المنتج وبيانات الصلاحية والتخزين بنجاح');
      }
      setProductModalOpen(false);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'تعذّر حفظ بيانات المنتج');
    } finally {
      setSavingItem(false);
    }
  };

  /* ============================================================================
   * إدارة المواد التشغيلية السابقة (الاحتياطي)
   * ========================================================================== */

  const handleOpenNewBackupItem = () => {
    setEditingItem(null);
    setItemForm({
      title: '',
      category: 'instruction',
      scope: activeTab.startsWith('brand:') ? 'brand' : 'shared',
      brandId: activeTab.startsWith('brand:') ? activeTab.slice(6) : null,
      summary: '',
      content: '',
      status: 'active',
      sortOrder: 0,
      file: null,
    });
    setItemModalOpen(true);
  };

  const handleOpenEditBackupItem = (item: ManualItemRecord) => {
    setEditingItem(item);
    setItemForm({
      title: item.title,
      category: item.category,
      scope: item.scope,
      brandId: item.brandId,
      summary: item.summary,
      content: item.content,
      status: item.status,
      sortOrder: item.sortOrder,
      file: null,
    });
    setItemModalOpen(true);
  };

  const handleSaveBackupItem = async () => {
    if (!actor || !itemForm.title.trim()) {
      toast.info('عنوان المادة مطلوب');
      return;
    }
    setSavingItem(true);
    try {
      const authorName =
        snapshot?.membershipProfile?.fullName || snapshot?.profile?.fullName || 'عضو مسؤول';

      if (editingItem) {
        const updated = await updateManualItem(gateway, actor, editingItem.id, itemForm);
        setManualItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
        toast.success('تم تحديث المادة التشغيلية');
      } else {
        const created = await createManualItem(gateway, actor, itemForm, authorName);
        setManualItems((prev) => [created, ...prev]);
        toast.success('تمت إضافة المادة التشغيلية');
      }
      setItemModalOpen(false);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'تعذّر حفظ المادة');
    } finally {
      setSavingItem(false);
    }
  };

  // تأكيد الحذف
  const handleConfirmDelete = async () => {
    if (!actor) return;
    try {
      if (deleteConfirm.type === 'spreadsheet') {
        await deleteSpreadsheet(gateway, actor, deleteConfirm.id);
        setSpreadsheets((prev) => prev.filter((s) => s.id !== deleteConfirm.id));
        toast.success('تم حذف جدول البيانات بنجاح');
      } else {
        await deleteManualItem(gateway, actor, deleteConfirm.id);
        setManualItems((prev) => prev.filter((i) => i.id !== deleteConfirm.id));
        toast.success('تم حذف السجل بنجاح');
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'تعذّر إتمام الحذف');
    } finally {
      setDeleteConfirm({ open: false, type: 'manual_item', id: '', title: '' });
    }
  };

  return (
    <div className="page" style={{ gap: 20 }}>
      {/* رأس الصفحة */}
      <PageHeader
        title={
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Icon name="book" size={24} /> الدليل التشغيلي
          </span>
        }
        subtitle="توثيق فتح وإغلاق الفروع، مواصفات وتخزين المنتجات، والجداول التشغيلية المتقدمة"
        actions={
          canManage && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {activeSection === 'opening_closing' && (
                <>
                  <Button
                    icon="plus"
                    variant="primary"
                    size="sm"
                    onClick={() => handleOpenAddOpenClose('opening')}
                  >
                    إضافة بند فتح فرع
                  </Button>
                  <Button
                    icon="plus"
                    variant="outline"
                    size="sm"
                    onClick={() => handleOpenAddOpenClose('closing')}
                  >
                    إضافة بند إغلاق فرع
                  </Button>
                </>
              )}

              {activeSection === 'products_storage' && (
                <Button
                  icon="plus"
                  variant="primary"
                  size="sm"
                  onClick={handleOpenAddProduct}
                >
                  إضافة منتج وتخزين
                </Button>
              )}

              {activeSection === 'spreadsheet' && (
                <>
                  <Button
                    icon="plus"
                    variant="primary"
                    size="sm"
                    onClick={handleCreateNewSpreadsheet}
                  >
                    إنشاء جدول من الصفر
                  </Button>

                  <label className="btn btn-sm btn-outline" style={{ cursor: 'pointer' }}>
                    <Icon name="upload" size={15} /> استيراد Excel
                    <input
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      style={{ display: 'none' }}
                      onChange={handleUploadExcel}
                    />
                  </label>

                  <label className="btn btn-sm btn-outline" style={{ cursor: 'pointer' }}>
                    <Icon name="file" size={15} /> استيراد PDF
                    <input
                      type="file"
                      accept=".pdf"
                      style={{ display: 'none' }}
                      onChange={handleSelectPdfFile}
                    />
                  </label>
                </>
              )}

              {activeSection === 'backup_articles' && (
                <Button
                  icon="plus"
                  variant="primary"
                  size="sm"
                  onClick={handleOpenNewBackupItem}
                >
                  إضافة مادة تشغيلية
                </Button>
              )}
            </div>
          )
        }
      />

      {error && <ErrorAlert message={error} />}

      {/* تبويبات النطاق: التشغيل المشترك أو البراندات */}
      <div
        className="card"
        style={{
          padding: 8,
          borderRadius: 14,
          backgroundColor: 'var(--card)',
          boxShadow: 'var(--shadow-sm)',
        }}
      >
        <div
          style={{
            display: 'flex',
            gap: 8,
            overflowX: 'auto',
            paddingBottom: 4,
            scrollbarWidth: 'thin',
          }}
        >
          {/* التشغيل المشترك */}
          <button
            type="button"
            className={`btn btn-sm ${activeTab === 'shared' ? 'btn-primary' : 'btn-ghost'}`}
            style={{ whiteSpace: 'nowrap', borderRadius: 10, padding: '8px 16px' }}
            onClick={() => setActiveTab('shared')}
          >
            <Icon name="layers" size={16} /> التشغيل المشترك (لكل البراندات)
          </button>

          {/* تبويب لكل براند مسجل في المنشأة */}
          {brands.map((brand) => {
            const isSelected = activeTab === `brand:${brand.id}`;
            return (
              <button
                key={brand.id}
                type="button"
                className={`btn btn-sm ${isSelected ? 'btn-primary' : 'btn-ghost'}`}
                style={{ whiteSpace: 'nowrap', borderRadius: 10, padding: '8px 16px' }}
                onClick={() => setActiveTab(`brand:${brand.id}`)}
              >
                <Icon name="layers" size={16} /> براند: {brand.name}
              </button>
            );
          })}
        </div>
      </div>

      {/* الأقسام التشغيلية الرئيسية المطلوبة */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
          borderBottom: '2px solid var(--border)',
          paddingBottom: 10,
        }}
      >
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {/* 1. فتح وإغلاق الفرع */}
          <button
            type="button"
            className={`btn btn-sm ${activeSection === 'opening_closing' ? 'btn-primary' : 'btn-ghost'}`}
            style={{ borderRadius: 10, padding: '8px 16px', fontWeight: 700 }}
            onClick={() => setActiveSection('opening_closing')}
          >
            <Icon name="check-circle" size={16} /> فتح وإغلاق الفرع ({openCloseItems.length})
          </button>

          {/* 2. المنتجات والصلاحية والتخزين */}
          <button
            type="button"
            className={`btn btn-sm ${activeSection === 'products_storage' ? 'btn-primary' : 'btn-ghost'}`}
            style={{ borderRadius: 10, padding: '8px 16px', fontWeight: 700 }}
            onClick={() => setActiveSection('products_storage')}
          >
            <Icon name="archive" size={16} /> المنتجات والصلاحية والتخزين (
            {productStorageItems.length})
          </button>

          {/* 3. الجداول التشغيلية المتقدمة (Excel & PDF) */}
          <button
            type="button"
            className={`btn btn-sm ${activeSection === 'spreadsheet' ? 'btn-primary' : 'btn-ghost'}`}
            style={{ borderRadius: 10, padding: '8px 16px', fontWeight: 700 }}
            onClick={() => setActiveSection('spreadsheet')}
          >
            <Icon name="grid" size={16} /> جداول ومستندات إكسيل و PDF (
            {currentScopeSpreadsheets.length})
          </button>

          {/* 4. المواد والتعليمات (الاحتياطي) */}
          <button
            type="button"
            className={`btn btn-sm ${activeSection === 'backup_articles' ? 'btn-primary' : 'btn-ghost'}`}
            style={{ borderRadius: 10, padding: '8px 16px', opacity: 0.85 }}
            onClick={() => setActiveSection('backup_articles')}
            title="المواد والوصفات والمعايير السابقة محفوظة على جنب"
          >
            <Icon name="book" size={16} /> المواد والتعليمات (الاحتياطي) ({backupArticles.length})
          </button>
        </div>

        {/* مربع البحث */}
        <div style={{ width: 260 }}>
          <SearchInput
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="بحث في عناصر القسم..."
          />
        </div>
      </div>

      {loading && manualItems.length === 0 && spreadsheets.length === 0 ? (
        <LoadingBlock label="جارٍ تحميل المحتوى التشغيلي..." />
      ) : (
        <>
          {/* ====================================================================
           * القسم الأول: فتح وإغلاق الفرع (مع قسمين بنود: فتح الفرع وإغلاق الفرع)
           * ==================================================================== */}
          {activeSection === 'opening_closing' && (
            <div className="col" style={{ gap: 20 }}>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))',
                  gap: 20,
                }}
              >
                {/* 1. بنود فتح الفرع */}
                <Card>
                  <div
                    style={{
                      padding: '16px 20px',
                      borderBottom: '1px solid var(--border)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      backgroundColor: 'rgba(59, 130, 246, 0.04)',
                    }}
                  >
                    <div>
                      <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>
                        <span style={{ color: 'var(--primary)', marginLeft: 6 }}>☀️</span> بنود فتح
                        الفرع
                      </h3>
                      <p className="tiny muted" style={{ margin: '4px 0 0 0' }}>
                        إجراءات ومعايير الجاهزية قبل استقبال العملاء
                      </p>
                    </div>
                    <Badge tone="info">{openingChecklist.length} بنود</Badge>
                  </div>

                  <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {openingChecklist.length === 0 ? (
                      <div className="col" style={{ padding: 24, textAlign: 'center' }}>
                        <p className="small muted">لا توجد بنود فتح مسجلة لهذا القسم حالياً.</p>
                        {canManage && (
                          <div style={{ marginTop: 8 }}>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleOpenAddOpenClose('opening')}
                            >
                              + إضافة أول بند فتح
                            </Button>
                          </div>
                        )}
                      </div>
                    ) : (
                      openingChecklist.map((item) => {
                        let parsed: Partial<OpeningClosingChecklistItem> = {};
                        try {
                          if (item.extraData) parsed = JSON.parse(item.extraData);
                        } catch {
                          // تجاهل
                        }
                        return (
                          <div
                            key={item.id}
                            style={{
                              padding: 12,
                              borderRadius: 10,
                              border: '1px solid var(--border)',
                              backgroundColor: 'var(--card)',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'flex-start',
                              gap: 10,
                            }}
                          >
                            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                              <span style={{ color: 'var(--primary)', marginTop: 2 }}>
                                <Icon name="check-circle" size={18} />
                              </span>
                              <div>
                                <div
                                  style={{
                                    fontSize: 14,
                                    fontWeight: 700,
                                    color: 'var(--foreground)',
                                  }}
                                >
                                  {item.title}
                                </div>
                                {item.content && item.content !== item.title && (
                                  <div
                                    className="small muted"
                                    style={{ marginTop: 4, lineHeight: 1.4 }}
                                  >
                                    {item.content}
                                  </div>
                                )}
                                <div
                                  style={{
                                    display: 'flex',
                                    gap: 8,
                                    marginTop: 6,
                                    alignItems: 'center',
                                    flexWrap: 'wrap',
                                  }}
                                >
                                  {parsed.isMandatory !== false && (
                                    <Badge tone="danger">إلزامي</Badge>
                                  )}
                                  {parsed.timeWindow && (
                                    <span className="tiny muted">⏰ {parsed.timeWindow}</span>
                                  )}
                                  {parsed.roleTitle && (
                                    <span className="tiny muted">👤 {parsed.roleTitle}</span>
                                  )}
                                </div>
                              </div>
                            </div>

                            {canManage && (
                              <div style={{ display: 'flex', gap: 4 }}>
                                <IconButton
                                  icon="trash"
                                  label="حذف البند"
                                  onClick={() =>
                                    setDeleteConfirm({
                                      open: true,
                                      type: 'manual_item',
                                      id: item.id,
                                      title: item.title,
                                    })
                                  }
                                />
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </Card>

                {/* 2. بنود إغلاق الفرع */}
                <Card>
                  <div
                    style={{
                      padding: '16px 20px',
                      borderBottom: '1px solid var(--border)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      backgroundColor: 'rgba(239, 68, 68, 0.04)',
                    }}
                  >
                    <div>
                      <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>
                        <span style={{ color: '#ef4444', marginLeft: 6 }}>🌙</span> بنود إغلاق
                        الفرع
                      </h3>
                      <p className="tiny muted" style={{ margin: '4px 0 0 0' }}>
                        إجراءات الجرد والنظافة والأمان وتسليم الوردية
                      </p>
                    </div>
                    <Badge tone="info">{closingChecklist.length} بنود</Badge>
                  </div>

                  <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {closingChecklist.length === 0 ? (
                      <div className="col" style={{ padding: 24, textAlign: 'center' }}>
                        <p className="small muted">لا توجد بنود إغلاق مسجلة لهذا القسم حالياً.</p>
                        {canManage && (
                          <div style={{ marginTop: 8 }}>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleOpenAddOpenClose('closing')}
                            >
                              + إضافة أول بند إغلاق
                            </Button>
                          </div>
                        )}
                      </div>
                    ) : (
                      closingChecklist.map((item) => {
                        let parsed: Partial<OpeningClosingChecklistItem> = {};
                        try {
                          if (item.extraData) parsed = JSON.parse(item.extraData);
                        } catch {
                          // تجاهل
                        }
                        return (
                          <div
                            key={item.id}
                            style={{
                              padding: 12,
                              borderRadius: 10,
                              border: '1px solid var(--border)',
                              backgroundColor: 'var(--card)',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'flex-start',
                              gap: 10,
                            }}
                          >
                            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                              <span style={{ color: '#ef4444', marginTop: 2 }}>
                                <Icon name="check-circle" size={18} />
                              </span>
                              <div>
                                <div
                                  style={{
                                    fontSize: 14,
                                    fontWeight: 700,
                                    color: 'var(--foreground)',
                                  }}
                                >
                                  {item.title}
                                </div>
                                {item.content && item.content !== item.title && (
                                  <div
                                    className="small muted"
                                    style={{ marginTop: 4, lineHeight: 1.4 }}
                                  >
                                    {item.content}
                                  </div>
                                )}
                                <div
                                  style={{
                                    display: 'flex',
                                    gap: 8,
                                    marginTop: 6,
                                    alignItems: 'center',
                                    flexWrap: 'wrap',
                                  }}
                                >
                                  {parsed.isMandatory !== false && (
                                    <Badge tone="danger">إلزامي</Badge>
                                  )}
                                  {parsed.timeWindow && (
                                    <span className="tiny muted">⏰ {parsed.timeWindow}</span>
                                  )}
                                  {parsed.roleTitle && (
                                    <span className="tiny muted">👤 {parsed.roleTitle}</span>
                                  )}
                                </div>
                              </div>
                            </div>

                            {canManage && (
                              <div style={{ display: 'flex', gap: 4 }}>
                                <IconButton
                                  icon="trash"
                                  label="حذف البند"
                                  onClick={() =>
                                    setDeleteConfirm({
                                      open: true,
                                      type: 'manual_item',
                                      id: item.id,
                                      title: item.title,
                                    })
                                  }
                                />
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </Card>
              </div>
            </div>
          )}

          {/* ====================================================================
           * القسم الثاني: المنتجات والصلاحية وطريقة التخزين
           * ==================================================================== */}
          {activeSection === 'products_storage' && (
            <div className="col" style={{ gap: 16 }}>
              {productStorageItems.length === 0 ? (
                <Card>
                  <EmptyState
                    icon="archive"
                    title="لا توجد بيانات صلاحية وتخزين للمنتجات بعد"
                    description="يمكنك توثيق أسماء المنتجات ومدة صلاحيتها وظروف التخزين المثالية ودرجات الحرارة لتكون دليلاً للعاملين."
                    action={
                      canManage && (
                        <Button
                          icon="plus"
                          variant="primary"
                          onClick={handleOpenAddProduct}
                        >
                          إضافة أول منتج وتخزين
                        </Button>
                      )
                    }
                  />
                </Card>
              ) : (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))',
                    gap: 16,
                  }}
                >
                  {productStorageItems.map((item) => {
                    let parsed: Partial<ProductStorageData> = {};
                    try {
                      if (item.extraData) parsed = JSON.parse(item.extraData);
                    } catch {
                      // تجاهل
                    }

                    return (
                      <Card
                        key={item.id}
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'space-between',
                          borderRadius: 12,
                        }}
                      >
                        <div>
                          {/* رأس بطاقة المنتج */}
                          <div
                            style={{
                              padding: '16px 16px 12px 16px',
                              borderBottom: '1px solid var(--border)',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'flex-start',
                              gap: 8,
                            }}
                          >
                            <div>
                              <h3 style={{ fontSize: 16, margin: 0, fontWeight: 700 }}>
                                {item.title}
                              </h3>
                              {parsed.sku && (
                                <span className="tiny muted">رمز: {parsed.sku}</span>
                              )}
                            </div>
                            <Badge tone="info">
                              {parsed.storageMethod === 'refrigerated'
                                ? 'تبريد (ثلاجة)'
                                : parsed.storageMethod === 'frozen'
                                  ? 'تجميد (فريزر)'
                                  : parsed.storageMethod === 'ambient'
                                    ? 'حرارة الغرفة'
                                    : 'تخزين جاف'}
                            </Badge>
                          </div>

                          {/* محتوى بيانات الصلاحية والتخزين */}
                          <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                            {/* مدة الصلاحية */}
                            <div
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                backgroundColor: 'rgba(0,0,0,0.02)',
                                padding: '8px 12px',
                                borderRadius: 8,
                                border: '1px solid var(--border)',
                              }}
                            >
                              <span className="small muted">مدة الصلاحية المغلقة:</span>
                              <span style={{ fontWeight: 700, color: 'var(--foreground)' }}>
                                {parsed.shelfLife?.value || 0}{' '}
                                {parsed.shelfLife?.unit === 'days'
                                  ? 'أيام'
                                  : parsed.shelfLife?.unit === 'hours'
                                    ? 'ساعات'
                                    : 'أشهر'}{' '}
                                {parsed.shelfLife?.condition && (
                                  <span className="tiny muted">({parsed.shelfLife.condition})</span>
                                )}
                              </span>
                            </div>

                            {/* الصلاحية بعد الفتح */}
                            {parsed.openedShelfLife && (
                              <div
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  backgroundColor: 'rgba(0,0,0,0.02)',
                                  padding: '8px 12px',
                                  borderRadius: 8,
                                  border: '1px solid var(--border)',
                                }}
                              >
                                <span className="small muted">بعد الفتح والاستخدام:</span>
                                <span style={{ fontWeight: 700, color: 'var(--foreground)' }}>
                                  {parsed.openedShelfLife.value}{' '}
                                  {parsed.openedShelfLife.unit === 'hours' ? 'ساعات' : 'أيام'}{' '}
                                  {parsed.openedShelfLife.condition && (
                                    <span className="tiny muted">
                                      ({parsed.openedShelfLife.condition})
                                    </span>
                                  )}
                                </span>
                              </div>
                            )}

                            {/* درجات الحرارة */}
                            {parsed.temperatureRange && (
                              <div style={{ fontSize: 13 }}>
                                <span className="muted">درجة حرارة الحفظ: </span>
                                <span style={{ fontWeight: 600 }}>{parsed.temperatureRange}</span>
                              </div>
                            )}

                            {/* إرشادات الحفظ والمناولة */}
                            {parsed.storageInstructions && (
                              <div
                                style={{
                                  fontSize: 13,
                                  lineHeight: 1.5,
                                  color: 'var(--foreground)',
                                  whiteSpace: 'pre-wrap',
                                }}
                              >
                                {parsed.storageInstructions}
                              </div>
                            )}

                            {/* تنبيهات الحساسية أو السلامة */}
                            {parsed.handlingAlerts && (
                              <div
                                style={{
                                  fontSize: 12,
                                  color: '#dc2626',
                                  backgroundColor: 'rgba(239, 68, 68, 0.08)',
                                  padding: '6px 10px',
                                  borderRadius: 6,
                                  border: '1px solid rgba(239, 68, 68, 0.2)',
                                }}
                              >
                                ⚠️ {parsed.handlingAlerts}
                              </div>
                            )}

                            {/* المرفق التوضيحي إن وجد */}
                            {item.attachmentId && (
                              <ManualAttachmentView
                                attachmentId={item.attachmentId}
                                attachmentName={item.attachmentName}
                                mimeType={item.attachmentMimeType}
                              />
                            )}
                          </div>
                        </div>

                        {/* تذييل البطاقة */}
                        <div
                          style={{
                            padding: '10px 16px',
                            borderTop: '1px solid var(--border)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                          }}
                        >
                          <span className="tiny muted">{formatDateTime(item.updatedAt)}</span>
                          {canManage && (
                            <div style={{ display: 'flex', gap: 6 }}>
                              <IconButton
                                icon="edit"
                                label="تعديل المنتج"
                                onClick={() => handleOpenEditProduct(item)}
                              />
                              <IconButton
                                icon="trash"
                                label="حذف المنتج"
                                onClick={() =>
                                  setDeleteConfirm({
                                    open: true,
                                    type: 'manual_item',
                                    id: item.id,
                                    title: item.title,
                                  })
                                }
                              />
                            </div>
                          )}
                        </div>
                      </Card>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ====================================================================
           * القسم الثالث: الجداول والمستندات المتقدمة (Excel & PDF)
           * ==================================================================== */}
          {activeSection === 'spreadsheet' && (
            <div className="col" style={{ gap: 16 }}>
              {currentScopeSpreadsheets.length === 0 ? (
                <Card>
                  <EmptyState
                    icon="grid"
                    title="لا توجد جداول بيانات تشغيلية مسجلة بعد"
                    description="أنشئ جداول تشغيلية جديدة من الصفر بأدوات تحرير شبيهة بـ Excel، أو استورد ملفات Excel و PDF مع الاحتفاظ بالملف الأصلي وتعديل الجداول وتصديرها."
                    action={
                      canManage && (
                        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
                          <Button
                            icon="plus"
                            variant="primary"
                            onClick={handleCreateNewSpreadsheet}
                          >
                            إنشاء أول جدول من الصفر
                          </Button>
                        </div>
                      )
                    }
                  />
                </Card>
              ) : (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))',
                    gap: 16,
                  }}
                >
                  {currentScopeSpreadsheets.map((sheetDoc) => {
                    return (
                      <Card
                        key={sheetDoc.id}
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'space-between',
                          borderRadius: 12,
                        }}
                      >
                        <div>
                          {/* رأس بطاقة الجدول */}
                          <div
                            style={{
                              padding: '16px 16px 12px 16px',
                              borderBottom: '1px solid var(--border)',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'flex-start',
                              gap: 10,
                            }}
                          >
                            <div>
                              <h3 style={{ fontSize: 16, margin: 0, fontWeight: 700 }}>
                                {sheetDoc.title}
                              </h3>
                              <span className="tiny muted">
                                {sheetDoc.sheets.length} أوراق عمل • بواسطة {sheetDoc.authorName}
                              </span>
                            </div>

                            <Badge
                              tone={
                                sheetDoc.sourceType === 'excel'
                                  ? 'info'
                                  : sheetDoc.sourceType === 'pdf'
                                    ? 'warning'
                                    : 'muted'
                              }
                            >
                              {sheetDoc.sourceType === 'excel'
                                ? 'مستورد من Excel'
                                : sheetDoc.sourceType === 'pdf'
                                  ? 'مستند PDF'
                                  : 'محرر من الصفر'}
                            </Badge>
                          </div>

                          {/* وصف ومحتوى الجدول */}
                          <div style={{ padding: '14px 16px' }}>
                            {sheetDoc.description && (
                              <p className="small muted" style={{ margin: '0 0 12px 0' }}>
                                {sheetDoc.description}
                              </p>
                            )}

                            {/* معلومات الملف الأصلي إن وجد */}
                            {sheetDoc.originalAttachmentId && (
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  backgroundColor: 'rgba(0,0,0,0.03)',
                                  padding: '8px 12px',
                                  borderRadius: 8,
                                  border: '1px solid var(--border)',
                                  marginBottom: 10,
                                }}
                              >
                                <span className="tiny muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  📎 الملف الأصلي: {sheetDoc.originalFileName || 'مرفق المستند'}
                                </span>
                                {sheetDoc.originalFileType === 'pdf' && (
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-ghost"
                                    style={{ fontSize: 11, padding: '2px 6px', height: 26 }}
                                    onClick={() =>
                                      setPdfViewer({
                                        open: true,
                                        attachmentId: sheetDoc.originalAttachmentId || null,
                                        title: sheetDoc.title,
                                      })
                                    }
                                  >
                                    معاينة PDF
                                  </button>
                                )}
                              </div>
                            )}

                            {/* معاينة سريعة لعدد الأوراق والأبعاد */}
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              {sheetDoc.sheets.map((sh, idx) => (
                                <span
                                  key={sh.id || idx}
                                  style={{
                                    fontSize: 11,
                                    backgroundColor: 'rgba(59, 130, 246, 0.08)',
                                    color: 'var(--primary)',
                                    padding: '3px 8px',
                                    borderRadius: 6,
                                  }}
                                >
                                  {sh.name} ({sh.rowCount}×{sh.colCount})
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>

                        {/* أزرار الإجراءات للجدول */}
                        <div
                          style={{
                            padding: '12px 16px',
                            borderTop: '1px solid var(--border)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            flexWrap: 'wrap',
                            gap: 6,
                          }}
                        >
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => {
                              setEditorDoc(sheetDoc);
                              setEditorOpen(true);
                            }}
                          >
                            <Icon name="edit" size={14} /> فتح في المحرر
                          </Button>

                          <div style={{ display: 'flex', gap: 4 }}>
                            <IconButton
                              icon="download"
                              label="تصدير كـ Excel (XLSX)"
                              onClick={() => {
                                const bytes = exportSpreadsheetToXlsx(sheetDoc);
                                const blob = new Blob([bytes as BlobPart], {
                                  type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                                });
                                const url = URL.createObjectURL(blob);
                                const a = window.document.createElement('a');
                                a.href = url;
                                a.download = `${sheetDoc.title}.xlsx`;
                                a.click();
                                URL.revokeObjectURL(url);
                              }}
                            />
                            <IconButton
                              icon="file"
                              label="تصدير كـ CSV"
                              onClick={() => {
                                const firstSheet = sheetDoc.sheets[sheetDoc.activeSheetIndex] || sheetDoc.sheets[0];
                                const csv = exportSpreadsheetToCsv(firstSheet);
                                const blob = new Blob(['\uFEFF' + csv], {
                                  type: 'text/csv;charset=utf-8;',
                                });
                                const url = URL.createObjectURL(blob);
                                const a = window.document.createElement('a');
                                a.href = url;
                                a.download = `${sheetDoc.title}.csv`;
                                a.click();
                                URL.revokeObjectURL(url);
                              }}
                            />
                            {canManage && (
                              <IconButton
                                icon="trash"
                                label="حذف جدول البيانات"
                                onClick={() =>
                                  setDeleteConfirm({
                                    open: true,
                                    type: 'spreadsheet',
                                    id: sheetDoc.id,
                                    title: sheetDoc.title,
                                  })
                                }
                              />
                            )}
                          </div>
                        </div>
                      </Card>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ====================================================================
           * القسم الرابع: المواد والتعليمات (الاحتياطي)
           * ==================================================================== */}
          {activeSection === 'backup_articles' && (
            <div className="col" style={{ gap: 16 }}>
              {/* شريط التصنيفات السريعة للاحتياطي */}
              <Card>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    flexWrap: 'wrap',
                    padding: '10px 14px',
                  }}
                >
                  <button
                    type="button"
                    className={`btn btn-sm ${backupCategoryFilter === 'all' ? 'btn-primary' : 'btn-ghost'}`}
                    style={{ borderRadius: 8, padding: '4px 12px' }}
                    onClick={() => setBackupCategoryFilter('all')}
                  >
                    الكل ({backupArticles.length})
                  </button>
                  {['recipe', 'product', 'standard', 'instruction', 'general'].map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      className={`btn btn-sm ${backupCategoryFilter === cat ? 'btn-primary' : 'btn-ghost'}`}
                      style={{ borderRadius: 8, padding: '4px 12px' }}
                      onClick={() => setBackupCategoryFilter(cat)}
                    >
                      {cat === 'recipe'
                        ? 'وصفة وتحضير'
                        : cat === 'product'
                          ? 'منتج ومواصفات'
                          : cat === 'standard'
                            ? 'معايير جودة وتشغيل'
                            : cat === 'instruction'
                              ? 'إجراءات وتعليمات عمل'
                              : 'دليل عام'}
                    </button>
                  ))}
                </div>
              </Card>

              {backupArticles.length === 0 ? (
                <Card>
                  <EmptyState
                    icon="book"
                    title="لا توجد مواد احتياطية مسجلة"
                    description="تم الاحتفاظ بهذا القسم لتوثيق الوصفات والمعايير العامة الاحتياطية."
                    action={
                      canManage && (
                        <Button
                          icon="plus"
                          variant="primary"
                          onClick={handleOpenNewBackupItem}
                        >
                          إضافة مادة احتياطية
                        </Button>
                      )
                    }
                  />
                </Card>
              ) : (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))',
                    gap: 16,
                  }}
                >
                  {backupArticles.map((item) => (
                    <Card
                      key={item.id}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        borderRadius: 12,
                      }}
                    >
                      <div>
                        <div
                          style={{
                            padding: '14px 16px',
                            borderBottom: '1px solid var(--border)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'flex-start',
                          }}
                        >
                          <h3 style={{ fontSize: 16, margin: 0, fontWeight: 700 }}>
                            {item.title}
                          </h3>
                          <Badge tone="info">
                            {item.category === 'recipe'
                              ? 'وصفة'
                              : item.category === 'product'
                                ? 'مواصفات'
                                : item.category === 'standard'
                                  ? 'معيار جودة'
                                  : 'تعليمات'}
                          </Badge>
                        </div>

                        <div style={{ padding: '14px 16px' }}>
                          {item.summary && (
                            <p className="small muted" style={{ marginBottom: 10 }}>
                              {item.summary}
                            </p>
                          )}
                          <div
                            style={{
                              fontSize: 13,
                              lineHeight: 1.6,
                              color: 'var(--foreground)',
                              whiteSpace: 'pre-wrap',
                              backgroundColor: 'rgba(0,0,0,0.02)',
                              padding: 10,
                              borderRadius: 8,
                              maxHeight: 220,
                              overflowY: 'auto',
                            }}
                          >
                            {item.content}
                          </div>

                          {item.attachmentId && (
                            <ManualAttachmentView
                              attachmentId={item.attachmentId}
                              attachmentName={item.attachmentName}
                              mimeType={item.attachmentMimeType}
                            />
                          )}
                        </div>
                      </div>

                      <div
                        style={{
                          padding: '10px 16px',
                          borderTop: '1px solid var(--border)',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                        }}
                      >
                        <span className="tiny muted">{formatDateTime(item.updatedAt)}</span>
                        {canManage && (
                          <div style={{ display: 'flex', gap: 6 }}>
                            <IconButton
                              icon="edit"
                              label="تعديل المادة"
                              onClick={() => handleOpenEditBackupItem(item)}
                            />
                            <IconButton
                              icon="trash"
                              label="حذف المادة"
                              onClick={() =>
                                setDeleteConfirm({
                                  open: true,
                                  type: 'manual_item',
                                  id: item.id,
                                  title: item.title,
                                })
                              }
                            />
                          </div>
                        )}
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* ====================================================================
       * نافذة عارض ومحرر الجداول المتقدم (Spreadsheet Editor Modal)
       * ==================================================================== */}
      {editorOpen && editorDoc && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            backgroundColor: 'rgba(0,0,0,0.85)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 0,
          }}
        >
          <div style={{ width: '100vw', height: '100vh', margin: 0, padding: 0 }}>
            <SpreadsheetEditor
              document={editorDoc}
              onSave={handleSaveSpreadsheet}
              onClose={() => setEditorOpen(false)}
              readOnly={!canManage}
            />
          </div>
        </div>
      )}

      {/* ====================================================================
       * نافذة خيارات استيراد ملف PDF (الخيارات الثلاثة المطلوبة)
       * ==================================================================== */}
      {pdfOptionsModalOpen && pdfPendingFile && (
        <Modal
          open={pdfOptionsModalOpen}
          onClose={() => {
            if (!pdfProcessing) {
              setPdfOptionsModalOpen(false);
              setPdfPendingFile(null);
            }
          }}
          title={`خيارات استيراد ملف PDF: ${pdfPendingFile.name}`}
        >
          <div className="col" style={{ gap: 14 }}>
            <p className="small muted">
              تم تحديد ملف PDF. يرجى اختيار الطريقة التي تفضلها للتعامل مع هذا الملف:
            </p>

            <div className="col" style={{ gap: 10 }}>
              {/* الخيار 1 */}
              <div
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 10,
                  padding: 14,
                  cursor: 'pointer',
                  backgroundColor: 'rgba(0,0,0,0.02)',
                }}
                onClick={() => !pdfProcessing && handleConfirmPdfOption('view_only')}
              >
                <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>
                  📄 1. عرض ملف PDF الأصلي فقط
                </div>
                <div className="small muted">
                  الاحتفاظ بالملف الأصلي كما هو تماماً، وإتاحته للمعاينة في عارض المستندات والتنزيل في أي وقت.
                </div>
              </div>

              {/* الخيار 2 */}
              <div
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 10,
                  padding: 14,
                  cursor: 'pointer',
                  backgroundColor: 'rgba(0,0,0,0.02)',
                }}
                onClick={() => !pdfProcessing && handleConfirmPdfOption('extract_table')}
              >
                <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>
                  📊 2. استخراج الجداول والنصوص وتحويلها إلى جدول قابل للتحرير
                </div>
                <div className="small muted">
                  قراءة محتويات وجداول الـ PDF وتحويلها إلى جدول بيانات تفاعلي يمكنك تعديله وحفظه وتصديره لـ Excel.
                </div>
              </div>

              {/* الخيار 3 (موصى به) */}
              <div
                style={{
                  border: '2px solid var(--primary)',
                  borderRadius: 10,
                  padding: 14,
                  cursor: 'pointer',
                  backgroundColor: 'rgba(59, 130, 246, 0.05)',
                }}
                onClick={() => !pdfProcessing && handleConfirmPdfOption('both')}
              >
                <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4, color: 'var(--primary)' }}>
                  🌟 3. الاحتفاظ بالاثنين معاً (موصى به)
                </div>
                <div className="small muted">
                  الاحتفاظ بملف PDF الأصلي غير المعدل، واستخراج الجداول تفاعلياً في المحرر مع ربط الملف الأصلي للتنزيل والمعاينة.
                </div>
              </div>
            </div>

            {pdfProcessing && (
              <div style={{ marginTop: 10 }}>
                <LoadingBlock label="جارٍ معالجة واستخراج محتوى PDF..." />
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}>
              <Button
                variant="ghost"
                disabled={pdfProcessing}
                onClick={() => {
                  setPdfOptionsModalOpen(false);
                  setPdfPendingFile(null);
                }}
              >
                إلغاء
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* ====================================================================
       * نافذة عارض PDF المدمج
       * ==================================================================== */}
      <PdfPreviewModal
        open={pdfViewer.open}
        onClose={() => setPdfViewer({ open: false, attachmentId: null, title: '' })}
        attachmentId={pdfViewer.attachmentId}
        title={pdfViewer.title}
      />

      {/* ====================================================================
       * نافذة إضافة / تعديل بند فتح أو إغلاق
       * ==================================================================== */}
      {openCloseModalOpen && (
        <Modal
          open={openCloseModalOpen}
          onClose={() => setOpenCloseModalOpen(false)}
          title={
            openCloseType === 'opening'
              ? 'إضافة بند لقائمة فتح الفرع'
              : 'إضافة بند لقائمة إغلاق الفرع'
          }
        >
          <div className="col" style={{ gap: 14 }}>
            <Field label="عنوان البند أو المهمة" required>
              <TextInput
                value={openCloseForm.title}
                onChange={(e) =>
                  setOpenCloseForm((prev) => ({ ...prev, title: e.target.value }))
                }
                placeholder={
                  openCloseType === 'opening'
                    ? 'مثال: فحص درجات حرارة الثلاجات، تشغيل ماكينات القهوة، عد عهدة الكاشير...'
                    : 'مثال: قفل مبيعات اليوم، تصفير الماكينات، تنظيف أسطح العمل، قفل الأبواب والإنذار...'
                }
              />
            </Field>

            <Field label="تفاصيل إضافية / خطوات العمل">
              <TextArea
                rows={3}
                value={openCloseForm.details}
                onChange={(e) =>
                  setOpenCloseForm((prev) => ({ ...prev, details: e.target.value }))
                }
                placeholder="اكتب المعيار المطلوب أو الخطوات التفصيلية لإنجاز هذا البند..."
              />
            </Field>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <Field label="التوقيت الزمني المطلوب">
                <TextInput
                  value={openCloseForm.timeWindow}
                  onChange={(e) =>
                    setOpenCloseForm((prev) => ({ ...prev, timeWindow: e.target.value }))
                  }
                  placeholder="مثال: قبل الفتح بـ 30 دقيقة، فور الإغلاق..."
                />
              </Field>

              <Field label="الوظيفة أو الدور المسؤول">
                <TextInput
                  value={openCloseForm.roleTitle}
                  onChange={(e) =>
                    setOpenCloseForm((prev) => ({ ...prev, roleTitle: e.target.value }))
                  }
                  placeholder="مثال: مشرف الفرع، كاشير، باريستا..."
                />
              </Field>
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={openCloseForm.isMandatory}
                onChange={(e) =>
                  setOpenCloseForm((prev) => ({ ...prev, isMandatory: e.target.checked }))
                }
              />
              <span className="small">هذا البند إلزامي يومياً لإتمام الوردية</span>
            </label>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 12 }}>
              <Button variant="ghost" onClick={() => setOpenCloseModalOpen(false)}>
                إلغاء
              </Button>
              <Button
                variant="primary"
                onClick={handleSaveOpenClose}
                disabled={savingItem}
                loading={savingItem}
              >
                حفظ البند
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* ====================================================================
       * نافذة إضافة / تعديل منتج وبيانات الصلاحية والتخزين
       * ==================================================================== */}
      {productModalOpen && (
        <Modal
          open={productModalOpen}
          onClose={() => setProductModalOpen(false)}
          title={editingProductItem ? 'تعديل منتج وتخزين' : 'إضافة منتج وتوثيق مدة الصلاحية والتخزين'}
        >
          <div className="col" style={{ gap: 14 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12 }}>
              <Field label="اسم المنتج أو المكون" required>
                <TextInput
                  value={productForm.productName}
                  onChange={(e) =>
                    setProductForm((prev) => ({ ...prev, productName: e.target.value }))
                  }
                  placeholder="مثال: حشوة كانيليه فانيليا، تشيز كيك كلاسيك..."
                />
              </Field>

              <Field label="الرمز التعريفي (SKU)">
                <TextInput
                  value={productForm.sku}
                  onChange={(e) =>
                    setProductForm((prev) => ({ ...prev, sku: e.target.value }))
                  }
                  placeholder="مثال: PRD-001"
                />
              </Field>
            </div>

            {/* طريقة التخزين ودرجة الحرارة */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <Field label="طريقة التخزين المعتمدة" required>
                <SelectInput
                  value={productForm.storageMethod}
                  onChange={(e) =>
                    setProductForm((prev) => ({
                      ...prev,
                      storageMethod: e.target.value as any,
                    }))
                  }
                >
                  <option value="refrigerated">تبريد (ثلاجة)</option>
                  <option value="frozen">تجميد (فريزر)</option>
                  <option value="ambient">درجة حرارة الغرفة</option>
                  <option value="dry">تخزين جاف في مكان بارد ومظلم</option>
                  <option value="custom">مخصص</option>
                </SelectInput>
              </Field>

              <Field label="نطاق درجة الحرارة الموصى به">
                <TextInput
                  value={productForm.temperatureRange}
                  onChange={(e) =>
                    setProductForm((prev) => ({ ...prev, temperatureRange: e.target.value }))
                  }
                  placeholder="مثال: 2°C إلى 5°C أو -18°C..."
                />
              </Field>
            </div>

            {/* مدة الصلاحية (مغلق) */}
            <div
              style={{
                border: '1px solid var(--border)',
                borderRadius: 8,
                padding: 12,
                backgroundColor: 'rgba(0,0,0,0.02)',
              }}
            >
              <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>
                مدة الصلاحية المغلقة:
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 2fr', gap: 8 }}>
                <Field label="المدة">
                  <TextInput
                    type="number"
                    min={1}
                    value={String(productForm.shelfLifeValue)}
                    onChange={(e) =>
                      setProductForm((prev) => ({
                        ...prev,
                        shelfLifeValue: parseInt(e.target.value, 10) || 1,
                      }))
                    }
                  />
                </Field>

                <Field label="الوحدة">
                  <SelectInput
                    value={productForm.shelfLifeUnit}
                    onChange={(e) =>
                      setProductForm((prev) => ({
                        ...prev,
                        shelfLifeUnit: e.target.value as any,
                      }))
                    }
                  >
                    <option value="hours">ساعات</option>
                    <option value="days">أيام</option>
                    <option value="months">أشهر</option>
                  </SelectInput>
                </Field>

                <Field label="الشرط أو الظرف">
                  <TextInput
                    value={productForm.shelfLifeCondition}
                    onChange={(e) =>
                      setProductForm((prev) => ({
                        ...prev,
                        shelfLifeCondition: e.target.value,
                      }))
                    }
                    placeholder="مثال: مجمد في عبوته الأصلية"
                  />
                </Field>
              </div>
            </div>

            {/* الصلاحية بعد الفتح */}
            <div
              style={{
                border: '1px solid var(--border)',
                borderRadius: 8,
                padding: 12,
                backgroundColor: 'rgba(0,0,0,0.02)',
              }}
            >
              <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>
                الصلاحية بعد الفتح والاستخدام:
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 2fr', gap: 8 }}>
                <Field label="المدة">
                  <TextInput
                    type="number"
                    min={0}
                    value={String(productForm.openedShelfLifeValue)}
                    onChange={(e) =>
                      setProductForm((prev) => ({
                        ...prev,
                        openedShelfLifeValue: parseInt(e.target.value, 10) || 0,
                      }))
                    }
                  />
                </Field>

                <Field label="الوحدة">
                  <SelectInput
                    value={productForm.openedShelfLifeUnit}
                    onChange={(e) =>
                      setProductForm((prev) => ({
                        ...prev,
                        openedShelfLifeUnit: e.target.value as any,
                      }))
                    }
                  >
                    <option value="hours">ساعات</option>
                    <option value="days">أيام</option>
                  </SelectInput>
                </Field>

                <Field label="الشرط">
                  <TextInput
                    value={productForm.openedShelfLifeCondition}
                    onChange={(e) =>
                      setProductForm((prev) => ({
                        ...prev,
                        openedShelfLifeCondition: e.target.value,
                      }))
                    }
                    placeholder="مثال: مغطى في الثلاجة مع وضع استيكر التاريخ"
                  />
                </Field>
              </div>
            </div>

            <Field label="إرشادات التخزين والمناولة بالتفصيل">
              <TextArea
                rows={3}
                value={productForm.storageInstructions}
                onChange={(e) =>
                  setProductForm((prev) => ({
                    ...prev,
                    storageInstructions: e.target.value,
                  }))
                }
                placeholder="اكتب تعليمات التعامل مع المنتج، التفكيك (Thawing)، والتنظيم..."
              />
            </Field>

            <Field label="تنبيهات الحساسية أو السلامة الغذائية">
              <TextInput
                value={productForm.handlingAlerts}
                onChange={(e) =>
                  setProductForm((prev) => ({
                    ...prev,
                    handlingAlerts: e.target.value,
                  }))
                }
                placeholder="مثال: يحتوي على بيض ومشتقات حليب، يجب عزل المنتج عن مصادر التلوث..."
              />
            </Field>

            <Field label="إرفاق صورة المنتج أو مستند المواصفات (اختياري)">
              <input
                type="file"
                className="input"
                accept="image/*,.pdf"
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;
                  setProductForm((prev) => ({ ...prev, file }));
                }}
              />
            </Field>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 12 }}>
              <Button variant="ghost" onClick={() => setProductModalOpen(false)}>
                إلغاء
              </Button>
              <Button
                variant="primary"
                onClick={handleSaveProduct}
                disabled={savingItem}
                loading={savingItem}
              >
                {editingProductItem ? 'حفظ التعديلات' : 'إضافة المنتج'}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* ====================================================================
       * نافذة إضافة / تعديل مادة تشغيلية احتياطية
       * ==================================================================== */}
      {itemModalOpen && (
        <Modal
          open={itemModalOpen}
          onClose={() => setItemModalOpen(false)}
          title={editingItem ? 'تعديل مادة تشغيلية' : 'إضافة مادة تشغيلية احتياطية'}
        >
          <div className="col" style={{ gap: 14 }}>
            <Field label="عنوان المادة التشغيلية أو الوصفة" required>
              <TextInput
                value={itemForm.title}
                onChange={(e) => setItemForm((f) => ({ ...f, title: e.target.value }))}
                placeholder="مثال: وصفة تحضير الكانيليه، مواصفات التشيز كيك، معايير النظافة..."
              />
            </Field>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <Field label="تصنيف المحتوى" required>
                <SelectInput
                  value={itemForm.category}
                  onChange={(e) =>
                    setItemForm((f) => ({
                      ...f,
                      category: e.target.value as ManualItemCategory,
                    }))
                  }
                >
                  <option value="recipe">وصفة وتحضير</option>
                  <option value="product">منتج ومواصفات</option>
                  <option value="standard">معايير جودة وتشغيل</option>
                  <option value="instruction">إجراءات وتعليمات عمل</option>
                  <option value="general">دليل تشغيلي عام</option>
                </SelectInput>
              </Field>

              <Field label="ملخص موجز">
                <TextInput
                  value={itemForm.summary ?? ''}
                  onChange={(e) => setItemForm((f) => ({ ...f, summary: e.target.value }))}
                  placeholder="ملخص قصير..."
                />
              </Field>
            </div>

            <Field label="المحتوى والتعليمات" required>
              <TextArea
                rows={6}
                value={itemForm.content}
                onChange={(e) => setItemForm((f) => ({ ...f, content: e.target.value }))}
                placeholder="اكتب المعايير، المقادير، خطوات التحضير..."
              />
            </Field>

            <Field label="إرفاق ملف أو صورة توضيحية">
              <input
                type="file"
                className="input"
                accept="image/*,.pdf,.doc,.docx"
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;
                  setItemForm((f) => ({ ...f, file }));
                }}
              />
            </Field>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 12 }}>
              <Button variant="ghost" onClick={() => setItemModalOpen(false)}>
                إلغاء
              </Button>
              <Button
                variant="primary"
                onClick={handleSaveBackupItem}
                disabled={savingItem}
                loading={savingItem}
              >
                {editingItem ? 'حفظ التعديلات' : 'إضافة المادة'}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* ====================================================================
       * نافذة تأكيد الحذف
       * ==================================================================== */}
      {deleteConfirm.open && (
        <ConfirmDialog
          open={deleteConfirm.open}
          onClose={() =>
            setDeleteConfirm({
              open: false,
              type: 'manual_item',
              id: '',
              title: '',
            })
          }
          onConfirm={handleConfirmDelete}
          title={
            deleteConfirm.type === 'spreadsheet'
              ? 'حذف جدول البيانات'
              : 'حذف مادة تشغيلية'
          }
          message={`هل أنت متأكد من رغبتك في حذف «${deleteConfirm.title}»؟`}
          confirmLabel="تأكيد الحذف"
          danger
        />
      )}
    </div>
  );
}
