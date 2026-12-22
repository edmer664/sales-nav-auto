import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DAILY_LIMITS,
  addDaysToIsoDate,
  buildTrackedLead,
  canSendOutreach,
  createQuotaStateForDate,
  exportLeadsToCsv,
  getDueFollowUps,
  normalizeLeadKey,
  recordOutreachSent,
  upsertTrackedLead
} from '../src/domain/pipeline';
import {
  DEFAULT_TARGET_BANKS,
  parseDurationToYears,
  qualifyLead
} from '../src/domain/qualifier';
import {
  CONNECTION_REQUEST_MAX_CHARS,
  DEFAULT_TEMPLATES,
  renderOutreachTemplate
} from '../src/domain/templates';
import type {
  ConnectionDegree,
  EducationEntry,
  ExperienceEntry,
  LeadProfile,
  OutreachChannel,
  PipelineStatus,
  TrackedLead
} from '../src/domain/types';

const connectionDegreeArb: fc.Arbitrary<ConnectionDegree> = fc.constantFrom(
  '1st',
  '2nd',
  '3rd',
  'unknown'
);

const experienceArb: fc.Arbitrary<ExperienceEntry> = fc.record({
  title: fc.oneof(
    fc.constantFrom(
      'Relationship Manager',
      'Bancassurance Sales Officer',
      'Bank Teller',
      'Branch Manager',
      'Software Engineer',
      'Graphic Designer',
      'Loan Officer'
    ),
    fc.string({ maxLength: 40 })
  ),
  company: fc.oneof(
    fc.constantFrom(
      'BDO Unibank',
      'BPI',
      'Metrobank',
      'Security Bank',
      'UnionBank',
      'Acme Logistics',
      'Local Cafe'
    ),
    fc.string({ maxLength: 40 })
  ),
  durationText: fc.constantFrom('2 yrs 6 mos', '4 yrs', '6 mos', '2021 - Present', ''),
  estimatedYears: fc.double({ min: 0, max: 20, noNaN: true }),
  isCurrent: fc.boolean()
});

const educationArb: fc.Arbitrary<EducationEntry> = fc.record({
  school: fc.constantFrom(
    'De La Salle University',
    'University of Santo Tomas',
    'Ateneo de Manila University',
    'Polytechnic University of the Philippines',
    'Manila Science High School',
    ''
  ),
  degree: fc.oneof(
    fc.constantFrom(
      'Bachelor of Science',
      'BSBA',
      'BS Accountancy',
      'BA Economics',
      'High School Diploma',
      'TESDA Vocational Certificate',
      ''
    ),
    fc.string({ maxLength: 30 })
  ),
  fieldOfStudy: fc.constantFrom('Business Administration', 'Finance', 'Accountancy', ''),
  yearsText: fc.constantFrom('2015 - 2019', '2018 - 2022', '')
});

const leadProfileArb: fc.Arbitrary<LeadProfile> = fc.record({
  profileUrl: fc
    .stringMatching(/^[a-zA-Z0-9_-]{6,20}$/)
    .map((id) => `https://www.linkedin.com/sales/lead/${id},NAME_SEARCH,abc`),
  fullName: fc.string({ minLength: 1, maxLength: 50 }),
  firstName: fc.string({ maxLength: 25 }),
  headline: fc.string({ maxLength: 80 }),
  location: fc.constantFrom('Metro Manila, Philippines', 'Makati, Philippines', 'Cebu', ''),
  currentTitle: fc.string({ maxLength: 40 }),
  currentCompany: fc.string({ maxLength: 40 }),
  connectionDegree: connectionDegreeArb,
  openProfile: fc.boolean(),
  openToWorkSignal: fc.boolean(),
  experiences: fc.array(experienceArb, { maxLength: 4 }),
  education: fc.array(educationArb, { maxLength: 3 }),
  educationSectionVisible: fc.boolean()
});

