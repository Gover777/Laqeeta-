import type { MatchLevel, MatchRecord, ReportItem } from '../types/recovery.ts';

const ARABIC_STOPWORDS = new Set([
  'في', 'من', 'على', 'عن', 'مع', 'الى', 'إلى', 'هذا', 'هذه', 'ذلك', 'تلك',
  'تم', 'كان', 'كانت', 'فقدت', 'عثرت', 'مفقود', 'موجود', 'غرض', 'شيء', 'لون',
  'قرب', 'عند', 'بين', 'تحت', 'فوق', 'داخل', 'بسبب', 'حيث', 'أو', 'و',
]);

export function normalizeArabicText(input: string): string {
  return (input || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '') // strip diacritics
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\u0621-\u064Aa-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeArabic(input: string): string[] {
  const norm = normalizeArabicText(input);
  if (!norm) return [];
  return norm
    .split(' ')
    .filter((tok) => tok.length >= 2 && !ARABIC_STOPWORDS.has(tok));
}

function tokenOverlapScore(tokensA: string[], tokensB: string[]): { ratio: number; shared: string[] } {
  if (tokensA.length === 0 || tokensB.length === 0) return { ratio: 0, shared: [] };
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  const shared: string[] = [];
  for (const t of setA) {
    if (setB.has(t)) shared.push(t);
  }
  const unionSize = new Set([...setA, ...setB]).size;
  return {
    ratio: unionSize > 0 ? shared.length / Math.min(setA.size, setB.size) : 0,
    shared,
  };
}

function daysBetweenDates(dateA: string, dateB: string): number | null {
  const tsA = Date.parse(dateA);
  const tsB = Date.parse(dateB);
  if (Number.isNaN(tsA) || Number.isNaN(tsB)) return null;
  return Math.round(Math.abs(tsA - tsB) / (1000 * 60 * 60 * 24));
}

export interface ComputedMatchResult {
  score: number;
  level: MatchLevel;
  reasons: string[];
}

/**
 * Evaluates probabilistic similarity between a lost report and a found report.
 * Never exposes misleading percentage claims or secret verification fields.
 */
export function computeReportMatch(lostReport: ReportItem, foundReport: ReportItem): ComputedMatchResult | null {
  if (lostReport.kind !== 'lost' || foundReport.kind !== 'found') return null;
  if (lostReport.status !== 'published' || foundReport.status !== 'published') return null;
  if (lostReport.owner.id === foundReport.owner.id) return null;

  let score = 0;
  const reasons: string[] = [];

  // 1. Category similarity
  const catLost = normalizeArabicText(lostReport.category);
  const catFound = normalizeArabicText(foundReport.category);
  if (catLost && catLost === catFound) {
    score += 28;
    reasons.push(`تطابق التصنيف (${lostReport.category})`);
  } else if (catLost && catFound && (catLost.includes(catFound) || catFound.includes(catLost))) {
    score += 18;
    reasons.push('تقارب في التصنيف');
  }

  // 2. Title & description keyword similarity (distinctive cues)
  const titleLost = tokenizeArabic(lostReport.title);
  const titleFound = tokenizeArabic(foundReport.title);
  const titleOverlap = tokenOverlapScore(titleLost, titleFound);

  const descLost = tokenizeArabic(`${lostReport.title} ${lostReport.publicDescription}`);
  const descFound = tokenizeArabic(`${foundReport.title} ${foundReport.publicDescription}`);
  const descOverlap = tokenOverlapScore(descLost, descFound);

  if (titleOverlap.shared.length > 0) {
    const pts = Math.min(24, Math.round(titleOverlap.ratio * 24) + titleOverlap.shared.length * 4);
    score += pts;
    reasons.push(`تشابه في اسم الغرض (${titleOverlap.shared.slice(0, 3).join('، ')})`);
  }

  if (descOverlap.shared.length >= 2) {
    const pts = Math.min(20, Math.round(descOverlap.ratio * 20));
    score += pts;
    reasons.push(`كلمات وعلامات مشتركة في الوصف (${descOverlap.shared.slice(0, 4).join('، ')})`);
  }

  // 3. Location similarity (governorate + city/district)
  const govLost = normalizeArabicText(lostReport.governorate);
  const govFound = normalizeArabicText(foundReport.governorate);
  const cityLostTokens = tokenizeArabic(lostReport.city);
  const cityFoundTokens = tokenizeArabic(foundReport.city);
  const cityOverlap = tokenOverlapScore(cityLostTokens, cityFoundTokens);

  if (govLost && govLost === govFound) {
    score += 14;
    if (cityOverlap.shared.length > 0) {
      score += 14;
      reasons.push(`نفس المحافظة والمنطقة (${lostReport.governorate} — ${cityOverlap.shared[0]})`);
    } else {
      reasons.push(`نفس المحافظة (${lostReport.governorate})`);
    }
  } else if (cityOverlap.shared.length > 0) {
    score += 10;
    reasons.push(`تشابه في المنطقة (${cityOverlap.shared[0]})`);
  }

  // 4. Date proximity
  const daysDiff = daysBetweenDates(lostReport.eventDate, foundReport.eventDate);
  if (daysDiff !== null) {
    if (daysDiff <= 3) {
      score += 15;
      reasons.push('توافق زمني قريب جداً (خلال 3 أيام)');
    } else if (daysDiff <= 14) {
      score += 10;
      reasons.push('تقارب في تاريخ الفقد والعثور (خلال أسبوعين)');
    } else if (daysDiff <= 45) {
      score += 4;
      reasons.push('فارق زمني مقبول');
    }
  }

  // Minimum threshold: avoid noisy irrelevant matches
  if (score < 28 || reasons.length < 2) {
    return null;
  }

  let level: MatchLevel = 'needs_review';
  if (score >= 62 && (titleOverlap.shared.length > 0 || descOverlap.shared.length >= 2)) {
    level = 'high';
  } else if (score >= 42) {
    level = 'possible';
  }

  return {
    score,
    level,
    reasons,
  };
}

export function buildMatchId(lostReportId: string, foundReportId: string): string {
  return `${lostReportId}__${foundReportId}`;
}

export function computeMatchesForUserReports(
  userId: string,
  allReports: ReportItem[]
): MatchRecord[] {
  const userPublished = allReports.filter(
    (r) => r.owner.id === userId && r.status === 'published'
  );
  const otherPublished = allReports.filter(
    (r) => r.owner.id !== userId && r.status === 'published'
  );

  const now = new Date().toISOString();
  const seen = new Set<string>();
  const matches: MatchRecord[] = [];

  for (const myReport of userPublished) {
    for (const candidate of otherPublished) {
      if (myReport.kind === candidate.kind) continue;
      const lostReport = myReport.kind === 'lost' ? myReport : candidate;
      const foundReport = myReport.kind === 'found' ? myReport : candidate;
      const matchId = buildMatchId(lostReport.id, foundReport.id);
      if (seen.has(matchId)) continue;

      const computed = computeReportMatch(lostReport, foundReport);
      if (!computed) continue;
      seen.add(matchId);

      matches.push({
        id: matchId,
        lostReportId: lostReport.id,
        foundReportId: foundReport.id,
        lostOwnerId: lostReport.owner.id,
        foundOwnerId: foundReport.owner.id,
        participants: [lostReport.owner.id, foundReport.owner.id],
        lostSummary: {
          id: lostReport.id,
          title: lostReport.title,
          kind: 'lost',
          category: lostReport.category,
          governorate: lostReport.governorate,
          city: lostReport.city,
          eventDate: lostReport.eventDate,
          publicDescription: lostReport.publicDescription,
        },
        foundSummary: {
          id: foundReport.id,
          title: foundReport.title,
          kind: 'found',
          category: foundReport.category,
          governorate: foundReport.governorate,
          city: foundReport.city,
          eventDate: foundReport.eventDate,
          publicDescription: foundReport.publicDescription,
        },
        level: computed.level,
        reasons: computed.reasons,
        score: computed.score,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  return matches.sort((a, b) => b.score - a.score);
}

export function getMatchLevelLabel(level: MatchLevel): { label: string; badgeClass: string } {
  switch (level) {
    case 'high':
      return { label: 'تطابق مرتفع', badgeClass: 'bg-[#173F35] text-[#F0E4CC]' };
    case 'possible':
      return { label: 'تطابق محتمل', badgeClass: 'bg-[#B99A65]/25 text-[#173F35]' };
    default:
      return { label: 'يحتاج إلى مراجعة', badgeClass: 'bg-[#F0E4CC] text-[#173F35]' };
  }
}
