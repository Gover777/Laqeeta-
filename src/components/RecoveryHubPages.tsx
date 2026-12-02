import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  CalendarClock,
  Check,
  CheckCheck,
  CheckCircle2,
  Eye,
  History,
  Info,
  Lock,
  MapPin,
  MessageSquare,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import {
  AppNotification,
  ContactRequest,
  getStageDefinition,
  MatchRecord,
  RecoveryCase,
  ReportItem,
  UserProfile,
} from '../types/recovery';
import { getMatchLevelLabel } from '../services/matching';
import {
  cancelContactRequest,
  dismissMatch,
  markAllNotificationsRead,
  markNotificationRead,
  respondToContactRequest,
} from '../services/recoveryService';
import { RecoveryCaseDetail } from './RecoveryCaseDetail';

/* ---------- 1. MATCHES PAGE (المطابقات المحتملة) ---------- */

interface MatchesPageProps {
  currentUser: UserProfile;
  isDarkMode: boolean;
  matches: MatchRecord[];
  allReports: ReportItem[];
  contactRequests: ContactRequest[];
  onRefreshMatches: () => Promise<void>;
  onViewReport: (report: ReportItem) => void;
  onRequestContact: (targetReport: ReportItem, matchedReport?: ReportItem, matchId?: string) => void;
  onToast: (msg: string) => void;
  onBackHome: () => void;
}

