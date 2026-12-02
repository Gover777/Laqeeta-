import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  arrayUnion,
  arrayRemove,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  AppNotification,
  BlockRecord,
  ChatMessage,
  ContactRequest,
  Conversation,
  HandoverArrangement,
  HandoverCodeMeta,
  HandoverCodeSecret,
  HandoverPlaceType,
  isSensitiveItemCategory,
  MatchRecord,
  OwnershipVerification,
  RecoveryCase,
  RecoveryStage,
  ReportItem,
  SafetyReason,
  SafetyReport,
  StageHistoryEntry,
  UserProfile,
  VerificationQuestion,
  VerificationStatus,
} from '../types/recovery';
import { computeMatchesForUserReports } from './matching';
import {
  buildStageHistoryEntry,
  containsSensitiveHomeAddress,
  generateSaltHex,
  generateSixDigitCode,
  sanitizeText,
  sha256Base64,
  toPublicAlias,
} from './recoveryPolicy';

export {
  buildStageHistoryEntry,
  containsSensitiveHomeAddress,
  generateSaltHex,
  generateSixDigitCode,
  sanitizeText,
  sha256Base64,
  toPublicAlias,
};

export function getBlockDocId(blockerId: string, blockedId: string): string {
  return `${blockerId}__${blockedId}`;
}

export async function checkIsBlockedBetween(u1: string, u2: string): Promise<boolean> {
  if (!u1 || !u2 || u1 === u2) return false;
  const [snapA, snapB] = await Promise.all([
    getDoc(doc(db, 'blocks', getBlockDocId(u1, u2))),
    getDoc(doc(db, 'blocks', getBlockDocId(u2, u1))),
  ]);
  return snapA.exists() || snapB.exists();
}

function assertVerifiedAuth(): string {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('يجب تسجيل الدخول أولاً لإتمام هذه العملية.');
  }
  if (!user.emailVerified) {
    throw new Error('يرجى تفعيل بريدك الإلكتروني أولاً لاستخدام ميزات التواصل والاستعادة.');
  }
  return user.uid;
}

export async function createNotification(payload: Omit<AppNotification, 'id' | 'isRead' | 'createdAt'>): Promise<void> {
  try {
    await addDoc(collection(db, 'notifications'), {
      ...payload,
      title: sanitizeText(payload.title, 160),
      summary: sanitizeText(payload.summary, 300),
      isRead: false,
      createdAt: new Date().toISOString(),
    });
  } catch (err) {
    console.warn('Notification creation skipped/failed:', err);
  }
}

export async function postSystemMessage(
  conversationId: string,
  body: string,
  systemEvent: string
): Promise<void> {
  const now = new Date().toISOString();
  await addDoc(collection(db, 'conversations', conversationId, 'messages'), {
    senderId: 'system',
    senderAlias: 'نظام لقيتة',
    type: 'system',
    systemEvent,
    body: sanitizeText(body, 1500),
    readBy: ['system'],
    createdAt: now,
  });
}

/**
 * Syncs newly computed smart matches to Firestore for real Firestore-backed reports
 * and generates match notifications for newly found matches.
 */
export async function syncMatchesForCurrentUser(
  userId: string,
  allReports: ReportItem[],
  existingMatches: MatchRecord[]
): Promise<MatchRecord[]> {
  if (!auth.currentUser?.emailVerified) return [];
  const firestoreReports = allReports.filter((r) => r.isFirestoreBacked);
  const computed = computeMatchesForUserReports(userId, firestoreReports);
  const existingMap = new Map(existingMatches.map((m) => [m.id, m]));
  const newlyPersisted: MatchRecord[] = [];

  for (const match of computed) {
    const existing = existingMap.get(match.id);
    const ref = doc(db, 'matches', match.id);
    try {
      if (!existing) {
        await setDoc(ref, match);
        newlyPersisted.push(match);
        await createNotification({
          userId,
          actorId: userId,
          type: 'match_found',
          title: 'تم رصد مطابقة محتملة جديدة',
          summary: `يرتبط بلاغك بتشابه مع "${match.lostOwnerId === userId ? match.foundSummary.title : match.lostSummary.title}" — تحقق من الأسباب والمستوى.`,
          targetTab: 'matches',
          relatedReportId: match.lostOwnerId === userId ? match.lostReportId : match.foundReportId,
        });
      } else if (
        existing.status === 'active' &&
        (existing.score !== match.score || existing.level !== match.level)
      ) {
        await updateDoc(ref, {
          score: match.score,
          level: match.level,
          reasons: match.reasons,
          status: existing.status,
          updatedAt: new Date().toISOString(),
        });
      }
    } catch (err) {
      console.warn('Match sync warning for', match.id, err);
    }
  }
  return newlyPersisted;
}

