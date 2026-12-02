import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Lock,
  MessageSquare,
  Send,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  RECOVERY_STAGES,
  RecoveryCase,
  ReportItem,
  SafetyReason,
} from '../types/recovery';

interface ContactRequestModalProps {
  isOpen: boolean;
  isDarkMode: boolean;
  targetReport: ReportItem | null;
  matchedReportTitle?: string;
  onClose: () => void;
  onSubmit: (note: string) => Promise<void>;
}

export const ContactRequestModal: React.FC<ContactRequestModalProps> = ({
  isOpen,
  isDarkMode,
  targetReport,
  matchedReportTitle,
  onClose,
  onSubmit,
}) => {
  const [note, setNote] = useState('');
  const [agreedPrivacy, setAgreedPrivacy] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  if (!isOpen || !targetReport) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!agreedPrivacy) {
      setErrorMsg('يرجى الموافقة على ضوابط الخصوصية والأمان قبل إرسال الطلب.');
      return;
    }
    if (note.trim().length < 5) {
      setErrorMsg('يرجى كتابة ملاحظة توضيحية لا تقل عن 5 أحرف.');
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit(note.trim());
      setNote('');
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'تعذر إرسال طلب التواصل.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
      <div
        className={`w-full max-w-lg rounded-3xl border shadow-2xl p-6 md:p-7 space-y-5 animate-in fade-in zoom-in-95 duration-200 ${
          isDarkMode
            ? 'bg-[#19231D] border-[#34463A] text-[#F0E4CC]'
            : 'bg-white border-[#E3E7E0] text-[#202722]'
        }`}
      >
        <div className="flex items-center justify-between border-b pb-3.5 border-[#E3E7E0]/50">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#173F35] text-[#F0E4CC] flex items-center justify-center">
              <MessageSquare className="w-4.5 h-4.5" />
            </div>
            <div>
              <h3 className={`font-black text-base ${isDarkMode ? 'text-[#F0E4CC]' : 'text-[#173F35]'}`}>
                إرسال طلب تواصل آمن
              </h3>
              <p className="text-[11px] text-[#59635D]">بخصوص: {targetReport.title}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl hover:bg-[#F0E4CC]/30 text-[#59635D]"
            aria-label="إغلاق"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        <div
          className={`p-3.5 rounded-2xl border text-xs leading-relaxed space-y-1.5 ${
            isDarkMode ? 'bg-[#141D17] border-[#34463A]' : 'bg-[#F0E4CC]/35 border-[#B99A65]/40'
          }`}
        >
          <div className="flex items-center gap-1.5 font-black text-[#173F35] dark:text-[#F0E4CC]">
            <Lock className="w-4 h-4 text-[#B99A65]" />
            <span>الخصوصية أولاً — لا يتم مشاركة بياناتك الشخصية</span>
          </div>
          <p className={isDarkMode ? 'text-[#C7D0C8]' : 'text-[#59635D]'}>
            لن يظهر بريدك الإلكتروني أو رقم هاتفك للطرف الآخر. سيتم فتح محادثة داخلية آمنة فقط بعد موافقته الصريحة على الطلب.
          </p>
          {matchedReportTitle && (
            <p className="text-[11px] font-bold text-[#B99A65]">
              مرتبط ببلاغك: {matchedReportTitle}
            </p>
          )}
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-[#8C2727]/10 border border-[#8C2727]/40 text-[#8C2727] text-xs font-bold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold mb-1.5">
              ملاحظة أولية للطرف الآخر (بدون كتابة أرقام هواتف أو بيانات حساسة) *
            </label>
            <textarea
              rows={3}
              required
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={500}
              placeholder={
                targetReport.kind === 'found'
                  ? 'مثال: أعتقد أن هذا الغرض يخصني، أرغب في الإجابة على أسئلة التحقق للتأكد من الملكية.'
                  : 'مثال: عثرت على غرض يطابق مواصفات بلاغك وأود التحقق معك عبر المنصة.'
              }
              className={`w-full p-3 rounded-xl border text-xs focus:ring-2 focus:ring-[#173F35] focus:outline-none ${
                isDarkMode
                  ? 'bg-[#141D17] border-[#34463A] text-white'
                  : 'bg-[#F7F7F3] border-[#C7D0C8] text-[#202722]'
              }`}
            />
          </div>

          <label className="flex items-start gap-2.5 text-xs cursor-pointer select-none">
            <input
              type="checkbox"
              checked={agreedPrivacy}
              onChange={(e) => setAgreedPrivacy(e.target.checked)}
              className="mt-0.5 accent-[#173F35]"
            />
            <span className={isDarkMode ? 'text-[#C7D0C8]' : 'text-[#59635D]'}>
              أتعهد بالالتزام بالتواصل المحترم داخل المنصة، وعدم طلب أموال، وإتمام التحقق من الملكية قبل أي تسليم.
            </span>
          </label>

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 bg-[#173F35] hover:bg-[#0F2D26] disabled:opacity-60 text-white py-3 rounded-xl font-black text-xs md:text-sm flex items-center justify-center gap-2 transition shadow"
            >
              <Send className="w-4 h-4 text-[#F0E4CC]" />
              <span>{submitting ? 'جاري الإرسال...' : 'إرسال طلب التواصل'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className={`px-4 py-3 rounded-xl border text-xs font-bold ${
                isDarkMode
                  ? 'border-[#34463A] text-[#C7D0C8] hover:bg-[#223128]'
                  : 'border-[#E3E7E0] text-[#59635D] hover:bg-[#F7F7F3]'
              }`}
            >
              إلغاء
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface SafetyReportModalProps {
  isOpen: boolean;
  isDarkMode: boolean;
  targetLabel: string;
  onClose: () => void;
  onSubmit: (payload: {
    reason: SafetyReason;
    details: string;
    severity: 'normal' | 'high';
  }) => Promise<void>;
}

export const SafetyReportModal: React.FC<SafetyReportModalProps> = ({
  isOpen,
  isDarkMode,
  targetLabel,
  onClose,
  onSubmit,
}) => {
  const [reason, setReason] = useState<SafetyReason>('scam');
  const [severity, setSeverity] = useState<'normal' | 'high'>('normal');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (details.trim().length < 5) {
      setErrorMsg('يرجى وصف المشكلة بوضوح (5 أحرف على الأقل).');
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit({ reason, details: details.trim(), severity });
      setDetails('');
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'تعذر إرسال بلاغ السلامة.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
      <div
        className={`w-full max-w-lg rounded-3xl border shadow-2xl p-6 md:p-7 space-y-4 ${
          isDarkMode
            ? 'bg-[#19231D] border-[#34463A] text-[#F0E4CC]'
            : 'bg-white border-[#E3E7E0] text-[#202722]'
        }`}
      >
        <div className="flex items-center justify-between border-b pb-3 border-[#E3E7E0]/50">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-[#8C2727]/15 text-[#8C2727] flex items-center justify-center">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-black text-base text-[#8C2727]">الإبلاغ عن مخالفة أو إساءة</h3>
              <p className="text-[11px] text-[#59635D]">{targetLabel}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl hover:bg-[#F0E4CC]/30 text-[#59635D]"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-[#8C2727]/10 border border-[#8C2727]/40 text-[#8C2727] text-xs font-bold">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold mb-1.5">سبب البلاغ *</label>
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value as SafetyReason)}
              className={`w-full p-3 rounded-xl border text-xs font-bold ${
                isDarkMode
                  ? 'bg-[#141D17] border-[#34463A] text-white'
                  : 'bg-[#F7F7F3] border-[#C7D0C8] text-[#173F35]'
              }`}
            >
              <option value="scam">اشتباه احتيال أو طلب مقابل مالي</option>
              <option value="harassment">إساءة أو تحرش أو تهديد</option>
              <option value="personal_info">محاولة سحب بيانات شخصية أو مالية</option>
              <option value="fake_claim">ادعاء كاذب أو تضليل في الملكية</option>
              <option value="unsafe_handover">اقتراح مكان تسليم غير آمن أو مريب</option>
              <option value="other">سبب أمني آخر</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold mb-1.5">مستوى الخطورة *</label>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setSeverity('normal')}
                className={`p-3 rounded-xl border text-xs font-bold text-center transition ${
                  severity === 'normal'
                    ? 'bg-[#173F35] text-white border-[#173F35]'
                    : isDarkMode
                    ? 'bg-[#141D17] border-[#34463A] text-[#C7D0C8]'
                    : 'bg-[#F7F7F3] border-[#E3E7E0] text-[#59635D]'
                }`}
              >
                بلاغ اعتيادي للمراجعة
              </button>
              <button
                type="button"
                onClick={() => setSeverity('high')}
                className={`p-3 rounded-xl border text-xs font-bold text-center transition ${
                  severity === 'high'
                    ? 'bg-[#8C2727] text-white border-[#8C2727]'
                    : isDarkMode
                    ? 'bg-[#141D17] border-[#34463A] text-[#C7D0C8]'
                    : 'bg-[#F7F7F3] border-[#E3E7E0] text-[#59635D]'
                }`}
              >
                خطير — تعليق المحادثة فوراً
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold mb-1.5">تفاصيل البلاغ *</label>
            <textarea
              rows={3}
              required
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              maxLength={1000}
              placeholder="اشرح ما حدث بدقة ليتم التعامل معه..."
              className={`w-full p-3 rounded-xl border text-xs ${
                isDarkMode
                  ? 'bg-[#141D17] border-[#34463A] text-white'
                  : 'bg-[#F7F7F3] border-[#C7D0C8] text-[#202722]'
              }`}
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full bg-[#8C2727] hover:bg-[#701E1E] disabled:opacity-60 text-white py-3 rounded-xl font-black text-xs md:text-sm transition shadow"
          >
            {submitting ? 'جاري إرسال البلاغ...' : 'إرسال بلاغ السلامة'}
          </button>
        </form>
      </div>
    </div>
  );
};

interface RecoveryStageStepperProps {
  recoveryCase: RecoveryCase;
  isDarkMode: boolean;
}

export const RecoveryStageStepper: React.FC<RecoveryStageStepperProps> = ({
  recoveryCase,
  isDarkMode,
}) => {
  const currentStageIndex = RECOVERY_STAGES.findIndex((s) => s.key === recoveryCase.stage);

  return (
    <div
      className={`p-5 rounded-3xl border space-y-4 ${
        isDarkMode ? 'bg-[#141D17] border-[#34463A]' : 'bg-[#F7F7F3] border-[#E3E7E0]'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-[#B99A65]" />
          <h4 className={`font-black text-sm ${isDarkMode ? 'text-[#F0E4CC]' : 'text-[#173F35]'}`}>
            مسار عملية الاستعادة (8 مراحل)
          </h4>
        </div>
        <span className="text-xs px-3 py-1 rounded-full font-black bg-[#173F35] text-[#F0E4CC]">
          المرحلة {currentStageIndex + 1} من {RECOVERY_STAGES.length}: {RECOVERY_STAGES[currentStageIndex]?.label}
        </span>
      </div>

      {/* 8-stage timeline grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
        {RECOVERY_STAGES.map((stage, idx) => {
          const isCompleted =
            recoveryCase.status === 'completed' || idx < currentStageIndex;
          const isCurrent =
            recoveryCase.status !== 'completed' && idx === currentStageIndex;
          return (
            <div
              key={stage.key}
              className={`p-2.5 rounded-2xl border text-center transition flex flex-col items-center gap-1.5 ${
                isCompleted
                  ? 'bg-[#173F35] text-[#F0E4CC] border-[#173F35]'
                  : isCurrent
                  ? 'bg-[#B99A65]/25 border-[#B99A65] text-[#173F35] dark:text-[#F0E4CC] ring-1 ring-[#B99A65]'
                  : isDarkMode
                  ? 'bg-[#19231D] border-[#34463A] text-[#8E9B92]'
                  : 'bg-white border-[#E3E7E0] text-[#59635D]'
              }`}
              title={`${stage.description} — شرط الانتقال: ${stage.conditionText}`}
            >
              <span
                className={`w-6 h-6 rounded-full text-[11px] font-black flex items-center justify-center ${
                  isCompleted
                    ? 'bg-[#B99A65] text-[#173F35]'
                    : isCurrent
                    ? 'bg-[#173F35] text-[#F0E4CC]'
                    : 'bg-[#E3E7E0]/60 text-[#59635D]'
                }`}
              >
                {isCompleted ? <CheckCircle2 className="w-3.5 h-3.5" /> : stage.order}
              </span>
              <span className="text-[11px] font-black leading-tight">{stage.label}</span>
            </div>
          );
        })}
      </div>

      {/* Current Stage Rule Explanation & History */}
      <div
        className={`p-3.5 rounded-2xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
          isDarkMode ? 'bg-[#19231D] border-[#34463A] text-[#C7D0C8]' : 'bg-white border-[#E3E7E0] text-[#59635D]'
        }`}
      >
        <div>
          <strong className={isDarkMode ? 'text-[#F0E4CC]' : 'text-[#173F35]'}>
            {RECOVERY_STAGES[currentStageIndex]?.label}:
          </strong>{' '}
          {RECOVERY_STAGES[currentStageIndex]?.description}
        </div>
        <span className="text-[11px] font-bold text-[#B99A65] shrink-0">
          شرط الانتقال: {RECOVERY_STAGES[currentStageIndex]?.conditionText}
        </span>
      </div>

      {recoveryCase.stageHistory && recoveryCase.stageHistory.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer font-bold text-[#B99A65] hover:underline flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5" />
            <span>سجل انتقالات المراحل ({recoveryCase.stageHistory.length})</span>
          </summary>
          <div className="mt-2.5 space-y-2 max-h-48 overflow-y-auto pr-1">
            {recoveryCase.stageHistory.map((entry, idx) => (
              <div
                key={`${entry.stage}-${idx}`}
                className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 ${
                  isDarkMode ? 'bg-[#19231D] border-[#34463A]' : 'bg-white border-[#E3E7E0]'
                }`}
              >
                <div>
                  <span className={`font-black ${isDarkMode ? 'text-[#F0E4CC]' : 'text-[#173F35]'}`}>
                    {entry.label}
                  </span>
                  <p className="text-[11px] text-[#59635D]">{entry.description}</p>
                </div>
                <span className="text-[10px] text-[#59635D] shrink-0" dir="ltr">
                  {new Date(entry.startedAt).toLocaleString('ar-YE', {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
};