export const MatchesPage: React.FC<MatchesPageProps> = ({
  currentUser,
  isDarkMode,
  matches,
  allReports,
  contactRequests,
  onRefreshMatches,
  onViewReport,
  onRequestContact,
  onToast,
  onBackHome,
}) => {
  const [refreshing, setRefreshing] = useState(false);

  const visibleMatches = matches.filter((m) => m.status !== 'dismissed');

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshMatches();
      onToast('تم تحديث المطابقات المحتملة وفحص البلاغات المنشورة.');
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <main className="max-w-7xl mx-auto px-4 md:px-8 py-10 space-y-6">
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
              المطابقات المحتملة
            </h1>
            <p className="text-xs text-[#59635D]">
              تحليل تشابه تقديري بين بلاغاتك وبلاغات الآخرين دون كشف أي بيانات خاصة.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshing}
          className="px-4 py-2.5 rounded-xl bg-[#173F35] hover:bg-[#0F2D26] text-[#F0E4CC] text-xs font-black flex items-center gap-2 shadow-xs"
        >
          <RefreshCw className={`w-4 h-4 text-[#B99A65] ${refreshing ? 'animate-spin' : ''}`} />
          <span>{refreshing ? 'جاري الفحص...' : 'فحص وتحديث المطابقات'}</span>
        </button>
      </div>

      <div
        className={`p-4 rounded-2xl border text-xs leading-relaxed flex items-start gap-2.5 ${
          isDarkMode ? 'bg-[#141D17] border-[#34463A] text-[#C7D0C8]' : 'bg-[#F0E4CC]/40 border-[#B99A65]/40 text-[#173F35]'
        }`}
      >
        <Info className="w-4 h-4 text-[#B99A65] shrink-0 mt-0.5" />
        <span>
          <strong>تنويه هام:</strong> المطابقات المعروضة هنا احتمالية وتعتمد على نوع الغرض والوصف العام والموقع والتاريخ فقط، ولا تُعد إثباتاً للملكية.
        </span>
      </div>

      {visibleMatches.length === 0 ? (
        <div
          className={`text-center py-16 rounded-3xl border border-dashed space-y-3 ${
            isDarkMode ? 'bg-[#141D17] border-[#34463A]' : 'bg-[#F7F7F3] border-[#C7D0C8]'
          }`}
        >
          <Sparkles className="w-10 h-10 text-[#B99A65] mx-auto" />
          <h2 className={`text-lg font-black ${isDarkMode ? 'text-[#F0E4CC]' : 'text-[#173F35]'}`}>
            لا توجد مطابقات محتملة حالياً
          </h2>
          <p className="text-xs text-[#59635D] max-w-md mx-auto">
            عند نشر بلاغ مفقود أو موجود في قاعدة البيانات، سيقارن النظام البلاغات المتقابلة تلقائياً ويُظهر لك أي تشابه محتمل.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {visibleMatches.map((match) => {
            const amILoser = match.lostOwnerId === currentUser.id;
            const mySummary = amILoser ? match.lostSummary : match.foundSummary;
            const otherSummary = amILoser ? match.foundSummary : match.lostSummary;
            const levelMeta = getMatchLevelLabel(match.level);

            const targetReport = allReports.find((r) => r.id === otherSummary.id);
            const myReport = allReports.find((r) => r.id === mySummary.id);

            const existingReq = contactRequests.find(
              (req) =>
                req.targetReportId === otherSummary.id &&
                (req.requesterId === currentUser.id || req.recipientId === currentUser.id)
            );

            return (
              <article
                key={match.id}
                className={`p-5 rounded-3xl border shadow-xs space-y-4 flex flex-col justify-between ${
                  isDarkMode ? 'bg-[#19231D] border-[#34463A]' : 'bg-white border-[#E3E7E0]'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-xs px-3 py-1 rounded-full font-black ${levelMeta.badgeClass}`}>
                      {levelMeta.label}
                    </span>
                    <span className="text-[11px] font-bold text-[#59635D]">
                      بلاغك: {mySummary.kind === 'lost' ? 'مفقود' : 'موجود'}
                    </span>
                  </div>

                  <div>
                    <span className="text-[11px] font-bold text-[#B99A65] block">
                      {otherSummary.kind === 'found' ? 'غرض عُثر عليه قد يطابق بلاغك:' : 'بلاغ مفقود قد يطابق ما عثرت عليه:'}
                    </span>
                    <h3 className={`text-lg font-black ${isDarkMode ? 'text-[#F0E4CC]' : 'text-[#173F35]'}`}>
                      {otherSummary.title}
                    </h3>
                    <p className="text-xs text-[#59635D] line-clamp-2 mt-1">
                      {otherSummary.publicDescription}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#59635D]">
                    <span className="flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-[#B99A65]" />
                      {otherSummary.governorate}، {otherSummary.city}
                    </span>
                    <span className="flex items-center gap-1">
                      <CalendarClock className="w-3.5 h-3.5 text-[#B99A65]" />
                      {otherSummary.eventDate}
                    </span>
                  </div>

                  <div
                    className={`p-3 rounded-2xl border space-y-1 ${
                      isDarkMode ? 'bg-[#141D17] border-[#34463A]' : 'bg-[#F7F7F3] border-[#E3E7E0]'
                    }`}
                  >
                    <strong className="text-[11px] font-black text-[#B99A65] block">
                      أسباب ترشيح التطابق:
                    </strong>
                    <ul className="list-disc list-inside text-[11px] text-[#59635D] space-y-0.5">
                      {match.reasons.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E3E7E0]/50">
                  {targetReport && (
                    <button
                      type="button"
                      onClick={() => onViewReport(targetReport)}
                      className={`px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 ${
                        isDarkMode
                          ? 'border-[#34463A] text-[#F0E4CC] hover:bg-[#223128]'
                          : 'border-[#E3E7E0] text-[#173F35] hover:bg-[#F7F7F3]'
                      }`}
                    >
                      <Eye className="w-3.5 h-3.5 text-[#B99A65]" />
                      <span>عرض التفاصيل</span>
                    </button>
                  )}

                  {existingReq?.status === 'pending' ? (
                    <span className="flex-1 text-center py-2 px-3 rounded-xl bg-[#B99A65]/20 text-[#173F35] text-xs font-black">
                      طلب التواصل قيد الانتظار
                    </span>
                  ) : existingReq?.status === 'accepted' ? (
                    <span className="flex-1 text-center py-2 px-3 rounded-xl bg-[#173F35] text-[#F0E4CC] text-xs font-black">
                      تم قبول التواصل ✓
                    </span>
                  ) : targetReport ? (
                    <button
                      type="button"
                      onClick={() => onRequestContact(targetReport, myReport, match.id)}
                      className="flex-1 py-2 px-4 rounded-xl bg-[#173F35] hover:bg-[#0F2D26] text-[#F0E4CC] text-xs font-black flex items-center justify-center gap-1.5"
                    >
                      <Send className="w-3.5 h-3.5 text-[#B99A65]" />
                      <span>طلب التواصل</span>
                    </button>
                  ) : null}

                  <button
                    type="button"
                    onClick={async () => {
                      await dismissMatch(match.id);
                      onToast('تم تجاهل المطابقة.');
                    }}
                    className="px-3 py-2 rounded-xl text-xs font-bold text-[#59635D] hover:bg-[#8C2727]/10 hover:text-[#8C2727]"
                    title="تجاهل"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
};

/* ---------- 2. CONTACT REQUESTS PAGE (طلبات التواصل) ---------- */

interface ContactRequestsPageProps {
  currentUser: UserProfile;
  isDarkMode: boolean;
  requests: ContactRequest[];
  allReports: ReportItem[];
  onAcceptedNavigateChat: (conversationId: string) => void;
  onToast: (msg: string) => void;
  onBackHome: () => void;
}

export const ContactRequestsPage: React.FC<ContactRequestsPageProps> = ({
  currentUser,
  isDarkMode,
  requests,
  allReports,
  onAcceptedNavigateChat,
  onToast,
  onBackHome,
}) => {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const incoming = requests.filter((r) => r.recipientId === currentUser.id);
  const outgoing = requests.filter((r) => r.requesterId === currentUser.id);

  const handleRespond = async (req: ContactRequest, action: 'accept' | 'reject') => {
    setErrorMsg('');
    setBusyId(req.id);
    try {
      const report = allReports.find((r) => r.id === req.targetReportId);
      const res = await respondToContactRequest(req, action, currentUser, report);
      if (action === 'accept' && res.conversationId) {
        onToast('تم قبول طلب التواصل وفتح المحادثة الآمنة ✓');
        onAcceptedNavigateChat(res.conversationId);
      } else {
        onToast('تم رفض طلب التواصل وحماية خصوصيتك.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'تعذر تنفيذ الرد على الطلب.');
    } finally {
      setBusyId(null);
    }
  };

  const renderStatusPill = (status: ContactRequest['status']) => {
    switch (status) {
      case 'pending':
        return <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-[#B99A65]/25 text-[#173F35] font-black">قيد الانتظار</span>;
      case 'accepted':
        return <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-[#173F35] text-[#F0E4CC] font-black">مقبول ✓</span>;
      case 'rejected':
        return <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-[#8C2727]/15 text-[#8C2727] font-black">مرفوض</span>;
      case 'cancelled':
        return <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-stone-200 text-stone-700 font-black">ملغي</span>;
    }
  };

  return (
    <main className="max-w-7xl mx-auto px-4 md:px-8 py-10 space-y-6">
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
            طلبات التواصل
          </h1>
          <p className="text-xs text-[#59635D]">
            لا تُفتح أي محادثة مباشرة إلا بعد قبول طلب التواصل، مع تقييد الطلبات المتكررة بعد رفضين.
          </p>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-2xl bg-[#8C2727]/10 border border-[#8C2727]/40 text-[#8C2727] text-xs font-bold">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Incoming Requests */}
        <section className="space-y-3">
          <h2 className={`text-base font-black ${isDarkMode ? 'text-[#F0E4CC]' : 'text-[#173F35]'}`}>
            طلبات واردة إليك ({incoming.length})
          </h2>
          {incoming.length === 0 ? (
            <div
              className={`p-8 rounded-3xl border border-dashed text-center text-xs text-[#59635D] ${
                isDarkMode ? 'bg-[#141D17] border-[#34463A]' : 'bg-[#F7F7F3] border-[#C7D0C8]'
              }`}
            >
              لا توجد طلبات تواصل واردة حالياً.
            </div>
          ) : (
            incoming.map((req) => (
              <div
                key={req.id}
                className={`p-5 rounded-3xl border space-y-3 ${
                  isDarkMode ? 'bg-[#19231D] border-[#34463A]' : 'bg-white border-[#E3E7E0]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <strong className={`text-sm font-black ${isDarkMode ? 'text-[#F0E4CC]' : 'text-[#173F35]'}`}>
                    {req.targetReportTitle}
                  </strong>
                  {renderStatusPill(req.status)}
                </div>
                <p className="text-xs text-[#59635D]">
                  المرسل (اسم المنصة): <strong className="text-[#B99A65]">{req.requesterAlias}</strong>
                </p>
                <div
                  className={`p-3 rounded-2xl border text-xs ${
                    isDarkMode ? 'bg-[#141D17] border-[#34463A] text-[#C7D0C8]' : 'bg-[#F7F7F3] border-[#E3E7E0]'
                  }`}
                >
                  {req.initialNote}
                </div>

                {req.status === 'pending' && (
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={busyId === req.id}
                      onClick={() => handleRespond(req, 'accept')}
                      className="flex-1 py-2.5 px-4 rounded-xl bg-[#173F35] hover:bg-[#0F2D26] text-[#F0E4CC] text-xs font-black flex items-center justify-center gap-1.5"
                    >
                      <Check className="w-4 h-4 text-[#B99A65]" />
                      <span>قبول وبدء المحادثة</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyId === req.id}
                      onClick={() => handleRespond(req, 'reject')}
                      className="px-4 py-2.5 rounded-xl bg-[#8C2727]/10 hover:bg-[#8C2727]/20 text-[#8C2727] text-xs font-black"
                    >
                      رفض
                    </button>
                  </div>
                )}

                {req.status === 'accepted' && (
                  <button
                    type="button"
                    onClick={() => onAcceptedNavigateChat(`rc_${req.id}`)}
                    className="w-full py-2.5 rounded-xl bg-[#F0E4CC] text-[#173F35] text-xs font-black flex items-center justify-center gap-1.5"
                  >
                    <MessageSquare className="w-4 h-4" />
                    <span>الانتقال إلى المحادثة</span>
                  </button>
                )}
              </div>
            ))
          )}
        </section>

        {/* Outgoing Requests */}
        <section className="space-y-3">
          <h2 className={`text-base font-black ${isDarkMode ? 'text-[#F0E4CC]' : 'text-[#173F35]'}`}>
            طلبات أرسلتها ({outgoing.length})
          </h2>
          {outgoing.length === 0 ? (
            <div
              className={`p-8 rounded-3xl border border-dashed text-center text-xs text-[#59635D] ${
                isDarkMode ? 'bg-[#141D17] border-[#34463A]' : 'bg-[#F7F7F3] border-[#C7D0C8]'
              }`}
            >
              لم ترسل طلبات تواصل بعد.
            </div>
          ) : (
            outgoing.map((req) => (
              <div
                key={req.id}
                className={`p-5 rounded-3xl border space-y-3 ${
                  isDarkMode ? 'bg-[#19231D] border-[#34463A]' : 'bg-white border-[#E3E7E0]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <strong className={`text-sm font-black ${isDarkMode ? 'text-[#F0E4CC]' : 'text-[#173F35]'}`}>
                    {req.targetReportTitle}
                  </strong>
                  {renderStatusPill(req.status)}
                </div>
                <p className="text-xs text-[#59635D]">
                  المُستقبِل: <strong className="text-[#B99A65]">{req.recipientAlias}</strong>
                </p>
                <div
                  className={`p-3 rounded-2xl border text-xs ${
                    isDarkMode ? 'bg-[#141D17] border-[#34463A] text-[#C7D0C8]' : 'bg-[#F7F7F3] border-[#E3E7E0]'
                  }`}
                >
                  {req.initialNote}
                </div>
                {req.rejectionCount >= 2 && (
                  <p className="text-[11px] font-bold text-[#8C2727] flex items-center gap-1">
                    <Lock className="w-3.5 h-3.5" />
                    <span>تم الوصول للحد الأقصى للطلبات المرفوضة لهذا البلاغ.</span>
                  </p>
                )}

                {req.status === 'pending' && (
                  <button
                    type="button"
                    onClick={async () => {
                      await cancelContactRequest(req.id);
                      onToast('تم إلغاء طلب التواصل.');
                    }}
                    className="px-4 py-2 rounded-xl border border-[#8C2727]/40 text-[#8C2727] text-xs font-black"
                  >
                    إلغاء الطلب
                  </button>
                )}

                {req.status === 'accepted' && (
                  <button
                    type="button"
                    onClick={() => onAcceptedNavigateChat(`rc_${req.id}`)}
                    className="w-full py-2.5 rounded-xl bg-[#173F35] text-[#F0E4CC] text-xs font-black flex items-center justify-center gap-1.5"
                  >
                    <MessageSquare className="w-4 h-4 text-[#B99A65]" />
                    <span>فتح المحادثة</span>
                  </button>
                )}
              </div>
            ))
          )}
        </section>
      </div>
    </main>
  );
};

/* ---------- 3. RECOVERY CASES & HISTORY PAGE (عمليات الاستعادة وسجلها) ---------- */

interface RecoveryCasesPageProps {
  currentUser: UserProfile;
  isDarkMode: boolean;
  cases: RecoveryCase[];
  allReports: ReportItem[];
  selectedCaseId: string | null;
  onSelectCase: (caseId: string | null) => void;
  onOpenChat: (caseId: string) => void;
  onOpenSafetyReport: (caseObj: RecoveryCase) => void;
  onToast: (msg: string) => void;
  onBackHome: () => void;
}

export const RecoveryCasesPage: React.FC<RecoveryCasesPageProps> = ({
  currentUser,
  isDarkMode,
  cases,
  allReports,
  selectedCaseId,
  onSelectCase,
  onOpenChat,
  onOpenSafetyReport,
  onToast,
  onBackHome,
}) => {
  const [viewMode, setViewMode] = useState<'active' | 'history'>('active');

  const selectedCase = cases.find((c) => c.id === selectedCaseId) || null;
  const activeCases = cases.filter((c) => c.status === 'active' || c.status === 'paused_safety');
  const historyCases = cases.filter((c) => c.status === 'completed' || c.status === 'closed');
  const shownList = viewMode === 'active' ? activeCases : historyCases;

  return (
    <main className="max-w-7xl mx-auto px-4 md:px-8 py-10 space-y-6">
      {selectedCase ? (
        <RecoveryCaseDetail
          recoveryCase={selectedCase}
          currentUser={currentUser}
          allReports={allReports}
          isDarkMode={isDarkMode}
          onBack={() => onSelectCase(null)}
          onOpenChat={onOpenChat}
          onOpenSafetyReport={() => onOpenSafetyReport(selectedCase)}
          onToast={onToast}
        />
      ) : (
        <>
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
                  عمليات الاستعادة وسجل الإغلاق
                </h1>
                <p className="text-xs text-[#59635D]">
                  تتبع مراحل التحقق من الملكية وترتيب التسليم ورمز الاستلام والتأكيد المزدوج.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 p-1 rounded-2xl border border-[#E3E7E0]">
              <button
                type="button"
                onClick={() => setViewMode('active')}
                className={`px-4 py-2 rounded-xl text-xs font-black transition flex items-center gap-1.5 ${
                  viewMode === 'active'
                    ? 'bg-[#173F35] text-[#F0E4CC]'
                    : 'text-[#59635D]'
                }`}
              >
                <ShieldCheck className="w-4 h-4" />
                <span>عمليات جارية ({activeCases.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('history')}
                className={`px-4 py-2 rounded-xl text-xs font-black transition flex items-center gap-1.5 ${
                  viewMode === 'history'
                    ? 'bg-[#173F35] text-[#F0E4CC]'
                    : 'text-[#59635D]'
                }`}
              >
                <History className="w-4 h-4" />
                <span>سجل عمليات الاستعادة ({historyCases.length})</span>
              </button>
            </div>
          </div>

          {shownList.length === 0 ? (
            <div
              className={`text-center py-16 rounded-3xl border border-dashed space-y-3 ${
                isDarkMode ? 'bg-[#141D17] border-[#34463A]' : 'bg-[#F7F7F3] border-[#C7D0C8]'
              }`}
            >
              <ShieldCheck className="w-10 h-10 text-[#B99A65] mx-auto" />
              <h2 className={`text-lg font-black ${isDarkMode ? 'text-[#F0E4CC]' : 'text-[#173F35]'}`}>
                {viewMode === 'active'
                  ? 'لا توجد عمليات استعادة جارية حالياً'
                  : 'سجل عمليات الاستعادة المكتملة فارغ حالياً'}
              </h2>
              <p className="text-xs text-[#59635D]">
                {viewMode === 'active'
                  ? 'تنشأ عملية الاستعادة تلقائياً عند قبول طلب التواصل.'
                  : 'تُحفظ هنا العمليات المغلقة والموثقة بتأكيد الطرفين.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {shownList.map((c) => {
                const stageDef = getStageDefinition(c.stage);
                const myRole = c.loserId === currentUser.id ? 'المستلم (صاحب المفقود)' : 'المُسلّم (من عثر على الغرض)';
                return (
                  <article
                    key={c.id}
                    className={`p-5 rounded-3xl border shadow-xs space-y-4 ${
                      isDarkMode ? 'bg-[#19231D] border-[#34463A]' : 'bg-white border-[#E3E7E0]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs px-3 py-1 rounded-full font-black bg-[#173F35] text-[#F0E4CC]">
                        {stageDef.order}/8 · {stageDef.label}
                      </span>
                      <span className="text-[11px] font-bold text-[#B99A65]">{myRole}</span>
                    </div>

                    <div>
                      <h3 className={`text-lg font-black ${isDarkMode ? 'text-[#F0E4CC]' : 'text-[#173F35]'}`}>
                        {c.itemTitle}
                      </h3>
                      <p className="text-xs text-[#59635D]">
                        {c.itemCategory} · {c.governorate}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="px-2.5 py-1 rounded-lg bg-[#F0E4CC]/50 text-[#173F35] font-bold">
                        التحقق: {c.verificationStatus === 'verified' ? 'مؤكد ✓' : 'قيد الإجراء'}
                      </span>
                      <span className="px-2.5 py-1 rounded-lg bg-[#F0E4CC]/50 text-[#173F35] font-bold">
                        الرمز: {c.handoverCodeVerified ? 'مطابق ✓' : 'غير مكتمل'}
                      </span>
                      <span className="px-2.5 py-1 rounded-lg bg-[#F0E4CC]/50 text-[#173F35] font-bold">
                        التأكيد المزدوج: {c.loserConfirmedReceipt && c.finderConfirmedDelivery ? 'مكتمل ✓' : 'بانتظار الطرفين'}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 pt-2 border-t border-[#E3E7E0]/50">
                      <button
                        type="button"
                        onClick={() => onSelectCase(c.id)}
                        className="flex-1 py-2.5 px-4 rounded-xl bg-[#173F35] hover:bg-[#0F2D26] text-[#F0E4CC] text-xs font-black flex items-center justify-center gap-1.5"
                      >
                        <span>إدارة التفاصيل والتحقق والتسليم</span>
                        <ArrowLeft className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenChat(c.id)}
                        className="px-3.5 py-2.5 rounded-xl border border-[#B99A65]/50 text-[#B99A65] text-xs font-black flex items-center gap-1"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>المحادثة</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}
    </main>
  );
};

/* ---------- 4. NOTIFICATIONS PAGE (الإشعارات) ---------- */

interface NotificationsPageProps {
  isDarkMode: boolean;
  notifications: AppNotification[];
  onNavigateFromNotification: (notif: AppNotification) => void;
  onBackHome: () => void;
}

export const NotificationsPage: React.FC<NotificationsPageProps> = ({
  isDarkMode,
  notifications,
  onNavigateFromNotification,
  onBackHome,
}) => {
  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return (
    <main className="max-w-4xl mx-auto px-4 md:px-8 py-10 space-y-6">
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
              الإشعارات والتنبيهات ({unreadCount} غير مقروء)
            </h1>
            <p className="text-xs text-[#59635D]">
              تنبيهات فورية لطلبات التواصل، الرسائل، مراحل التحقق، وترتيب التسليم.
            </p>
          </div>
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            onClick={() => markAllNotificationsRead(notifications)}
            className="px-4 py-2 rounded-xl bg-[#173F35] text-[#F0E4CC] text-xs font-black flex items-center gap-1.5"
          >
            <CheckCheck className="w-4 h-4 text-[#B99A65]" />
            <span>تحديد الكل كمقروء</span>
          </button>
        )}
      </div>

      {notifications.length === 0 ? (
        <div
          className={`p-12 rounded-3xl border border-dashed text-center space-y-2 ${
            isDarkMode ? 'bg-[#141D17] border-[#34463A]' : 'bg-[#F7F7F3] border-[#C7D0C8]'
          }`}
        >
          <Bell className="w-10 h-10 text-[#B99A65] mx-auto" />
          <p className="text-sm font-black text-[#173F35] dark:text-[#F0E4CC]">
            لا توجد إشعارات حتى الآن
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {notifications.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={async () => {
                if (!n.isRead) {
                  await markNotificationRead(n.id);
                }
                onNavigateFromNotification(n);
              }}
              className={`w-full text-right p-4 rounded-2xl border transition flex items-start justify-between gap-3 ${
                !n.isRead
                  ? isDarkMode
                    ? 'bg-[#223128] border-[#B99A65]/60'
                    : 'bg-[#F0E4CC]/35 border-[#B99A65]'
                  : isDarkMode
                  ? 'bg-[#19231D] border-[#34463A]'
                  : 'bg-white border-[#E3E7E0]'
              }`}
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  {!n.isRead && <span className="w-2 h-2 rounded-full bg-[#8C2727] shrink-0" />}
                  <strong className={`text-xs md:text-sm font-black ${isDarkMode ? 'text-[#F0E4CC]' : 'text-[#173F35]'}`}>
                    {n.title}
                  </strong>
                </div>
                <p className="text-xs text-[#59635D]">{n.summary}</p>
              </div>
              <span className="text-[10px] text-[#59635D] shrink-0">
                {new Date(n.createdAt).toLocaleString('ar-YE', {
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            </button>
          ))}
        </div>
      )}
    </main>
  );
};