export async function dismissMatch(matchId: string): Promise<void> {
  assertVerifiedAuth();
  try {
    await updateDoc(doc(db, 'matches', matchId), {
      status: 'dismissed',
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `matches/${matchId}`);
  }
}

export async function sendContactRequest(params: {
  currentUser: UserProfile;
  targetReport: ReportItem;
  matchedReport?: ReportItem;
  matchId?: string;
  initialNote: string;
}): Promise<ContactRequest> {
  const uid = assertVerifiedAuth();
  const { currentUser, targetReport, matchedReport, matchId, initialNote } = params;

  if (!targetReport.isFirestoreBacked) {
    throw new Error('هذا البلاغ للعرض الأولي فقط؛ يمكنك تجربة التواصل على البلاغات الحقيقية المنشورة في قاعدة البيانات.');
  }
  if (targetReport.owner.id === uid) {
    throw new Error('لا يمكنك إرسال طلب تواصل إلى بلاغك الخاص.');
  }
  if (targetReport.status !== 'published') {
    throw new Error('هذا البلاغ مغلق حالياً ولا يقبل طلبات تواصل جديدة.');
  }

  const cleanNote = sanitizeText(initialNote, 500);
  if (cleanNote.length < 5) {
    throw new Error('يرجى كتابة ملاحظة أولية لا تقل عن 5 أحرف توضح سبب التواصل.');
  }

  const blocked = await checkIsBlockedBetween(uid, targetReport.owner.id);
  if (blocked) {
    throw new Error('تعذر إرسال طلب التواصل بسبب وجود حظر بين الحسابين.');
  }

  // Client-side anti-spam rate-limit: max 5 requests per hour
  const recentSnap = await getDocs(
    query(collection(db, 'contactRequests'), where('requesterId', '==', uid))
  );
  const oneHourAgo = Date.now() - 60 * 60 * 1000;
  let requestsLastHour = 0;
  recentSnap.forEach((s) => {
    const d = s.data();
    const ts = Date.parse(d.createdAt || d.updatedAt || '');
    if (!Number.isNaN(ts) && ts >= oneHourAgo) {
      requestsLastHour += 1;
    }
  });
  if (requestsLastHour >= 5) {
    throw new Error('وصلت للحد الأقصى لطلبات التواصل خلال الساعة الحالية (5 طلبات). يرجى الانتظار قليلاً.');
  }

  const requestId = `${targetReport.id}__${uid}`;
  const reqRef = doc(db, 'contactRequests', requestId);
  const existingSnap = await getDoc(reqRef);
  const now = new Date().toISOString();

  const lostReportId =
    targetReport.kind === 'lost'
      ? targetReport.id
      : matchedReport?.kind === 'lost'
      ? matchedReport.id
      : `direct_lost_${requestId}`;
  const foundReportId =
    targetReport.kind === 'found'
      ? targetReport.id
      : matchedReport?.kind === 'found'
      ? matchedReport.id
      : `direct_found_${requestId}`;

  if (existingSnap.exists()) {
    const existing = existingSnap.data() as ContactRequest;
    if (existing.status === 'pending') {
      throw new Error('لديك طلب تواصل قيد الانتظار لهذا البلاغ بالفعل.');
    }
    if (existing.status === 'accepted') {
      throw new Error('تم قبول طلب التواصل لهذا البلاغ مسبقاً — افتح المحادثة من قسم المحادثات.');
    }
    if ((existing.rejectionCount || 0) >= 2) {
      throw new Error('لا يمكن إعادة إرسال طلب تواصل لهذا البلاغ بعد رفضين لحماية خصوصية الأطراف.');
    }
    await updateDoc(reqRef, {
      status: 'pending',
      initialNote: cleanNote,
      updatedAt: now,
    });
    await createNotification({
      userId: targetReport.owner.id,
      actorId: uid,
      type: 'contact_request',
      title: 'طلب تواصل جديد على بلاغك',
      summary: `أرسل ${toPublicAlias(currentUser.name)} طلب تواصل بخصوص "${targetReport.title}".`,
      targetTab: 'requests',
      relatedReportId: targetReport.id,
    });
    return { ...existing, status: 'pending', initialNote: cleanNote, updatedAt: now };
  }

  const payload: ContactRequest = {
    id: requestId,
    ...(matchId ? { matchId } : {}),
    lostReportId,
    foundReportId,
    targetReportId: targetReport.id,
    targetReportTitle: sanitizeText(targetReport.title, 150),
    targetReportKind: targetReport.kind,
    requesterId: uid,
    requesterAlias: toPublicAlias(currentUser.name),
    recipientId: targetReport.owner.id,
    recipientAlias: toPublicAlias(targetReport.owner.name),
    participants: [uid, targetReport.owner.id],
    initialNote: cleanNote,
    status: 'pending',
    rejectionCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  try {
    await setDoc(reqRef, payload);
    if (matchId) {
      await updateDoc(doc(db, 'matches', matchId), {
        status: 'contact_requested',
        updatedAt: now,
      }).catch(() => {});
    }
    await createNotification({
      userId: targetReport.owner.id,
      actorId: uid,
      type: 'contact_request',
      title: 'طلب تواصل جديد على بلاغك',
      summary: `أرسل ${payload.requesterAlias} طلب تواصل بخصوص "${payload.targetReportTitle}".`,
      targetTab: 'requests',
      relatedReportId: targetReport.id,
    });
    return payload;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `contactRequests/${requestId}`);
    throw err;
  }
}

export async function cancelContactRequest(requestId: string): Promise<void> {
  assertVerifiedAuth();
  try {
    await updateDoc(doc(db, 'contactRequests', requestId), {
      status: 'cancelled',
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `contactRequests/${requestId}`);
  }
}

export async function respondToContactRequest(
  req: ContactRequest,
  action: 'accept' | 'reject',
  currentUser: UserProfile,
  relatedReport?: ReportItem
): Promise<{ caseId?: string; conversationId?: string }> {
  const uid = assertVerifiedAuth();
  if (req.recipientId !== uid) {
    throw new Error('فقط مستقبل الطلب يملك صلاحية قبوله أو رفضه.');
  }
  if (req.status !== 'pending') {
    throw new Error('تم الرد على هذا الطلب مسبقاً.');
  }

  const now = new Date().toISOString();
  const reqRef = doc(db, 'contactRequests', req.id);

  if (action === 'reject') {
    try {
      await updateDoc(reqRef, {
        status: 'rejected',
        rejectionCount: (req.rejectionCount || 0) + 1,
        respondedAt: now,
        updatedAt: now,
      });
      await createNotification({
        userId: req.requesterId,
        actorId: uid,
        type: 'contact_rejected',
        title: 'تحديث على طلب التواصل',
        summary: `تم اعتذار الطرف الآخر عن قبول طلب التواصل بخصوص "${req.targetReportTitle}".`,
        targetTab: 'requests',
        relatedReportId: req.targetReportId,
      });
      return {};
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `contactRequests/${req.id}`);
      throw err;
    }
  }

  const blocked = await checkIsBlockedBetween(req.requesterId, req.recipientId);
  if (blocked) {
    throw new Error('تعذر قبول الطلب لوجود حظر قائم بين الطرفين.');
  }

  // Resolve roles consistently:
  // finder = person holding found item (answers/verifies owner)
  // loser = person claiming lost item (answers verification questions & issues handover code)
  const isTargetFound = req.targetReportKind === 'found';
  const finderId = isTargetFound ? req.recipientId : req.requesterId;
  const finderAlias = isTargetFound ? req.recipientAlias : req.requesterAlias;
  const loserId = isTargetFound ? req.requesterId : req.recipientId;
  const loserAlias = isTargetFound ? req.requesterAlias : req.recipientAlias;

  const caseId = `rc_${req.id}`;
  const conversationId = caseId;
  const itemCategory = relatedReport?.category || 'أخرى';
  const governorate = relatedReport?.governorate || 'حضرموت';
  const city = relatedReport?.city || '';
  const retentionDate = new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString();

  try {
    await updateDoc(reqRef, {
      status: 'accepted',
      rejectionCount: req.rejectionCount || 0,
      respondedAt: now,
      updatedAt: now,
    });

    const existingCaseSnap = await getDoc(doc(db, 'recoveryCases', caseId));
    if (!existingCaseSnap.exists()) {
      const stageHistory: StageHistoryEntry[] = [
        buildStageHistoryEntry(
          'potential_match',
          'مطابقة محتملة',
          'رصد ارتباط مبدئي بين البلاغين',
          req.requesterId
        ),
        buildStageHistoryEntry(
          'contact_requested',
          'طلب التواصل',
          'أُرسل طلب تواصل آمن دون كشف بيانات شخصية',
          req.requesterId
        ),
        buildStageHistoryEntry(
          'contact_accepted',
          'قبول التواصل',
          'تمت الموافقة على بدء التواصل الآمن',
          uid
        ),
        buildStageHistoryEntry(
          'chatting',
          'المحادثة',
          'فتحت قناة المراسلة الخاصة داخل منصة لقيتة',
          uid
        ),
      ];

      const recoveryCasePayload: RecoveryCase = {
        id: caseId,
        lostReportId: req.lostReportId,
        foundReportId: req.foundReportId,
        ...(req.matchId ? { matchId: req.matchId } : {}),
        contactRequestId: req.id,
        loserId,
        finderId,
        participants: [loserId, finderId],
        loserAlias: toPublicAlias(loserAlias, 'صاحب المفقود'),
        finderAlias: toPublicAlias(finderAlias, 'من عثر على الغرض'),
        itemTitle: req.targetReportTitle,
        itemCategory,
        governorate,
        city,
        isSensitiveItem: isSensitiveItemCategory(itemCategory, req.targetReportTitle),
        stage: 'chatting',
        status: 'active',
        verificationStatus: 'not_started',
        handoverCodeVerified: false,
        loserConfirmedReceipt: false,
        finderConfirmedDelivery: false,
        stageHistory,
        createdAt: now,
        updatedAt: now,
      };
      await setDoc(doc(db, 'recoveryCases', caseId), recoveryCasePayload);
    }

    const existingConvSnap = await getDoc(doc(db, 'conversations', conversationId));
    if (!existingConvSnap.exists()) {
      const convPayload: Conversation = {
        id: conversationId,
        caseId,
        lostReportId: req.lostReportId,
        foundReportId: req.foundReportId,
        itemTitle: req.targetReportTitle,
        itemKind: req.targetReportKind,
        participants: [loserId, finderId],
        participantAliases: {
          [loserId]: toPublicAlias(loserAlias, 'صاحب المفقود'),
          [finderId]: toPublicAlias(finderAlias, 'من عثر على الغرض'),
        },
        status: 'active',
        archivedBy: [],
        lastMessageText: 'تم إنشاء محادثة استعادة جديدة',
        lastMessageAt: now,
        lastMessageSenderId: 'system',
        unreadCounts: {
          [loserId]: 1,
          [finderId]: 1,
        },
        retentionUntil: retentionDate,
        createdAt: now,
        updatedAt: now,
      };
      await setDoc(doc(db, 'conversations', conversationId), convPayload);

      await Promise.all([
        setDoc(doc(db, 'conversations', conversationId, 'participants', loserId), {
          userId: loserId,
          alias: toPublicAlias(loserAlias, 'صاحب المفقود'),
          role: 'loser',
          joinedAt: now,
        }),
        setDoc(doc(db, 'conversations', conversationId, 'participants', finderId), {
          userId: finderId,
          alias: toPublicAlias(finderAlias, 'من عثر على الغرض'),
          role: 'finder',
          joinedAt: now,
        }),
      ]);

      await setDoc(doc(db, 'ownershipVerifications', caseId), {
        caseId,
        loserId,
        finderId,
        participants: [loserId, finderId],
        status: 'not_started',
        questions: [],
        answeredCount: 0,
        updatedAt: now,
      });

      await postSystemMessage(
        conversationId,
        'تم إنشاء محادثة استعادة جديدة',
        'conversation_created'
      );
      await postSystemMessage(
        conversationId,
        'وافق الطرف الآخر على التواصل — يُنصح بعدم مشاركة أرقام الهواتف أو العناوين الخاصة والالتزام بمرحلة التحقق قبل التسليم.',
        'contact_accepted'
      );
      if (req.initialNote) {
        await addDoc(collection(db, 'conversations', conversationId, 'messages'), {
          senderId: uid === req.requesterId ? uid : 'system',
          senderAlias: 'ملاحظة طلب التواصل',
          type: 'system',
          systemEvent: 'initial_note',
          body: `ملاحظة بدء التواصل: ${req.initialNote}`,
          readBy: [uid],
          createdAt: new Date(Date.now() + 50).toISOString(),
        });
      }
    }

    await createNotification({
      userId: req.requesterId,
      actorId: uid,
      type: 'contact_accepted',
      title: 'تم قبول طلب التواصل!',
      summary: `وافق ${toPublicAlias(currentUser.name)} على طلبك بخصوص "${req.targetReportTitle}". يمكنك بدء المحادثة الآن.`,
      targetTab: 'chats',
      relatedCaseId: caseId,
      relatedReportId: req.targetReportId,
    });

    return { caseId, conversationId };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `recoveryCases/${caseId}`);
    throw err;
  }
}

