export interface UserProfile {
  id: string;
  name: string;
  email: string;
  isVerified: boolean;
  dateJoined: string;
}

export interface ReportItem {
  id: string;
  title: string;
  kind: 'lost' | 'found';
  category: string;
  governorate: string;
  city: string;
  eventDate: string;
  status: 'published' | 'closed' | 'pending';
  publicDescription: string;
  owner: UserProfile;
  closedAt?: string;
  involvedClaimant?: UserProfile;
  isFirestoreBacked?: boolean;
}

export type MatchLevel = 'high' | 'possible' | 'needs_review';

export interface MatchReportSummary {
  id: string;
  title: string;
  kind: 'lost' | 'found';
  category: string;
  governorate: string;
  city: string;
  eventDate: string;
  publicDescription: string;
}

export interface MatchRecord {
  id: string;
  lostReportId: string;
  foundReportId: string;
  lostOwnerId: string;
  foundOwnerId: string;
  participants: string[];
  lostSummary: MatchReportSummary;
  foundSummary: MatchReportSummary;
  level: MatchLevel;
  reasons: string[];
  score: number;
  status: 'active' | 'contact_requested' | 'dismissed' | 'closed';
  createdAt: string;
  updatedAt: string;
}

export type ContactRequestStatus = 'pending' | 'accepted' | 'rejected' | 'cancelled';

export interface ContactRequest {
  id: string;
  matchId?: string;
  lostReportId: string;
  foundReportId: string;
  targetReportId: string;
  targetReportTitle: string;
  targetReportKind: 'lost' | 'found';
  requesterId: string;
  requesterAlias: string;
  recipientId: string;
  recipientAlias: string;
  participants: string[];
  initialNote: string;
  status: ContactRequestStatus;
  rejectionCount: number;
  createdAt: string;
  respondedAt?: string;
  updatedAt: string;
}

export type RecoveryStage =
  | 'potential_match'
  | 'contact_requested'
  | 'contact_accepted'
  | 'chatting'
  | 'verification'
  | 'handover_arranged'
  | 'handover_confirmation'
  | 'completed';

export interface StageDefinition {
  key: RecoveryStage;
  order: number;
  label: string;
  description: string;
  conditionText: string;
}

export const RECOVERY_STAGES: StageDefinition[] = [
  {
    key: 'potential_match',
    order: 1,
    label: 'مطابقة محتملة',
    description: 'اكتشاف تشابه تقديري بين بلاغ مفقود وبلاغ موجود.',
    conditionText: 'توفر بيانات كافية للمطابقة الاحتمالية دون تأكيد الملكية.',
  },
  {
    key: 'contact_requested',
    order: 2,
    label: 'طلب التواصل',
    description: 'إرسال طلب تواصل آمن دون كشف البيانات الشخصية.',
    conditionText: 'موافقة المرسل على ضوابط الخصوصية وعدم وجود حظر.',
  },
  {
    key: 'contact_accepted',
    order: 3,
    label: 'قبول التواصل',
    description: 'موافقة الطرف الآخر على فتح قناة التواصل الداخلية.',
    conditionText: 'قبول صريح من مستقبل الطلب.',
  },
  {
    key: 'chatting',
    order: 4,
    label: 'المحادثة',
    description: 'تواصل خاص داخل منصة لقيتة للتمهيد للتحقق.',
    conditionText: 'بدء المحادثة الخاصة بين الطرفين.',
  },
  {
    key: 'verification',
    order: 5,
    label: 'التحقق من الملكية',
    description: 'طرح أسئلة تحقق سرية والإجابة عليها لإثبات الملكية.',
    conditionText: 'إجابة سؤالين على الأقل واعتمادها من صاحب الغرض الموجود.',
  },
  {
    key: 'handover_arranged',
    order: 6,
    label: 'ترتيب التسليم',
    description: 'تحديد مكان عام أو نقطة معتمدة وموعد للتسليم وإصدار الرمز.',
    conditionText: 'نجاح التحقق من الملكية وتأكيد المكان والوقت.',
  },
  {
    key: 'handover_confirmation',
    order: 7,
    label: 'تأكيد التسليم',
    description: 'التحقق من رمز الاستلام المؤقت وتأكيد الاستلام والتسليم من الطرفين.',
    conditionText: 'مطابقة رمز الاستلام وتأكيد الطرفين المنفصلين.',
  },
  {
    key: 'completed',
    order: 8,
    label: 'اكتمال الاستعادة',
    description: 'إغلاق عملية الاستعادة بنجاح وتحديث حالة البلاغات.',
    conditionText: 'توثيق التأكيد المزدوج وحفظ سجل العملية.',
  },
];

export interface StageHistoryEntry {
  stage: RecoveryStage;
  label: string;
  description: string;
  startedAt: string;
  actorId: string;
  note?: string;
}

export type VerificationStatus = 'not_started' | 'in_progress' | 'verified' | 'failed' | 'admin_review';

