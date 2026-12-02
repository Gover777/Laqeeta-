import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  KeyRound,
  Lock,
  MapPin,
  MessageSquare,
  PlusCircle,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import {
  HandoverArrangement,
  HandoverCodeMeta,
  HandoverCodeSecret,
  HandoverPlaceType,
  OwnershipVerification,
  RecoveryCase,
  ReportItem,
  UserProfile,
} from '../types/recovery';
import {
  addVerificationQuestion,
  confirmHandoverCompletionSide,
  confirmHandoverScheduleAgreement,
  containsSensitiveHomeAddress,
  decideOwnershipVerification,
  issueHandoverCode,
  revokeHandoverCode,
  saveHandoverArrangement,
  subscribeHandoverArrangement,
  subscribeHandoverCodeMeta,
  subscribeHandoverCodeSecret,
  subscribeOwnershipVerification,
  submitVerificationAnswer,
  verifyHandoverCode,
} from '../services/recoveryService';
import { RecoveryStageStepper } from './RecoveryModals';

interface RecoveryCaseDetailProps {
  recoveryCase: RecoveryCase;
  currentUser: UserProfile;
  allReports: ReportItem[];
  isDarkMode: boolean;
  onBack: () => void;
  onOpenChat: (caseId: string) => void;
  onOpenSafetyReport: () => void;
  onToast: (msg: string) => void;
}

const SUGGESTED_QUESTIONS = [
  'اذكر علامة فارقة أو خدش مميز غير مذكور في الوصف العام',
  'ما المحتوى الدقيق أو الإضافات الموجودة مع الغرض؟',
  'ما اللون أو التفصيل الداخلي أو التوقيت الدقيق للفقد؟',
];

