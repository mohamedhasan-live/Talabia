import { Badge, Button, Card, Modal } from '@/components/ui';
import { Icon } from '@/components/Icons';
import type { Attachment, Task } from '@/domain/types';
import { inspectTaskProof } from '@/services/ai-inspection-service';

export function AiInspectionModal({
  open,
  onClose,
  task,
  attachment,
  onAutoApprove,
}: {
  open: boolean;
  onClose: () => void;
  task: Task;
  attachment: Attachment;
  onAutoApprove?: () => void;
}) {
  if (!open) return null;

  const result = inspectTaskProof(task, attachment);

  return (
    <Modal open={open} onClose={onClose} title="التحقق الذكي بالذكاء الاصطناعي (AI Auto-Inspection)">
      <div className="col" style={{ gap: 16 }}>
        {/* رأس التقييم */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '16px 20px',
            borderRadius: 14,
            background:
              result.status === 'passed'
                ? 'rgba(34, 197, 94, 0.12)'
                : 'rgba(234, 179, 8, 0.12)',
            border: `1px solid ${
              result.status === 'passed' ? 'rgba(34, 197, 94, 0.3)' : 'rgba(234, 179, 8, 0.3)'
            }`,
          }}
        >
          <div className="row" style={{ gap: 12, alignItems: 'center' }}>
            <span
              style={{
                fontSize: 28,
                color: result.status === 'passed' ? 'var(--success)' : 'var(--warning)',
              }}
            >
              <Icon name={result.status === 'passed' ? 'check-circle' : 'alert'} size={32} />
            </span>
            <div>
              <div style={{ fontWeight: 700, fontSize: 16 }}>
                {result.categoryLabel}
              </div>
              <div className="small muted">
                الملف المفحوص: {attachment.fileName}
              </div>
            </div>
          </div>
          <div style={{ textAlign: 'left' }}>
            <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--primary)' }}>
              {result.score}%
            </div>
            <Badge tone={result.status === 'passed' ? 'success' : 'warning'}>
              {result.status === 'passed' ? 'مطابق للاشتراطات' : 'تنبيه للمراجعة'}
            </Badge>
          </div>
        </div>

        {/* المؤشرات المكتشفة بالـ OCR إن وُجدت */}
        {result.detectedMetrics && result.detectedMetrics.length > 0 ? (
          <div>
            <div className="strong small" style={{ marginBottom: 8 }}>
              المؤشرات الرقمية المكتشفة بالـ OCR:
            </div>
            <div className="row wrap" style={{ gap: 10 }}>
              {result.detectedMetrics.map((m, idx) => (
                <Card key={idx} style={{ flex: 1, minWidth: 160 }}>
                  <div className="card-body" style={{ padding: 12 }}>
                    <div className="tiny muted">{m.label}</div>
                    <div className="row spread" style={{ alignItems: 'center', marginTop: 4 }}>
                      <span style={{ fontSize: 18, fontWeight: 700 }}>{m.value}</span>
                      <Badge tone={m.isSafe ? 'success' : 'danger'}>
                        {m.isSafe ? 'آمن ومطابق' : 'خارج النطاق'}
                      </Badge>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          </div>
        ) : null}

        {/* الملاحظات ونتائج الفحص */}
        <Card>
          <div className="card-body col" style={{ gap: 10 }}>
            <div className="strong small">مخرجات التحليل والتعرف البصري:</div>
            <ul style={{ paddingRight: 20, margin: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
              {result.findings.map((f, i) => (
                <li key={i} className="small" style={{ lineHeight: 1.6 }}>
                  {f}
                </li>
              ))}
            </ul>
          </div>
        </Card>

        {/* التوصية التشغيلية */}
        <div
          style={{
            padding: 14,
            borderRadius: 10,
            background: 'var(--surface-sunken)',
            borderRight: '4px solid var(--primary)',
          }}
        >
          <div className="tiny muted">التوصية الآلية:</div>
          <div className="small strong" style={{ marginTop: 2 }}>
            {result.recommendation}
          </div>
        </div>

        {/* أزرار الإجراء */}
        <div className="row spread" style={{ marginTop: 8 }}>
          <Button variant="ghost" onClick={onClose}>
            إغلاق
          </Button>
          {onAutoApprove && result.status === 'passed' ? (
            <Button
              variant="primary"
              icon="check"
              onClick={() => {
                onAutoApprove();
                onClose();
              }}
            >
              اعتماد المهمة بناءً على فحص الذكاء الاصطناعي
            </Button>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}
