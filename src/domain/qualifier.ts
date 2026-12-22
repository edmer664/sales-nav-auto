import type {
  BankGateResult,
  DegreeGateResult,
  EducationEntry,
  ExperienceEntry,
  LeadProfile,
  OutreachChannel,
  QualificationResult,
  QualificationTier
} from './types';

export const DEFAULT_TARGET_BANKS: readonly string[] = [
  'BDO',
  'BDO Unibank',
  'BPI',
  'Bank of the Philippine Islands',
  'Metrobank',
  'Metropolitan Bank',
  'UnionBank',
  'Security Bank',
  'RCBC',
  'Rizal Commercial Banking',
  'PNB',
  'Philippine National Bank',
  'LandBank',
  'Land Bank of the Philippines',
  'Chinabank',
  'China Banking Corporation',
  'EastWest Bank',
  'East West Banking',
  'PSBank',
  'Philippine Savings Bank',
  'DBP',
  'Development Bank of the Philippines',
  'Robinsons Bank',
  'Asia United Bank',
  'AUB',
  'Bank of Commerce',
  'Maybank',
  'HSBC',
  'Standard Chartered',
  'Citibank',
  'Citi',
  'GoTyme Bank',
  'Maya Bank',
  'SeaBank',
  'Tonik Bank',
  'Sterling Bank',
  'Philippine Veterans Bank',
  'PBCOM',
  'Philippine Bank of Communications',
  'CTBC Bank',
  'Equicom Savings Bank'
];

const BANK_GENERIC_COMPANY_PATTERNS: readonly RegExp[] = [
  /\bbank\b/i,
  /\bbanking\b/i,
  /\bunibank\b/i,
  /\bsavings bank\b/i,
  /\brural bank\b/i,
  /\bthrift bank\b/i,
  /\bbancassurance\b/i
];

const BANKING_ROLE_PATTERNS: readonly RegExp[] = [
  /\bbancassurance\b/i,
  /\brelationship manager\b/i,
  /\bpersonal banker\b/i,
  /\bbranch manager\b/i,
  /\bbranch officer\b/i,
  /\bbank teller\b/i,
  /\bteller\b/i,
  /\bloan officer\b/i,
  /\bcredit officer\b/i,
  /\bwealth manager\b/i,
  /\bprivate banker\b/i,
  /\bfinancial advisor\b/i,
  /\baccount officer\b/i,
  /\bnew accounts\b/i,
  /\bcustomer service assistant\b/i,
  /\bsales officer\b/i,
  /\barea sales manager\b/i
];

const CLIENT_FACING_SALES_PATTERNS: readonly RegExp[] = [
  /\bbancassurance\b/i,
  /\brelationship manager\b/i,
  /\bpersonal banker\b/i,
  /\bwealth\b/i,
  /\bprivate banker\b/i,
  /\bsales\b/i,
  /\baccount officer\b/i,
  /\bbranch manager\b/i,
  /\bbranch officer\b/i,
  /\bfinancial\b/i,
  /\bbusiness development\b/i,
  /\bclient\b/i,
  /\bcustomer\b/i,
  /\bloan\b/i,
  /\bteller\b/i
];

const BACHELOR_DEGREE_PATTERNS: readonly RegExp[] = [
  /\bbachelor\b/i,
  /\bb\.?\s*s\.?\b/i,
  /\bb\.?\s*a\.?\b/i,
  /\ba\.?\s*b\.?\b/i,
  /\bb\.?\s*b\.?\s*a\.?\b/i,
  /\bbsba\b/i,
  /\bbsa\b/i,
  /\bbsn\b/i,
  /\bbsit\b/i,
  /\bbscs\b/i,
  /\bbsme\b/i,
  /\bbsce\b/i,
  /\bbsee\b/i,
  /\bbsie\b/i,
  /\bbshm\b/i,
  /\bbstm\b/i,
  /\bbsed\b/i,
  /\bbeed\b/i,
  /\bbspsych\b/i,
  /\bbsfm\b/i,
  /\bbsmm\b/i,
  /\bbsma\b/i,
  /\bbsecon\b/i,
  /\bmaster\b/i,
  /\bm\.?\s*b\.?\s*a\.?\b/i,
  /\bm\.?\s*s\.?\b/i,
  /\bm\.?\s*a\.?\b/i,
  /\bph\.?\s*d\.?\b/i,
  /\bdoctorate\b/i,
  /\bjuris doctor\b/i
];

