import { DEFAULT_DAILY_LIMITS, createQuotaStateForDate, formatIsoDate } from '../domain/pipeline';
import { DEFAULT_TARGET_BANKS } from '../domain/qualifier';
import { DEFAULT_TEMPLATES } from '../domain/templates';
import type { DailyQuotaState, ExtensionSettings, TrackedLead } from '../domain/types';

const STORAGE_KEYS = {
  SETTINGS: 'copilot_settings_v1',
  LEADS: 'copilot_tracked_leads_v1',
  QUOTA: 'copilot_daily_quota_v1'
} as const;

export function createDefaultSettings(): ExtensionSettings {
  return {
    appsScriptUrl: '',
    syncSecret: '',
    targetBanks: [...DEFAULT_TARGET_BANKS],
    targetLocations: ['Philippines', 'Metro Manila', 'Makati', 'Taguig', 'Quezon City', 'Cebu'],
    recruiterName: '',
    agencyName: 'Pru Life UK',
    followUpDays: 3,
    dailyLimits: { ...DEFAULT_DAILY_LIMITS },
    templates: DEFAULT_TEMPLATES.map((tpl) => ({ ...tpl }))
  };
}

export async function loadSettings(): Promise<ExtensionSettings> {
  const defaults = createDefaultSettings();
  const stored = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  const raw = stored[STORAGE_KEYS.SETTINGS] as Partial<ExtensionSettings> | undefined;
  if (!raw) {
    return defaults;
  }
  return {
    ...defaults,
    ...raw,
    dailyLimits: {
      ...defaults.dailyLimits,
      ...(raw.dailyLimits ?? {})
    },
    targetBanks:
      Array.isArray(raw.targetBanks) && raw.targetBanks.length > 0
        ? raw.targetBanks
        : defaults.targetBanks,
    targetLocations:
      Array.isArray(raw.targetLocations) ? raw.targetLocations : defaults.targetLocations,
    templates:
      Array.isArray(raw.templates) && raw.templates.length > 0
        ? raw.templates
        : defaults.templates
  };
}

export async function saveSettings(settings: ExtensionSettings): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: settings });
}

export async function loadTrackedLeads(): Promise<TrackedLead[]> {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.LEADS);
  const raw = stored[STORAGE_KEYS.LEADS];
  return Array.isArray(raw) ? (raw as TrackedLead[]) : [];
}

export async function saveTrackedLeads(leads: TrackedLead[]): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.LEADS]: leads });
}

export async function loadDailyQuota(): Promise<DailyQuotaState> {
  const todayKey = formatIsoDate(new Date());
  const stored = await chrome.storage.local.get(STORAGE_KEYS.QUOTA);
  const raw = stored[STORAGE_KEYS.QUOTA] as DailyQuotaState | undefined;
  if (!raw || raw.dateKey !== todayKey) {
    return createQuotaStateForDate(todayKey);
  }
  return raw;
}

export async function saveDailyQuota(state: DailyQuotaState): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.QUOTA]: state });
}