export async function sendChatMessage(
  conversation: Conversation,
  currentUser: UserProfile,
  body: string
): Promise<void> {
  const uid = assertVerifiedAuth();
  if (!conversation.participants.includes(uid)) {
    throw new Error('أنت لست طرفاً مصرحاً له في هذه المحادثة.');
  }
  if (conversation.status === 'paused' || conversation.status === 'closed') {
    throw new Error('هذه المحادثة موقوفة أو مغلقة ولا يمكن إرسال رسائل جديدة فيها.');
  }

  const otherId = conversation.participants.find((p) => p !== uid) || '';
  if (otherId && (await checkIsBlockedBetween(uid, otherId))) {
    throw new Error('تم إيقاف المراسلة لوجود حظر بين الطرفين.');
  }

  const cleanBody = sanitizeText(body, 1500);
  if (!cleanBody) {
    throw new Error('لا يمكن إرسال رسالة فارغة.');
  }

  const now = new Date().toISOString();
  const alias = conversation.participantAliases?.[uid] || toPublicAlias(currentUser.name);

  try {
    await addDoc(collection(db, 'conversations', conversation.id, 'messages'), {
      senderId: uid,
      senderAlias: alias,
      type: 'user',
      body: cleanBody,
      readBy: [uid],
      createdAt: now,
    });

    const nextUnread = { ...(conversation.unreadCounts || {}) };
    nextUnread[uid] = 0;
    if (otherId) {
      nextUnread[otherId] = (nextUnread[otherId] || 0) + 1;
    }

    const nextStatus =
      conversation.status === 'active' ? 'awaiting_reply' : conversation.status;

    await updateDoc(doc(db, 'conversations', conversation.id), {
      lastMessageText: cleanBody.slice(0, 120),
      lastMessageAt: now,
      lastMessageSenderId: uid,
      unreadCounts: nextUnread,
      status: nextStatus,
      updatedAt: now,
    });

    if (otherId) {
      await createNotification({
        userId: otherId,
        actorId: uid,
        type: 'new_message',
        title: `رسالة جديدة حول "${conversation.itemTitle}"`,
        summary: `${alias}: ${cleanBody.slice(0, 90)}`,
        targetTab: 'chats',
        relatedCaseId: conversation.caseId,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `conversations/${conversation.id}/messages`);
    throw err;
  }
}

export async function markConversationRead(
  conversation: Conversation,
  currentUserId: string,
  messages: ChatMessage[]
): Promise<void> {
  if (!auth.currentUser?.emailVerified) return;
  const unreadCount = conversation.unreadCounts?.[currentUserId] || 0;
  const unreadMsgs = messages.filter(
    (m) => m.senderId !== currentUserId && !(m.readBy || []).includes(currentUserId)
  );
  if (unreadCount === 0 && unreadMsgs.length === 0) return;

  try {
    if (unreadCount > 0) {
      await updateDoc(doc(db, 'conversations', conversation.id), {
        unreadCounts: {
          ...(conversation.unreadCounts || {}),
          [currentUserId]: 0,
        },
        updatedAt: new Date().toISOString(),
      });
    }
    await Promise.all(
      unreadMsgs.slice(0, 20).map((m) =>
        updateDoc(doc(db, 'conversations', conversation.id, 'messages', m.id), {
          readBy: arrayUnion(currentUserId),
        }).catch(() => {})
      )
    );
  } catch (err) {
    console.warn('Could not mark messages read:', err);
  }
}

export async function toggleArchiveConversation(
  conversationId: string,
  currentUserId: string,
  archive: boolean
): Promise<void> {
  assertVerifiedAuth();
  try {
    await updateDoc(doc(db, 'conversations', conversationId), {
      archivedBy: archive ? arrayUnion(currentUserId) : arrayRemove(currentUserId),
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `conversations/${conversationId}`);
  }
}

export async function addVerificationQuestion(
  caseObj: RecoveryCase,
  verification: OwnershipVerification | null,
  currentUser: UserProfile,
  promptText: string
): Promise<void> {
  const uid = assertVerifiedAuth();
  if (uid !== caseObj.finderId) {
    throw new Error('فقط من عثر على الغرض يطرح أسئلة التحقق السرية للتأكد من هوية المالك الحقيقي.');
  }
  const cleanPrompt = sanitizeText(promptText, 300);
  if (cleanPrompt.length < 5) {
    throw new Error('يرجى كتابة سؤال تحقق واضح لا يقل عن 5 أحرف.');
  }

  const now = new Date().toISOString();
  const newQuestion: VerificationQuestion = {
    id: `vq_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    prompt: cleanPrompt,
    askedBy: uid,
    askedAt: now,
    status: 'pending',
  };

  const existingQuestions = verification?.questions || [];
  const nextQuestions = [...existingQuestions, newQuestion];
  const answeredCount = nextQuestions.filter((q) => q.status === 'answered').length;
  const verRef = doc(db, 'ownershipVerifications', caseObj.id);

  try {
    if (!verification) {
      await setDoc(verRef, {
        caseId: caseObj.id,
        loserId: caseObj.loserId,
        finderId: caseObj.finderId,
        participants: caseObj.participants,
        status: 'not_started',
        questions: [],
        answeredCount: 0,
        updatedAt: now,
      });
    }
    await updateDoc(verRef, {
      status: 'in_progress',
      questions: nextQuestions,
      answeredCount,
      updatedAt: now,
    });

    const isFirstEntry = caseObj.stage === 'chatting';
    const nextHistory = isFirstEntry
      ? [
          ...(caseObj.stageHistory || []),
          buildStageHistoryEntry(
            'verification',
            'التحقق من الملكية',
            'بدأت أسئلة التحقق السرية لإثبات ملكية الغرض',
            uid
          ),
        ]
      : caseObj.stageHistory;

    await updateDoc(doc(db, 'recoveryCases', caseObj.id), {
      stage: isFirstEntry ? 'verification' : caseObj.stage,
      verificationStatus: caseObj.verificationStatus === 'verified' ? 'verified' : 'in_progress',
      stageHistory: nextHistory,
      updatedAt: now,
    });

    await updateDoc(doc(db, 'conversations', caseObj.id), {
      status: 'awaiting_verification',
      updatedAt: now,
    }).catch(() => {});

    if (isFirstEntry) {
      await postSystemMessage(
        caseObj.id,
        'بدأت مرحلة التحقق من الملكية — يجب الإجابة على سؤالين على الأقل قبل ترتيب التسليم.',
        'verification_started'
      );
    }

    await createNotification({
      userId: caseObj.loserId,
      actorId: uid,
      type: 'verification_started',
      title: 'سؤال تحقق ملكية جديد',
      summary: `أضاف من عثر على "${caseObj.itemTitle}" سؤال تحقق جديداً — يرجى الإجابة لإثبات الملكية.`,
      targetTab: 'recoveries',
      relatedCaseId: caseObj.id,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `ownershipVerifications/${caseObj.id}`);
    throw err;
  }
}

export async function submitVerificationAnswer(
  caseObj: RecoveryCase,
  verification: OwnershipVerification,
  currentUser: UserProfile,
  questionId: string,
  answerText: string
): Promise<void> {
  const uid = assertVerifiedAuth();
  if (uid !== caseObj.loserId) {
    throw new Error('فقط صاحب الغرض المفقود يجيب عن أسئلة التحقق من الملكية.');
  }
  const cleanAnswer = sanitizeText(answerText, 500);
  if (cleanAnswer.length < 2) {
    throw new Error('يرجى كتابة إجابة واضحة على السؤال.');
  }

  const now = new Date().toISOString();
  const nextQuestions: VerificationQuestion[] = (verification.questions || []).map((q) =>
    q.id === questionId
      ? {
          ...q,
          answer: cleanAnswer,
          answeredAt: now,
          status: 'answered',
        }
      : q
  );
  const answeredCount = nextQuestions.filter((q) => q.status === 'answered').length;

  try {
    await updateDoc(doc(db, 'ownershipVerifications', caseObj.id), {
      status: 'in_progress',
      questions: nextQuestions,
      answeredCount,
      updatedAt: now,
    });

    await createNotification({
      userId: caseObj.finderId,
      actorId: uid,
      type: 'verification_started',
      title: 'وصلت إجابة تحقق من الملكية',
      summary: `أجاب ${caseObj.loserAlias} على سؤال تحقق بخصوص "${caseObj.itemTitle}" (${answeredCount} إجابات).`,
      targetTab: 'recoveries',
      relatedCaseId: caseObj.id,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `ownershipVerifications/${caseObj.id}`);
    throw err;
  }
}

export async function decideOwnershipVerification(
  caseObj: RecoveryCase,
  verification: OwnershipVerification,
  currentUser: UserProfile,
  decision: Extract<VerificationStatus, 'verified' | 'failed' | 'admin_review'>,
  note?: string
): Promise<void> {
  const uid = assertVerifiedAuth();
  const now = new Date().toISOString();
  const cleanNote = sanitizeText(note || '', 300);

  if (decision === 'verified') {
    if (uid !== caseObj.finderId) {
      throw new Error('فقط من عثر على الغرض يملك صلاحية اعتماد التحقق من الملكية.');
    }
    if ((verification.answeredCount || 0) < 2) {
      throw new Error('لا يمكن اعتماد التحقق إلا بعد الإجابة على سؤالين على الأقل.');
    }
  }

  try {
    await updateDoc(doc(db, 'ownershipVerifications', caseObj.id), {
      status: decision,
      ...(cleanNote ? { finderDecisionNote: cleanNote } : {}),
      ...(decision === 'admin_review'
        ? { adminEscalationReason: cleanNote || 'تصعيد للمراجعة لعدم حسم الملكية', escalatedBy: uid }
        : {}),
      decidedAt: now,
      updatedAt: now,
    });

    const stageNote =
      decision === 'verified'
        ? 'تم التحقق من الملكية بنجاح وأصبح ترتيب التسليم متاحاً'
        : decision === 'admin_review'
        ? 'تم رفع الحالة للمراجعة الإدارية'
        : 'لم تنجح مطابقة إجابات التحقق';

    const nextHistory = [
      ...(caseObj.stageHistory || []),
      buildStageHistoryEntry(
        caseObj.stage === 'chatting' ? 'verification' : caseObj.stage,
        decision === 'verified' ? 'اعتماد التحقق من الملكية' : 'تحديث حالة التحقق',
        stageNote,
        uid,
        cleanNote
      ),
    ];

    await updateDoc(doc(db, 'recoveryCases', caseObj.id), {
      stage: caseObj.stage === 'chatting' ? 'verification' : caseObj.stage,
      verificationStatus: decision,
      stageHistory: nextHistory,
      updatedAt: now,
    });

    if (decision === 'verified') {
      await updateDoc(doc(db, 'conversations', caseObj.id), {
        status: 'awaiting_handover',
        updatedAt: now,
      }).catch(() => {});
      await postSystemMessage(
        caseObj.id,
        'تم تأكيد التحقق من الملكية بنجاح — يمكن الآن الانتقال إلى مرحلة ترتيب التسليم.',
        'verification_verified'
      );
      await createNotification({
        userId: caseObj.loserId,
        actorId: uid,
        type: 'verification_completed',
        title: 'تم تأكيد ملكيتك للغرض!',
        summary: `تم اعتماد التحقق بخصوص "${caseObj.itemTitle}". يمكنك الآن ترتيب التسليم الآمن وإصدار رمز الاستلام.`,
        targetTab: 'recoveries',
        relatedCaseId: caseObj.id,
      });
    } else if (decision === 'admin_review') {
      await postSystemMessage(
        caseObj.id,
        'تم تحويل التحقق إلى مراجعة الإدارة نظراً لتضارب التفاصيل أو الحاجة للتحقق الإضافي.',
        'verification_admin_review'
      );
    } else {
      await postSystemMessage(
        caseObj.id,
        'لم تتطابق إجابات التحقق الحالية — يمكن طرح أسئلة إضافية أو تصعيد الحالة للمراجعة.',
        'verification_failed'
      );
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `ownershipVerifications/${caseObj.id}`);
    throw err;
  }
}

export async function saveHandoverArrangement(
  caseObj: RecoveryCase,
  currentUser: UserProfile,
  input: {
    placeType: HandoverPlaceType;
    locationName: string;
    scheduledAt: string;
    notes?: string;
  },
  existingHandover: HandoverArrangement | null
): Promise<void> {
  const uid = assertVerifiedAuth();
  if (caseObj.verificationStatus !== 'verified') {
    throw new Error('يجب إتمام واعتماد التحقق من الملكية قبل ترتيب التسليم.');
  }

  const cleanLocation = sanitizeText(input.locationName, 200);
  if (cleanLocation.length < 3) {
    throw new Error('يرجى إدخال اسم مكان عام أو نقطة تسليم واضحة (3 أحرف على الأقل).');
  }
  if (containsSensitiveHomeAddress(cleanLocation)) {
    throw new Error('للسلامة والخصوصية يُمنع استخدام عناوين المنازل الخاصة. يرجى اختيار مكان عام أو نقطة معتمدة.');
  }
  const cleanSchedule = sanitizeText(input.scheduledAt, 64);
  if (cleanSchedule.length < 4) {
    throw new Error('يرجى تحديد تاريخ ووقت التسليم.');
  }
  if (caseObj.isSensitiveItem && input.placeType === 'public_place') {
    // Allowed with strong safety warning in UI; recommend official_entity or approved_point
  }

  const now = new Date().toISOString();
  const isLoser = uid === caseObj.loserId;
  const acceptedByLoser = isLoser ? true : Boolean(existingHandover?.acceptedByLoser);
  const acceptedByFinder = !isLoser ? true : Boolean(existingHandover?.acceptedByFinder);
  const bothAccepted = acceptedByLoser && acceptedByFinder;

  const payload: HandoverArrangement = {
    caseId: caseObj.id,
    loserId: caseObj.loserId,
    finderId: caseObj.finderId,
    participants: caseObj.participants,
    placeType: input.placeType,
    locationName: cleanLocation,
    scheduledAt: cleanSchedule,
    notes: sanitizeText(input.notes || '', 300),
    proposedBy: uid,
    acceptedByLoser,
    acceptedByFinder,
    status: bothAccepted ? 'agreed' : 'pending',
    updatedAt: now,
  };

  try {
    await setDoc(doc(db, 'handovers', caseObj.id), payload);

    const isEnteringHandover = caseObj.stage === 'verification' || caseObj.stage === 'chatting';
    const nextHistory = isEnteringHandover
      ? [
          ...(caseObj.stageHistory || []),
          buildStageHistoryEntry(
            'handover_arranged',
            'ترتيب التسليم',
            `اقتراح التسليم في: ${cleanLocation}`,
            uid
          ),
        ]
      : caseObj.stageHistory;

    await updateDoc(doc(db, 'recoveryCases', caseObj.id), {
      stage: isEnteringHandover ? 'handover_arranged' : caseObj.stage,
      stageHistory: nextHistory,
      updatedAt: now,
    });

    await postSystemMessage(
      caseObj.id,
      `تم تحديد مقترح التسليم الآمن في (${cleanLocation}) بتاريخ (${cleanSchedule}).`,
      'handover_scheduled'
    );

    const otherId = isLoser ? caseObj.finderId : caseObj.loserId;
    await createNotification({
      userId: otherId,
      actorId: uid,
      type: existingHandover ? 'handover_updated' : 'handover_proposed',
      title: 'تحديث ترتيب التسليم الآمن',
      summary: `تم تحديد مكان التسليم "${cleanLocation}" بخصوص "${caseObj.itemTitle}".`,
      targetTab: 'recoveries',
      relatedCaseId: caseObj.id,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `handovers/${caseObj.id}`);
    throw err;
  }
}

export async function confirmHandoverScheduleAgreement(
  caseObj: RecoveryCase,
  handover: HandoverArrangement,
  currentUser: UserProfile
): Promise<void> {
  const uid = assertVerifiedAuth();
  const isLoser = uid === caseObj.loserId;
  const acceptedByLoser = isLoser ? true : handover.acceptedByLoser;
  const acceptedByFinder = !isLoser ? true : handover.acceptedByFinder;
  const bothAccepted = acceptedByLoser && acceptedByFinder;
  const now = new Date().toISOString();

  try {
    await updateDoc(doc(db, 'handovers', caseObj.id), {
      acceptedByLoser,
      acceptedByFinder,
      status: bothAccepted ? 'agreed' : handover.status,
      updatedAt: now,
    });
    if (bothAccepted) {
      await postSystemMessage(
        caseObj.id,
        'وافق الطرفان على موعد ومكان التسليم الآمن. يمكن للمستلم إصدار رمز الاستلام المؤقت قبل اللقاء.',
        'handover_agreed'
      );
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `handovers/${caseObj.id}`);
    throw err;
  }
}

export async function issueHandoverCode(
  caseObj: RecoveryCase,
  currentUser: UserProfile
): Promise<{ plaintextCode: string; expiresAtIso: string }> {
  const uid = assertVerifiedAuth();
  if (uid !== caseObj.loserId) {
    throw new Error('فقط المستلم (صاحب المفقود) يملك صلاحية إصدار رمز الاستلام المؤقت.');
  }
  if (caseObj.verificationStatus !== 'verified') {
    throw new Error('لا يمكن إصدار رمز التسليم قبل اعتماد التحقق من الملكية.');
  }

  const plaintextCode = generateSixDigitCode();
  const salt = generateSaltHex(16);
  const codeHashB64 = await sha256Base64(`${salt}:${plaintextCode}`);
  const expiresDate = new Date(Date.now() + 30 * 60 * 1000);
  const expiresTs = Timestamp.fromDate(expiresDate);
  const now = new Date().toISOString();

  const codeDocRef = doc(db, 'recoveryCases', caseObj.id, 'secrets', 'code');
  const metaDocRef = doc(db, 'recoveryCases', caseObj.id, 'secrets', 'meta');

  try {
    const secretPayload: HandoverCodeSecret = {
      caseId: caseObj.id,
      loserId: caseObj.loserId,
      finderId: caseObj.finderId,
      codePlaintext: plaintextCode,
      codeHashB64,
      salt,
      expiresAt: expiresTs,
      revoked: false,
      issuedAt: now,
    };
    await setDoc(codeDocRef, secretPayload);

    const existingMeta = await getDoc(metaDocRef);
    const metaPayload: HandoverCodeMeta = {
      caseId: caseObj.id,
      loserId: caseObj.loserId,
      finderId: caseObj.finderId,
      attemptsCount: 0,
      maxAttempts: 5,
      used: false,
      revoked: false,
      expiresAt: expiresTs,
      issuedAt: now,
    };
    if (existingMeta.exists()) {
      await updateDoc(metaDocRef, metaPayload as any);
    } else {
      await setDoc(metaDocRef, metaPayload);
    }

    await updateDoc(doc(db, 'handovers', caseObj.id), {
      status: 'code_issued',
      updatedAt: now,
    }).catch(() => {});

    await postSystemMessage(
      caseObj.id,
      'تم إصدار رمز تسليم مؤقت من 6 أرقام صالح لمدة 30 دقيقة (يظهر للمستلم فقط لحين اللقاء، ولا يُرسل تلقائياً في المحادثة).',
      'code_issued'
    );

    await createNotification({
      userId: caseObj.finderId,
      actorId: uid,
      type: 'code_issued',
      title: 'تم إصدار رمز التسليم المؤقت',
      summary: `أصدر المستلم رمز الاستلام لعملية "${caseObj.itemTitle}". اطلبه منه عند اللقاء للتحقق وإتمام التسليم.`,
      targetTab: 'recoveries',
      relatedCaseId: caseObj.id,
    });

    return { plaintextCode, expiresAtIso: expiresDate.toISOString() };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `recoveryCases/${caseObj.id}/secrets`);
    throw err;
  }
}

export async function revokeHandoverCode(caseObj: RecoveryCase): Promise<void> {
  const uid = assertVerifiedAuth();
  if (uid !== caseObj.loserId) {
    throw new Error('فقط المستلم يمكنه إلغاء رمز الاستلام.');
  }
  const now = new Date().toISOString();
  try {
    await updateDoc(doc(db, 'recoveryCases', caseObj.id, 'secrets', 'code'), {
      revoked: true,
    });
    await updateDoc(doc(db, 'recoveryCases', caseObj.id, 'secrets', 'meta'), {
      revoked: true,
      used: false,
      attemptsCount: 0,
      maxAttempts: 5,
      issuedAt: now,
    });
    await postSystemMessage(
      caseObj.id,
      'قام المستلم بإلغاء رمز التسليم المؤقت السابق — يمكنه إصدار رمز جديد عند الحاجة.',
      'code_revoked'
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `recoveryCases/${caseObj.id}/secrets`);
    throw err;
  }
}

export async function verifyHandoverCode(
  caseObj: RecoveryCase,
  enteredCode: string
): Promise<void> {
  const uid = assertVerifiedAuth();
  if (uid !== caseObj.finderId) {
    throw new Error('فقط المُسلّم (من عثر على الغرض) يُدخل رمز الاستلام عند التسليم للتحقق.');
  }
  if (caseObj.verificationStatus !== 'verified') {
    throw new Error('يجب اعتماد التحقق من الملكية أولاً.');
  }

  const cleanCode = (enteredCode || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode)) {
    throw new Error('يرجى إدخال رمز مكون من 6 أرقام صحيحة.');
  }

  const metaRef = doc(db, 'recoveryCases', caseObj.id, 'secrets', 'meta');
  const metaSnap = await getDoc(metaRef);
  if (!metaSnap.exists()) {
    throw new Error('لم يقم المستلم بإصدار رمز استلام مؤقت بعد.');
  }
  const meta = metaSnap.data() as HandoverCodeMeta;
  if (meta.used) {
    throw new Error('تم استخدام رمز الاستلام هذا مسبقاً ولا يمكن إعادة استخدامه.');
  }
  if (meta.revoked) {
    throw new Error('تم إلغاء هذا الرمز من قِبل المستلم. اطلب إصدار رمز جديد.');
  }
  const expiresMs =
    typeof meta.expiresAt?.toMillis === 'function'
      ? meta.expiresAt.toMillis()
      : Date.parse(meta.expiresAt || '');
  if (!Number.isNaN(expiresMs) && Date.now() >= expiresMs) {
    throw new Error('انتهت صلاحية رمز التسليم. يرجى من المستلم إصدار رمز جديد.');
  }
  if ((meta.attemptsCount || 0) >= (meta.maxAttempts || 5)) {
    throw new Error('تم تجاوز الحد الأقصى لمحاولات إدخال الرمز (5 محاولات). يرجى إصدار رمز جديد.');
  }

  const now = new Date().toISOString();

  // Step 1: Record attempt count on Firestore (enforced by rules)
  await updateDoc(metaRef, {
    attemptsCount: (meta.attemptsCount || 0) + 1,
    lastAttemptAt: now,
  });

  // Step 2: Server-enforced SHA-256 verification inside Firestore security rules
  try {
    await updateDoc(metaRef, {
      used: true,
      verifiedAt: serverTimestamp(),
      lastAttemptCode: cleanCode,
    });
  } catch (err: any) {
    const remaining = Math.max(0, (meta.maxAttempts || 5) - ((meta.attemptsCount || 0) + 1));
    if (String(err?.code || '').includes('permission-denied') || String(err?.message || '').includes('PERMISSION_DENIED')) {
      throw new Error(
        remaining > 0
          ? `رمز الاستلام غير صحيح. تبقى لديك ${remaining} محاولات.`
          : 'رمز الاستلام غير صحيح وقد استُنفدت المحاولات المتاحة.'
      );
    }
    throw err;
  }

  // Step 3: Advance recovery case to handover_confirmation
  const nextHistory = [
    ...(caseObj.stageHistory || []),
    buildStageHistoryEntry(
      'handover_confirmation',
      'تأكيد التسليم',
      'تمت مطابقة رمز التسليم المؤقت بنجاح',
      uid
    ),
  ];

  await updateDoc(doc(db, 'recoveryCases', caseObj.id), {
    handoverCodeVerified: true,
    stage: 'handover_confirmation',
    stageHistory: nextHistory,
    updatedAt: now,
  });

  await updateDoc(doc(db, 'handovers', caseObj.id), {
    status: 'code_verified',
    updatedAt: now,
  }).catch(() => {});

  await postSystemMessage(
    caseObj.id,
    'تم التحقق من رمز الاستلام المؤقت بنجاح — يمكن الآن للطرفين تأكيد الاستلام والتسليم لإغلاق العملية.',
    'handover_code_verified'
  );

  await createNotification({
    userId: caseObj.loserId,
    actorId: uid,
    type: 'confirmation_received',
    title: 'تم التحقق من رمز الاستلام بنجاح',
    summary: `طابق المُسلّم رمز الاستلام بخصوص "${caseObj.itemTitle}". أكد استلامك للغرض لإغلاق العملية.`,
    targetTab: 'recoveries',
    relatedCaseId: caseObj.id,
  });
}

export async function confirmHandoverCompletionSide(
  caseObj: RecoveryCase,
  allReports: ReportItem[]
): Promise<{ bothConfirmed: boolean }> {
  const uid = assertVerifiedAuth();
  if (caseObj.verificationStatus !== 'verified') {
    throw new Error('يجب اعتماد التحقق من الملكية أولاً.');
  }
  if (!caseObj.handoverCodeVerified) {
    throw new Error('يجب التحقق من رمز التسليم المؤقت أولاً قبل تأكيد الإغلاق.');
  }

  const isLoser = uid === caseObj.loserId;
  const isFinder = uid === caseObj.finderId;
  if (!isLoser && !isFinder) {
    throw new Error('لست طرفاً في عملية الاستعادة هذه.');
  }

  if (isLoser && caseObj.loserConfirmedReceipt) {
    throw new Error('أكدت استلامك للغرض مسبقاً.');
  }
  if (isFinder && caseObj.finderConfirmedDelivery) {
    throw new Error('أكدت تسليمك للغرض مسبقاً.');
  }

  const now = new Date().toISOString();
  const nextLoser = isLoser ? true : caseObj.loserConfirmedReceipt;
  const nextFinder = isFinder ? true : caseObj.finderConfirmedDelivery;
  const bothConfirmed = nextLoser && nextFinder;

  const updates: Record<string, any> = {
    updatedAt: now,
  };
  if (isLoser) {
    updates.loserConfirmedReceipt = true;
    updates.loserConfirmedAt = now;
  } else {
    updates.finderConfirmedDelivery = true;
    updates.finderConfirmedAt = now;
  }

  if (bothConfirmed) {
    updates.stage = 'completed';
    updates.status = 'completed';
    updates.completedAt = now;
    updates.stageHistory = [
      ...(caseObj.stageHistory || []),
      buildStageHistoryEntry(
        'completed',
        'اكتمال الاستعادة',
        'أكد الطرفان استلام وتسليم الغرض بنجاح وأُغلقت العملية',
        uid
      ),
    ];
  }

  try {
    await updateDoc(doc(db, 'recoveryCases', caseObj.id), updates);

    if (bothConfirmed) {
      await updateDoc(doc(db, 'conversations', caseObj.id), {
        status: 'completed',
        updatedAt: now,
      }).catch(() => {});

      await updateDoc(doc(db, 'handovers', caseObj.id), {
        status: 'completed',
        updatedAt: now,
      }).catch(() => {});

      if (caseObj.matchId) {
        await updateDoc(doc(db, 'matches', caseObj.matchId), {
          status: 'closed',
          updatedAt: now,
        }).catch(() => {});
      }

      await closeOwnedReportInCase(caseObj, uid, allReports);

      await postSystemMessage(
        caseObj.id,
        'أُغلقت عملية الاستعادة بنجاح بتأكيد الاستلام والتسليم من الطرفين ✓',
        'case_completed'
      );

      const otherId = isLoser ? caseObj.finderId : caseObj.loserId;
      await createNotification({
        userId: otherId,
        actorId: uid,
        type: 'case_completed',
        title: 'اكتملت عملية الاستعادة بنجاح ✓',
        summary: `أُغلقت عملية استعادة "${caseObj.itemTitle}" بتأكيد الطرفين وتم أرشفة السجل.`,
        targetTab: 'recoveries',
        relatedCaseId: caseObj.id,
      });
    } else {
      const otherId = isLoser ? caseObj.finderId : caseObj.loserId;
      await postSystemMessage(
        caseObj.id,
        isLoser
          ? 'أكد المستلم استلام الغرض — بانتظار تأكيد المُسلّم لإغلاق العملية نهائياً.'
          : 'أكد المُسلّم تسليم الغرض — بانتظار تأكيد المستلم لإغلاق العملية نهائياً.',
        'partial_confirmation'
      );
      await createNotification({
        userId: otherId,
        actorId: uid,
        type: 'confirmation_received',
        title: 'بانتظار تأكيدك النهائي للاستعادة',
        summary: isLoser
          ? `أكد المستلم استلام "${caseObj.itemTitle}". يرجى تأكيد التسليم لإغلاق العملية.`
          : `أكد المُسلّم تسليم "${caseObj.itemTitle}". يرجى تأكيد الاستلام لإغلاق العملية.`,
        targetTab: 'recoveries',
        relatedCaseId: caseObj.id,
      });
    }

    return { bothConfirmed };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `recoveryCases/${caseObj.id}`);
    throw err;
  }
}

export async function closeOwnedReportInCase(
  caseObj: RecoveryCase,
  ownerUid: string,
  allReports: ReportItem[]
): Promise<void> {
  const reportId =
    ownerUid === caseObj.loserId ? caseObj.lostReportId : caseObj.foundReportId;
  if (!reportId || reportId.startsWith('direct_')) return;
  const target = allReports.find((r) => r.id === reportId);
  if (!target || !target.isFirestoreBacked || target.owner.id !== ownerUid || target.status === 'closed') {
    return;
  }
  await closeOwnedReport(reportId);
}

export async function closeOwnedReport(reportId: string): Promise<void> {
  const uid = assertVerifiedAuth();
  const reportRef = doc(db, 'reports', reportId);
  const snap = await getDoc(reportRef);
  if (!snap.exists()) return;
  const data = snap.data();
  if (data.ownerId !== uid) {
    throw new Error('لا يمكن إغلاق إلا البلاغات التي تملكها.');
  }
  if (data.status === 'closed') return;
  try {
    await updateDoc(reportRef, {
      status: 'closed',
      closedAt: new Date().toISOString().split('T')[0],
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `reports/${reportId}`);
    throw err;
  }
}

export async function submitSafetyReport(params: {
  reportedUserId?: string;
  caseId?: string;
  conversationId?: string;
  messageId?: string;
  reason: SafetyReason;
  details: string;
  severity: 'normal' | 'high';
}): Promise<void> {
  const uid = assertVerifiedAuth();
  const cleanDetails = sanitizeText(params.details, 1000);
  if (cleanDetails.length < 5) {
    throw new Error('يرجى كتابة تفاصيل البلاغ الأمني (5 أحرف على الأقل).');
  }

  const now = new Date().toISOString();
  const reportPayload: Omit<SafetyReport, 'id'> = {
    reporterId: uid,
    ...(params.reportedUserId ? { reportedUserId: params.reportedUserId } : {}),
    ...(params.caseId ? { caseId: params.caseId } : {}),
    ...(params.conversationId ? { conversationId: params.conversationId } : {}),
    ...(params.messageId ? { messageId: params.messageId } : {}),
    reason: params.reason,
    details: cleanDetails,
    severity: params.severity,
    status: 'open',
    createdAt: now,
  };

  try {
    await addDoc(collection(db, 'safetyReports'), reportPayload);

    if (params.severity === 'high' && params.conversationId) {
      await updateDoc(doc(db, 'conversations', params.conversationId), {
        status: 'paused',
        updatedAt: now,
      }).catch(() => {});
      await postSystemMessage(
        params.conversationId,
        'تم تعليق المحادثة مؤقتاً تلقائياً لحين مراجعة بلاغ السلامة الخطير.',
        'safety_paused'
      ).catch(() => {});
    }

    if (params.severity === 'high' && params.caseId) {
      await updateDoc(doc(db, 'recoveryCases', params.caseId), {
        status: 'paused_safety',
        updatedAt: now,
      }).catch(() => {});
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'safetyReports');
    throw err;
  }
}

export async function blockParticipant(
  blockedUserId: string,
  caseId?: string,
  conversationId?: string
): Promise<void> {
  const uid = assertVerifiedAuth();
  if (blockedUserId === uid) {
    throw new Error('لا يمكن حظر نفسك.');
  }
  const blockId = getBlockDocId(uid, blockedUserId);
  const now = new Date().toISOString();
  try {
    await setDoc(doc(db, 'blocks', blockId), {
      id: blockId,
      blockerId: uid,
      blockedId: blockedUserId,
      ...(caseId ? { caseId } : {}),
      createdAt: now,
    });
    if (conversationId) {
      await postSystemMessage(
        conversationId,
        'تم تفعيل الحظر — لن يتمكن الطرف المحظور من إرسال رسائل أو طلبات تواصل جديدة.',
        'user_blocked'
      ).catch(() => {});
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `blocks/${blockId}`);
    throw err;
  }
}

export async function unblockParticipant(blockedUserId: string): Promise<void> {
  const uid = assertVerifiedAuth();
  const blockId = getBlockDocId(uid, blockedUserId);
  try {
    await deleteDoc(doc(db, 'blocks', blockId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `blocks/${blockId}`);
    throw err;
  }
}

export async function markNotificationRead(notifId: string): Promise<void> {
  assertVerifiedAuth();
  try {
    await updateDoc(doc(db, 'notifications', notifId), { isRead: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${notifId}`);
  }
}

export async function markAllNotificationsRead(notifications: AppNotification[]): Promise<void> {
  assertVerifiedAuth();
  const unread = notifications.filter((n) => !n.isRead);
  await Promise.all(unread.map((n) => markNotificationRead(n.id).catch(() => {})));
}

// ---------- REAL-TIME LISTENERS ----------

export function subscribeMatches(userId: string, cb: (items: MatchRecord[]) => void) {
  const q = query(collection(db, 'matches'), where('participants', 'array-contains', userId));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({ ...(d.data() as MatchRecord), id: d.id }))
        .sort((a, b) => b.score - a.score);
      cb(items);
    },
    (err) => console.warn('matches listener warning:', err)
  );
}