describe('Formal Verification: Qualification & Scoring Invariants', () => {
  it('enforces strict hard-gate soundness and tier classification for all profiles', () => {
    fc.assert(
      fc.property(leadProfileArb, (profile) => {
        const result = qualifyLead(profile, DEFAULT_TARGET_BANKS, ['Philippines', 'Metro Manila']);

        expect(result.score).toBeGreaterThanOrEqual(0);
        expect(result.score).toBeLessThanOrEqual(100);
        expect(Number.isInteger(result.score)).toBe(true);

        if (result.qualified) {
          expect(result.bankGate.passed).toBe(true);
          expect(result.degreeGate.status).toBe('verified');
          expect(['High', 'Medium']).toContain(result.tier);
        } else {
          expect(['Review', 'Disqualified']).toContain(result.tier);
        }

        if (result.tier === 'Review') {
          expect(result.bankGate.passed).toBe(true);
          expect(result.degreeGate.status).toBe('needs_check');
        }

        if (result.tier === 'Disqualified') {
          expect(!result.bankGate.passed || result.degreeGate.status === 'missing').toBe(true);
        }
      }),
      { numRuns: 300 }
    );
  });

  it('guarantees score monotonicity for Open Profile and verified 4-year degree', () => {
    fc.assert(
      fc.property(leadProfileArb, (profile) => {
        const withoutOpen = qualifyLead({ ...profile, openProfile: false }, DEFAULT_TARGET_BANKS);
        const withOpen = qualifyLead({ ...profile, openProfile: true }, DEFAULT_TARGET_BANKS);
        expect(withOpen.score).toBeGreaterThanOrEqual(withoutOpen.score);

        const withoutDegree = qualifyLead(
          { ...profile, education: [], educationSectionVisible: true },
          DEFAULT_TARGET_BANKS
        );
        const withDegree = qualifyLead(
          {
            ...profile,
            education: [
              {
                school: 'University of the Philippines',
                degree: 'Bachelor of Science',
                fieldOfStudy: 'Business Administration',
                yearsText: '2016 - 2020'
              }
            ],
            educationSectionVisible: true
          },
          DEFAULT_TARGET_BANKS
        );
        expect(withDegree.score).toBeGreaterThanOrEqual(withoutDegree.score);
      }),
      { numRuns: 200 }
    );
  });

  it('correctly qualifies a realistic Philippine bancassurance candidate as High tier', () => {
    const candidate: LeadProfile = {
      profileUrl: 'https://www.linkedin.com/sales/lead/ACwAAA12345,NAME_SEARCH,xyz',
      fullName: 'Maria Santos',
      firstName: 'Maria',
      headline: 'Relationship Manager at BDO Unibank',
      location: 'Makati, Metro Manila, Philippines',
      currentTitle: 'Relationship Manager',
      currentCompany: 'BDO Unibank',
      connectionDegree: '2nd',
      openProfile: true,
      openToWorkSignal: false,
      experiences: [
        {
          title: 'Relationship Manager',
          company: 'BDO Unibank',
          durationText: '3 yrs 4 mos',
          estimatedYears: parseDurationToYears('3 yrs 4 mos'),
          isCurrent: true
        }
      ],
      education: [
        {
          school: 'De La Salle University',
          degree: 'BS Business Administration',
          fieldOfStudy: 'Financial Management',
          yearsText: '2015 - 2019'
        }
      ],
      educationSectionVisible: true
    };

    const result = qualifyLead(candidate, DEFAULT_TARGET_BANKS, ['Metro Manila', 'Philippines']);
    expect(result.qualified).toBe(true);
    expect(result.bankGate.passed).toBe(true);
    expect(result.degreeGate.status).toBe('verified');
    expect(result.tier).toBe('High');
    expect(result.recommendedChannel).toBe('Free InMail');
    expect(result.score).toBeGreaterThanOrEqual(85);
  });
});

describe('Formal Verification: Template Safety Contracts', () => {
  it('never leaks raw {{placeholder}} tokens and strictly bounds Connection Requests to 300 chars', () => {
    fc.assert(
      fc.property(
        leadProfileArb,
        fc.string({ maxLength: 40 }),
        fc.string({ maxLength: 40 }),
        (profile, recruiterName, agencyName) => {
          const qualification = qualifyLead(profile, DEFAULT_TARGET_BANKS);
          for (const template of DEFAULT_TEMPLATES) {
            const rendered = renderOutreachTemplate(template, {
              profile,
              qualification,
              recruiterName,
              agencyName
            });

            expect(rendered.subject).not.toMatch(/\{\{.*\}\}/);
            expect(rendered.body).not.toMatch(/\{\{.*\}\}/);

            if (template.channel === 'Connection Request') {
              expect(rendered.body.length).toBeLessThanOrEqual(CONNECTION_REQUEST_MAX_CHARS);
            }
          }
        }
      ),
      { numRuns: 200 }
    );
  });
});

