import { RECOVERY_STAGES } from '../types/recovery.ts';
import type {
  HandoverPlaceType,
  RecoveryStage,
  StageHistoryEntry,
  VerificationStatus,
} from '../types/recovery.ts';

export function sanitizeText(value: string, maxLength = 500): string {
  return (value || '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLength);
}

/**
 * Strips any accidental email addresses or phone numbers from user-facing display aliases.
 */
export function toPublicAlias(name: string, fallback = 'عضو موثق'): string {
  const cleaned = sanitizeText(name, 100)
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '')
    .replace(/(\+?\d[\d\s-]{6,}\d)/g, '')
    .trim();
  return cleaned.length >= 2 ? cleaned : fallback;
}

const UNSAFE_HOME_ADDRESS_PATTERNS = [
  /رقم\s*البيت/,
  /رقم\s*الشقة/,
  /شقة\s*رقم/,
  /منزلي/,
  /بيتي\s*في/,
  /عنوان\s*المنزل/,
  /عنوان\s*سكني/,
  /الدور\s*(الأول|الثاني|الثالث|الرابع|\d+)/,
];

export function containsSensitiveHomeAddress(locationText: string): boolean {
  const normalized = sanitizeText(locationText, 250);
  return UNSAFE_HOME_ADDRESS_PATTERNS.some((re) => re.test(normalized));
}

export function buildStageHistoryEntry(
  stage: RecoveryStage,
  label: string,
  description: string,
  actorId: string,
  note?: string
): StageHistoryEntry {
  return {
    stage,
    label,
    description,
    startedAt: new Date().toISOString(),
    actorId,
    ...(note ? { note } : {}),
  };
}

export function generateSixDigitCode(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(arr[0] % 1000000).padStart(6, '0');
}

export function generateSaltHex(bytes = 16): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256Base64(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashBytes = new Uint8Array(hashBuffer);
  let binary = '';
  for (let i = 0; i < hashBytes.length; i += 1) {
    binary += String.fromCharCode(hashBytes[i]);
  }
  return btoa(binary);
}

export function canTransitionRecoveryStage(params: {
  targetStage: RecoveryStage;
  verificationStatus: VerificationStatus;
  answeredCount: number;
  handoverCodeVerified: boolean;
  loserConfirmedReceipt: boolean;
  finderConfirmedDelivery: boolean;
}): { allowed: boolean; reason?: string } {
  const {
    targetStage,
    verificationStatus,
    answeredCount,
    handoverCodeVerified,
    loserConfirmedReceipt,
    finderConfirmedDelivery,
  } = params;

  if (targetStage === 'handover_arranged') {
    if (verificationStatus !== 'verified' || answeredCount < 2) {
      return {
        allowed: false,
        reason: 'لا يمكن ترتيب التسليم قبل إتمام التحقق من الملكية وإجابة سؤالين على الأقل.',
      };
    }
  }

  if (targetStage === 'handover_confirmation') {
    if (verificationStatus !== 'verified' || !handoverCodeVerified) {
      return {
        allowed: false,
        reason: 'لا يمكن الانتقال لتأكيد التسليم قبل مطابقة رمز الاستلام المؤقت.',
      };
    }
  }

  if (targetStage === 'completed') {
    if (
      verificationStatus !== 'verified' ||
      !handoverCodeVerified ||
      !loserConfirmedReceipt ||
      !finderConfirmedDelivery
    ) {
      return {
        allowed: false,
        reason: 'يتطلب إغلاق الاستعادة تأكيد المستلم والمُسلّم معاً بعد التحقق من الرمز.',
      };
    }
  }

  const stageExists = RECOVERY_STAGES.some((s) => s.key === targetStage);
  return stageExists
    ? { allowed: true }
    : { allowed: false, reason: 'مرحلة غير صالحة.' };
}

export function validateHandoverPlace(
  placeType: HandoverPlaceType,
  locationName: string
): { valid: boolean; error?: string } {
  const clean = sanitizeText(locationName, 200);
  if (clean.length < 3) {
    return { valid: false, error: 'اسم المكان قصير جداً.' };
  }
  if (containsSensitiveHomeAddress(clean)) {
    return {
      valid: false,
      error: 'يُمنع إدخال عناوين المنازل الخاصة كخيار تسليم.',
    };
  }
  const allowedTypes: HandoverPlaceType[] = [
    'public_place',
    'approved_point',
    'student_affairs',
    'official_entity',
  ];
  if (!allowedTypes.includes(placeType)) {
    return { valid: false, error: 'نوع موقع التسليم غير مدعوم.' };
  }
  return { valid: true };
}