export function subscribeContactRequests(userId: string, cb: (items: ContactRequest[]) => void) {
  const q = query(collection(db, 'contactRequests'), where('participants', 'array-contains', userId));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({ ...(d.data() as ContactRequest), id: d.id }))
        .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
      cb(items);
    },
    (err) => console.warn('contactRequests listener warning:', err)
  );
}

export function subscribeRecoveryCases(userId: string, cb: (items: RecoveryCase[]) => void) {
  const q = query(collection(db, 'recoveryCases'), where('participants', 'array-contains', userId));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({ ...(d.data() as RecoveryCase), id: d.id }))
        .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
      cb(items);
    },
    (err) => console.warn('recoveryCases listener warning:', err)
  );
}

export function subscribeConversations(userId: string, cb: (items: Conversation[]) => void) {
  const q = query(collection(db, 'conversations'), where('participants', 'array-contains', userId));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({ ...(d.data() as Conversation), id: d.id }))
        .sort((a, b) => (b.lastMessageAt || b.updatedAt).localeCompare(a.lastMessageAt || a.updatedAt));
      cb(items);
    },
    (err) => console.warn('conversations listener warning:', err)
  );
}

export function subscribeConversationMessages(
  conversationId: string,
  pageLimit: number,
  cb: (items: ChatMessage[]) => void
) {
  const q = query(
    collection(db, 'conversations', conversationId, 'messages'),
    orderBy('createdAt', 'desc'),
    limit(pageLimit)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({ ...(d.data() as ChatMessage), id: d.id }))
        .reverse();
      cb(items);
    },
    (err) => console.warn('messages listener warning:', err)
  );
}

