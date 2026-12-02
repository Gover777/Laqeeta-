import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  computeMatchesForUserReports,
  computeReportMatch,
  getMatchLevelLabel,
  normalizeArabicText,
} from '../src/services/matching.ts';
import {
  canTransitionRecoveryStage,
  containsSensitiveHomeAddress,
  generateSaltHex,
  generateSixDigitCode,
  sanitizeText,
  sha256Base64,
  toPublicAlias,
  validateHandoverPlace,
} from '../src/services/recoveryPolicy.ts';
import {
  isSensitiveItemCategory,
  RECOVERY_STAGES,
} from '../src/types/recovery.ts';

function makeReport(overrides = {}) {
  return {
    id: 'rep_1',
    title: 'محفظة جلدية سوداء',
    kind: 'lost',
    category: 'محافظ وحقائب',
    governorate: 'حضرموت',
    city: 'المكلا — حي الشرج',
    eventDate: '2026-11-28',
    status: 'published',
    publicDescription: 'فقدت محفظة جلدية سوداء بالقرب من السوق المركزي في حي الشرج.',
    owner: {
      id: 'user_loser',
      name: 'صالح باوزير',
      email: '',
      isVerified: true,
      dateJoined: '2026-11-01',
    },
    isFirestoreBacked: true,
    ...overrides,
  };
}

test('Arabic normalization strips diacritics and normalizes hamza/teh marbuta', () => {
  assert.equal(normalizeArabicText('مَحفَظَةٌ إلكترونية'), 'محفظه الكترونيه');
});

test('Smart matching finds high match between lost and found reports with Arabic reasons and no percentages', () => {
  const lost = makeReport();
  const found = makeReport({
    id: 'rep_2',
    kind: 'found',
    title: 'محفظة سوداء جلدية',
    eventDate: '2026-11-29',
    publicDescription: 'عثرت على محفظة جلدية سوداء قرب السوق المركزي في حي الشرج بالمكلا.',
    owner: {
      id: 'user_finder',
      name: 'سالم بن محفوظ',
      email: '',
      isVerified: true,
      dateJoined: '2026-11-02',
    },
  });

  const result = computeReportMatch(lost, found);
  assert.ok(result, 'Expected match result');
  assert.equal(result.level, 'high');
  assert.ok(result.reasons.length >= 2);
  assert.equal(result.reasons.some((r) => r.includes('%')), false);
  assert.equal(getMatchLevelLabel(result.level).label, 'تطابق مرتفع');
});

test('Smart matching excludes same-owner, same-kind, closed, and unrelated reports', () => {
  const lost = makeReport();
  const sameOwnerFound = makeReport({ id: 'rep_same', kind: 'found' });
  assert.equal(computeReportMatch(lost, sameOwnerFound), null);

  const sameKindLost = makeReport({
    id: 'rep_lost2',
    kind: 'lost',
    owner: { ...lost.owner, id: 'other_user' },
  });
  assert.equal(computeReportMatch(lost, sameKindLost), null);

  const closedFound = makeReport({
    id: 'rep_closed',
    kind: 'found',
    status: 'closed',
    owner: { ...lost.owner, id: 'other_user' },
  });
  assert.equal(computeReportMatch(lost, closedFound), null);

  const unrelatedFound = makeReport({
    id: 'rep_other',
    kind: 'found',
    title: 'دراجة هوائية زرقاء',
    category: 'مركبات ودراجات',
    governorate: 'عدن',
    city: 'كريتر',
    eventDate: '2026-01-10',
    publicDescription: 'دراجة هوائية للأطفال بلون أزرق.',
    owner: { ...lost.owner, id: 'other_user' },
  });
  assert.equal(computeReportMatch(lost, unrelatedFound), null);
});

test('computeMatchesForUserReports sorts and scopes matches cleanly', () => {
  const myLost = makeReport({ id: 'lost_1' });
  const strongFound = makeReport({
    id: 'found_strong',
    kind: 'found',
    title: 'محفظة جلدية سوداء',
    eventDate: '2026-11-28',
    owner: { ...myLost.owner, id: 'finder_a' },
  });
  const list = computeMatchesForUserReports('user_loser', [myLost, strongFound]);
  assert.equal(list.length, 1);
  assert.equal(list[0].lostReportId, 'lost_1');
  assert.equal(list[0].foundReportId, 'found_strong');
  assert.deepEqual(list[0].participants.sort(), ['finder_a', 'user_loser']);
});

test('PII protection strips emails and phone numbers from public aliases', () => {
  assert.equal(toPublicAlias('ahmad.ali@example.com'), 'عضو موثق');
  assert.equal(toPublicAlias('خالد +967771234567'), 'خالد');
  assert.equal(toPublicAlias('أحمد باوزير'), 'أحمد باوزير');
});