const NON_FOUR_YEAR_PATTERNS: readonly RegExp[] = [
  /\bhigh school\b/i,
  /\bsenior high\b/i,
  /\bvocational\b/i,
  /\btesda\b/i,
  /\bcertificate\b/i,
  /\bshort course\b/i,
  /\bassociate\b/i,
  /\bundergraduate\b/i
];

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function parseDurationToYears(durationText: string): number {
  const normalized = durationText.toLowerCase();
  const yearsMatch = normalized.match(/(\d+(?:\.\d+)?)\s*(?:yr|yrs|year|years)\b/);
  const monthsMatch = normalized.match(/(\d+(?:\.\d+)?)\s*(?:mo|mos|month|months)\b/);
  const years = yearsMatch?.[1] ? Number.parseFloat(yearsMatch[1]) : 0;
  const months = monthsMatch?.[1] ? Number.parseFloat(monthsMatch[1]) : 0;

  if (years > 0 || months > 0) {
    return Math.round((years + months / 12) * 10) / 10;
  }

  const yearSpanMatch = normalized.match(/\b(19\d{2}|20\d{2})\s*[-–to]+\s*(19\d{2}|20\d{2}|present|current)\b/);
  if (yearSpanMatch?.[1] && yearSpanMatch[2]) {
    const startYear = Number.parseInt(yearSpanMatch[1], 10);
    const endYear =
      yearSpanMatch[2] === 'present' || yearSpanMatch[2] === 'current'
        ? new Date().getFullYear()
        : Number.parseInt(yearSpanMatch[2], 10);
    if (endYear >= startYear) {
      return Math.max(0.5, endYear - startYear);
    }
  }

  return 0;
}

function matchesTargetBank(company: string, targetBanks: readonly string[]): boolean {
  const trimmed = company.trim();
  if (!trimmed) {
    return false;
  }
  for (const bank of targetBanks) {
    const cleanBank = bank.trim();
    if (!cleanBank) {
      continue;
    }
    const pattern = new RegExp(`\\b${escapeRegex(cleanBank)}\\b`, 'i');
    if (pattern.test(trimmed)) {
      return true;
    }
  }
  return BANK_GENERIC_COMPANY_PATTERNS.some((pattern) => pattern.test(trimmed));
}

function matchesBankingRole(title: string): boolean {
  return BANKING_ROLE_PATTERNS.some((pattern) => pattern.test(title));
}

function matchesClientFacingRole(title: string): boolean {
  return CLIENT_FACING_SALES_PATTERNS.some((pattern) => pattern.test(title));
}

export function evaluateBankGate(
  profile: LeadProfile,
  targetBanks: readonly string[]
): BankGateResult {
  const candidateExperiences: ExperienceEntry[] =
    profile.experiences.length > 0
      ? profile.experiences
      : profile.currentTitle || profile.currentCompany
        ? [
            {
              title: profile.currentTitle,
              company: profile.currentCompany,
              durationText: '',
              estimatedYears: 0,
              isCurrent: true
            }
          ]
        : [];

  let matchedBank = '';
  let matchedRole = '';
  let totalBankYears = 0;
  let isSalesOrClientFacing = false;
  let isCurrentBankEmployee = false;

  for (const exp of candidateExperiences) {
    const companyIsBank = matchesTargetBank(exp.company, targetBanks);
    const roleIsBanking = matchesBankingRole(exp.title);

    if (companyIsBank || roleIsBanking) {
      if (!matchedBank && exp.company.trim()) {
        matchedBank = exp.company.trim();
      }
      if (!matchedRole && exp.title.trim()) {
        matchedRole = exp.title.trim();
      }
      const years =
        exp.estimatedYears > 0 ? exp.estimatedYears : parseDurationToYears(exp.durationText);
      totalBankYears += Math.max(0, years);
      if (matchesClientFacingRole(exp.title)) {
        isSalesOrClientFacing = true;
      }
      if (exp.isCurrent) {
        isCurrentBankEmployee = true;
      }
    }
  }

  const headlineMatchesBank =
    matchesTargetBank(profile.headline, targetBanks) || matchesBankingRole(profile.headline);

  const passed = Boolean(matchedBank || matchedRole || headlineMatchesBank);
  if (passed && !matchedBank) {
    matchedBank = profile.currentCompany.trim() || 'Banking sector';
  }
  if (passed && !matchedRole) {
    matchedRole = profile.currentTitle.trim() || profile.headline.trim() || 'Banking role';
  }
  if (passed && !isSalesOrClientFacing && matchesClientFacingRole(profile.headline)) {
    isSalesOrClientFacing = true;
  }

  return {
    passed,
    matchedBank,
    matchedRole,
    totalBankYears: Math.round(totalBankYears * 10) / 10,
    isSalesOrClientFacing,
    isCurrentBankEmployee
  };
}

function isBachelorOrHigher(entry: EducationEntry): boolean {
  const combined = `${entry.degree} ${entry.fieldOfStudy}`.trim();
  if (!combined) {
    return false;
  }
  if (BACHELOR_DEGREE_PATTERNS.some((pattern) => pattern.test(combined))) {
    return true;
  }
  return false;
}

function isExplicitlyNonDegree(entry: EducationEntry): boolean {
  const combined = `${entry.degree} ${entry.fieldOfStudy} ${entry.school}`.trim();
  return NON_FOUR_YEAR_PATTERNS.some((pattern) => pattern.test(combined));
}