export function subscribeOwnershipVerification(
  caseId: string,
  cb: (item: OwnershipVerification | null) => void
) {
  return onSnapshot(
    doc(db, 'ownershipVerifications', caseId),
    (snap) => {
      cb(snap.exists() ? (snap.data() as OwnershipVerification) : null);
    },
    (err) => console.warn('verification listener warning:', err)
  );
}

export function subscribeHandoverArrangement(
  caseId: string,
  cb: (item: HandoverArrangement | null) => void
) {
  return onSnapshot(
    doc(db, 'handovers', caseId),
    (snap) => {
      cb(snap.exists() ? (snap.data() as HandoverArrangement) : null);
    },
    (err) => console.warn('handover listener warning:', err)
  );
}

export function subscribeHandoverCodeMeta(
  caseId: string,
  cb: (item: HandoverCodeMeta | null) => void
) {
  return onSnapshot(
    doc(db, 'recoveryCases', caseId, 'secrets', 'meta'),
    (snap) => {
      cb(snap.exists() ? (snap.data() as HandoverCodeMeta) : null);
    },
    (err) => console.warn('codeMeta listener warning:', err)
  );
}

export function subscribeHandoverCodeSecret(
  caseId: string,
  isLoser: boolean,
  cb: (item: HandoverCodeSecret | null) => void
) {
  if (!isLoser) {
    cb(null);
    return () => {};
  }
  return onSnapshot(
    doc(db, 'recoveryCases', caseId, 'secrets', 'code'),
    (snap) => {
      cb(snap.exists() ? (snap.data() as HandoverCodeSecret) : null);
    },
    (err) => console.warn('codeSecret listener warning:', err)
  );
}

export function subscribeNotifications(userId: string, cb: (items: AppNotification[]) => void) {
  const q = query(collection(db, 'notifications'), where('userId', '==', userId));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({ ...(d.data() as AppNotification), id: d.id }))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      cb(items);
    },
    (err) => console.warn('notifications listener warning:', err)
  );
}

export function subscribeBlocksMade(userId: string, cb: (items: BlockRecord[]) => void) {
  const q = query(collection(db, 'blocks'), where('blockerId', '==', userId));
  return onSnapshot(
    q,
    (snap) => {
      cb(snap.docs.map((d) => ({ ...(d.data() as BlockRecord), id: d.id })));
    },
    (err) => console.warn('blocksMade listener warning:', err)
  );
}

export function subscribeBlocksReceived(userId: string, cb: (items: BlockRecord[]) => void) {
  const q = query(collection(db, 'blocks'), where('blockedId', '==', userId));
  return onSnapshot(
    q,
    (snap) => {
      cb(snap.docs.map((d) => ({ ...(d.data() as BlockRecord), id: d.id })));
    },
    (err) => console.warn('blocksReceived listener warning:', err)
  );
}