describe('Formal Verification: Pipeline State Machine, Deduplication & Daily Caps', () => {
  it('ensures normalizeLeadKey is idempotent across Sales Navigator and LinkedIn URLs', () => {
    fc.assert(
      fc.property(
        fc.stringMatching(/^[a-zA-Z0-9_-]{5,25}$/),
        fc.constantFrom('/sales/lead/', '/sales/people/', '/in/'),
        (slug, prefix) => {
          const url = `https://www.linkedin.com${prefix}${slug},OUT_OF_NETWORK,abc?trk=test`;
          const first = normalizeLeadKey(url);
          const second = normalizeLeadKey(first);
          expect(first.length).toBeGreaterThan(0);
          expect(second).toBe(first);
        }
      ),
      { numRuns: 200 }
    );
  });

  it('guarantees upsertTrackedLead never introduces duplicate leadKeys', () => {
    fc.assert(
      fc.property(fc.array(leadProfileArb, { minLength: 1, maxLength: 15 }), (profiles) => {
        let store: TrackedLead[] = [];
        for (const profile of profiles) {
          const qualification = qualifyLead(profile, DEFAULT_TARGET_BANKS);
          const lead = buildTrackedLead(profile, qualification, {
            status: 'Message Sent',
            channel: 'LinkedIn Message',
            todayKey: '2026-12-22',
            followUpDays: 3,
            notes: ''
          });
          store = upsertTrackedLead(store, lead);
          store = upsertTrackedLead(store, { ...lead, status: 'Replied' });
        }

        const keys = store.map((item) => item.leadKey);
        expect(new Set(keys).size).toBe(keys.length);
      }),
      { numRuns: 100 }
    );
  });

  it('strictly enforces daily safety caps and resets cleanly on new date', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.constantFrom<OutreachChannel>(
            'Connection Request',
            'LinkedIn Message',
            'Free InMail',
            'Paid InMail'
          ),
          { minLength: 1, maxLength: 80 }
        ),
        (channels) => {
          let quota = createQuotaStateForDate('2026-12-22');
          for (const channel of channels) {
            const result = recordOutreachSent(quota, DEFAULT_DAILY_LIMITS, channel, '2026-12-22');
            quota = result.nextState;
            expect(quota.connectionRequestsSent).toBeLessThanOrEqual(
              DEFAULT_DAILY_LIMITS.maxConnectionRequestsPerDay
            );
            expect(quota.messagesAndInMailsSent).toBeLessThanOrEqual(
              DEFAULT_DAILY_LIMITS.maxMessagesAndInMailsPerDay
            );
          }

          const nextDay = addDaysToIsoDate('2026-12-22', 1);
          expect(canSendOutreach(quota, DEFAULT_DAILY_LIMITS, 'Connection Request', nextDay)).toBe(
            true
          );
          expect(canSendOutreach(quota, DEFAULT_DAILY_LIMITS, 'Free InMail', nextDay)).toBe(true);
        }
      ),
      { numRuns: 150 }
    );
  });

  it('filters due follow-ups accurately and excludes closed statuses', () => {
    const statuses: PipelineStatus[] = [
      'Message Sent',
      'InMail Sent',
      'Recruited',
      'Not Interested'
    ];
    const leads: TrackedLead[] = statuses.map((status, idx) => ({
      leadKey: `sales:lead-${idx}`,
      dateAdded: '2026-12-18',
      fullName: `Candidate ${idx}`,
      currentRole: 'Relationship Manager',
      bankCompany: 'BPI',
      yearsInBank: 3,
      degreeStatus: 'BSBA',
      school: 'UST',
      score: 85,
      tier: 'High',
      qualificationNotes: '',
      openProfile: true,
      outreachChannel: 'Free InMail',
      status,
      lastContacted: '2026-12-18',
      nextFollowUp: '2026-12-21',
      profileUrl: `https://www.linkedin.com/sales/lead/lead-${idx}`,
      notes: ''
    }));

    const due = getDueFollowUps(leads, '2026-12-22');
    expect(due.map((l) => l.status)).toEqual(['Message Sent', 'InMail Sent']);

    const csv = exportLeadsToCsv(leads);
    const lines = csv.split('\r\n');
    expect(lines.length).toBe(leads.length + 1);
  });
});
