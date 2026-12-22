import type {
  DailyQuotaLimits,
  DailyQuotaState,
  LeadProfile,
  OutreachChannel,
  PipelineStatus,
  QualificationResult,
  TrackedLead
} from './types';

export const DEFAULT_DAILY_LIMITS: DailyQuotaLimits = {
  maxConnectionRequestsPerDay: 20,
  maxMessagesAndInMailsPerDay: 25
};

export const PIPELINE_STATUSES: readonly PipelineStatus[] = [
  'New',
  'Qualified',
  'Message Sent',
  'InMail Sent',
  'Replied',
  'Interview Scheduled',
  'Recruited',
  'Not Interested'
];

export function normalizeLeadKey(profileUrl: string): string {
  const trimmed = profileUrl.trim();
  if (!trimmed) {
    return '';
  }

  if (/^(?:sales|in):[^/\s]+$/i.test(trimmed)) {
    return trimmed.toLowerCase();
  }

  try {
    const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://www.linkedin.com/${trimmed.replace(/^\/+/, '')}`);
    const cleanPath = parsed.pathname.replace(/\/+$/, '').toLowerCase();
    const salesLeadMatch = cleanPath.match(/\/sales\/(?:lead|people)\/([^/,]+)/i);
    if (salesLeadMatch?.[1]) {
      return `sales:${salesLeadMatch[1].toLowerCase()}`;
    }
    const publicInMatch = cleanPath.match(/\/in\/([^/,]+)/i);
    if (publicInMatch?.[1]) {
      return `in:${publicInMatch[1].toLowerCase()}`;
    }
    return cleanPath;
  } catch {
    return trimmed.toLowerCase().replace(/[?#].*$/, '').replace(/\/+$/, '');
  }
}

export function formatIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const [yearStr, monthStr, dayStr] = isoDate.split('-');
  const year = Number.parseInt(yearStr ?? '', 10);
  const month = Number.parseInt(monthStr ?? '', 10);
  const day = Number.parseInt(dayStr ?? '', 10);
  if (Number.isNaN(year) || Number.isNaN(month) || Number.isNaN(day)) {
    return isoDate;
  }
  const base = new Date(year, month - 1, day);
  base.setDate(base.getDate() + Math.max(0, Math.floor(days)));
  return formatIsoDate(base);
}

export function createQuotaStateForDate(dateKey: string): DailyQuotaState {
  return {
    dateKey,
    connectionRequestsSent: 0,
    messagesAndInMailsSent: 0
  };
}

export function normalizeQuotaForDate(state: DailyQuotaState, todayKey: string): DailyQuotaState {
  if (state.dateKey !== todayKey) {
    return createQuotaStateForDate(todayKey);
  }
  return {
    dateKey: state.dateKey,
    connectionRequestsSent: Math.max(0, state.connectionRequestsSent),
    messagesAndInMailsSent: Math.max(0, state.messagesAndInMailsSent)
  };
}

export function canSendOutreach(
  state: DailyQuotaState,
  limits: DailyQuotaLimits,
  channel: OutreachChannel,
  todayKey: string
): boolean {
  const current = normalizeQuotaForDate(state, todayKey);
  if (channel === 'Connection Request') {
    return current.connectionRequestsSent < limits.maxConnectionRequestsPerDay;
  }
  return current.messagesAndInMailsSent < limits.maxMessagesAndInMailsPerDay;
}

export function recordOutreachSent(
  state: DailyQuotaState,
  limits: DailyQuotaLimits,
  channel: OutreachChannel,
  todayKey: string
): { nextState: DailyQuotaState; allowed: boolean } {
  const current = normalizeQuotaForDate(state, todayKey);
  if (!canSendOutreach(current, limits, channel, todayKey)) {
    return { nextState: current, allowed: false };
  }

  if (channel === 'Connection Request') {
    return {
      allowed: true,
      nextState: {
        ...current,
        connectionRequestsSent: current.connectionRequestsSent + 1
      }
    };
  }

  return {
    allowed: true,
    nextState: {
      ...current,
      messagesAndInMailsSent: current.messagesAndInMailsSent + 1
    }
  };
}

export function buildTrackedLead(
  profile: LeadProfile,
  qualification: QualificationResult,
  options: {
    status: PipelineStatus;
    channel: OutreachChannel;
    todayKey: string;
    followUpDays: number;
    notes: string;
    existing?: TrackedLead;
  }
): TrackedLead {
  const leadKey = normalizeLeadKey(profile.profileUrl);
  const isOutreachSent =
    options.status === 'Message Sent' || options.status === 'InMail Sent';
  const lastContacted = isOutreachSent
    ? options.todayKey
    : options.existing?.lastContacted ?? '';
  const nextFollowUp = isOutreachSent
    ? addDaysToIsoDate(options.todayKey, options.followUpDays)
    : options.status === 'Recruited' || options.status === 'Not Interested'
      ? ''
      : options.existing?.nextFollowUp ?? '';

  const degreeLabel =
    qualification.degreeGate.status === 'verified'
      ? qualification.degreeGate.matchedDegree || 'Verified'
      : qualification.degreeGate.status === 'needs_check'
        ? 'Needs Check'
        : 'Missing';

  return {
    leadKey,
    dateAdded: options.existing?.dateAdded || options.todayKey,
    fullName: profile.fullName.trim(),
    currentRole: profile.currentTitle.trim() || qualification.bankGate.matchedRole,
    bankCompany: qualification.bankGate.matchedBank || profile.currentCompany.trim(),
    yearsInBank: qualification.bankGate.totalBankYears,
    degreeStatus: degreeLabel,
    school: qualification.degreeGate.matchedSchool,
    score: qualification.score,
    tier: qualification.tier,
    qualificationNotes: qualification.reasons.join('; '),
    openProfile: profile.openProfile,
    outreachChannel: options.channel,
    status: options.status,
    lastContacted,
    nextFollowUp,
    profileUrl: profile.profileUrl.trim(),
    notes: options.notes.trim()
  };
}

export function upsertTrackedLead(leads: readonly TrackedLead[], incoming: TrackedLead): TrackedLead[] {
  const normalizedIncomingKey = normalizeLeadKey(incoming.leadKey || incoming.profileUrl);
  const sanitizedIncoming: TrackedLead = { ...incoming, leadKey: normalizedIncomingKey };
  const result: TrackedLead[] = [];
  let replaced = false;

  for (const existing of leads) {
    const existingKey = normalizeLeadKey(existing.leadKey || existing.profileUrl);
    if (existingKey === normalizedIncomingKey && normalizedIncomingKey !== '') {
      if (!replaced) {
        result.push(sanitizedIncoming);
        replaced = true;
      }
    } else {
      result.push(existing);
    }
  }

  if (!replaced) {
    result.unshift(sanitizedIncoming);
  }

  return result;
}

export function getDueFollowUps(leads: readonly TrackedLead[], todayKey: string): TrackedLead[] {
  return leads
    .filter((lead) => {
      if (!lead.nextFollowUp) {
        return false;
      }
      if (lead.status === 'Recruited' || lead.status === 'Not Interested') {
        return false;
      }
      return lead.nextFollowUp <= todayKey;
    })
    .sort((a, b) => a.nextFollowUp.localeCompare(b.nextFollowUp));
}

export function exportLeadsToCsv(leads: readonly TrackedLead[]): string {
  const headers = [
    'Lead ID',
    'Date Added',
    'Full Name',
    'Current Role',
    'Bank / Company',
    'Years in Bank',
    '4-Year Degree',
    'School',
    'Score',
    'Tier',
    'Qualification Notes',
    'Open Profile',
    'Outreach Channel',
    'Status',
    'Last Contacted',
    'Next Follow-Up',
    'Profile URL',
    'Notes'
  ];

  const escapeCell = (value: string | number | boolean): string => {
    const str = String(value);
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = leads.map((lead) =>
    [
      lead.leadKey,
      lead.dateAdded,
      lead.fullName,
      lead.currentRole,
      lead.bankCompany,
      lead.yearsInBank,
      lead.degreeStatus,
      lead.school,
      lead.score,
      lead.tier,
      lead.qualificationNotes,
      lead.openProfile ? 'Yes' : 'No',
      lead.outreachChannel,
      lead.status,
      lead.lastContacted,
      lead.nextFollowUp,
      lead.profileUrl,
      lead.notes
    ]
      .map(escapeCell)
      .join(',')
  );

  return [headers.join(','), ...rows].join('\r\n');
}