test('Sanitization removes control characters and enforces max length', () => {
  const dirty = '  مرحبا\u0000\u0007 بكم  ';
  assert.equal(sanitizeText(dirty, 20), 'مرحبا بكم');
  assert.equal(sanitizeText('abcdef', 3), 'abc');
});

test('Unsafe home addresses are rejected while public places are accepted', () => {
  assert.equal(containsSensitiveHomeAddress('منزلي في شارع الستين رقم البيت 14'), true);
  assert.equal(validateHandoverPlace('public_place', 'شقة رقم 5 الدور الثاني').valid, false);
  assert.equal(validateHandoverPlace('public_place', 'مجمع المكلا مول - البوابة الرئيسية').valid, true);
  assert.equal(validateHandoverPlace('official_entity', 'مركز شرطة المكلا').valid, true);
});

test('Sensitive item categories trigger extra safety classification', () => {
  assert.equal(isSensitiveItemCategory('وثائق وبطاقات رسمية', 'بطاقة شخصية'), true);
  assert.equal(isSensitiveItemCategory('أخرى', 'جواز سفر يمني'), true);
  assert.equal(isSensitiveItemCategory('مفاتيح وأقفال', 'مفاتيح منزل'), false);
});

test('Handover 6-digit CSPRNG code & SHA-256 Base64 digest match Firestore server formula', async () => {
  const code = generateSixDigitCode();
  const salt = generateSaltHex(16);
  assert.match(code, /^\d{6}$/);
  assert.match(salt, /^[0-9a-f]{32}$/);

  const clientDigest = await sha256Base64(`${salt}:${code}`);
  const nodeDigest = crypto
    .createHash('sha256')
    .update(`${salt}:${code}`, 'utf8')
    .digest('base64');
  assert.equal(clientDigest, nodeDigest);

  const wrongDigest = crypto
    .createHash('sha256')
    .update(`${salt}:999999`, 'utf8')
    .digest('base64');
  if (code !== '999999') {
    assert.notEqual(clientDigest, wrongDigest);
  }
});

test('8-stage recovery lifecycle enforces verification gate, code gate, and dual confirmation gate', () => {
  assert.equal(RECOVERY_STAGES.length, 8);

  // Cannot arrange handover without verified status and >=2 answered questions
  assert.equal(
    canTransitionRecoveryStage({
      targetStage: 'handover_arranged',
      verificationStatus: 'in_progress',
      answeredCount: 2,
      handoverCodeVerified: false,
      loserConfirmedReceipt: false,
      finderConfirmedDelivery: false,
    }).allowed,
    false
  );
  assert.equal(
    canTransitionRecoveryStage({
      targetStage: 'handover_arranged',
      verificationStatus: 'verified',
      answeredCount: 1,
      handoverCodeVerified: false,
      loserConfirmedReceipt: false,
      finderConfirmedDelivery: false,
    }).allowed,
    false
  );
  assert.equal(
    canTransitionRecoveryStage({
      targetStage: 'handover_arranged',
      verificationStatus: 'verified',
      answeredCount: 2,
      handoverCodeVerified: false,
      loserConfirmedReceipt: false,
      finderConfirmedDelivery: false,
    }).allowed,
    true
  );

  // Cannot complete with single confirmation
  assert.equal(
    canTransitionRecoveryStage({
      targetStage: 'completed',
      verificationStatus: 'verified',
      answeredCount: 2,
      handoverCodeVerified: true,
      loserConfirmedReceipt: true,
      finderConfirmedDelivery: false,
    }).allowed,
    false
  );

  // Allowed only when verified + code verified + both confirmed
  assert.equal(
    canTransitionRecoveryStage({
      targetStage: 'completed',
      verificationStatus: 'verified',
      answeredCount: 2,
      handoverCodeVerified: true,
      loserConfirmedReceipt: true,
      finderConfirmedDelivery: true,
    }).allowed,
    true
  );
});

test('firestore.rules enforces all mandatory security invariants', () => {
  const rulesText = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
  assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
  assert.match(rulesText, /match \/secrets\/code[\s\S]*existing\(\)\.loserId == request\.auth\.uid/);
  assert.match(rulesText, /hashing\.sha256\(\(get\([\s\S]*\/secrets\/code\)\.data\.salt \+ ':' \+ incoming\(\)\.lastAttemptCode\)\.toUtf8\(\)\)\.toBase64\(\)/);
  assert.match(rulesText, /answeredCount >= 2/);
  assert.match(rulesText, /incoming\(\)\.loserConfirmedReceipt == true\s*&&\s*incoming\(\)\.finderConfirmedDelivery == true/);
  assert.match(rulesText, /match \/safetyReports\/\{reportId\}/);
  assert.match(rulesText, /match \/messages\/\{messageId\}[\s\S]*allow delete: if false;/);
});
