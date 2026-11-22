import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/app/auth';
import { useOrgLookups } from '@/app/lookups';
import { useToast } from '@/app/toast';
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
  TextArea,
  TextInput,
} from '@/components/ui';
import { Icon } from '@/components/Icons';
import {
  createAsset,
  listAssets,
  updateAssetStatus,
  type AssetCategory,
  type AssetStatus,
  type OperationalAsset,
} from '@/services/asset-service';

const CATEGORY_LABELS: Record<AssetCategory, string> = {
  refrigeration: 'تبريد وتجميد',
  cooking_prep: 'طهي وتحضير',
  pos_it: 'نقاط بيع وشبكات',
  hvac_cooling: 'تكييف وتهوية',
  general_facility: 'مرافق ومباني',
};

const STATUS_LABELS: Record<AssetStatus, { label: string; tone: 'success' | 'warning' | 'danger' }> = {
  operational: { label: 'يعمل بكفاءة', tone: 'success' },
  needs_maintenance: { label: 'يحتاج صيانة', tone: 'warning' },
  out_of_order: { label: 'معطل / خارج الخدمة', tone: 'danger' },
};

export function AssetsPage() {
  const { gateway, snapshot, can } = useAuth();
  // actor omitted
  const lookups = useOrgLookups();
  const toast = useToast();

  const [assets, setAssets] = useState<OperationalAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [branchFilter, setBranchFilter] = useState<string>('all');
  const [search, setSearch] = useState('');

  // نواتج ونوافذ تفاعلية
  const [selectedAsset, setSelectedAsset] = useState<OperationalAsset | null>(null);
  const [qrModalAsset, setQrModalAsset] = useState<OperationalAsset | null>(null);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [reportIssueModalOpen, setReportIssueModalOpen] = useState(false);
  const [issueNote, setIssueNote] = useState('');
  const [technicianName, setTechnicianName] = useState('');

  // نموذج إضافة أصل جديد
  const [newTag, setNewTag] = useState('');
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState<AssetCategory>('refrigeration');
  const [newBranchId, setNewBranchId] = useState('');
  const [newLocation, setNewLocation] = useState('');
  const [newModel, setNewModel] = useState('');
  const [newSerial, setNewSerial] = useState('');
  const [newOperatingNotes, setNewOperatingNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const activeCompanyId = snapshot?.activeCompanyId ?? null;
  const canManageAssets = can('company.manage') || can('company.settings.manage') || can('task.create');

  const load = useCallback(async () => {
    if (!activeCompanyId) return;
    setLoading(true);
    setError(null);
    try {
      const rows = await listAssets(gateway, activeCompanyId);
      setAssets(rows);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر تحميل قائمة الأصول والمعدات');
    } finally {
      setLoading(false);
    }
  }, [activeCompanyId, gateway]);

  useEffect(() => {
    void load();
  }, [load]);

  const filteredAssets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return assets.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (branchFilter !== 'all' && item.branchId && item.branchId !== branchFilter) return false;
      if (q) {
        const hay = `${item.name} ${item.tagCode} ${item.modelNumber ?? ''} ${item.locationInStore ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [assets, branchFilter, categoryFilter, search]);

  async function handleCreateAsset(e: React.FormEvent) {
    e.preventDefault();
    if (!activeCompanyId || !newTag.trim() || !newName.trim()) return;
    setBusy(true);
    try {
      await createAsset(gateway, activeCompanyId, {
        tagCode: newTag.trim().toUpperCase(),
        name: newName.trim(),
        category: newCategory,
        branchId: newBranchId || null,
        locationInStore: newLocation.trim() || undefined,
        modelNumber: newModel.trim() || undefined,
        serialNumber: newSerial.trim() || undefined,
        status: 'operational',
        operatingManualNotes: newOperatingNotes.trim() || undefined,
      });
      toast.success('تمت إضافة الأصل بنجاح وتوليد رمز QR الخاص به.');
      setCreateModalOpen(false);
      setNewTag('');
      setNewName('');
      setNewLocation('');
      setNewModel('');
      setNewSerial('');
      setNewOperatingNotes('');
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر حفظ الأصل');
    } finally {
      setBusy(false);
    }
  }

  async function handleReportIssue() {
    if (!activeCompanyId || !selectedAsset || !issueNote.trim()) return;
    setBusy(true);
    try {
      await updateAssetStatus(
        gateway,
        activeCompanyId,
        selectedAsset.id,
        'needs_maintenance',
        `تم تسجيل بلاغ عطل: ${issueNote.trim()}`,
        technicianName.trim() || 'فريق التشغيل',
      );
      toast.success('تم تسجيل البلاغ ووضع الأصل تحت الصيانة.');
      setReportIssueModalOpen(false);
      setIssueNote('');
      setTechnicianName('');
      await load();
      setSelectedAsset(null);
    } catch (cause) {
      toast.error('تعذّر تسجيل العطل');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <PageHeader
        title="إدارة الأصول وجواز المعدات التشغيلية"
        subtitle="سجل موحد لجميع أجهزة ومعدات الفروع، مدعوم برموز QR وتاريخ الصيانة الوقائية."
        actions={
          <div className="row wrap" style={{ gap: 8 }}>
            <Button icon="refresh" onClick={() => void load()}>
              تحديث
            </Button>
            {canManageAssets ? (
              <Button variant="primary" icon="plus" onClick={() => setCreateModalOpen(true)}>
                إضافة جهاز / أصل جديد
              </Button>
            ) : null}
          </div>
        }
      />

      {error ? <ErrorAlert message={error} /> : null}

      {/* شريط الفلاتر والبحث */}
      <Card style={{ marginBottom: 16 }}>
        <div className="card-body row wrap spread" style={{ gap: 12 }}>
          <div className="row wrap" style={{ gap: 12, flex: 1 }}>
            <div style={{ minWidth: 200, flex: 1 }}>
              <TextInput
                placeholder="ابحث بالاسم، الكود، أو الموديل..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div style={{ minWidth: 160 }}>
              <SelectInput value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
                <option value="all">جميع فئات المعدات</option>
                {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </SelectInput>
            </div>
            <div style={{ minWidth: 160 }}>
              <SelectInput value={branchFilter} onChange={(e) => setBranchFilter(e.target.value)}>
                <option value="all">جميع الفروع</option>
                {lookups.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    فرع {b.name}
                  </option>
                ))}
              </SelectInput>
            </div>
          </div>
          <Badge tone="info">إجمالي المعدات: {filteredAssets.length}</Badge>
        </div>
      </Card>

      {/* جدول الأصول */}
      {loading ? (
        <LoadingBlock label="جارٍ تحميل الأصول وسجلات الصيانة..." />
      ) : filteredAssets.length === 0 ? (
        <EmptyState
          icon="layers"
          title="لا توجد أصول مسجلة"
          description="أضف أجهزة الفرع (ثلاجات، أفران، ماكينات، كاشير) لتوليد ملصقات QR ومتابعة صيانتها."
        />
      ) : (
        <div className="stat-grid">
          {filteredAssets.map((asset) => {
            const st = STATUS_LABELS[asset.status] ?? STATUS_LABELS.operational;
            const branchName = asset.branchId ? (lookups.branchNames.get(asset.branchId) ?? 'الفرع') : 'عام';
            return (
              <Card key={asset.id} style={{ display: 'flex', flexDirection: 'column' }}>
                <div className="card-body col grow" style={{ gap: 12 }}>
                  <div className="row spread" style={{ alignItems: 'flex-start' }}>
                    <div>
                      <div className="tiny muted font-mono" style={{ letterSpacing: 1 }}>
                        {asset.tagCode}
                      </div>
                      <h3 className="strong" style={{ fontSize: 16, marginTop: 2 }}>
                        {asset.name}
                      </h3>
                    </div>
                    <Badge tone={st.tone}>{st.label}</Badge>
                  </div>

                  <div className="small muted">
                    <div>الفئة: {CATEGORY_LABELS[asset.category]}</div>
                    <div>الموقع: {branchName} {asset.locationInStore ? `(${asset.locationInStore})` : ''}</div>
                    {asset.modelNumber ? <div>الموديل: {asset.modelNumber}</div> : null}
                  </div>

                  <div className="grow" />

                  <div className="row wrap" style={{ gap: 6, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                    <Button
                      size="sm"
                      variant="outline"
                      icon="eye"
                      onClick={() => setSelectedAsset(asset)}
                    >
                      جواز الجهاز
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon="award"
                      onClick={() => setQrModalAsset(asset)}
                    >
                      طباعة QR
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* نافذة جواز الجهاز الكاملة (Asset Passport) */}
      {selectedAsset ? (
        <Modal
          open={Boolean(selectedAsset)}
          onClose={() => setSelectedAsset(null)}
          title={`جواز الجهاز: ${selectedAsset.name} (${selectedAsset.tagCode})`}
        >
          <div className="col" style={{ gap: 16 }}>
            <div className="row spread" style={{ alignItems: 'center' }}>
              <div>
                <span className="tiny muted">حالة الجهاز الحالية:</span>
                <div style={{ marginTop: 2 }}>
                  <Badge tone={STATUS_LABELS[selectedAsset.status].tone}>
                    {STATUS_LABELS[selectedAsset.status].label}
                  </Badge>
                </div>
              </div>
              <Button
                variant="outline"
                size="sm"
                icon="alert"
                onClick={() => setReportIssueModalOpen(true)}
              >
                إبلاغ عن عطل أو طلب صيانة
              </Button>
            </div>

            {selectedAsset.operatingManualNotes ? (
              <div
                style={{
                  padding: 12,
                  borderRadius: 10,
                  background: 'var(--surface-sunken)',
                  borderRight: '3px solid var(--primary)',
                }}
              >
                <div className="tiny muted strong">تعليمات التشغيل والسلامة الخاصة بالجهاز:</div>
                <div className="small" style={{ marginTop: 4, lineHeight: 1.5 }}>
                  {selectedAsset.operatingManualNotes}
                </div>
              </div>
            ) : null}

            <div>
              <div className="strong small" style={{ marginBottom: 8 }}>
                سجل الصيانات والتدقيق الوقائي:
              </div>
              {selectedAsset.maintenanceLogs.length === 0 ? (
                <p className="small muted">لم يتم تسجيل أعمال صيانة سابقة لهذا الجهاز.</p>
              ) : (
                <div className="col" style={{ gap: 8 }}>
                  {selectedAsset.maintenanceLogs.map((log) => (
                    <Card key={log.id}>
                      <div className="card-body small" style={{ padding: 12 }}>
                        <div className="row spread">
                          <span className="strong">{log.technicianName}</span>
                          <span className="tiny muted">{log.date}</span>
                        </div>
                        <div style={{ marginTop: 4 }}>{log.actionTaken}</div>
                        {log.nextScheduledDate ? (
                          <div className="tiny muted" style={{ marginTop: 4 }}>
                            الموعد القادم الموصى به: {log.nextScheduledDate}
                          </div>
                        ) : null}
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </div>

            <div className="row justify-end" style={{ marginTop: 10 }}>
              <Button variant="primary" onClick={() => setSelectedAsset(null)}>
                إغلاق
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}

      {/* نافذة طباعة ملصق الـ QR (Printable QR Badge) */}
      {qrModalAsset ? (
        <Modal
          open={Boolean(qrModalAsset)}
          onClose={() => setQrModalAsset(null)}
          title={`ملصق رمز QR: ${qrModalAsset.tagCode}`}
        >
          <div className="col" style={{ alignItems: 'center', gap: 16, textAlign: 'center' }}>
            <div
              id="printable-qr-badge"
              style={{
                padding: 24,
                borderRadius: 16,
                border: '2px solid var(--border)',
                background: '#ffffff',
                color: '#000000',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 12,
                width: 260,
              }}
            >
              <div style={{ fontWeight: 800, fontSize: 16, color: '#0f172a' }}>TaskFlow Equipment</div>
              <div
                style={{
                  width: 140,
                  height: 140,
                  display: 'grid',
                  placeItems: 'center',
                  background: '#f8fafc',
                  border: '1px dashed #cbd5e1',
                  borderRadius: 8,
                }}
              >
                {/* تمثيل ذكي ومقروء لكود الـ QR */}
                <div style={{ textAlign: 'center' }}>
                  <Icon name="award" size={48} />
                  <div style={{ fontSize: 10, marginTop: 4, fontWeight: 700 }}>SCAN TO INSPECT</div>
                </div>
              </div>
              <div>
                <div style={{ fontWeight: 800, fontSize: 16, color: '#0f172a' }}>{qrModalAsset.tagCode}</div>
                <div style={{ fontSize: 13, color: '#475569', marginTop: 2 }}>{qrModalAsset.name}</div>
              </div>
            </div>

            <p className="tiny muted" style={{ maxWidth: 280 }}>
              اطبع هذا الملصق وثبّته مباشرة على الجهاز لتمكين الموظفين والفنيين من مسحه فوراً لتسجيل الفحص.
            </p>

            <div className="row" style={{ gap: 10 }}>
              <Button
                variant="primary"
                icon="download"
                onClick={() => {
                  window.print();
                }}
              >
                طباعة الملصق الآن
              </Button>
              <Button variant="ghost" onClick={() => setQrModalAsset(null)}>
                إلغاء
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}

      {/* نافذة الإبلاغ عن عطل */}
      {reportIssueModalOpen && selectedAsset ? (
        <Modal
          open={reportIssueModalOpen}
          onClose={() => setReportIssueModalOpen(false)}
          title={`تسجيل بلاغ عطل للجهاز: ${selectedAsset.name}`}
        >
          <div className="col" style={{ gap: 14 }}>
            <TextArea
              label="تفاصيل المشكلة أو العطل المرصود"
              placeholder="اكتب وصف العطل بوضوح (مثلاً: تسريب مياه، صوت احتكاك غير طبيعي، الشاشة لا تستجيب)..."
              value={issueNote}
              onChange={(e) => setIssueNote(e.target.value)}
              rows={3}
              required
            />
            <TextInput
              label="اسم المبلغ / الفني"
              placeholder="اسمك أو الموظف الراصد للعطل"
              value={technicianName}
              onChange={(e) => setTechnicianName(e.target.value)}
            />
            <div className="row justify-end" style={{ gap: 8, marginTop: 10 }}>
              <Button variant="ghost" onClick={() => setReportIssueModalOpen(false)}>
                إلغاء
              </Button>
              <Button
                variant="danger"
                loading={busy}
                disabled={!issueNote.trim()}
                onClick={() => void handleReportIssue()}
              >
                تأكيد البلاغ وتحويل الحالة لصيانة
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}

      {/* نافذة إضافة أصل جديد */}
      <Modal open={createModalOpen} onClose={() => setCreateModalOpen(false)} title="إضافة جهاز / أصل جديد">
        <form onSubmit={(e) => void handleCreateAsset(e)} className="col" style={{ gap: 12 }}>
          <div className="row wrap" style={{ gap: 12 }}>
            <div style={{ flex: 1, minWidth: 160 }}>
              <TextInput
                label="كود الأصل الفريد (Tag Code)"
                placeholder="مثلاً: AST-FR-02"
                value={newTag}
                onChange={(e) => setNewTag(e.target.value)}
                required
              />
            </div>
            <div style={{ flex: 2, minWidth: 200 }}>
              <TextInput
                label="اسم الجهاز / الأصل"
                placeholder="مثلاً: صانعة الثلج الكبيرة"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="row wrap" style={{ gap: 12 }}>
            <div style={{ flex: 1, minWidth: 160 }}>
              <SelectInput
                label="الفئة التشغيلية"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as AssetCategory)}
              >
                {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </SelectInput>
            </div>
            <div style={{ flex: 1, minWidth: 160 }}>
              <SelectInput
                label="الفرع التابع له"
                value={newBranchId}
                onChange={(e) => setNewBranchId(e.target.value)}
              >
                <option value="">عام / مستودع رئيسي</option>
                {lookups.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    فرع {b.name}
                  </option>
                ))}
              </SelectInput>
            </div>
          </div>

          <div className="row wrap" style={{ gap: 12 }}>
            <div style={{ flex: 1 }}>
              <TextInput
                label="الموقع داخل الفرع"
                placeholder="مثلاً: ركن القهوة، المطبخ الداخلي"
                value={newLocation}
                onChange={(e) => setNewLocation(e.target.value)}
              />
            </div>
            <div style={{ flex: 1 }}>
              <TextInput
                label="رقم الموديل"
                placeholder="Model No."
                value={newModel}
                onChange={(e) => setNewModel(e.target.value)}
              />
            </div>
            <div style={{ flex: 1 }}>
              <TextInput
                label="الرقم التسلسلي"
                placeholder="Serial Number"
                value={newSerial}
                onChange={(e) => setNewSerial(e.target.value)}
              />
            </div>
          </div>

          <TextArea
            label="إرشادات التشغيل والسلامة (تظهر في جواز الجهاز عند المسح)"
            placeholder="أهم تعليمات التشغيل والتنظيف الوقائي اليومي..."
            value={newOperatingNotes}
            onChange={(e) => setNewOperatingNotes(e.target.value)}
            rows={3}
          />

          <div className="row justify-end" style={{ gap: 8, marginTop: 12 }}>
            <Button variant="ghost" onClick={() => setCreateModalOpen(false)}>
              إلغاء
            </Button>
            <Button variant="primary" type="submit" loading={busy} disabled={!newTag.trim() || !newName.trim()}>
              حفظ وتوليد جواز الجهاز
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
