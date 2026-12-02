import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowRight,
  Ban,
  Check,
  CheckCheck,
  ChevronDown,
  Copy,
  Flag,
  Info,
  Lock,
  MessageSquare,
  MoreVertical,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Unlock,
} from 'lucide-react';
import {
  BlockRecord,
  ChatMessage,
  Conversation,
  ConversationStatus,
  RecoveryCase,
  UserProfile,
} from '../types/recovery';
import {
  blockParticipant,
  markConversationRead,
  sendChatMessage,
  subscribeConversationMessages,
  toggleArchiveConversation,
  unblockParticipant,
} from '../services/recoveryService';

export function getConversationStatusLabel(status: ConversationStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'active':
      return { label: 'نشطة', className: 'bg-[#173F35] text-[#F0E4CC]' };
    case 'awaiting_reply':
      return { label: 'بانتظار الرد', className: 'bg-[#B99A65]/25 text-[#173F35]' };
    case 'awaiting_verification':
      return { label: 'بانتظار التحقق', className: 'bg-amber-100 text-amber-900' };
    case 'awaiting_handover':
      return { label: 'بانتظار التسليم', className: 'bg-emerald-100 text-emerald-900' };
    case 'completed':
      return { label: 'مكتملة ✓', className: 'bg-[#173F35]/15 text-[#173F35]' };
    case 'closed':
      return { label: 'مغلقة', className: 'bg-stone-200 text-stone-700' };
    case 'paused':
      return { label: 'موقوفة للمراجعة', className: 'bg-[#8C2727]/15 text-[#8C2727]' };
    default:
      return { label: 'نشطة', className: 'bg-[#173F35] text-[#F0E4CC]' };
  }
}

function formatMessageDayDivider(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const today = new Date();
  const yesterday = new Date(Date.now() - 86400000);
  if (d.toDateString() === today.toDateString()) return 'اليوم';
  if (d.toDateString() === yesterday.toDateString()) return 'أمس';
  return d.toLocaleDateString('ar-YE', { year: 'numeric', month: 'short', day: 'numeric' });
}

interface ChatWorkspaceProps {
  currentUser: UserProfile;
  isDarkMode: boolean;
  conversations: Conversation[];
  recoveryCases: RecoveryCase[];
  blocksMade: BlockRecord[];
  blocksReceived: BlockRecord[];
  selectedConversationId: string | null;
  onSelectConversation: (convId: string | null) => void;
  onOpenRecoveryCase: (caseId: string) => void;
  onOpenSafetyReport: (target: {
    reportedUserId?: string;
    caseId?: string;
    conversationId?: string;
    messageId?: string;
    label: string;
  }) => void;
  onToast: (msg: string) => void;
  onBackHome: () => void;
}

