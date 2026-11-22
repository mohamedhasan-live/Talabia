import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/app/auth';
import { getCachedData, setCachedData, type NotificationsCachedData } from '@/app/data-cache';
import {
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorAlert,
  LoadingBlock,
  PageHeader,
  Tabs,
} from '@/components/ui';
import { Icon } from '@/components/Icons';
import { listMyNotifications, markAllRead, markRead } from '@/services/notification-service';
import { formatDateTime, relativeTime } from '@/lib/format';
import type { AppNotification } from '@/domain/types';

const TYPE_LABELS: Record<string, string> = {
  'task.assigned': 'إسناد مهمة',
  'task.due_soon': 'اقتراب موعد',
  'task.overdue': 'تأخر مهمة',
  'task.completed': 'إنجاز مهمة',
  'task.approval_pending': 'بانتظار اعتماد',
  'task.returned': 'إرجاع مهمة',
  'task.approved': 'اعتماد مهمة',
  'task.reopened': 'إعادة فتح',
  'task.cancelled': 'إلغاء مهمة',
  'attachment.upload_failed': 'فشل رفع',
  'sync.failed': 'فشل مزامنة',
};

const TYPE_ICONS: Record<string, 'inbox' | 'clock' | 'alert' | 'check-circle' | 'undo' | 'paperclip'> = {
  'task.assigned': 'inbox',
  'task.due_soon': 'clock',
  'task.overdue': 'alert',
  'task.completed': 'check-circle',
  'task.approval_pending': 'check-circle',
  'task.returned': 'undo',
  'task.approved': 'check-circle',
  'attachment.upload_failed': 'paperclip',
  'sync.failed': 'alert',
};

export function NotificationsPage() {
  const { gateway, snapshot, settings, refreshNotifications } = useAuth();
  const navigate = useNavigate();

  const activeCompanyId = snapshot?.activeCompanyId ?? null;
  const cacheKey = activeCompanyId ? `notifications:${activeCompanyId}` : '';
  const cached = cacheKey ? getCachedData<NotificationsCachedData>(cacheKey) : undefined;

  const [items, setItems] = useState<AppNotification[]>(() => cached?.notifications ?? []);
  const [tab, setTab] = useState<'all' | 'unread'>('all');
  const [loading, setLoading] = useState<boolean>(() => !cached);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (isSilent = false) => {
    if (!activeCompanyId) return;
    const currentCached = cacheKey ? getCachedData<NotificationsCachedData>(cacheKey) : undefined;
    if (!isSilent && !currentCached) {
      setLoading(true);
    }
    setError(null);
    try {
      const rows = await listMyNotifications(gateway, activeCompanyId, 200);
      setItems(rows);
      if (cacheKey) {
        setCachedData(cacheKey, { notifications: rows });
      }
    } catch (cause) {
      if (!currentCached) {
        setError(cause instanceof Error ? cause.message : 'تعذّر تحميل الإشعارات');
      }
    } finally {
      setLoading(false);
    }
  }, [activeCompanyId, cacheKey, gateway]);

  useEffect(() => {
    const existing = cacheKey ? getCachedData<NotificationsCachedData>(cacheKey) : undefined;
    if (existing) {
      setItems(existing.notifications);
      setLoading(false);
      void load(true);
    } else {
      void load(false);
    }
  }, [cacheKey, load]);

  const visible = tab === 'unread' ? items.filter((item) => !item.readAt) : items;
  const unread = items.filter((item) => !item.readAt).length;
  const timeZone = settings?.timeZone ?? 'Asia/Riyadh';

  async function open(item: AppNotification) {
    if (!snapshot) return;
    if (!item.readAt) {
      try {
        await markRead(gateway, item.id, snapshot.session.userId);
        setItems((current) =>
          current.map((entry) => (entry.id === item.id ? { ...entry, readAt: new Date().toISOString() } : entry)),
        );
        await refreshNotifications();
      } catch {
        // المتابعة للهدف حتى لو تعذّر تعليم القراءة
      }
    }
    if (item.taskId) navigate(`/tasks/${item.taskId}`);
  }

  return (
    <div className="page">
      <PageHeader
        title="الإشعارات"
        subtitle="تنبيهات الإسناد والاستحقاق والاعتماد. لا تُرسل تنبيهات إلى مستخدم خارج نطاق صلاحية المهمة."
        actions={
          <Button
            icon="check"
            loading={busy}
            disabled={unread === 0}
            onClick={async () => {
              if (!snapshot?.activeCompanyId) return;
              setBusy(true);
              try {
                await markAllRead(gateway, snapshot.activeCompanyId, snapshot.session.userId);
                await load();
                await refreshNotifications();
              } catch (cause) {
                setError(cause instanceof Error ? cause.message : 'تعذّر تعليم الكل كمقروء');
              } finally {
                setBusy(false);
              }
            }}
          >
            تعليم الكل كمقروء
          </Button>
        }
      />

      <Tabs
        tabs={[
          { key: 'all', label: 'الكل', count: items.length },
          { key: 'unread', label: 'غير مقروء', count: unread },
        ]}
        value={tab}
        onChange={setTab}
      />

      {error ? <ErrorAlert message={error} /> : null}

      <Card>
        <CardHeader
          title={tab === 'unread' ? `غير المقروء (${unread})` : `كل الإشعارات (${items.length})`}
          actions={
            <Button size="sm" variant="ghost" icon="refresh" onClick={() => void load()}>
              تحديث
            </Button>
          }
        />
        {loading && items.length === 0 ? (
          <LoadingBlock />
        ) : visible.length === 0 ? (
          <EmptyState
            icon="bell"
            title={tab === 'unread' ? 'لا إشعارات غير مقروءة' : 'لا إشعارات بعد'}
            description="ستظهر هنا تنبيهات الإسناد والمواعيد والاعتماد."
          />
        ) : (
          <div>
            {visible.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`notification-item ${item.readAt ? '' : 'unread'}`}
                onClick={() => void open(item)}
              >
                <span className="notif-icon">
                  <Icon name={TYPE_ICONS[item.type] ?? 'bell'} size={17} />
                </span>
                <span className="grow">
                  <span className="notif-title">
                    {item.title}
                    {!item.readAt ? <span className="badge badge-primary" style={{ marginInlineStart: 6 }}>جديد</span> : null}
                  </span>
                  <span className="notif-body">{item.body ?? TYPE_LABELS[item.type] ?? item.type}</span>
                  <span className="tiny muted" style={{ display: 'block', marginTop: 2 }}>
                    {relativeTime(item.createdAt)} · {formatDateTime(item.createdAt, timeZone)}
                  </span>
                </span>
                {item.taskId ? <Icon name="chevron-left" size={16} /> : null}
              </button>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