export const RecoveryCaseDetail: React.FC<RecoveryCaseDetailProps> = ({
  recoveryCase,
  currentUser,
  allReports,
  isDarkMode,
  onBack,
  onOpenChat,
  onOpenSafetyReport,
  onToast,
}) => {
  const isLoser = currentUser.id === recoveryCase.loserId;
  const isFinder = currentUser.id === recoveryCase.finderId;

  const [verification, setVerification] = useState<OwnershipVerification | null>(null);
  const [handover, setHandover] = useState<HandoverArrangement | null>(null);
  const [codeMeta, setCodeMeta] = useState<HandoverCodeMeta | null>(null);
  const [codeSecret, setCodeSecret] = useState<HandoverCodeSecret | null>(null);

  // Verification inputs
  const [newQuestionText, setNewQuestionText] = useState('');
  const [answerDrafts, setAnswerDrafts] = useState<Record<string, string>>({});
  const [decisionNote, setDecisionNote] = useState('');

  // Handover form inputs
  const [placeType, setPlaceType] = useState<HandoverPlaceType>('public_place');
  const [locationName, setLocationName] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [handoverNotes, setHandoverNotes] = useState('');

  // Code verification input
  const [enteredCode, setEnteredCode] = useState('');
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [localError, setLocalError] = useState('');
  const [nowMs, setNowMs] = useState(Date.now());

  useEffect(() => {
    const unsubVer = subscribeOwnershipVerification(recoveryCase.id, setVerification);
    const unsubHand = subscribeHandoverArrangement(recoveryCase.id, (h) => {
      setHandover(h);
      if (h) {
        setPlaceType(h.placeType);
        setLocationName(h.locationName);
        setScheduledAt(h.scheduledAt);
        setHandoverNotes(h.notes || '');
      }
    });
    const unsubMeta = subscribeHandoverCodeMeta(recoveryCase.id, setCodeMeta);
    const unsubSecret = subscribeHandoverCodeSecret(recoveryCase.id, isLoser, setCodeSecret);
    return () => {
      unsubVer();
      unsubHand();
      unsubMeta();
      unsubSecret();
    };
  }, [recoveryCase.id, isLoser]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);

  const runAction = async (key: string, fn: () => Promise<void>) => {
    setLocalError('');
    setActionLoading(key);
    try {
      await fn();
    } catch (err: any) {
      setLocalError(err?.message || 'حدث خطأ أثناء تنفيذ العملية.');
    } finally {
      setActionLoading(null);
    }
  };

  const expiresAtMs = codeMeta?.expiresAt
    ? typeof codeMeta.expiresAt.toMillis === 'function'
      ? codeMeta.expiresAt.toMillis()
      : Date.parse(codeMeta.expiresAt)
    : 0;
  const remainingMinutes = expiresAtMs > nowMs ? Math.ceil((expiresAtMs - nowMs) / 60000) : 0;
  const isCodeExpired = Boolean(codeMeta && expiresAtMs > 0 && nowMs >= expiresAtMs);
  const attemptsLeft = codeMeta
    ? Math.max(0, (codeMeta.maxAttempts || 5) - (codeMeta.attemptsCount || 0))
    : 5;

  const answeredCount = verification?.answeredCount || 0;
  const isVerified = recoveryCase.verificationStatus === 'verified';
  const homeWarning = containsSensitiveHomeAddress(locationName);

  return (
    <div className="space-y-6">
      {/* Top Action Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold border transition ${
              isDarkMode
                ? 'bg-[#19231D] text-[#F0E4CC] border-[#34463A] hover:bg-[#223128]'
                : 'bg-[#F7F7F3] text-[#173F35] border-[#E3E7E0] hover:bg-[#E3E7E0]'
            }`}
          >
            <ArrowRight className="w-4 h-4 text-[#B99A65]" />
            <span>رجوع لعمليات الاستعادة</span>
          </button>
          <div>
            <h2 className={`text-xl md:text-2xl font-black ${isDarkMode ? 'text-[#F0E4CC]' : 'text-[#173F35]'}`}>
              {recoveryCase.itemTitle}
            </h2>
            <p className="text-xs text-[#59635D]">
              {recoveryCase.itemCategory} · {recoveryCase.governorate}
              {recoveryCase.city ? ` — ${recoveryCase.city}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenChat(recoveryCase.id)}
            className="px-4 py-2.5 rounded-xl bg-[#173F35] hover:bg-[#0F2D26] text-[#F0E4CC] text-xs font-black flex items-center gap-1.5 shadow-xs"
          >
            <MessageSquare className="w-4 h-4 text-[#B99A65]" />
            <span>فتح المحادثة الخاصة</span>
          </button>
          <button
            type="button"
            onClick={onOpenSafetyReport}
            className="px-3.5 py-2.5 rounded-xl bg-[#8C2727]/10 hover:bg-[#8C2727]/20 text-[#8C2727] text-xs font-black flex items-center gap-1.5"
          >
            <ShieldAlert className="w-4 h-4" />
            <span>بلاغ سلامة</span>
          </button>
        </div>
      </div>

      {/* Role & Case Status Summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div
          className={`p-4 rounded-2xl border ${
            isDarkMode ? 'bg-[#19231D] border-[#34463A]' : 'bg-white border-[#E3E7E0]'
          }`}
        >
          <span className="text-[11px] text-[#59635D] block">المستلم (صاحب المفقود)</span>
          <strong className={`text-sm font-black ${isDarkMode ? 'text-[#F0E4CC]' : 'text-[#173F35]'}`}>
            {recoveryCase.loserAlias} {isLoser && '(أنت)'}
          </strong>
        </div>
        <div
          className={`p-4 rounded-2xl border ${
            isDarkMode ? 'bg-[#19231D] border-[#34463A]' : 'bg-white border-[#E3E7E0]'
          }`}
        >
          <span className="text-[11px] text-[#59635D] block">المُسلّم (من عثر على الغرض)</span>
          <strong className={`text-sm font-black ${isDarkMode ? 'text-[#F0E4CC]' : 'text-[#173F35]'}`}>
            {recoveryCase.finderAlias} {isFinder && '(أنت)'}
          </strong>
        </div>
        <div
          className={`p-4 rounded-2xl border ${
            isDarkMode ? 'bg-[#19231D] border-[#34463A]' : 'bg-white border-[#E3E7E0]'
          }`}
        >
          <span className="text-[11px] text-[#59635D] block">حالة العملية</span>
          <strong className="text-sm font-black text-[#B99A65]">
            {recoveryCase.status === 'completed'
              ? 'مكتملة ومغلقة بنجاح ✓'
              : recoveryCase.status === 'paused_safety'
              ? 'معلقة لمراجعة السلامة'
              : 'جارية بأمان'}
          </strong>
        </div>
      </div>

      {/* 8-Stage Progress Stepper */}
      <RecoveryStageStepper recoveryCase={recoveryCase} isDarkMode={isDarkMode} />

      {recoveryCase.isSensitiveItem && (
        <div className="p-4 rounded-2xl border border-[#8C2727]/40 bg-[#8C2727]/10 text-xs leading-relaxed flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-[#8C2727] shrink-0 mt-0.5" />
          <div>
            <strong className="font-black text-[#8C2727] block mb-0.5">
              تنبيه خاص للأغراض الحساسة (وثائق رسمية / أموال / ذهب)
            </strong>
            <p className={isDarkMode ? 'text-[#F0E4CC]' : 'text-[#202722]'}>
              نظراً لحساسية هذا النوع من المقتنيات، يوصى بشدة بتوثيق أسئلة ملكية دقيقة جداً وإجراء التسليم لدى جهة رسمية، شؤون الطلاب، أو مركز شرطة أو نقطة أمانات معتمدة، وتجنب اللقاء في مواقع منعزلة.
            </p>
          </div>
        </div>
      )}

      {localError && (
        <div className="p-3.5 rounded-2xl border border-[#8C2727]/40 bg-[#8C2727]/10 text-[#8C2727] text-xs font-bold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{localError}</span>
        </div>
      )}

      {/* SECTION: OWNERSHIP VERIFICATION (التحقق من الملكية) */}
      <section
        className={`p-6 rounded-3xl border space-y-5 ${
          isDarkMode ? 'bg-[#19231D] border-[#34463A]' : 'bg-white border-[#E3E7E0]'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-4 border-[#E3E7E0]/50">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#F0E4CC] text-[#173F35] flex items-center justify-center">
              <UserCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className={`font-black text-base ${isDarkMode ? 'text-[#F0E4CC]' : 'text-[#173F35]'}`}>
                التحقق من الملكية قبل التسليم
              </h3>
              <p className="text-[11px] text-[#59635D]">
                يُشترط الإجابة على سؤالين سريين على الأقل قبل إتاحة ترتيب التسليم.
              </p>
            </div>
          </div>
          <span
            className={`text-xs px-3 py-1 rounded-full font-black ${
              isVerified
                ? 'bg-[#173F35] text-[#F0E4CC]'
                : recoveryCase.verificationStatus === 'admin_review'
                ? 'bg-amber-100 text-amber-900'
                : recoveryCase.verificationStatus === 'failed'
                ? 'bg-[#8C2727]/15 text-[#8C2727]'
                : 'bg-[#B99A65]/25 text-[#173F35]'
            }`}
          >
            {isVerified
              ? 'تم التحقق من الملكية ✓'
              : recoveryCase.verificationStatus === 'admin_review'
              ? 'بانتظار مراجعة الإدارة'
              : recoveryCase.verificationStatus === 'failed'
              ? 'لم يتطابق التحقق'
              : `الإجابات المكتملة: ${answeredCount} / 2`}
          </span>
        </div>

        {/* Questions List */}
        <div className="space-y-3">
          {(verification?.questions || []).length === 0 ? (
            <div
              className={`p-4 rounded-2xl border border-dashed text-center text-xs ${
                isDarkMode ? 'border-[#34463A] text-[#C7D0C8]' : 'border-[#C7D0C8] text-[#59635D]'
              }`}
            >
              {isFinder
                ? 'لم تطرح أسئلة تحقق بعد — أضف سؤالين على الأقل للتأكد من أن المتواصل هو صاحب الغرض الحقيقي.'
                : 'بانتظار قيام من عثر على الغرض بطرح أسئلة التحقق السرية لتتمكن من الإجابة عليها.'}
            </div>
          ) : (
            (verification?.questions || []).map((q, idx) => (
              <div
                key={q.id}
                className={`p-4 rounded-2xl border space-y-2.5 ${
                  isDarkMode ? 'bg-[#141D17] border-[#34463A]' : 'bg-[#F7F7F3] border-[#E3E7E0]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <strong className={`text-xs md:text-sm font-black ${isDarkMode ? 'text-[#F0E4CC]' : 'text-[#173F35]'}`}>
                    سؤال {idx + 1}: {q.prompt}
                  </strong>
                  <span
                    className={`text-[10px] px-2.5 py-0.5 rounded-full font-black shrink-0 ${
                      q.status === 'answered'
                        ? 'bg-[#173F35] text-[#F0E4CC]'
                        : 'bg-[#B99A65]/25 text-[#173F35]'
                    }`}
                  >
                    {q.status === 'answered' ? 'تمت الإجابة ✓' : 'بانتظار الإجابة'}
                  </span>
                </div>

                {q.status === 'answered' ? (
                  <div
                    className={`p-3 rounded-xl border text-xs ${
                      isDarkMode ? 'bg-[#19231D] border-[#34463A] text-[#F0E4CC]' : 'bg-white border-[#E3E7E0] text-[#202722]'
                    }`}
                  >
                    <span className="text-[11px] font-bold text-[#B99A65] block mb-0.5">إجابة المستلم:</span>
                    <p>{q.answer}</p>
                  </div>
                ) : isLoser && !isVerified ? (
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={answerDrafts[q.id] || ''}
                      onChange={(e) =>
                        setAnswerDrafts((prev) => ({ ...prev, [q.id]: e.target.value }))
                      }
                      placeholder="اكتب إجابتك الدقيقة لإثبات ملكيتك..."
                      className={`flex-1 px-3 py-2.5 rounded-xl border text-xs ${
                        isDarkMode
                          ? 'bg-[#19231D] border-[#34463A] text-white'
                          : 'bg-white border-[#C7D0C8] text-[#202722]'
                      }`}
                    />
                    <button
                      type="button"
                      disabled={actionLoading === `ans_${q.id}`}
                      onClick={() =>
                        runAction(`ans_${q.id}`, async () => {
                          await submitVerificationAnswer(
                            recoveryCase,
                            verification!,
                            currentUser,
                            q.id,
                            answerDrafts[q.id] || ''
                          );
                          setAnswerDrafts((prev) => ({ ...prev, [q.id]: '' }));
                          onToast('تم حفظ إجابة التحقق بنجاح.');
                        })
                      }
                      className="px-4 py-2.5 rounded-xl bg-[#173F35] text-[#F0E4CC] text-xs font-black hover:bg-[#0F2D26] disabled:opacity-50"
                    >
                      إرسال الإجابة
                    </button>
                  </div>
                ) : (
                  <p className="text-[11px] text-[#59635D]">بانتظار إجابة صاحب المفقود...</p>
                )}
              </div>
            ))
          )}
        </div>

        {/* Finder Add Question & Verify Controls */}
        {isFinder && !isVerified && recoveryCase.status === 'active' && (
          <div className="space-y-4 pt-2 border-t border-[#E3E7E0]/50">
            <div className="space-y-2">
              <label className="block text-xs font-black">إضافة سؤال تحقق سري جديد:</label>
              <div className="flex flex-wrap gap-1.5">
                {SUGGESTED_QUESTIONS.map((sq) => (
                  <button
                    key={sq}
                    type="button"
                    onClick={() => setNewQuestionText(sq)}
                    className={`text-[11px] px-2.5 py-1 rounded-full border transition ${
                      isDarkMode
                        ? 'bg-[#141D17] border-[#34463A] text-[#C7D0C8] hover:border-[#B99A65]'
                        : 'bg-[#F7F7F3] border-[#E3E7E0] text-[#173F35] hover:bg-[#F0E4CC]/50'
                    }`}
                  >
                    + {sq}
                  </button>
                ))}
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={newQuestionText}
                  onChange={(e) => setNewQuestionText(e.target.value)}
                  placeholder="اكتب سؤالاً لا يعرفه إلا المالك الحقيقي..."
                  className={`flex-1 px-3 py-2.5 rounded-xl border text-xs ${
                    isDarkMode
                      ? 'bg-[#141D17] border-[#34463A] text-white'
                      : 'bg-[#F7F7F3] border-[#C7D0C8] text-[#202722]'
                  }`}
                />
                <button
                  type="button"
                  disabled={actionLoading === 'add_q'}
                  onClick={() =>
                    runAction('add_q', async () => {
                      await addVerificationQuestion(
                        recoveryCase,
                        verification,
                        currentUser,
                        newQuestionText
                      );
                      setNewQuestionText('');
                      onToast('تمت إضافة سؤال التحقق وإشعار الطرف الآخر.');
                    })
                  }
                  className="px-4 py-2.5 rounded-xl bg-[#B99A65] hover:bg-[#A38550] text-[#173F35] text-xs font-black flex items-center justify-center gap-1.5"
                >
                  <PlusCircle className="w-4 h-4" />
                  <span>طرح السؤال</span>
                </button>
              </div>
            </div>

            {/* Finder Verification Decision Buttons */}
            <div className="space-y-2.5 pt-2">
              <input
                type="text"
                value={decisionNote}
                onChange={(e) => setDecisionNote(e.target.value)}
                placeholder="ملاحظة قرار التحقق (اختياري)..."
                className={`w-full px-3 py-2 rounded-xl border text-xs ${
                  isDarkMode
                    ? 'bg-[#141D17] border-[#34463A] text-white'
                    : 'bg-[#F7F7F3] border-[#C7D0C8] text-[#202722]'
                }`}
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={answeredCount < 2 || actionLoading === 'verify_ok'}
                  onClick={() =>
                    runAction('verify_ok', async () => {
                      await decideOwnershipVerification(
                        recoveryCase,
                        verification!,
                        currentUser,
                        'verified',
                        decisionNote
                      );
                      onToast('تم تأكيد الملكية بنجاح وفتح مرحلة ترتيب التسليم ✓');
                    })
                  }
                  className="flex-1 min-w-[200px] py-3 px-4 rounded-xl bg-[#173F35] hover:bg-[#0F2D26] disabled:opacity-45 text-[#F0E4CC] text-xs font-black flex items-center justify-center gap-1.5 shadow"
                >
                  <CheckCircle2 className="w-4 h-4 text-[#B99A65]" />
                  <span>
                    {answeredCount < 2
                      ? `اعتماد الملكية (يتطلب إجابة سؤالين على الأقل: ${answeredCount}/2)`
                      : 'تأكيد مطابقة الملكية والانتقال للتسليم ✓'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={actionLoading === 'verify_fail'}
                  onClick={() =>
                    runAction('verify_fail', async () => {
                      await decideOwnershipVerification(
                        recoveryCase,
                        verification!,
                        currentUser,
                        'failed',
                        decisionNote
                      );
                      onToast('تم تسجيل عدم تطابق الإجابات الحالية.');
                    })
                  }
                  className="px-4 py-3 rounded-xl bg-[#8C2727]/10 hover:bg-[#8C2727]/20 text-[#8C2727] text-xs font-black flex items-center gap-1"
                >
                  <XCircle className="w-4 h-4" />
                  <span>لم تتطابق</span>
                </button>

                <button
                  type="button"
                  disabled={actionLoading === 'verify_admin'}
                  onClick={() =>
                    runAction('verify_admin', async () => {
                      await decideOwnershipVerification(
                        recoveryCase,
                        verification!,
                        currentUser,
                        'admin_review',
                        decisionNote
                      );
                      onToast('تم رفع الحالة للمراجعة الإدارية.');
                    })
                  }
                  className="px-4 py-3 rounded-xl border border-[#B99A65] text-[#B99A65] hover:bg-[#B99A65]/15 text-xs font-black"
                >
                  تصعيد لمراجعة الإدارة
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* SECTION: SAFE HANDOVER & VERIFICATION CODE (ترتيب التسليم والتأكيد المزدوج) */}
      <section
        className={`p-6 rounded-3xl border space-y-5 ${
          isDarkMode ? 'bg-[#19231D] border-[#34463A]' : 'bg-white border-[#E3E7E0]'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-4 border-[#E3E7E0]/50">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#173F35] text-[#F0E4CC] flex items-center justify-center">
              <MapPin className="w-5 h-5 text-[#B99A65]" />
            </div>
            <div>
              <h3 className={`font-black text-base ${isDarkMode ? 'text-[#F0E4CC]' : 'text-[#173F35]'}`}>
                ترتيب التسليم الآمن ورمز التأكيد المؤقت
              </h3>
              <p className="text-[11px] text-[#59635D]">
                يُحدد التسليم حصراً في الأماكن العامة أو النقاط المعتمدة والجهات الرسمية، مع رمز استلام مؤقت وتأكيد مزدوج.
              </p>
            </div>
          </div>
          {!isVerified && (
            <span className="text-xs px-3 py-1 rounded-full bg-amber-100 text-amber-900 font-black flex items-center gap-1">
              <Lock className="w-3.5 h-3.5" />
              <span>مغلق لحين اعتماد التحقق من الملكية</span>
            </span>
          )}
        </div>

        {!isVerified ? (
          <div
            className={`p-6 rounded-2xl border border-dashed text-center space-y-2 ${
              isDarkMode ? 'border-[#34463A] text-[#C7D0C8]' : 'border-[#C7D0C8] text-[#59635D]'
            }`}
          >
            <Lock className="w-8 h-8 text-[#B99A65] mx-auto" />
            <p className="text-xs font-bold">
              لا يمكن ترتيب موعد التسليم أو إصدار رمز الاستلام قبل اعتماد التحقق من الملكية (إجابة سؤالين على الأقل).
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Step 1: Safe Location & Schedule */}
            <div
              className={`p-5 rounded-2xl border space-y-4 ${
                isDarkMode ? 'bg-[#141D17] border-[#34463A]' : 'bg-[#F7F7F3] border-[#E3E7E0]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className={`font-black text-sm flex items-center gap-1.5 ${isDarkMode ? 'text-[#F0E4CC]' : 'text-[#173F35]'}`}>
                  <CalendarClock className="w-4 h-4 text-[#B99A65]" />
                  <span>1. مكان وموعد التسليم الآمن</span>
                </h4>
                {handover && (
                  <span
                    className={`text-[11px] px-2.5 py-0.5 rounded-full font-black ${
                      handover.acceptedByLoser && handover.acceptedByFinder
                        ? 'bg-[#173F35] text-[#F0E4CC]'
                        : 'bg-[#B99A65]/25 text-[#173F35]'
                    }`}
                  >
                    {handover.acceptedByLoser && handover.acceptedByFinder
                      ? 'متفق عليه من الطرفين ✓'
                      : 'بانتظار موافقة الطرف الآخر'}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">نوع نقطة التسليم *</label>
                  <select
                    value={placeType}
                    onChange={(e) => setPlaceType(e.target.value as HandoverPlaceType)}
                    disabled={recoveryCase.status === 'completed'}
                    className={`w-full p-2.5 rounded-xl border text-xs font-bold ${
                      isDarkMode
                        ? 'bg-[#19231D] border-[#34463A] text-white'
                        : 'bg-white border-[#C7D0C8] text-[#173F35]'
                    }`}
                  >
                    <option value="public_place">مكان عام معروف ومفتوح (مجمع / سوق / حديقة)</option>
                    <option value="approved_point">نقطة أمانات معتمدة</option>
                    <option value="student_affairs">شؤون الطلاب / إدارة الجامعة أو المعهد</option>
                    <option value="official_entity">جهة رسمية أو مركز شرطة</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold mb-1">التاريخ والوقت المقترح *</label>
                  <input
                    type="text"
                    value={scheduledAt}
                    disabled={recoveryCase.status === 'completed'}
                    onChange={(e) => setScheduledAt(e.target.value)}
                    placeholder="مثال: غداً الساعة 4:30 عصراً"
                    className={`w-full p-2.5 rounded-xl border text-xs ${
                      isDarkMode
                        ? 'bg-[#19231D] border-[#34463A] text-white'
                        : 'bg-white border-[#C7D0C8] text-[#202722]'
                    }`}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">اسم المكان العام / النقطة المعتمدة *</label>
                <input
                  type="text"
                  value={locationName}
                  disabled={recoveryCase.status === 'completed'}
                  onChange={(e) => setLocationName(e.target.value)}
                  placeholder="مثال: البوابة الرئيسية لمجمع المكلا مول أو مكتب شؤون الطلاب"
                  className={`w-full p-2.5 rounded-xl border text-xs ${
                    homeWarning
                      ? 'border-[#8C2727] ring-1 ring-[#8C2727]'
                      : isDarkMode
                      ? 'bg-[#19231D] border-[#34463A] text-white'
                      : 'bg-white border-[#C7D0C8] text-[#202722]'
                  }`}
                />
                {homeWarning && (
                  <p className="text-[11px] font-bold text-[#8C2727] mt-1">
                    تنبيه سلامة: يُمنع إدخال عناوين المنازل الخاصة كخيار تسليم. اختر مكاناً عاماً أو نقطة معتمدة.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">ملاحظات التسليم (اختياري)</label>
                <input
                  type="text"
                  value={handoverNotes}
                  disabled={recoveryCase.status === 'completed'}
                  onChange={(e) => setHandoverNotes(e.target.value)}
                  placeholder="مثال: اللقاء عند مكتب الاستقبال بالطابق الأرضي"
                  className={`w-full p-2.5 rounded-xl border text-xs ${
                    isDarkMode
                      ? 'bg-[#19231D] border-[#34463A] text-white'
                      : 'bg-white border-[#C7D0C8] text-[#202722]'
                  }`}
                />
              </div>

              {recoveryCase.status !== 'completed' && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={actionLoading === 'save_handover' || homeWarning}
                    onClick={() =>
                      runAction('save_handover', async () => {
                        await saveHandoverArrangement(
                          recoveryCase,
                          currentUser,
                          { placeType, locationName, scheduledAt, notes: handoverNotes },
                          handover
                        );
                        onToast('تم حفظ وتحديث مقترح التسليم الآمن.');
                      })
                    }
                    className="px-4 py-2.5 rounded-xl bg-[#173F35] hover:bg-[#0F2D26] disabled:opacity-50 text-[#F0E4CC] text-xs font-black"
                  >
                    {handover ? 'تحديث مقترح التسليم' : 'حفظ وإرسال مقترح التسليم'}
                  </button>

                  {handover &&
                    ((isLoser && !handover.acceptedByLoser) ||
                      (isFinder && !handover.acceptedByFinder)) && (
                      <button
                        type="button"
                        disabled={actionLoading === 'agree_handover'}
                        onClick={() =>
                          runAction('agree_handover', async () => {
                            await confirmHandoverScheduleAgreement(
                              recoveryCase,
                              handover,
                              currentUser
                            );
                            onToast('تم تأكيد موافقتك على موعد ومكان التسليم.');
                          })
                        }
                        className="px-4 py-2.5 rounded-xl bg-[#B99A65] text-[#173F35] text-xs font-black"
                      >
                        تأكيد موافقتي على الموعد والمكان ✓
                      </button>
                    )}
                </div>
              )}
            </div>

            {/* Step 2: Single-Use Expiring Verification Code */}
            <div
              className={`p-5 rounded-2xl border space-y-4 ${
                isDarkMode ? 'bg-[#141D17] border-[#34463A]' : 'bg-[#F0E4CC]/30 border-[#B99A65]/40'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className={`font-black text-sm flex items-center gap-1.5 ${isDarkMode ? 'text-[#F0E4CC]' : 'text-[#173F35]'}`}>
                  <KeyRound className="w-4 h-4 text-[#B99A65]" />
                  <span>2. رمز تأكيد التسليم المؤقت (6 أرقام — صالح 30 دقيقة)</span>
                </h4>
                {recoveryCase.handoverCodeVerified && (
                  <span className="text-xs px-3 py-1 rounded-full bg-[#173F35] text-[#F0E4CC] font-black">
                    تم التحقق من الرمز ✓
                  </span>
                )}
              </div>

              {isLoser ? (
                <div className="space-y-3">
                  <p className={`text-xs leading-relaxed ${isDarkMode ? 'text-[#C7D0C8]' : 'text-[#59635D]'}`}>
                    يظهر الرمز لك أنت فقط بصفتك المستلم. لا تشاركه مسبقاً داخل المحادثة؛ اعرضه للمُسلّم وقت اللقاء بعد معاينة الغرض ليدخله في نظام المنصة.
                  </p>

                  {codeSecret && !codeSecret.revoked && !codeMeta?.used && !isCodeExpired ? (
                    <div
                      className={`p-4 rounded-2xl border flex flex-col sm:flex-row items-center justify-between gap-4 ${
                        isDarkMode ? 'bg-[#19231D] border-[#B99A65]' : 'bg-white border-[#173F35]'
                      }`}
                    >
                      <div>
                        <span className="text-[11px] font-bold text-[#B99A65] block">
                          رمز الاستلام السري الخاص بك:
                        </span>
                        <strong
                          dir="ltr"
                          className={`text-3xl font-black tracking-[0.3em] ${
                            isDarkMode ? 'text-[#F0E4CC]' : 'text-[#173F35]'
                          }`}
                        >
                          {codeSecret.codePlaintext}
                        </strong>
                        <p className="text-[11px] text-[#59635D] mt-1 flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-[#B99A65]" />
                          <span>صالح لمدة {remainingMinutes} دقيقة تقريباً · للاستخدام مرة واحدة فقط</span>
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={actionLoading === 'reissue_code'}
                          onClick={() =>
                            runAction('reissue_code', async () => {
                              await issueHandoverCode(recoveryCase, currentUser);
                              onToast('تم إصدار رمز استلام جديد بنجاح.');
                            })
                          }
                          className="px-3.5 py-2 rounded-xl bg-[#173F35] text-[#F0E4CC] text-xs font-black flex items-center gap-1"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>إعادة إصدار</span>
                        </button>
                        <button
                          type="button"
                          disabled={actionLoading === 'revoke_code'}
                          onClick={() =>
                            runAction('revoke_code', async () => {
                              await revokeHandoverCode(recoveryCase);
                              onToast('تم إلغاء الرمز الحالي.');
                            })
                          }
                          className="px-3.5 py-2 rounded-xl bg-[#8C2727]/15 text-[#8C2727] text-xs font-black"
                        >
                          إلغاء الرمز
                        </button>
                      </div>
                    </div>
                  ) : !recoveryCase.handoverCodeVerified ? (
                    <button
                      type="button"
                      disabled={actionLoading === 'issue_code'}
                      onClick={() =>
                        runAction('issue_code', async () => {
                          await issueHandoverCode(recoveryCase, currentUser);
                          onToast('تم إصدار رمز الاستلام المؤقت لمدة 30 دقيقة.');
                        })
                      }
                      className="px-5 py-3 rounded-xl bg-[#173F35] hover:bg-[#0F2D26] text-[#F0E4CC] text-xs font-black flex items-center gap-2 shadow"
                    >
                      <KeyRound className="w-4 h-4 text-[#B99A65]" />
                      <span>
                        {isCodeExpired
                          ? 'انتهت صلاحية الرمز السابق — إصدار رمز جديد'
                          : 'إصدار رمز استلام مؤقت (6 أرقام)'}
                      </span>
                    </button>
                  ) : (
                    <p className="text-xs font-bold text-[#173F35] dark:text-[#F0E4CC]">
                      تم استخدام الرمز والتحقق منه بنجاح.
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {recoveryCase.handoverCodeVerified ? (
                    <p className="text-xs font-bold text-[#173F35] dark:text-[#F0E4CC]">
                      تمت مطابقة رمز الاستلام المؤقت من المستلم بنجاح ✓
                    </p>
                  ) : (
                    <>
                      <p className={`text-xs leading-relaxed ${isDarkMode ? 'text-[#C7D0C8]' : 'text-[#59635D]'}`}>
                        عند اللقاء، اطلب رمز الاستلام المكون من 6 أرقام من المستلم وأدخله هنا للتحقق الآمن على السيرفر.
                        {codeMeta && !codeMeta.revoked && !isCodeExpired && (
                          <span className="block font-bold text-[#B99A65] mt-1">
                            الرمز مفعل · المحاولات المتبقية: {attemptsLeft} من {codeMeta.maxAttempts || 5}
                          </span>
                        )}
                      </p>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          dir="ltr"
                          maxLength={6}
                          value={enteredCode}
                          onChange={(e) => setEnteredCode(e.target.value.replace(/\D/g, ''))}
                          placeholder="000000"
                          className={`sm:w-48 p-3 rounded-xl border text-center text-base font-black tracking-[0.25em] ${
                            isDarkMode
                              ? 'bg-[#19231D] border-[#34463A] text-white'
                              : 'bg-white border-[#C7D0C8] text-[#173F35]'
                          }`}
                        />
                        <button
                          type="button"
                          disabled={actionLoading === 'verify_code' || enteredCode.length !== 6}
                          onClick={() =>
                            runAction('verify_code', async () => {
                              await verifyHandoverCode(recoveryCase, enteredCode);
                              setEnteredCode('');
                              onToast('تم التحقق من رمز الاستلام بنجاح ✓');
                            })
                          }
                          className="px-5 py-3 rounded-xl bg-[#173F35] hover:bg-[#0F2D26] disabled:opacity-50 text-[#F0E4CC] text-xs font-black flex items-center justify-center gap-1.5"
                        >
                          <ShieldCheck className="w-4 h-4 text-[#B99A65]" />
                          <span>التحقق من الرمز</span>
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Step 3: Separate Dual Confirmation */}
            <div
              className={`p-5 rounded-2xl border space-y-4 ${
                isDarkMode ? 'bg-[#141D17] border-[#34463A]' : 'bg-[#F7F7F3] border-[#E3E7E0]'
              }`}
            >
              <h4 className={`font-black text-sm ${isDarkMode ? 'text-[#F0E4CC]' : 'text-[#173F35]'}`}>
                3. التأكيد المزدوج للاستلام والتسليم
              </h4>
              <p className="text-xs text-[#59635D]">
                لا تغلق عملية الاستعادة ولا تُغلق البلاغات المرتبطة إلا بعد تأكيد الطرفين بشكل منفصل.
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div
                  className={`p-4 rounded-2xl border flex items-center justify-between gap-2 ${
                    recoveryCase.loserConfirmedReceipt
                      ? 'bg-[#173F35]/10 border-[#173F35]'
                      : isDarkMode
                      ? 'bg-[#19231D] border-[#34463A]'
                      : 'bg-white border-[#E3E7E0]'
                  }`}
                >
                  <div>
                    <span className="text-[11px] text-[#59635D] block">تأكيد المستلم</span>
                    <strong className={`text-xs font-black ${isDarkMode ? 'text-[#F0E4CC]' : 'text-[#173F35]'}`}>
                      {recoveryCase.loserConfirmedReceipt ? 'أكد الاستلام ✓' : 'بانتظار التأكيد'}
                    </strong>
                  </div>
                  {isLoser && !recoveryCase.loserConfirmedReceipt && (
                    <button
                      type="button"
                      disabled={!recoveryCase.handoverCodeVerified || actionLoading === 'confirm_side'}
                      onClick={() =>
                        runAction('confirm_side', async () => {
                          const res = await confirmHandoverCompletionSide(recoveryCase, allReports);
                          onToast(
                            res.bothConfirmed
                              ? 'اكتملت عملية الاستعادة وأُغلق البلاغ بنجاح ✓'
                              : 'تم توثيق تأكيد الاستلام — بانتظار تأكيد المُسلّم.'
                          );
                        })
                      }
                      className="px-3.5 py-2 rounded-xl bg-[#173F35] disabled:opacity-45 text-[#F0E4CC] text-xs font-black"
                    >
                      أؤكد أنني استلمت الغرض
                    </button>
                  )}
                </div>

                <div
                  className={`p-4 rounded-2xl border flex items-center justify-between gap-2 ${
                    recoveryCase.finderConfirmedDelivery
                      ? 'bg-[#173F35]/10 border-[#173F35]'
                      : isDarkMode
                      ? 'bg-[#19231D] border-[#34463A]'
                      : 'bg-white border-[#E3E7E0]'
                  }`}
                >
                  <div>
                    <span className="text-[11px] text-[#59635D] block">تأكيد المُسلّم</span>
                    <strong className={`text-xs font-black ${isDarkMode ? 'text-[#F0E4CC]' : 'text-[#173F35]'}`}>
                      {recoveryCase.finderConfirmedDelivery ? 'أكد التسليم ✓' : 'بانتظار التأكيد'}
                    </strong>
                  </div>
                  {isFinder && !recoveryCase.finderConfirmedDelivery && (
                    <button
                      type="button"
                      disabled={!recoveryCase.handoverCodeVerified || actionLoading === 'confirm_side'}
                      onClick={() =>
                        runAction('confirm_side', async () => {
                          const res = await confirmHandoverCompletionSide(recoveryCase, allReports);
                          onToast(
                            res.bothConfirmed
                              ? 'اكتملت عملية الاستعادة وأُغلق البلاغ بنجاح ✓'
                              : 'تم توثيق تأكيد التسليم — بانتظار تأكيد المستلم.'
                          );
                        })
                      }
                      className="px-3.5 py-2 rounded-xl bg-[#173F35] disabled:opacity-45 text-[#F0E4CC] text-xs font-black"
                    >
                      أؤكد أنني سلّمت الغرض
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
