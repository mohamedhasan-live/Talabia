import { useEffect, useState } from 'react';
import type { OrgEntityType, OrgLifecycleAction } from '@/domain/types';
import { Button, Modal, TextInput } from './ui';

export interface OrgLifecycleRequest {
  entityType: OrgEntityType;
  entityId: string;
  action: OrgLifecycleAction;
  name: string;
  scopeType?: 'platform' | 'company' | 'brand' | 'branch';
  scopeId?: string | null;
  description?: string;
}

const ACTION_LABEL: Record<OrgLifecycleAction, string> = {
  suspend: 'إيقاف',
  activate: 'تنشيط',
  delete: 'حذف',
  restore: 'استعادة',
  purge: 'حذف نهائي',
};

const ENTITY_LABEL: Record<OrgEntityType, string> = {
  company: 'المنشأة',
  brand: 'العلامة التجارية',
  branch: 'الفرع',
  membership: 'الموظف',
  placement: 'ارتباط الموظف',
};

export function OrgLifecycleDialog({
  request,
  onClose,
  onConfirm,
}: {
  request: OrgLifecycleRequest | null;
  onClose: () => void;
  onConfirm: (reason: string, confirmation: string) => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setReason('');
    setConfirmation('');
    setError(null);
    setBusy(false);
  }, [request?.entityId, request?.action]);

  if (!request) return null;
  const action = request.action;
  const danger = action === 'delete' || action === 'purge';
  const requiresReason = action === 'delete' || action === 'suspend';
  const requiresConfirmation = action === 'purge';
  const title = `${ACTION_LABEL[action]} ${ENTITY_LABEL[request.entityType]}`;

  const submit = async () => {
    if (requiresConfirmation && confirmation.trim() !== request.name) {
      setError('اكتب الاسم حرفيًا كما هو للتأكيد.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onConfirm(reason.trim(), confirmation.trim());
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر تنفيذ الإجراء');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      title={title}
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <Button type="button" onClick={onClose} disabled={busy}>
            إلغاء
          </Button>
          <Button
            type="button"
            variant={danger ? 'danger' : 'primary'}
            loading={busy}
            onClick={() => void submit()}
          >
            {ACTION_LABEL[action]}
          </Button>
        </>
      }
    >
      <div className="stack" style={{ gap: 14 }}>
        <div className="small" style={{ color: 'var(--text-2)' }}>
          {action === 'delete' &&
            `سيُخفى ${ENTITY_LABEL[request.entityType]} «${request.name}» تشغيليًا مع الاحتفاظ ببياناته وإمكانية استعادته.`}
          {action === 'restore' &&
            `ستُعاد «${request.name}» إذا كانت متاحة. العناصر المحذوفة أو الموقوفة بشكل مستقل تبقى كما هي.`}
          {action === 'suspend' &&
            `سيتوقف وصول «${request.name}» مؤقتًا دون حذف بياناته.`}
          {action === 'activate' && `سيُعاد تفعيل «${request.name}» ضمن حدود العنصر الأب.`}
          {action === 'purge' &&
            `الحذف النهائي لا يمكن التراجع عنه. لن يُسمح به إذا وُجد تاريخ تشغيلي أو مهام مرتبطة.`}
        </div>

        {request.description ? <div className="small">{request.description}</div> : null}

        {requiresReason ? (
          <label className="field">
            <span>سبب الإجراء {action === 'delete' ? '(موصى به)' : '(اختياري)'}</span>
            <textarea
              className="input"
              rows={3}
              maxLength={500}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="سبب واضح يظهر في سجل التدقيق"
            />
          </label>
        ) : null}

        {requiresConfirmation ? (
          <label className="field">
            <span>اكتب «{request.name}» للتأكيد</span>
            <TextInput
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              autoComplete="off"
            />
          </label>
        ) : null}

        {error ? <div className="form-error">{error}</div> : null}
      </div>
    </Modal>
  );
}
