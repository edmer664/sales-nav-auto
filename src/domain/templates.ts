import type { LeadProfile, OutreachTemplate, QualificationResult } from './types';

export const CONNECTION_REQUEST_MAX_CHARS = 300;

export const DEFAULT_TEMPLATES: OutreachTemplate[] = [
  {
    id: 'free-inmail-bancassurance',
    name: 'Bancassurance Opportunity (InMail)',
    channel: 'Free InMail',
    subject: 'Your banking background at {{bankName}}',
    body: 'Hi {{firstName}},\n\nI came across your profile and noticed your experience as {{role}} at {{bankName}}. Professionals with your banking background often transition very well into financial advisory and agency leadership with {{agencyName}}.\n\nWe are expanding our team and looking for degree-holding banking professionals who want higher income potential and flexible career growth. Would you be open to a quick 15-minute chat this week to explore if this fits your goals?\n\nBest,\n{{recruiterName}}'
  },
  {
    id: 'connection-request-bank',
    name: 'Connection Request (300 chars)',
    channel: 'Connection Request',
    subject: '',
    maxBodyChars: CONNECTION_REQUEST_MAX_CHARS,
    body: 'Hi {{firstName}}, I saw your banking experience at {{bankName}} and would love to connect. I recruit former and current bankers into high-growth advisory roles at {{agencyName}} and would be glad to share how others made the move.'
  },
  {
    id: 'direct-message-1st',
    name: 'Direct Message (1st Connection)',
    channel: 'LinkedIn Message',
    subject: '',
    body: 'Hi {{firstName}}, thanks for connecting! Seeing your work as {{role}} at {{bankName}}, I wanted to reach out directly. Many bankers we work with at {{agencyName}} enjoy leveraging their client skills for uncapped income and flexible scheduling.\n\nOpen to a brief coffee or Zoom chat this week so I can share the details?'
  },
  {
    id: 'follow-up-1',
    name: 'Follow-Up #1 (Day 3)',
    channel: 'LinkedIn Message',
    subject: 'Quick follow-up, {{firstName}}',
    body: 'Hi {{firstName}}, just bumping this up in case it got buried during a busy week at {{bankName}}. Happy to send over a quick 2-minute overview of the {{agencyName}} opportunity if you prefer reading before hopping on a call.'
  },
  {
    id: 'follow-up-2',
    name: 'Follow-Up #2 (Day 7)',
    channel: 'LinkedIn Message',
    subject: 'Should I close the loop, {{firstName}}?',
    body: 'Hi {{firstName}}, I know schedules get packed. If now is not the right time to explore a move outside traditional banking, no worries at all—just let me know and I will keep you in mind for future openings at {{agencyName}}.'
  }
];

export interface RenderedDraft {
  subject: string;
  body: string;
  wasTruncated: boolean;
}

export interface TemplateContext {
  profile: LeadProfile;
  qualification: QualificationResult;
  recruiterName: string;
  agencyName: string;
}

function resolveFirstName(profile: LeadProfile): string {
  const direct = profile.firstName.trim();
  if (direct) {
    return direct;
  }
  const fromFull = profile.fullName.trim().split(/\s+/)[0];
  return fromFull || 'there';
}

function replaceVariables(template: string, variables: Record<string, string>): string {
  const substituted = template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
    const value = variables[key];
    return value !== undefined ? value : '';
  });
  return substituted.replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

export function clampMessageLength(text: string, maxChars: number): { text: string; truncated: boolean } {
  if (maxChars <= 0) {
    return { text: '', truncated: text.length > 0 };
  }
  if (text.length <= maxChars) {
    return { text, truncated: false };
  }
  if (maxChars <= 3) {
    return { text: text.slice(0, maxChars), truncated: true };
  }
  const slice = text.slice(0, maxChars - 3).trimEnd();
  return { text: `${slice}...`, truncated: true };
}

export function renderOutreachTemplate(
  template: OutreachTemplate,
  context: TemplateContext
): RenderedDraft {
  const bankName =
    context.qualification.bankGate.matchedBank ||
    context.profile.currentCompany.trim() ||
    'your bank';
  const role =
    context.qualification.bankGate.matchedRole ||
    context.profile.currentTitle.trim() ||
    'a banking professional';
  const yearsInBank =
    context.qualification.bankGate.totalBankYears > 0
      ? `${context.qualification.bankGate.totalBankYears} years`
      : 'your years';
  const degree = context.qualification.degreeGate.matchedDegree || 'your degree';
  const school = context.qualification.degreeGate.matchedSchool || 'your university';

  const variables: Record<string, string> = {
    firstName: resolveFirstName(context.profile),
    fullName: context.profile.fullName.trim() || 'there',
    bankName,
    role,
    yearsInBank,
    degree,
    school,
    recruiterName: context.recruiterName.trim() || 'Pru Life Recruiting Team',
    agencyName: context.agencyName.trim() || 'Pru Life UK'
  };

  const renderedSubject = replaceVariables(template.subject, variables);
  const renderedBody = replaceVariables(template.body, variables);

  const effectiveLimit =
    template.channel === 'Connection Request'
      ? Math.min(template.maxBodyChars ?? CONNECTION_REQUEST_MAX_CHARS, CONNECTION_REQUEST_MAX_CHARS)
      : template.maxBodyChars;

  if (effectiveLimit !== undefined) {
    const clamped = clampMessageLength(renderedBody, effectiveLimit);
    return {
      subject: renderedSubject,
      body: clamped.text,
      wasTruncated: clamped.truncated
    };
  }

  return {
    subject: renderedSubject,
    body: renderedBody,
    wasTruncated: false
  };
}
