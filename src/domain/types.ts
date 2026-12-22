export type ConnectionDegree = '1st' | '2nd' | '3rd' | 'unknown';

export type DegreeGateStatus = 'verified' | 'missing' | 'needs_check';

export type QualificationTier = 'High' | 'Medium' | 'Review' | 'Disqualified';

export type OutreachChannel = 'LinkedIn Message' | 'Free InMail' | 'Paid InMail' | 'Connection Request';

export type PipelineStatus =
  | 'New'
  | 'Qualified'
  | 'Message Sent'
  | 'InMail Sent'
  | 'Replied'
  | 'Interview Scheduled'
  | 'Recruited'
  | 'Not Interested';

export interface ExperienceEntry {
  title: string;
  company: string;
  durationText: string;
  estimatedYears: number;
  isCurrent: boolean;
}

export interface EducationEntry {
  school: string;
  degree: string;
  fieldOfStudy: string;
  yearsText: string;
}

export interface LeadProfile {
  profileUrl: string;
  fullName: string;
  firstName: string;
  headline: string;
  location: string;
  currentTitle: string;
  currentCompany: string;
  connectionDegree: ConnectionDegree;
  openProfile: boolean;
  openToWorkSignal: boolean;
  experiences: ExperienceEntry[];
  education: EducationEntry[];
  educationSectionVisible: boolean;
}

export interface SearchResultCard {
  profileUrl: string;
  fullName: string;
  firstName: string;
  currentTitle: string;
  currentCompany: string;
  location: string;
  connectionDegree: ConnectionDegree;
  openProfile: boolean;
}

export interface BankGateResult {
  passed: boolean;
  matchedBank: string;
  matchedRole: string;
  totalBankYears: number;
  isSalesOrClientFacing: boolean;
  isCurrentBankEmployee: boolean;
}

export interface DegreeGateResult {
  status: DegreeGateStatus;
  matchedDegree: string;
  matchedSchool: string;
}

export interface QualificationResult {
  qualified: boolean;
  bankGate: BankGateResult;
  degreeGate: DegreeGateResult;
  score: number;
  tier: QualificationTier;
  reasons: string[];
  recommendedChannel: OutreachChannel;
}

export interface TrackedLead {
  leadKey: string;
  dateAdded: string;
  fullName: string;
  currentRole: string;
  bankCompany: string;
  yearsInBank: number;
  degreeStatus: string;
  school: string;
  score: number;
  tier: QualificationTier;
  qualificationNotes: string;
  openProfile: boolean;
  outreachChannel: OutreachChannel;
  status: PipelineStatus;
  lastContacted: string;
  nextFollowUp: string;
  profileUrl: string;
  notes: string;
}

export interface OutreachTemplate {
  id: string;
  name: string;
  channel: OutreachChannel;
  subject: string;
  body: string;
  maxBodyChars?: number;
}

export interface DailyQuotaState {
  dateKey: string;
  connectionRequestsSent: number;
  messagesAndInMailsSent: number;
}

export interface DailyQuotaLimits {
  maxConnectionRequestsPerDay: number;
  maxMessagesAndInMailsPerDay: number;
}

export interface ExtensionSettings {
  appsScriptUrl: string;
  syncSecret: string;
  targetBanks: string[];
  targetLocations: string[];
  recruiterName: string;
  agencyName: string;
  followUpDays: number;
  dailyLimits: DailyQuotaLimits;
  templates: OutreachTemplate[];
}

export interface SearchPreset {
  id: string;
  title: string;
  summary: string;
  booleanKeywords: string;
  recommendedFilters: string[];
}

export type PageScanResult =
  | { pageType: 'profile'; profile: LeadProfile }
  | { pageType: 'search'; results: SearchResultCard[] }
  | { pageType: 'unsupported'; url: string };