export function evaluateDegreeGate(profile: LeadProfile): DegreeGateResult {
  for (const edu of profile.education) {
    if (isBachelorOrHigher(edu)) {
      const degreeLabel = [edu.degree.trim(), edu.fieldOfStudy.trim()].filter(Boolean).join(' - ');
      return {
        status: 'verified',
        matchedDegree: degreeLabel || '4-Year Degree',
        matchedSchool: edu.school.trim()
      };
    }
  }

  if (!profile.educationSectionVisible || profile.education.length === 0) {
    return {
      status: 'needs_check',
      matchedDegree: '',
      matchedSchool: ''
    };
  }

  const hasUniversityWithoutDegreeText = profile.education.some(
    (edu) =>
      /\b(university|college|institute|polytechnic|ateneo|la salle|ust|feu|ue|pup|up)\b/i.test(
        edu.school
      ) && !isExplicitlyNonDegree(edu)
  );

  if (hasUniversityWithoutDegreeText) {
    const firstSchool = profile.education[0]?.school.trim() ?? '';
    return {
      status: 'needs_check',
      matchedDegree: '',
      matchedSchool: firstSchool
    };
  }

  return {
    status: 'missing',
    matchedDegree: '',
    matchedSchool: profile.education[0]?.school.trim() ?? ''
  };
}

export function recommendOutreachChannel(profile: LeadProfile): OutreachChannel {
  if (profile.connectionDegree === '1st') {
    return 'LinkedIn Message';
  }
  if (profile.openProfile) {
    return 'Free InMail';
  }
  if (profile.connectionDegree === '2nd') {
    return 'Connection Request';
  }
  return 'Paid InMail';
}

export function qualifyLead(
  profile: LeadProfile,
  targetBanks: readonly string[] = DEFAULT_TARGET_BANKS,
  targetLocations: readonly string[] = []
): QualificationResult {
  const bankGate = evaluateBankGate(profile, targetBanks);
  const degreeGate = evaluateDegreeGate(profile);
  const recommendedChannel = recommendOutreachChannel(profile);
  const reasons: string[] = [];

  let score = 0;

  if (bankGate.passed) {
    score += 20;
    if (bankGate.totalBankYears >= 1.5 && bankGate.totalBankYears <= 6) {
      score += 10;
      reasons.push(`Bank tenure in sweet spot (${bankGate.totalBankYears} yrs at ${bankGate.matchedBank})`);
    } else if (bankGate.totalBankYears > 6) {
      score += 7;
      reasons.push(`Experienced banker (${bankGate.totalBankYears} yrs at ${bankGate.matchedBank})`);
    } else if (bankGate.totalBankYears > 0) {
      score += 5;
      reasons.push(`Bank experience (${bankGate.totalBankYears} yrs at ${bankGate.matchedBank})`);
    } else {
      reasons.push(`Bank experience matched (${bankGate.matchedBank})`);
    }

    if (bankGate.isSalesOrClientFacing) {
      score += 25;
      reasons.push(`Client-facing or sales role (${bankGate.matchedRole})`);
    } else {
      score += 10;
      reasons.push(`Banking role (${bankGate.matchedRole})`);
    }
  } else {
    reasons.push('No banking experience detected');
  }

  if (degreeGate.status === 'verified') {
    score += 20;
    reasons.push(`4-year degree verified (${degreeGate.matchedDegree})`);
  } else if (degreeGate.status === 'needs_check') {
    score += 8;
    reasons.push('4-year degree needs manual check (education details incomplete)');
  } else {
    reasons.push('No 4-year degree found');
  }

  if (profile.openProfile) {
    score += 10;
    reasons.push('Open Profile (Free InMail available)');
  }

  if (profile.connectionDegree === '1st') {
    score += 5;
    reasons.push('1st-degree connection (direct message ready)');
  } else if (profile.connectionDegree === '2nd') {
    score += 3;
    reasons.push('2nd-degree connection (warm mutual network)');
  }

  if (profile.openToWorkSignal) {
    score += 6;
    reasons.push('Open to new opportunities signal');
  }

  if (targetLocations.length > 0 && profile.location.trim()) {
    const normalizedLoc = profile.location.toLowerCase();
    const locationMatched = targetLocations.some((loc) =>
      normalizedLoc.includes(loc.trim().toLowerCase())
    );
    if (locationMatched) {
      score += 4;
      reasons.push(`Matches target location (${profile.location})`);
    }
  } else if (profile.location.trim()) {
    score += 4;
  }

  const clampedScore = Math.max(0, Math.min(100, Math.round(score)));

  let tier: QualificationTier;
  let qualified: boolean;

  if (!bankGate.passed || degreeGate.status === 'missing') {
    tier = 'Disqualified';
    qualified = false;
  } else if (degreeGate.status === 'needs_check') {
    tier = 'Review';
    qualified = false;
  } else if (clampedScore >= 75) {
    tier = 'High';
    qualified = true;
  } else {
    tier = 'Medium';
    qualified = true;
  }

  return {
    qualified,
    bankGate,
    degreeGate,
    score: clampedScore,
    tier,
    reasons,
    recommendedChannel
  };
}
