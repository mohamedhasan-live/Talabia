import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useActor, useAuth } from '@/app/auth';
import { useToast } from '@/app/toast';
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorAlert,
  LoadingBlock,
  PageHeader,
} from '@/components/ui';
import { Icon } from '@/components/Icons';
import { UPLOAD_ACCEPT_ATTRIBUTE } from '@/domain/settings';
import type { Branch, Membership, MembershipProfile } from '@/domain/types';
import { formatDateTime } from '@/lib/format';
import { attachmentUrl } from '@/services/attachment-service';
import { listBranches } from '@/services/org-service';
import {
  buildDmChannelId,
  deleteChatMessage,
  getChatLastReadTimestamp,
  listChatMessages,
  markChatChannelRead,
  sendChatMessage,
  type ChatMessageRecord,
} from '@/services/operations-hub-service';

interface MemberContact {
  membershipId: string;
  userId: string;
  fullName: string;
  jobTitle: string;
  branchId: string | null;
  avatarDataUrl: string | null;
}

export function parseDmParticipantIds(channelId: string): [string, string] | null {
  if (!channelId.startsWith('dm:')) return null;
  const raw = channelId.slice(3);
  const parts = raw.includes('_') ? raw.split('_') : raw.split(':');
  if (parts.length >= 2 && parts[0] && parts[1]) {
    return [parts[0], parts[1]];
  }
  return null;
}