export const ChatWorkspace: React.FC<ChatWorkspaceProps> = ({
  currentUser,
  isDarkMode,
  conversations,
  recoveryCases,
  blocksMade,
  blocksReceived,
  selectedConversationId,
  onSelectConversation,
  onOpenRecoveryCase,
  onOpenSafetyReport,
  onToast,
  onBackHome,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [listFilter, setListFilter] = useState<'all' | 'active' | 'archived'>('all');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pageLimit, setPageLimit] = useState(25);
  const [composerText, setComposerText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [failedMessage, setFailedMessage] = useState<string | null>(null);
  const [sendError, setSendError] = useState('');
  const [showOptionsMenu, setShowOptionsMenu] = useState(false);
  const [showNewMessageJump, setShowNewMessageJump] = useState(false);

  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const prevMsgCountRef = useRef(0);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === selectedConversationId) || null,
    [conversations, selectedConversationId]
  );

  const otherParticipantId = useMemo(() => {
    if (!activeConversation) return '';
    return activeConversation.participants.find((p) => p !== currentUser.id) || '';
  }, [activeConversation, currentUser.id]);

  const otherParticipantAlias = useMemo(() => {
    if (!activeConversation || !otherParticipantId) return 'الطرف الآخر';
    return activeConversation.participantAliases?.[otherParticipantId] || 'الطرف الآخر';
  }, [activeConversation, otherParticipantId]);

  const isBlockedByMe = useMemo(
    () => Boolean(otherParticipantId && blocksMade.some((b) => b.blockedId === otherParticipantId)),
    [blocksMade, otherParticipantId]
  );

  const isBlockedEitherWay = useMemo(
    () =>
      Boolean(
        otherParticipantId &&
          (blocksMade.some((b) => b.blockedId === otherParticipantId) ||
            blocksReceived.some((b) => b.blockerId === otherParticipantId))
      ),
    [blocksMade, blocksReceived, otherParticipantId]
  );

  const linkedCase = useMemo(
    () => recoveryCases.find((rc) => rc.id === activeConversation?.caseId) || null,
    [recoveryCases, activeConversation]
  );

  useEffect(() => {
    if (!activeConversation) {
      setMessages([]);
      return;
    }
    setPageLimit(25);
    setShowOptionsMenu(false);
    setSendError('');
  }, [activeConversation?.id]);

  useEffect(() => {
    if (!activeConversation) return;
    const unsub = subscribeConversationMessages(activeConversation.id, pageLimit, (loaded) => {
      setMessages(loaded);
      markConversationRead(activeConversation, currentUser.id, loaded);
    });
    return () => unsub();
  }, [activeConversation?.id, pageLimit, currentUser.id]);

  useEffect(() => {
    const el = messagesContainerRef.current;
    if (!el) return;
    const isNearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    if (messages.length > prevMsgCountRef.current) {
      if (isNearBottom || prevMsgCountRef.current === 0) {
        el.scrollTop = el.scrollHeight;
        setShowNewMessageJump(false);
      } else {
        setShowNewMessageJump(true);
      }
    }
    prevMsgCountRef.current = messages.length;
  }, [messages]);

  const filteredConversations = useMemo(() => {
    return conversations.filter((conv) => {
      const isArchived = (conv.archivedBy || []).includes(currentUser.id);
      if (listFilter === 'archived' && !isArchived) return false;
      if (listFilter === 'active' && (isArchived || conv.status === 'closed' || conv.status === 'completed')) {
        return false;
      }
      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        const otherId = conv.participants.find((p) => p !== currentUser.id) || '';
        const alias = (conv.participantAliases?.[otherId] || '').toLowerCase();
        return (
          conv.itemTitle.toLowerCase().includes(q) ||
          alias.includes(q) ||
          (conv.lastMessageText || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [conversations, listFilter, searchTerm, currentUser.id]);

  const handleSend = async (overrideText?: string) => {
    if (!activeConversation) return;
    const textToSend = (overrideText !== undefined ? overrideText : composerText).trim();
    if (!textToSend || isSending) return;

    setIsSending(true);
    setSendError('');
    if (overrideText === undefined) setComposerText('');

    try {
      await sendChatMessage(activeConversation, currentUser, textToSend);
      setFailedMessage(null);
    } catch (err: any) {
      setFailedMessage(textToSend);
      setSendError(err?.message || 'فشل إرسال الرسالة. يمكنك المحاولة مجدداً.');
    } finally {
      setIsSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const isComposerDisabled =
    !activeConversation ||
    activeConversation.status === 'paused' ||
    activeConversation.status === 'closed' ||
    isBlockedEitherWay;

  return (
    <main className="max-w-7xl mx-auto px-4 md:px-8 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackHome}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition ${
              isDarkMode
                ? 'bg-[#19231D] text-[#F0E4CC] border-[#34463A] hover:bg-[#223128]'
                : 'bg-[#F7F7F3] text-[#173F35] border-[#E3E7E0] hover:bg-[#E3E7E0]'
            }`}
          >
            <ArrowRight className="w-4 h-4 text-[#B99A65]" />
            <span>الرئيسية</span>
          </button>
          <div>
            <h1 className={`text-2xl font-black ${isDarkMode ? 'text-[#F0E4CC]' : 'text-[#173F35]'}`}>
              المحادثات الآمنة
            </h1>
            <p className="text-xs text-[#59635D]">
              مراسلة خاصة ومشفّرة الصلاحيات داخل منصة لقيتة دون كشف البيانات الشخصية.
            </p>
          </div>
        </div>
      </div>

      <div
        className={`rounded-3xl border shadow-sm overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[620px] ${
          isDarkMode ? 'bg-[#19231D] border-[#34463A]' : 'bg-white border-[#E3E7E0]'
        }`}
      >
        {/* Conversations List Sidebar */}
        <aside
          className={`lg:col-span-4 border-l flex flex-col ${
            isDarkMode ? 'border-[#34463A] bg-[#141D17]' : 'border-[#E3E7E0] bg-[#F7F7F3]/60'
          } ${activeConversation ? 'hidden lg:flex' : 'flex'}`}
        >
          <div className="p-4 border-b border-[#E3E7E0]/50 space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-[#B99A65] absolute right-3 top-3" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="ابحث باسم الغرض أو الطرف..."
                className={`w-full pr-9 pl-3 py-2.5 rounded-xl border text-xs font-medium ${
                  isDarkMode
                    ? 'bg-[#19231D] border-[#34463A] text-white'
                    : 'bg-white border-[#C7D0C8] text-[#202722]'
                }`}
              />
            </div>

            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'الكل' },
                  { id: 'active', label: 'الجارية' },
                  { id: 'archived', label: 'المؤرشفة' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setListFilter(tab.id)}
                  className={`flex-1 py-1.5 rounded-xl text-[11px] font-black transition ${
                    listFilter === tab.id
                      ? 'bg-[#173F35] text-[#F0E4CC]'
                      : isDarkMode
                      ? 'bg-[#19231D] text-[#C7D0C8] hover:bg-[#223128]'
                      : 'bg-white text-[#59635D] hover:bg-[#F0E4CC]/50'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[#E3E7E0]/40">
            {filteredConversations.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <MessageSquare className="w-10 h-10 text-[#B99A65] mx-auto" />
                <p className="text-xs font-black text-[#173F35] dark:text-[#F0E4CC]">
                  لا توجد محادثات مطابقة
                </p>
                <p className="text-[11px] text-[#59635D]">
                  تُفتح المحادثة تلقائياً عند قبول طلب التواصل بين الطرفين.
                </p>
              </div>
            ) : (
              filteredConversations.map((conv) => {
                const otherId = conv.participants.find((p) => p !== currentUser.id) || '';
                const alias = conv.participantAliases?.[otherId] || 'عضو موثق';
                const unread = conv.unreadCounts?.[currentUser.id] || 0;
                const statusInfo = getConversationStatusLabel(conv.status);
                const isSelected = conv.id === activeConversation?.id;

                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => onSelectConversation(conv.id)}
                    className={`w-full text-right p-4 transition flex items-start gap-3 ${
                      isSelected
                        ? isDarkMode
                          ? 'bg-[#223128]'
                          : 'bg-[#F0E4CC]/45'
                        : isDarkMode
                        ? 'hover:bg-[#19231D]'
                        : 'hover:bg-white'
                    }`}
                  >
                    <div className="w-10 h-10 rounded-full bg-[#173F35] text-[#F0E4CC] font-black text-sm flex items-center justify-center shrink-0">
                      {alias.slice(0, 1)}
                    </div>
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <strong
                          className={`text-xs font-black truncate ${
                            isDarkMode ? 'text-[#F0E4CC]' : 'text-[#173F35]'
                          }`}
                        >
                          {alias}
                        </strong>
                        <span className="text-[10px] text-[#59635D] shrink-0">
                          {new Date(conv.lastMessageAt || conv.updatedAt).toLocaleTimeString('ar-YE', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <p className="text-[11px] font-bold text-[#B99A65] truncate">
                        {conv.itemTitle}
                      </p>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-[#59635D] truncate">
                          {conv.lastMessageText || 'محادثة استعادة جديدة'}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {unread > 0 && (
                            <span className="min-w-5 h-5 px-1.5 rounded-full bg-[#8C2727] text-white text-[10px] font-black flex items-center justify-center">
                              {unread}
                            </span>
                          )}
                          <span className={`text-[10px] px-2 py-0.5 rounded-full font-black ${statusInfo.className}`}>
                            {statusInfo.label}
                          </span>
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Active Chat Thread */}
        <section
          className={`lg:col-span-8 flex flex-col h-[640px] ${
            activeConversation ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {!activeConversation ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
              <div className="w-16 h-16 rounded-3xl bg-[#F0E4CC] text-[#173F35] flex items-center justify-center">
                <Lock className="w-8 h-8 text-[#173F35]" />
              </div>
              <h2 className={`text-lg font-black ${isDarkMode ? 'text-[#F0E4CC]' : 'text-[#173F35]'}`}>
                اختر محادثة للمتابعة
              </h2>
              <p className="text-xs text-[#59635D] max-w-sm leading-relaxed">
                جميع المحادثات محمية، وتوثّق مراحل التحقق من الملكية والتسليم الآمن دون إظهار بريدك أو رقم هاتفك.
              </p>
            </div>
          ) : (
            <>
              {/* Thread Top Bar */}
              <div
                className={`p-4 border-b flex flex-wrap items-center justify-between gap-3 ${
                  isDarkMode ? 'border-[#34463A] bg-[#141D17]' : 'border-[#E3E7E0] bg-[#FFFFFF]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => onSelectConversation(null)}
                    className="lg:hidden p-2 rounded-xl border border-[#E3E7E0]"
                    title="رجوع لقائمة المحادثات"
                  >
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <div className="w-10 h-10 rounded-full bg-[#173F35] text-[#F0E4CC] font-black flex items-center justify-center shrink-0">
                    {otherParticipantAlias.slice(0, 1)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <strong className={`text-sm font-black truncate ${isDarkMode ? 'text-[#F0E4CC]' : 'text-[#173F35]'}`}>
                        {otherParticipantAlias}
                      </strong>
                      <span
                        className={`text-[10px] px-2.5 py-0.5 rounded-full font-black ${
                          getConversationStatusLabel(activeConversation.status).className
                        }`}
                      >
                        {getConversationStatusLabel(activeConversation.status).label}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#59635D] truncate">
                      بخصوص: {activeConversation.itemTitle}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 relative">
                  {linkedCase && (
                    <button
                      type="button"
                      onClick={() => onOpenRecoveryCase(linkedCase.id)}
                      className="px-3 py-2 rounded-xl bg-[#173F35] hover:bg-[#0F2D26] text-[#F0E4CC] text-xs font-black flex items-center gap-1.5 transition shadow-xs"
                    >
                      <ShieldCheck className="w-3.5 h-3.5 text-[#B99A65]" />
                      <span className="hidden sm:inline">معلومات عملية الاستعادة</span>
                      <span className="sm:hidden">الاستعادة</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      onOpenSafetyReport({
                        reportedUserId: otherParticipantId,
                        caseId: activeConversation.caseId,
                        conversationId: activeConversation.id,
                        label: `الإبلاغ عن ${otherParticipantAlias} (${activeConversation.itemTitle})`,
                      })
                    }
                    className="px-3 py-2 rounded-xl bg-[#8C2727]/10 hover:bg-[#8C2727]/20 text-[#8C2727] text-xs font-black flex items-center gap-1 transition"
                  >
                    <ShieldAlert className="w-3.5 h-3.5" />
                    <span className="hidden md:inline">الإبلاغ عن المستخدم</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowOptionsMenu((v) => !v)}
                    className={`p-2 rounded-xl border transition ${
                      isDarkMode
                        ? 'border-[#34463A] hover:bg-[#223128]'
                        : 'border-[#E3E7E0] hover:bg-[#F7F7F3]'
                    }`}
                    aria-label="خيارات إضافية"
                  >
                    <MoreVertical className="w-4 h-4" />
                  </button>

                  {showOptionsMenu && (
                    <div
                      className={`absolute left-0 top-11 w-56 rounded-2xl border shadow-2xl p-2 z-30 ${
                        isDarkMode
                          ? 'bg-[#19231D] border-[#34463A] text-white'
                          : 'bg-white border-[#E3E7E0] text-[#202722]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={async () => {
                          setShowOptionsMenu(false);
                          const isArch = (activeConversation.archivedBy || []).includes(currentUser.id);
                          await toggleArchiveConversation(activeConversation.id, currentUser.id, !isArch);
                          onToast(isArch ? 'تمت استعادة المحادثة من الأرشيف' : 'تمت أرشفة المحادثة');
                        }}
                        className="w-full text-right px-3 py-2 rounded-xl text-xs font-bold hover:bg-[#F0E4CC]/40 flex items-center gap-2"
                      >
                        {(activeConversation.archivedBy || []).includes(currentUser.id) ? (
                          <>
                            <ArchiveRestore className="w-4 h-4 text-[#B99A65]" />
                            <span>إلغاء الأرشفة</span>
                          </>
                        ) : (
                          <>
                            <Archive className="w-4 h-4 text-[#B99A65]" />
                            <span>أرشفة المحادثة</span>
                          </>
                        )}
                      </button>

                      {isBlockedByMe ? (
                        <button
                          type="button"
                          onClick={async () => {
                            setShowOptionsMenu(false);
                            await unblockParticipant(otherParticipantId);
                            onToast('تم إلغاء حظر المستخدم.');
                          }}
                          className="w-full text-right px-3 py-2 rounded-xl text-xs font-bold hover:bg-[#F0E4CC]/40 flex items-center gap-2 text-[#173F35]"
                        >
                          <Unlock className="w-4 h-4" />
                          <span>إلغاء حظر المستخدم</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={async () => {
                            setShowOptionsMenu(false);
                            await blockParticipant(
                              otherParticipantId,
                              activeConversation.caseId,
                              activeConversation.id
                            );
                            onToast('تم حظر المستخدم بنجاح. لا يزال بإمكانك رفع بلاغ سلامة عند الحاجة.');
                          }}
                          className="w-full text-right px-3 py-2 rounded-xl text-xs font-bold hover:bg-[#8C2727]/10 text-[#8C2727] flex items-center gap-2"
                        >
                          <Ban className="w-4 h-4" />
                          <span>حظر المستخدم</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Privacy Reminder Bar */}
              <div
                className={`px-4 py-2 text-[11px] border-b flex items-center justify-between gap-2 ${
                  isDarkMode
                    ? 'bg-[#141D17]/80 border-[#34463A] text-[#C7D0C8]'
                    : 'bg-[#F0E4CC]/35 border-[#B99A65]/30 text-[#173F35]'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <Info className="w-3.5 h-3.5 text-[#B99A65] shrink-0" />
                  <span>
                    لا تشارك رقم هاتفك أو عنوان منزلك. أتمّ التحقق من الملكية أولاً ثم رتّب التسليم في مكان عام.
                  </span>
                </div>
                {linkedCase && (
                  <button
                    type="button"
                    onClick={() => onOpenRecoveryCase(linkedCase.id)}
                    className="font-black underline shrink-0 text-[#B99A65]"
                  >
                    {linkedCase.verificationStatus === 'verified' ? 'ترتيب التسليم' : 'التحقق من الملكية'}
                  </button>
                )}
              </div>

              {/* Messages Feed */}
              <div
                ref={messagesContainerRef}
                onScroll={() => {
                  const el = messagesContainerRef.current;
                  if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 80) {
                    setShowNewMessageJump(false);
                  }
                }}
                className="flex-1 overflow-y-auto p-4 md:p-5 space-y-3 relative"
              >
                {messages.length >= pageLimit && (
                  <div className="text-center pb-2">
                    <button
                      type="button"
                      onClick={() => setPageLimit((p) => p + 25)}
                      className="px-4 py-1.5 rounded-full text-[11px] font-bold bg-[#F0E4CC] text-[#173F35] hover:bg-[#B99A65] transition"
                    >
                      عرض رسائل أقدم
                    </button>
                  </div>
                )}

                {messages.map((msg, idx) => {
                  const prevMsg = idx > 0 ? messages[idx - 1] : null;
                  const currentDay = formatMessageDayDivider(msg.createdAt);
                  const prevDay = prevMsg ? formatMessageDayDivider(prevMsg.createdAt) : '';
                  const showDivider = currentDay && currentDay !== prevDay;
                  const isMine = msg.senderId === currentUser.id;
                  const isSystem = msg.type === 'system';
                  const isReadByOther =
                    isMine && otherParticipantId && (msg.readBy || []).includes(otherParticipantId);

                  return (
                    <React.Fragment key={msg.id}>
                      {showDivider && (
                        <div className="flex items-center justify-center my-2">
                          <span
                            className={`text-[10px] font-bold px-3 py-1 rounded-full ${
                              isDarkMode
                                ? 'bg-[#141D17] text-[#C7D0C8]'
                                : 'bg-[#F7F7F3] text-[#59635D]'
                            }`}
                          >
                            {currentDay}
                          </span>
                        </div>
                      )}

                      {isSystem ? (
                        <div className="flex justify-center my-2">
                          <div
                            className={`max-w-md px-4 py-2 rounded-2xl text-[11px] font-bold text-center border ${
                              isDarkMode
                                ? 'bg-[#141D17] border-[#34463A] text-[#F0E4CC]'
                                : 'bg-[#F0E4CC]/50 border-[#B99A65]/40 text-[#173F35]'
                            }`}
                          >
                            {msg.body}
                          </div>
                        </div>
                      ) : (
                        <div className={`flex ${isMine ? 'justify-start' : 'justify-end'}`}>
                          <div
                            className={`group max-w-[82%] md:max-w-[70%] rounded-2xl px-4 py-2.5 text-xs leading-relaxed shadow-xs space-y-1 ${
                              isMine
                                ? 'bg-[#173F35] text-white rounded-tr-sm'
                                : isDarkMode
                                ? 'bg-[#141D17] border border-[#34463A] text-[#F0E4CC] rounded-tl-sm'
                                : 'bg-[#F7F7F3] border border-[#E3E7E0] text-[#202722] rounded-tl-sm'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-3 text-[10px] opacity-75">
                              <span className="font-bold">{isMine ? 'أنت' : msg.senderAlias}</span>
                              <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition">
                                <button
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard?.writeText(msg.body);
                                    onToast('تم نسخ نص الرسالة');
                                  }}
                                  title="نسخ النص"
                                  className="hover:underline"
                                >
                                  <Copy className="w-3 h-3" />
                                </button>
                                {!isMine && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onOpenSafetyReport({
                                        reportedUserId: msg.senderId,
                                        caseId: activeConversation.caseId,
                                        conversationId: activeConversation.id,
                                        messageId: msg.id,
                                        label: `الإبلاغ عن رسالة من ${msg.senderAlias}`,
                                      })
                                    }
                                    title="الإبلاغ عن هذه الرسالة"
                                    className="text-red-300 hover:text-red-500"
                                  >
                                    <Flag className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            </div>

                            <p className="whitespace-pre-wrap break-words">{msg.body}</p>

                            <div className="flex items-center justify-end gap-1 text-[10px] opacity-75">
                              <span>
                                {new Date(msg.createdAt).toLocaleTimeString('ar-YE', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                              {isMine &&
                                (isReadByOther ? (
                                  <CheckCheck className="w-3.5 h-3.5 text-[#B99A65]" />
                                ) : (
                                  <Check className="w-3.5 h-3.5" />
                                ))}
                            </div>
                          </div>
                        </div>
                      )}
                    </React.Fragment>
                  );
                })}

                {showNewMessageJump && (
                  <button
                    type="button"
                    onClick={() => {
                      const el = messagesContainerRef.current;
                      if (el) el.scrollTop = el.scrollHeight;
                      setShowNewMessageJump(false);
                    }}
                    className="sticky bottom-2 mx-auto flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#B99A65] text-[#173F35] text-[11px] font-black shadow-lg"
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                    <span>رسائل جديدة بالأسفل</span>
                  </button>
                )}
              </div>

              {/* Composer / Blocked / Paused Footer */}
              <div
                className={`p-3.5 border-t space-y-2 ${
                  isDarkMode ? 'border-[#34463A] bg-[#141D17]' : 'border-[#E3E7E0] bg-[#F7F7F3]'
                }`}
              >
                {sendError && (
                  <div className="p-2.5 rounded-xl bg-[#8C2727]/10 border border-[#8C2727]/30 text-[#8C2727] text-xs font-bold flex items-center justify-between gap-2">
                    <span>{sendError}</span>
                    {failedMessage && (
                      <button
                        type="button"
                        onClick={() => handleSend(failedMessage)}
                        className="px-2.5 py-1 rounded-lg bg-[#8C2727] text-white text-[11px] flex items-center gap-1 shrink-0"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>إعادة الإرسال</span>
                      </button>
                    )}
                  </div>
                )}

                {isComposerDisabled ? (
                  <div className="p-3 rounded-2xl border border-[#8C2727]/30 bg-[#8C2727]/10 text-xs font-bold text-[#8C2727] flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {isBlockedEitherWay
                        ? 'تم إيقاف المراسلة بسبب وجود حظر بين الطرفين.'
                        : activeConversation.status === 'paused'
                        ? 'هذه المحادثة معلقة مؤقتاً لمراجعة بلاغ سلامة.'
                        : 'أُغلقت هذه المحادثة بعد انتهاء العملية، وتظل محفوظة للاطلاع.'}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onOpenSafetyReport({
                          reportedUserId: otherParticipantId,
                          caseId: activeConversation.caseId,
                          conversationId: activeConversation.id,
                          label: `بلاغ سلامة على محادثة ${activeConversation.itemTitle}`,
                        })
                      }
                      className="underline font-black"
                    >
                      رفع بلاغ سلامة
                    </button>
                  </div>
                ) : (
                  <div className="flex items-end gap-2">
                    <textarea
                      rows={2}
                      value={composerText}
                      onChange={(e) => setComposerText(e.target.value)}
                      onKeyDown={handleKeyDown}
                      maxLength={1500}
                      placeholder="اكتب رسالتك هنا... (Enter للإرسال، Shift+Enter لسطر جديد)"
                      className={`flex-1 p-3 rounded-2xl border text-xs resize-none focus:ring-2 focus:ring-[#173F35] focus:outline-none ${
                        isDarkMode
                          ? 'bg-[#19231D] border-[#34463A] text-white'
                          : 'bg-white border-[#C7D0C8] text-[#202722]'
                      }`}
                    />
                    <button
                      type="button"
                      disabled={isSending || !composerText.trim()}
                      onClick={() => handleSend()}
                      className="h-11 px-4 rounded-2xl bg-[#173F35] hover:bg-[#0F2D26] disabled:opacity-50 text-[#F0E4CC] font-black text-xs flex items-center gap-1.5 transition shadow shrink-0"
                    >
                      <Send className="w-4 h-4" />
                      <span>{isSending ? 'جاري...' : 'إرسال'}</span>
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </main>
  );
};