export interface RecoveryCase {
  id: string;
  lostReportId: string;
  foundReportId: string;
  matchId?: string;
  contactRequestId: string;
  loserId: string;
  finderId: string;
  participants: string[];
  loserAlias: string;
  finderAlias: string;
  itemTitle: string;
  itemCategory: string;
  governorate: string;
  city: string;
  isSensitiveItem: boolean;
  stage: RecoveryStage;
  status: 'active' | 'paused_safety' | 'completed' | 'closed';
  verificationStatus: VerificationStatus;
  handoverCodeVerified: boolean;
  loserConfirmedReceipt: boolean;
  loserConfirmedAt?: string;
  finderConfirmedDelivery: boolean;
  finderConfirmedAt?: string;
  stageHistory: StageHistoryEntry[];
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

export type ConversationStatus =
  | 'active'
  | 'awaiting_reply'
  | 'awaiting_verification'
  | 'awaiting_handover'
  | 'completed'
  | 'closed'
  | 'paused';

export interface Conversation {
  id: string;
  caseId: string;
  lostReportId: string;
  foundReportId: string;
  itemTitle: string;
  itemKind: 'lost' | 'found';
  participants: string[];
  participantAliases: Record<string, string>;
  status: ConversationStatus;
  archivedBy?: string[];
  lastMessageText: string;
  lastMessageAt: string;
  lastMessageSenderId?: string;
  unreadCounts: Record<string, number>;
  retentionUntil: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderAlias: string;
  type: 'user' | 'system';
  systemEvent?: string;
  body: string;
  readBy: string[];
  isHidden?: boolean;
  createdAt: string;
}

export interface VerificationQuestion {
  id: string;
  prompt: string;
  answer?: string;
  askedBy: string;
  askedAt: string;
  answeredAt?: string;
  status: 'pending' | 'answered';
}

export interface OwnershipVerification {
  caseId: string;
  loserId: string;
  finderId: string;
  participants: string[];
  status: VerificationStatus;
  questions: VerificationQuestion[];
  answeredCount: number;
  finderDecisionNote?: string;
  decidedAt?: string;
  adminEscalationReason?: string;
  escalatedBy?: string;
  updatedAt: string;
}

export type HandoverPlaceType = 'public_place' | 'approved_point' | 'student_affairs' | 'official_entity';

export interface HandoverArrangement {
  caseId: string;
  loserId: string;
  finderId: string;
  participants: string[];
  placeType: HandoverPlaceType;
  locationName: string;
  scheduledAt: string;
  notes?: string;
  proposedBy: string;
  acceptedByLoser: boolean;
  acceptedByFinder: boolean;
  status: 'pending' | 'agreed' | 'code_issued' | 'code_verified' | 'completed';
  updatedAt: string;
}

export interface HandoverCodeMeta {
  caseId: string;
  loserId: string;
  finderId: string;
  attemptsCount: number;
  maxAttempts: number;
  used: boolean;
  revoked: boolean;
  expiresAt: any;
  issuedAt?: string;
  verifiedAt?: any;
  lastAttemptAt?: string;
}

export interface HandoverCodeSecret {
  caseId: string;
  loserId: string;
  finderId: string;
  codePlaintext: string;
  codeHashB64: string;
  salt: string;
  expiresAt: any;
  revoked: boolean;
  issuedAt: string;
}

export interface AppNotification {
  id: string;
  userId: string;
  actorId: string;
  type:
    | 'match_found'
    | 'contact_request'
    | 'contact_accepted'
    | 'contact_rejected'
    | 'new_message'
    | 'verification_started'
    | 'verification_completed'
    | 'handover_proposed'
    | 'handover_updated'
    | 'code_issued'
    | 'confirmation_received'
    | 'case_completed'
    | 'safety_alert';
  title: string;
  summary: string;
  targetTab?: string;
  relatedCaseId?: string;
  relatedReportId?: string;
  isRead: boolean;
  createdAt: string;
}

export type SafetyReason = 'harassment' | 'scam' | 'personal_info' | 'fake_claim' | 'unsafe_handover' | 'other';

export interface SafetyReport {
  id: string;
  reporterId: string;
  reportedUserId?: string;
  caseId?: string;
  conversationId?: string;
  messageId?: string;
  reason: SafetyReason;
  details: string;
  severity: 'normal' | 'high';
  status: 'open' | 'under_review' | 'resolved';
  createdAt: string;
}

export interface BlockRecord {
  id: string;
  blockerId: string;
  blockedId: string;
  caseId?: string;
  createdAt: string;
}

export const SENSITIVE_CATEGORIES = [
  'وثائق وبطاقات رسمية',
  'شيف مال (أموال ونقود)',
  'ذهب ومجوهرات وحلي',
  'أوراق',
];

export function isSensitiveItemCategory(category: string, title: string): boolean {
  if (SENSITIVE_CATEGORIES.includes(category)) return true;
  const keywords = ['هوية', 'جواز', 'بطاقة', 'بنك', 'صك', 'رخصة', 'شهادة', 'ذهب', 'مجوهرات', 'وثيقة'];
  return keywords.some((kw) => title.includes(kw));
}

export function getStageDefinition(stage: RecoveryStage): StageDefinition {
  return RECOVERY_STAGES.find((s) => s.key === stage) || RECOVERY_STAGES[0];
}