function ChatMediaAttachment({
  attachmentId,
  fileName,
  mediaKind,
}: {
  attachmentId: string;
  fileName: string | null;
  mediaKind: ChatMessageRecord['mediaKind'];
}) {
  const { gateway } = useAuth();
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void attachmentUrl(gateway, attachmentId, 900)
      .then((signed) => {
        if (active) setUrl(signed);
      })
      .catch(() => {
        if (active) setUrl(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [attachmentId, gateway]);

  if (loading) {
    return <span className="tiny muted">جارٍ تحميل المرفق…</span>;
  }
  if (!url) {
    return (
      <span className="tiny muted">
        <Icon name="paperclip" size={13} /> {fileName ?? 'مرفق تم حذفه من التخزين'}
      </span>
    );
  }

  if (mediaKind === 'image') {
    return (
      <a href={url} target="_blank" rel="noreferrer" style={{ display: 'block', marginTop: 6 }}>
        <img
          src={url}
          alt={fileName ?? 'صورة'}
          style={{
            maxWidth: '100%',
            maxHeight: 240,
            borderRadius: 10,
            objectFit: 'cover',
            border: '1px solid var(--border)',
          }}
        />
      </a>
    );
  }

  if (mediaKind === 'audio') {
    return (
      <div style={{ marginTop: 6 }}>
        <audio controls src={url} style={{ maxWidth: 260, height: 36 }} />
      </div>
    );
  }

  if (mediaKind === 'video') {
    return (
      <div style={{ marginTop: 6 }}>
        <video
          controls
          src={url}
          style={{ maxWidth: '100%', maxHeight: 240, borderRadius: 10 }}
        />
      </div>
    );
  }

  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="btn btn-sm btn-outline"
      style={{ marginTop: 6, width: 'fit-content' }}
    >
      <Icon name="download" size={14} /> {fileName ?? 'تنزيل المرفق'}
    </a>
  );
}

export function ChatPage() {
  const { gateway, snapshot, settings, can, refreshChatUnread } = useAuth();
  const actor = useActor();
  const toast = useToast();
  const myUserId = snapshot?.session.userId ?? '';

  const [branches, setBranches] = useState<Branch[]>([]);
  const [contacts, setContacts] = useState<MemberContact[]>([]);
  const [allMessages, setAllMessages] = useState<ChatMessageRecord[]>([]);
  const [selectedChannel, setSelectedChannel] = useState<string>('company:general');
  const [mobilePane, setMobilePane] = useState<'list' | 'chat'>('list');
  const [chatCategoryTab, setChatCategoryTab] = useState<'all' | 'dms' | 'channels'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [text, setText] = useState('');
  const [attachedFile, setAttachedFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // التسجيل الصوتي المباشر
  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const activeCompanyId = snapshot?.activeCompanyId ?? null;
  const currentMembership = snapshot?.memberships.find((m) => m.companyId === activeCompanyId) ?? null;
  const senderName =
    snapshot?.membershipProfile?.fullName ??
    snapshot?.profile?.fullName ??
    snapshot?.session.email ??
    'عضو';
  const senderRoleLabel = currentMembership?.isCompanyOwner
    ? 'مالك المنشأة'
    : currentMembership?.jobTitle?.trim() || 'موظف';

  const loadData = useCallback(
    async (silent = false) => {
      if (!activeCompanyId) return;
      if (!silent) setLoading(true);
      try {
        const [branchRows, memberships, profiles, memberProfiles, messages] = await Promise.all([
          listBranches(gateway, activeCompanyId).catch(() => [] as Branch[]),
          gateway
            .table('memberships')
            .list({
              filter: { companyId: { op: 'eq', value: activeCompanyId }, deletedAt: { op: 'isNull' } },
            })
            .catch(() => [] as Membership[]),
          gateway.commands.listCompanyProfiles({ companyId: activeCompanyId }).catch(() => []),
          gateway
            .table('membership_profiles')
            .list({
              filter: { companyId: { op: 'eq', value: activeCompanyId } },
            })
            .catch(() => [] as MembershipProfile[]),
          listChatMessages(gateway, activeCompanyId),
        ]);

        const contactMap = new Map<string, MemberContact>();
        const myUid = snapshot?.session.userId ?? '';

        // 1. من جدول membership_profiles (متاح قراءته لجميع أعضاء المنشأة بدون قيود صلاحية)
        for (const mp of memberProfiles) {
          if (mp.userId === myUid) continue;
          contactMap.set(mp.userId, {
            membershipId: mp.membershipId || mp.id,
            userId: mp.userId,
            fullName: mp.fullName || (window as unknown as { __talPeople?: Record<string, string> }).__talPeople?.[mp.userId] || 'عضو منشأة',
            jobTitle: 'عضو فريق',
            branchId: null,
            avatarDataUrl: mp.avatarDataUrl || null,
          });
        }

        // 2. تدعيم البيانات من جدول العضويات إن توفرت صلاحية قراءته
        for (const m of memberships) {
          if (m.userId === myUid) continue;
          const existing = contactMap.get(m.userId);
          if (existing) {
            existing.membershipId = m.id;
            existing.jobTitle = m.isCompanyOwner ? 'مالك المنشأة' : m.jobTitle || existing.jobTitle;
            existing.branchId = m.primaryBranchId;
          } else {
            contactMap.set(m.userId, {
              membershipId: m.id,
              userId: m.userId,
              fullName: (window as unknown as { __talPeople?: Record<string, string> }).__talPeople?.[m.userId] || `موظف (${m.employeeNo ?? m.id.slice(0, 6)})`,
              jobTitle: m.isCompanyOwner ? 'مالك المنشأة' : m.jobTitle || 'عضو فريق',
              branchId: m.primaryBranchId,
              avatarDataUrl: null,
            });
          }
        }

        // 3. تدعيم البيانات من أوامر profiles (متاح لجميع الموظفين)
        for (const prof of profiles) {
          if (prof.userId === myUid) continue;
          const existing = contactMap.get(prof.userId);
          if (existing) {
            if (prof.fullName) existing.fullName = prof.fullName;
            if (prof.avatarDataUrl) existing.avatarDataUrl = prof.avatarDataUrl;
            if (prof.membershipId) existing.membershipId = prof.membershipId;
          } else {
            contactMap.set(prof.userId, {
              membershipId: prof.membershipId || prof.userId,
              userId: prof.userId,
              fullName: prof.fullName || 'عضو منشأة',
              jobTitle: 'عضو فريق',
              branchId: null,
              avatarDataUrl: prof.avatarDataUrl || null,
            });
          }
        }

        // 4. تدعيم مؤكد من الرسائل المباشرة ورسائل القنوات
        for (const msg of messages) {
          if (msg.channelId.startsWith('dm:')) {
            const parts = parseDmParticipantIds(msg.channelId);
            if (parts && parts.includes(myUid)) {
              const otherId = parts[0] === myUid ? parts[1] : parts[0];
              if (otherId && otherId !== myUid) {
                const existing = contactMap.get(otherId);
                const senderNameFromMsg = msg.senderUserId === otherId ? msg.senderName : null;
                const senderRoleFromMsg = msg.senderUserId === otherId ? msg.senderRoleLabel : null;
                if (existing) {
                  if (senderNameFromMsg && (!existing.fullName || existing.fullName === 'عضو منشأة')) {
                    existing.fullName = senderNameFromMsg;
                  }
                  if (senderRoleFromMsg) {
                    existing.jobTitle = senderRoleFromMsg;
                  }
                } else {
                  contactMap.set(otherId, {
                    membershipId: otherId,
                    userId: otherId,
                    fullName: senderNameFromMsg || 'زميل عمل / مشرف',
                    jobTitle: senderRoleFromMsg || 'عضو فريق',
                    branchId: null,
                    avatarDataUrl: null,
                  });
                }
              }
            }
          } else if (msg.senderUserId && msg.senderUserId !== myUid) {
            const existing = contactMap.get(msg.senderUserId);
            if (!existing && msg.senderName) {
              contactMap.set(msg.senderUserId, {
                membershipId: msg.senderUserId,
                userId: msg.senderUserId,
                fullName: msg.senderName,
                jobTitle: msg.senderRoleLabel || 'عضو فريق',
                branchId: null,
                avatarDataUrl: null,
              });
            }
          }
        }

        const contactList = Array.from(contactMap.values()).sort((a, b) =>
          a.fullName.localeCompare(b.fullName, 'ar'),
        );

        setBranches(branchRows.filter((b) => !b.deletedAt && b.status === 'active'));
        setContacts(contactList);
        setAllMessages(messages);
      } catch (cause) {
        if (!silent) {
          setError(cause instanceof Error ? cause.message : 'تعذّر تحميل المحادثات');
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [activeCompanyId, gateway, snapshot?.session.userId],
  );

  useEffect(() => {
    void loadData(false);
    const interval = window.setInterval(() => void loadData(true), 8000);
    return () => window.clearInterval(interval);
  }, [loadData]);

  // تحديد أول محادثة واردة بها رسائل غير مقروءة تلقائيًا عند الفتح
  const autoSelectedRef = useRef(false);
  useEffect(() => {
    if (autoSelectedRef.current || allMessages.length === 0 || !myUserId) return;
    for (const msg of allMessages) {
      if (
        msg.senderUserId !== myUserId &&
        msg.channelId.startsWith('dm:') &&
        msg.channelId.includes(myUserId)
      ) {
        const lastRead = getChatLastReadTimestamp(msg.channelId, myUserId);
        if (msg.createdAt > lastRead) {
          const parts = parseDmParticipantIds(msg.channelId);
          const otherId = parts ? (parts[0] === myUserId ? parts[1] : parts[0]) : null;
          const canonicalDmId = otherId ? buildDmChannelId(myUserId, otherId) : msg.channelId;
          setSelectedChannel(canonicalDmId);
          if (typeof window !== 'undefined' && window.innerWidth <= 768) {
            setMobilePane('chat');
          }
          autoSelectedRef.current = true;
          break;
        }
      }
    }
  }, [allMessages, myUserId]);

  const channelMessages = useMemo(() => {
    if (selectedChannel.startsWith('dm:')) {
      const participantIds = parseDmParticipantIds(selectedChannel);
      if (participantIds) {
        const [u1, u2] = participantIds;
        return allMessages.filter((msg) => {
          if (!msg.channelId.startsWith('dm:')) return false;
          const parts = parseDmParticipantIds(msg.channelId);
          if (!parts) return false;
          return (parts[0] === u1 && parts[1] === u2) || (parts[0] === u2 && parts[1] === u1);
        });
      }
    }
    return allMessages.filter((msg) => msg.channelId === selectedChannel);
  }, [allMessages, selectedChannel]);

  useEffect(() => {
    const listEl = messagesEndRef.current?.parentElement;
    if (listEl) {
      listEl.scrollTop = listEl.scrollHeight;
    }
  }, [channelMessages.length, selectedChannel]);

  const openChannel = useCallback(
    (chId: string) => {
      setSelectedChannel(chId);
      setMobilePane('chat');
      if (myUserId) {
        markChatChannelRead(chId, myUserId);
        void refreshChatUnread();
      }
    },
    [myUserId, refreshChatUnread],
  );

  useEffect(() => {
    if (!myUserId || !selectedChannel) return;
    const isMobile = typeof window !== 'undefined' && window.innerWidth <= 768;
    if (isMobile && mobilePane !== 'chat') return;
    markChatChannelRead(selectedChannel, myUserId);
    void refreshChatUnread();
  }, [myUserId, refreshChatUnread, selectedChannel, mobilePane]);

  const channelCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const msg of allMessages) {
      map.set(msg.channelId, (map.get(msg.channelId) ?? 0) + 1);
    }
    return map;
  }, [allMessages]);

  const dmMetaMap = useMemo(() => {
    const map = new Map<
      string,
      {
        channelId: string;
        lastMsg: ChatMessageRecord | null;
        unreadCount: number;
      }
    >();
    if (!myUserId) return map;

    for (const c of contacts) {
      const dmId = buildDmChannelId(myUserId, c.userId);
      const dmMessages = allMessages.filter((m) => {
        if (!m.channelId.startsWith('dm:')) return false;
        const parts = parseDmParticipantIds(m.channelId);
        if (!parts) return false;
        return (
          (parts[0] === myUserId && parts[1] === c.userId) ||
          (parts[0] === c.userId && parts[1] === myUserId)
        );
      });
      const lastMsg = dmMessages[dmMessages.length - 1] ?? null;
      const lastRead = getChatLastReadTimestamp(dmId, myUserId);
      const unreadCount = dmMessages.filter(
        (m) => m.senderUserId !== myUserId && m.createdAt > lastRead,
      ).length;
      map.set(c.userId, { channelId: dmId, lastMsg, unreadCount });
    }
    return map;
  }, [allMessages, contacts, myUserId]);

  const channelUnreadMap = useMemo(() => {
    const map = new Map<string, number>();
    if (!myUserId) return map;
    for (const msg of allMessages) {
      if (msg.senderUserId === myUserId) continue;
      const lastRead = getChatLastReadTimestamp(msg.channelId, myUserId);
      if (msg.createdAt > lastRead) {
        map.set(msg.channelId, (map.get(msg.channelId) ?? 0) + 1);
      }
    }
    return map;
  }, [allMessages, myUserId]);

  const totalUnreadDms = useMemo(() => {
    let sum = 0;
    for (const item of dmMetaMap.values()) {
      sum += item.unreadCount;
    }
    return sum;
  }, [dmMetaMap]);

  const totalUnreadChannels = useMemo(() => {
    let sum = 0;
    const generalUnread = channelUnreadMap.get('company:general') ?? 0;
    sum += generalUnread;
    for (const b of branches) {
      sum += channelUnreadMap.get(`branch:${b.id}`) ?? 0;
    }
    return sum;
  }, [branches, channelUnreadMap]);

  const activeChannelMeta = useMemo(() => {
    if (selectedChannel === 'company:general') {
      return {
        title: 'القناة العامة للمنشأة',
        subtitle: 'محادثة جماعية لجميع الموظفين والمشرفين في المنشأة',
        icon: 'building' as const,
      };
    }
    if (selectedChannel.startsWith('branch:')) {
      const branchId = selectedChannel.slice('branch:'.length);
      const branch = branches.find((b) => b.id === branchId);
      return {
        title: `قناة فرع ${branch?.name ?? 'الفرع'}`,
        subtitle: 'محادثة مخصصة لفريق ومشرفي هذا الفرع',
        icon: 'branch' as const,
      };
    }
    if (selectedChannel.startsWith('dm:')) {
      const participantIds = parseDmParticipantIds(selectedChannel);
      const otherId = participantIds
        ? participantIds[0] === myUserId
          ? participantIds[1]
          : participantIds[0]
        : null;
      const contact = otherId ? contacts.find((c) => c.userId === otherId) : null;
      const msgsInCh = allMessages.filter((m) => {
        if (!m.channelId.startsWith('dm:')) return false;
        const parts = parseDmParticipantIds(m.channelId);
        if (!parts) return false;
        return parts.includes(myUserId) && (otherId ? parts.includes(otherId) : true);
      });
      const otherMsg = msgsInCh.find((m) => m.senderUserId === otherId);
      const title = contact?.fullName || otherMsg?.senderName || 'محادثة خاصة';
      const subtitle = contact
        ? `${contact.jobTitle} — محادثة مباشرة`
        : otherMsg
          ? `${otherMsg.senderRoleLabel} — محادثة مباشرة`
          : 'محادثة مباشرة خاصة';
      return {
        title,
        subtitle,
        icon: 'user' as const,
      };
    }
    return {
      title: 'المحادثة',
      subtitle: '',
      icon: 'inbox' as const,
    };
  }, [allMessages, branches, contacts, myUserId, selectedChannel]);

  const filteredContacts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = contacts.filter((c) => {
      if (!q) return true;
      return (
        c.fullName.toLowerCase().includes(q) ||
        c.jobTitle.toLowerCase().includes(q)
      );
    });

    return [...filtered].sort((a, b) => {
      const metaA = dmMetaMap.get(a.userId);
      const metaB = dmMetaMap.get(b.userId);
      if ((metaB?.unreadCount ?? 0) !== (metaA?.unreadCount ?? 0)) {
        return (metaB?.unreadCount ?? 0) - (metaA?.unreadCount ?? 0);
      }
      const timeA = metaA?.lastMsg ? new Date(metaA.lastMsg.createdAt).getTime() : 0;
      const timeB = metaB?.lastMsg ? new Date(metaB.lastMsg.createdAt).getTime() : 0;
      if (timeA !== timeB) return timeB - timeA;
      return a.fullName.localeCompare(b.fullName, 'ar');
    });
  }, [contacts, dmMetaMap, searchQuery]);

  async function handleSend(event?: React.FormEvent) {
    event?.preventDefault();
    if (!actor || (!text.trim() && !attachedFile)) return;
    setSending(true);
    setError(null);
    try {
      const created = await sendChatMessage(gateway, actor, {
        channelId: selectedChannel,
        senderName,
        senderRoleLabel,
        text: text.trim() || (attachedFile ? `مرفق: ${attachedFile.name}` : ''),
        file: attachedFile,
      });
      setAllMessages((prev) => [...prev, created]);
      setText('');
      setAttachedFile(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر إرسال الرسالة');
    } finally {
      setSending(false);
    }
  }

  async function startVoiceRecording() {
    if (!navigator.mediaDevices?.getUserMedia) {
      toast.error('المتصفح الحالي لا يدعم التسجيل الصوتي.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (timerRef.current) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        setRecording(false);
        setRecordingSeconds(0);
        if (chunksRef.current.length === 0) return;
        const finalMime = recorder.mimeType || 'audio/webm';
        const ext = finalMime.includes('mp4') ? 'm4a' : 'webm';
        const blob = new Blob(chunksRef.current, { type: finalMime });
        const voiceFile = new File([blob], `voice-note-${Date.now()}.${ext}`, {
          type: finalMime,
        });
        setAttachedFile(voiceFile);
        toast.info('تم تجهيز التسجيل الصوتي؛ اضغط إرسال لاعتماده.');
      };
      recorder.start();
      recorderRef.current = recorder;
      setRecording(true);
      setRecordingSeconds(0);
      timerRef.current = window.setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch {
      toast.error('تعذّر الوصول إلى الميكروفون. تأكد من منح الإذن للمتصفح.');
    }
  }

  function stopVoiceRecording() {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  }

  if (settings && !settings.operationalFeatures.staffChatEnabled) {
    return (
      <div className="page">
        <EmptyState
          icon="lock"
          title="قسم شات الموظفين متوقف حاليًا"
          description="يمكن لمسؤول المنشأة تفعيل قسم شات الموظفين والمشرفين من تبويب «الإعدادات»."
        />
      </div>
    );
  }

  return (
    <div className="page">
      <PageHeader
        title="شات الموظفين والمشرفين"
        subtitle="تواصل داخلي فوري بين الموظفين والمشرفين ومديري الفروع مع دعم الرسائل الصوتية والصور والملفات."
        actions={
          <Button icon="refresh" onClick={() => void loadData(false)}>
            تحديث
          </Button>
        }
      />

      {error ? <ErrorAlert message={error} /> : null}

      <div className={`chat-layout-grid ${mobilePane === 'chat' ? 'pane-chat' : 'pane-list'}`}>
        {/* قائمة القنوات ومحادثات الموظفين */}
        <Card className="chat-sidebar-card">
          <div className="chat-sidebar-body">
            {/* تبويبات تصفية المحادثات والرسائل */}
            <div className="chat-tabs-nav" role="tablist">
              <button
                type="button"
                className={`chat-tab-btn ${chatCategoryTab === 'all' ? 'active' : ''}`}
                onClick={() => setChatCategoryTab('all')}
              >
                <span>الكل</span>
              </button>
              <button
                type="button"
                className={`chat-tab-btn ${chatCategoryTab === 'dms' ? 'active' : ''}`}
                onClick={() => setChatCategoryTab('dms')}
              >
                <span>الرسائل المباشرة</span>
                {totalUnreadDms > 0 ? (
                  <span className="badge badge-danger" style={{ padding: '1px 6px', fontSize: 10 }}>
                    {totalUnreadDms}
                  </span>
                ) : null}
              </button>
              <button
                type="button"
                className={`chat-tab-btn ${chatCategoryTab === 'channels' ? 'active' : ''}`}
                onClick={() => setChatCategoryTab('channels')}
              >
                <span>القنوات</span>
                {totalUnreadChannels > 0 ? (
                  <span className="badge badge-primary" style={{ padding: '1px 6px', fontSize: 10 }}>
                    {totalUnreadChannels}
                  </span>
                ) : null}
              </button>
            </div>

            {/* حقل البحث */}
            <input
              type="search"
              className="input"
              placeholder="ابحث باسم الموظف أو القناة…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />

            {/* القنوات الجماعية (إذا لم تكن التصفية مقتصرة على الرسائل المباشرة) */}
            {chatCategoryTab !== 'dms' ? (
              <div className="col" style={{ gap: 6 }}>
                <div className="tiny strong muted" style={{ paddingInlineStart: 4 }}>
                  قنوات العمل الجماعية
                </div>
                <div className="col" style={{ gap: 4 }}>
                  <button
                    type="button"
                    className={`chat-channel-item ${selectedChannel === 'company:general' ? 'active' : ''}`}
                    onClick={() => openChannel('company:general')}
                  >
                    <span
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 8,
                        background: 'var(--primary-soft)',
                        color: 'var(--primary)',
                        display: 'grid',
                        placeItems: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <Icon name="building" size={16} />
                    </span>
                    <div className="col grow" style={{ gap: 2, minWidth: 0 }}>
                      <span className="small strong">القناة العامة للمنشأة</span>
                      <span className="tiny muted">محادثة موحدة لكافة الموظفين</span>
                    </div>
                    {(channelUnreadMap.get('company:general') ?? 0) > 0 ? (
                      <Badge tone="danger">{channelUnreadMap.get('company:general')}</Badge>
                    ) : channelCounts.get('company:general') ? (
                      <Badge tone="muted">{channelCounts.get('company:general')}</Badge>
                    ) : null}
                  </button>

                  {branches.map((branch) => {
                    const chId = `branch:${branch.id}`;
                    const unreadBranch = channelUnreadMap.get(chId) ?? 0;
                    const totalBranch = channelCounts.get(chId) ?? 0;
                    return (
                      <button
                        key={branch.id}
                        type="button"
                        className={`chat-channel-item ${selectedChannel === chId ? 'active' : ''}`}
                        onClick={() => openChannel(chId)}
                      >
                        <span
                          style={{
                            width: 32,
                            height: 32,
                            borderRadius: 8,
                            background: 'var(--surface-2)',
                            display: 'grid',
                            placeItems: 'center',
                            flexShrink: 0,
                          }}
                        >
                          <Icon name="branch" size={16} />
                        </span>
                        <div className="col grow" style={{ gap: 2, minWidth: 0 }}>
                          <span className="small strong">فرع {branch.name}</span>
                          <span className="tiny muted">فريق ومشرفو الفرع</span>
                        </div>
                        {unreadBranch > 0 ? (
                          <Badge tone="danger">{unreadBranch}</Badge>
                        ) : totalBranch > 0 ? (
                          <Badge tone="muted">{totalBranch}</Badge>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {chatCategoryTab === 'all' ? <div className="dropdown-sep" style={{ margin: '4px 0' }} /> : null}

            {/* محادثات الموظفين والمشرفين المباشرة (الرسائل الواردة) */}
            {chatCategoryTab !== 'channels' ? (
              <div className="col" style={{ gap: 6 }}>
                <div className="row spread" style={{ paddingInlineStart: 4 }}>
                  <span className="tiny strong muted">
                    رسائل الموظفين والمشرفين المباشرة ({filteredContacts.length})
                  </span>
                  {totalUnreadDms > 0 ? (
                    <Badge tone="danger">{totalUnreadDms} وارد جديد</Badge>
                  ) : null}
                </div>

                {loading ? (
                  <LoadingBlock />
                ) : filteredContacts.length === 0 ? (
                  <p className="tiny muted" style={{ padding: 12, textAlign: 'center' }}>
                    لا توجد محادثات موظفين مطابقة.
                  </p>
                ) : (
                  <div className="col" style={{ gap: 4 }}>
                    {filteredContacts.map((contact) => {
                      const dmMeta = dmMetaMap.get(contact.userId);
                      const dmId = dmMeta?.channelId ?? buildDmChannelId(myUserId, contact.userId);
                      const isSelected = selectedChannel === dmId;
                      const unreadCount = dmMeta?.unreadCount ?? 0;
                      const lastMsg = dmMeta?.lastMsg;
                      return (
                        <button
                          key={contact.membershipId}
                          type="button"
                          className={`chat-channel-item ${isSelected ? 'active' : ''}`}
                          onClick={() => openChannel(dmId)}
                        >
                          <Avatar name={contact.fullName} src={contact.avatarDataUrl} size={36} />
                          <div className="col grow" style={{ gap: 2, minWidth: 0 }}>
                            <div className="row spread" style={{ gap: 6 }}>
                              <span
                                className="small strong"
                                style={{
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {contact.fullName}
                              </span>
                              {lastMsg ? (
                                <span className="tiny muted">
                                  {formatDateTime(lastMsg.createdAt, settings?.timeZone).split(' ')[1] || ''}
                                </span>
                              ) : null}
                            </div>
                            <div className="row spread" style={{ gap: 6 }}>
                              <span
                                className="tiny muted"
                                style={{
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                  maxWidth: 180,
                                }}
                              >
                                {lastMsg
                                  ? `${lastMsg.senderUserId === myUserId ? 'أنت: ' : ''}${lastMsg.text}`
                                  : contact.jobTitle}
                              </span>
                              {unreadCount > 0 ? (
                                <Badge tone="danger">{unreadCount}</Badge>
                              ) : null}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </Card>

        {/* نافذة المحادثة النشطة (كاملة العرض على الجوال عند الفتح) */}
        <Card className="chat-conversation-card">
          <div className="chat-conversation-body">
            {/* رأس القناة مع زر الرجوع للجوال */}
            <div
              className="row spread wrap"
              style={{
                paddingBottom: 8,
                borderBottom: '1px solid var(--border)',
                gap: 8,
              }}
            >
              <div className="row" style={{ gap: 10, minWidth: 0 }}>
                {/* زر الرجوع لقائمة المحادثات على الجوال */}
                <button
                  type="button"
                  className="btn btn-sm btn-outline chat-mobile-back-btn"
                  onClick={() => setMobilePane('list')}
                  title="الرجوع إلى قائمة المحادثات"
                >
                  <Icon name="arrow-right" size={14} />
                  <span>المحادثات</span>
                </button>

                <span
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 10,
                    background: 'var(--primary-soft)',
                    color: 'var(--primary)',
                    display: 'grid',
                    placeItems: 'center',
                    flexShrink: 0,
                  }}
                >
                  <Icon name={activeChannelMeta.icon} size={18} />
                </span>
                <div style={{ minWidth: 0 }}>
                  <div
                    className="strong small"
                    style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                  >
                    {activeChannelMeta.title}
                  </div>
                  <div
                    className="tiny muted"
                    style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                  >
                    {activeChannelMeta.subtitle}
                  </div>
                </div>
              </div>
              <Badge tone="info">{channelMessages.length} رسالة</Badge>
            </div>

            {/* قائمة الرسائل */}
            <div
              className="col grow"
              style={{
                overflowY: 'auto',
                gap: 10,
                padding: '6px 4px',
              }}
            >
              {loading ? (
                <LoadingBlock />
              ) : channelMessages.length === 0 ? (
                <EmptyState
                  icon="send"
                  title="لا توجد رسائل بعد في هذه المحادثة"
                  description="ابدأ المحادثة الآن بإرسال رسالة نصية أو تسجيل صوتي أو إرفاق ملف."
                />
              ) : (
                channelMessages.map((msg) => {
                  const isMine = msg.senderUserId === snapshot?.session.userId;
                  const canRemove = isMine || can('attachment.delete') || can('company.manage');
                  return (
                    <div
                      key={msg.id}
                      className={`chat-msg-bubble ${isMine ? 'is-mine' : 'is-other'}`}
                    >
                      <div className="row spread" style={{ gap: 8, marginBottom: 4 }}>
                        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                          <span className="small strong">{isMine ? 'أنت' : msg.senderName}</span>
                          <Badge tone={isMine ? 'primary' : 'muted'}>{msg.senderRoleLabel}</Badge>
                        </div>
                        <div className="row" style={{ gap: 6 }}>
                          <span className="tiny muted">
                            {formatDateTime(msg.createdAt, settings?.timeZone)}
                          </span>
                          {canRemove ? (
                            <button
                              type="button"
                              className="btn btn-icon btn-sm"
                              title="حذف الرسالة"
                              onClick={async () => {
                                if (!actor) return;
                                try {
                                  await deleteChatMessage(gateway, actor, msg);
                                  setAllMessages((prev) => prev.filter((item) => item.id !== msg.id));
                                  toast.success('تم حذف الرسالة.');
                                } catch {
                                  toast.error('تعذّر حذف الرسالة.');
                                }
                              }}
                            >
                              <Icon name="trash" size={13} />
                            </button>
                          ) : null}
                        </div>
                      </div>

                      {msg.text ? (
                        <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.55 }} className="small">
                          {msg.text}
                        </div>
                      ) : null}

                      {msg.mediaAttachmentId ? (
                        <ChatMediaAttachment
                          attachmentId={msg.mediaAttachmentId}
                          fileName={msg.mediaFileName}
                          mediaKind={msg.mediaKind}
                        />
                      ) : null}
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* شريط المرفق قيد الإرسال */}
            {attachedFile ? (
              <div
                className="row spread"
                style={{
                  padding: '8px 12px',
                  borderRadius: 10,
                  background: 'var(--surface-2)',
                  border: '1px solid var(--border)',
                }}
              >
                <div className="row small" style={{ gap: 8, minWidth: 0 }}>
                  <Icon name="paperclip" size={15} />
                  <span
                    className="strong"
                    style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                  >
                    {attachedFile.name}
                  </span>
                  <span className="tiny muted">({Math.round(attachedFile.size / 1024)} كيلوبايت)</span>
                </div>
                <Button size="sm" variant="ghost" icon="close" onClick={() => setAttachedFile(null)}>
                  إلغاء
                </Button>
              </div>
            ) : null}

            {/* صندوق الإرسال المتجاوب مع الجوال */}
            <form
              className="row chat-input-bar"
              style={{ gap: 8, paddingTop: 8, borderTop: '1px solid var(--border)', alignItems: 'center' }}
              onSubmit={(e) => void handleSend(e)}
            >
              <label
                className="btn btn-outline"
                style={{ cursor: sending ? 'not-allowed' : 'pointer', padding: '7px 10px' }}
                title="إرفاق صورة أو فيديو أو ملف"
              >
                <Icon name="paperclip" size={16} />
                <input
                  type="file"
                  accept={UPLOAD_ACCEPT_ATTRIBUTE}
                  hidden
                  disabled={sending}
                  onChange={(e) => {
                    setAttachedFile(e.target.files?.[0] ?? null);
                    e.target.value = '';
                  }}
                />
              </label>

              {recording ? (
                <Button
                  type="button"
                  variant="danger"
                  icon="pause"
                  size="sm"
                  onClick={stopVoiceRecording}
                >
                  إيقاف ({recordingSeconds}ث)
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  icon="play"
                  size="sm"
                  disabled={sending}
                  title="تسجيل رسالة صوتية"
                  onClick={() => void startVoiceRecording()}
                >
                  تسجيل صوتي
                </Button>
              )}

              <input
                type="text"
                className="input grow"
                style={{ minWidth: 120 }}
                placeholder={`اكتب رسالة…`}
                value={text}
                disabled={sending}
                onChange={(e) => setText(e.target.value)}
              />

              <Button
                type="submit"
                variant="primary"
                icon="send"
                loading={sending}
                disabled={sending || (!text.trim() && !attachedFile)}
              >
                إرسال
              </Button>
            </form>
          </div>
        </Card>
      </div>
    </div>
  );
}
