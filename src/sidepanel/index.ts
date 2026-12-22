import {
  PIPELINE_STATUSES,
  buildTrackedLead,
  canSendOutreach,
  exportLeadsToCsv,
  formatIsoDate,
  getDueFollowUps,
  normalizeLeadKey,
  normalizeQuotaForDate,
  recordOutreachSent,
  upsertTrackedLead
} from '../domain/pipeline';
import { qualifyLead } from '../domain/qualifier';
import { DEFAULT_SEARCH_PRESETS } from '../domain/searchPresets';
import { CONNECTION_REQUEST_MAX_CHARS, renderOutreachTemplate } from '../domain/templates';
import type {
  DailyQuotaState,
  ExtensionSettings,
  LeadProfile,
  OutreachChannel,
  PageScanResult,
  PipelineStatus,
  QualificationResult,
  SearchResultCard,
  TrackedLead
} from '../domain/types';
import type {
  BackgroundRequest,
  BackgroundResponse,
  ContentRequest,
  ContentResponse,
  RuntimeBroadcast
} from '../shared/messages';
import {
  createDefaultSettings,
  loadDailyQuota,
  loadSettings,
  loadTrackedLeads,
  saveDailyQuota,
  saveSettings,
  saveTrackedLeads
} from '../shared/storage';

type TabId = 'lead' | 'followups' | 'presets' | 'settings';

interface AppState {
  activeTab: TabId;
  settings: ExtensionSettings;
  trackedLeads: TrackedLead[];
  quota: DailyQuotaState;
  currentScan: PageScanResult | null;
  selectedTemplateId: string;
  draftSubject: string;
  draftBody: string;
  draftChannel: OutreachChannel;
  draftNotes: string;
  followUpFilter: 'due' | 'all';
}

const state: AppState = {
  activeTab: 'lead',
  settings: createDefaultSettings(),
  trackedLeads: [],
  quota: { dateKey: formatIsoDate(new Date()), connectionRequestsSent: 0, messagesAndInMailsSent: 0 },
  currentScan: null,
  selectedTemplateId: '',
  draftSubject: '',
  draftBody: '',
  draftChannel: 'Free InMail',
  draftNotes: '',
  followUpFilter: 'due'
};

let toastTimer: number | undefined;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(message: string, variant: 'info' | 'success' | 'error' = 'info'): void {
  const el = document.getElementById('toast');
  if (!el) {
    return;
  }
  el.textContent = message;
  el.className = `toast ${variant === 'success' ? 'is-success' : variant === 'error' ? 'is-error' : ''}`;
  el.hidden = false;
  if (toastTimer !== undefined) {
    window.clearTimeout(toastTimer);
  }
  toastTimer = window.setTimeout(() => {
    el.hidden = true;
  }, 4000);
}

async function getActiveTab(): Promise<chrome.tabs.Tab | undefined> {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0];
}

async function sendToActiveTab(message: ContentRequest): Promise<ContentResponse> {
  const tab = await getActiveTab();
  if (!tab?.id) {
    return { ok: false, error: 'No active browser tab found.' };
  }
  try {
    return (await chrome.tabs.sendMessage(tab.id, message)) as ContentResponse;
  } catch {
    return {
      ok: false,
      error: 'Open a LinkedIn Sales Navigator page and refresh it once to connect the extension.'
    };
  }
}

async function sendToBackground(message: BackgroundRequest): Promise<BackgroundResponse> {
  return (await chrome.runtime.sendMessage(message)) as BackgroundResponse;
}

function findTrackedLead(profileUrl: string): TrackedLead | undefined {
  const key = normalizeLeadKey(profileUrl);
  if (!key) {
    return undefined;
  }
  return state.trackedLeads.find(
    (lead) => normalizeLeadKey(lead.leadKey || lead.profileUrl) === key
  );
}

function selectBestTemplateId(qualification: QualificationResult): string {
  const matching = state.settings.templates.find(
    (tpl) => tpl.channel === qualification.recommendedChannel
  );
  return matching?.id ?? state.settings.templates[0]?.id ?? '';
}

function applyTemplateToDraft(profile: LeadProfile, qualification: QualificationResult, templateId: string): void {
  const template =
    state.settings.templates.find((tpl) => tpl.id === templateId) ?? state.settings.templates[0];
  if (!template) {
    return;
  }
  const rendered = renderOutreachTemplate(template, {
    profile,
    qualification,
    recruiterName: state.settings.recruiterName,
    agencyName: state.settings.agencyName
  });
  state.selectedTemplateId = template.id;
  state.draftChannel = template.channel;
  state.draftSubject = rendered.subject;
  state.draftBody = rendered.body;
}

function renderQuotaStrip(): void {
  const container = document.getElementById('quota-bar');
  const countBadge = document.getElementById('followup-count');
  const todayKey = formatIsoDate(new Date());
  state.quota = normalizeQuotaForDate(state.quota, todayKey);

  if (container) {
    const connNearLimit =
      state.quota.connectionRequestsSent >= state.settings.dailyLimits.maxConnectionRequestsPerDay;
    const msgNearLimit =
      state.quota.messagesAndInMailsSent >= state.settings.dailyLimits.maxMessagesAndInMailsPerDay;

    container.innerHTML = `
      <span class="quota-item ${connNearLimit ? 'is-warning' : ''}">
        Connections today: <strong>${state.quota.connectionRequestsSent}/${state.settings.dailyLimits.maxConnectionRequestsPerDay}</strong>
      </span>
      <span class="quota-item ${msgNearLimit ? 'is-warning' : ''}">
        Messages/InMails: <strong>${state.quota.messagesAndInMailsSent}/${state.settings.dailyLimits.maxMessagesAndInMailsPerDay}</strong>
      </span>
    `;
  }

  if (countBadge) {
    const dueCount = getDueFollowUps(state.trackedLeads, todayKey).length;
    countBadge.textContent = String(dueCount);
    countBadge.classList.toggle('has-due', dueCount > 0);
  }
}

function getTierPillClass(tier: QualificationResult['tier']): string {
  if (tier === 'High') {
    return 'pill-pass';
  }
  if (tier === 'Medium') {
    return 'pill-info';
  }
  if (tier === 'Review') {
    return 'pill-warn';
  }
  return 'pill-fail';
}

function renderProfileView(profile: LeadProfile): string {
  const qualification = qualifyLead(
    profile,
    state.settings.targetBanks,
    state.settings.targetLocations
  );
  const existing = findTrackedLead(profile.profileUrl);

  const bankPill = qualification.bankGate.passed
    ? '<span class="pill pill-pass">Verified</span>'
    : '<span class="pill pill-fail">Missing</span>';

  const degreePill =
    qualification.degreeGate.status === 'verified'
      ? '<span class="pill pill-pass">Verified</span>'
      : qualification.degreeGate.status === 'needs_check'
        ? '<span class="pill pill-warn">Needs Check</span>'
        : '<span class="pill pill-fail">Missing</span>';

  const templateOptions = state.settings.templates
    .map(
      (tpl) =>
        `<option value="${escapeHtml(tpl.id)}" ${tpl.id === state.selectedTemplateId ? 'selected' : ''}>${escapeHtml(tpl.name)}</option>`
    )
    .join('');

  const isConnRequest = state.draftChannel === 'Connection Request';
  const charCountText = isConnRequest
    ? `${state.draftBody.length} / ${CONNECTION_REQUEST_MAX_CHARS} chars`
    : `${state.draftBody.length} chars`;

  return `
    <div class="stack">
      ${
        existing
          ? `<div class="banner banner-tracked">
              <span>Already in Google Sheet: <strong>${escapeHtml(existing.status)}</strong>${existing.nextFollowUp ? ` (Follow-up: ${escapeHtml(existing.nextFollowUp)})` : ''}</span>
            </div>`
          : ''
      }

      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="lead-name">${escapeHtml(profile.fullName || 'Unnamed Lead')}</h2>
            <p class="lead-sub">${escapeHtml(profile.currentTitle || profile.headline || 'Role not detected')}${profile.currentCompany ? ` at ${escapeHtml(profile.currentCompany)}` : ''}</p>
            ${profile.location ? `<p class="lead-sub">${escapeHtml(profile.location)}</p>` : ''}
          </div>
          <span class="pill ${getTierPillClass(qualification.tier)}">${escapeHtml(qualification.tier)}</span>
        </div>

        <div class="bento-grid">
          <div class="card card-compact">
            <div class="metric-label">Lead Score</div>
            <div class="metric-value">${qualification.score}<span style="font-size:13px;font-weight:500;color:var(--text-secondary);"> / 100</span></div>
            <div class="metric-detail">${escapeHtml(qualification.recommendedChannel)}</div>
          </div>

          <div class="card card-compact">
            <div class="metric-label">Bank Experience</div>
            <div>${bankPill}</div>
            <div class="metric-detail">${
              qualification.bankGate.passed
                ? `${escapeHtml(qualification.bankGate.matchedBank)}${qualification.bankGate.totalBankYears > 0 ? ` (${qualification.bankGate.totalBankYears} yrs)` : ''}`
                : 'No bank matched'
            }</div>
          </div>

          <div class="card card-compact">
            <div class="metric-label">4-Year Degree</div>
            <div>${degreePill}</div>
            <div class="metric-detail">${
              qualification.degreeGate.matchedDegree
                ? escapeHtml(qualification.degreeGate.matchedDegree)
                : qualification.degreeGate.matchedSchool
                  ? escapeHtml(qualification.degreeGate.matchedSchool)
                  : 'Scroll down to Education & rescan'
            }</div>
          </div>

          <div class="card card-compact">
            <div class="metric-label">Access</div>
            <div>${profile.openProfile ? '<span class="pill pill-pass">Free InMail</span>' : `<span class="pill pill-neutral">${escapeHtml(profile.connectionDegree)}</span>`}</div>
            <div class="metric-detail">${profile.openProfile ? 'Open Profile active' : 'Standard messaging'}</div>
          </div>
        </div>
      </div>

      <div class="card">
        <h3 class="section-title">Why this score</h3>
        <ul class="reason-list">
          ${qualification.reasons.map((reason) => `<li>${escapeHtml(reason)}</li>`).join('')}
        </ul>
      </div>

      <div class="card">
        <h3 class="section-title">Outreach Draft</h3>
        <div class="field">
          <label class="field-label" for="template-select">Template</label>
          <select id="template-select" class="select">${templateOptions}</select>
        </div>

        ${
          state.draftChannel !== 'Connection Request'
            ? `<div class="field">
                <label class="field-label" for="draft-subject">Subject (for InMail)</label>
                <input id="draft-subject" class="input" type="text" value="${escapeHtml(state.draftSubject)}" placeholder="Optional subject line" />
              </div>`
            : ''
        }

        <div class="field">
          <label class="field-label" for="draft-body">
            <span>Message</span>
            <span id="draft-char-count" class="field-hint">${escapeHtml(charCountText)}</span>
          </label>
          <textarea id="draft-body" class="textarea">${escapeHtml(state.draftBody)}</textarea>
        </div>

        <div class="field">
          <label class="field-label" for="draft-notes">Private Notes (saved to Sheet)</label>
          <input id="draft-notes" class="input" type="text" value="${escapeHtml(state.draftNotes)}" placeholder="Optional recruiting notes..." />
        </div>

        <div class="btn-row" style="margin-top:12px;">
          <button id="btn-insert-draft" class="btn btn-primary btn-block" type="button">Insert into LinkedIn</button>
          <button id="btn-copy-draft" class="btn btn-secondary" type="button">Copy</button>
        </div>

        <div class="btn-row" style="margin-top:8px;">
          <button id="btn-mark-sent" class="btn btn-accent btn-block" type="button">Mark Sent & Sync</button>
          <button id="btn-save-only" class="btn btn-secondary" type="button">Save Lead Only</button>
        </div>
      </div>
    </div>
  `;
}

function renderSearchResultsView(results: SearchResultCard[]): string {
  if (results.length === 0) {
    return `
      <div class="empty-state">
        <h2 class="empty-title">No search cards found yet</h2>
        <p class="empty-text">Wait for the Sales Navigator search results to finish loading, then click Scan Page.</p>
        <button id="btn-empty-rescan" class="btn btn-primary" type="button">Scan Page</button>
      </div>
    `;
  }

  const itemsHtml = results
    .map((card, index) => {
      const existing = findTrackedLead(card.profileUrl);
      const previewQualification = qualifyLead(
        {
          profileUrl: card.profileUrl,
          fullName: card.fullName,
          firstName: card.firstName,
          headline: `${card.currentTitle} at ${card.currentCompany}`,
          location: card.location,
          currentTitle: card.currentTitle,
          currentCompany: card.currentCompany,
          connectionDegree: card.connectionDegree,
          openProfile: card.openProfile,
          openToWorkSignal: false,
          experiences: [],
          education: [],
          educationSectionVisible: false
        },
        state.settings.targetBanks,
        state.settings.targetLocations
      );

      return `
        <div class="list-item">
          <div class="list-item-top">
            <div>
              <h3 class="list-item-title">${escapeHtml(card.fullName)}</h3>
              <div class="list-item-meta">${escapeHtml(card.currentTitle || 'Role unlisted')}${card.currentCompany ? ` at ${escapeHtml(card.currentCompany)}` : ''}</div>
              ${card.location ? `<div class="list-item-meta">${escapeHtml(card.location)}</div>` : ''}
            </div>
            <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;">
              ${
                previewQualification.bankGate.passed
                  ? '<span class="pill pill-pass">Bank Match</span>'
                  : '<span class="pill pill-neutral">Check History</span>'
              }
              ${
                existing
                  ? `<span class="pill pill-warn">${escapeHtml(existing.status)}</span>`
                  : card.openProfile
                    ? '<span class="pill pill-info">Free InMail</span>'
                    : ''
              }
            </div>
          </div>
          <div class="btn-row">
            <button class="btn btn-secondary btn-sm btn-open-profile" data-url="${escapeHtml(card.profileUrl)}" data-index="${index}" type="button">Open Profile to Verify Degree</button>
          </div>
        </div>
      `;
    })
    .join('');

  return `
    <div class="stack">
      <div class="banner">
        <span>Found <strong>${results.length}</strong> visible leads on this search page. Open any profile to verify their 4-year degree.</span>
      </div>
      ${itemsHtml}
    </div>
  `;
}

function renderLeadTab(): void {
  const container = document.getElementById('tab-lead');
  if (!container) {
    return;
  }

  if (!state.currentScan || state.currentScan.pageType === 'unsupported') {
    container.innerHTML = `
      <div class="empty-state">
        <h2 class="empty-title">Open a Sales Navigator Lead or Search</h2>
        <p class="empty-text">Navigate to any LinkedIn Sales Navigator search results page or lead profile, then click Scan Page.</p>
        <button id="btn-empty-rescan" class="btn btn-primary" type="button">Scan Current Tab</button>
      </div>
    `;
    container.querySelector('#btn-empty-rescan')?.addEventListener('click', () => {
      void scanActiveTab();
    });
    return;
  }

  if (state.currentScan.pageType === 'search') {
    container.innerHTML = renderSearchResultsView(state.currentScan.results);
    container.querySelector('#btn-empty-rescan')?.addEventListener('click', () => {
      void scanActiveTab();
    });
    container.querySelectorAll<HTMLButtonElement>('.btn-open-profile').forEach((button) => {
      button.addEventListener('click', () => {
        const url = button.dataset.url;
        if (url) {
          void openUrlInActiveTab(url);
        }
      });
    });
    return;
  }

  const profile = state.currentScan.profile;
  const qualification = qualifyLead(
    profile,
    state.settings.targetBanks,
    state.settings.targetLocations
  );

  container.innerHTML = renderProfileView(profile);

  const templateSelect = container.querySelector<HTMLSelectElement>('#template-select');
  const subjectInput = container.querySelector<HTMLInputElement>('#draft-subject');
  const bodyTextarea = container.querySelector<HTMLTextAreaElement>('#draft-body');
  const notesInput = container.querySelector<HTMLInputElement>('#draft-notes');
  const charCount = container.querySelector<HTMLElement>('#draft-char-count');

  templateSelect?.addEventListener('change', () => {
    applyTemplateToDraft(profile, qualification, templateSelect.value);
    renderLeadTab();
  });

  subjectInput?.addEventListener('input', () => {
    state.draftSubject = subjectInput.value;
  });

  bodyTextarea?.addEventListener('input', () => {
    state.draftBody = bodyTextarea.value;
    if (charCount) {
      charCount.textContent =
        state.draftChannel === 'Connection Request'
          ? `${state.draftBody.length} / ${CONNECTION_REQUEST_MAX_CHARS} chars`
          : `${state.draftBody.length} chars`;
    }
  });

  notesInput?.addEventListener('input', () => {
    state.draftNotes = notesInput.value;
  });

  container.querySelector('#btn-insert-draft')?.addEventListener('click', () => {
    void handleInsertDraft();
  });

  container.querySelector('#btn-copy-draft')?.addEventListener('click', () => {
    const fullText = state.draftSubject.trim()
      ? `Subject: ${state.draftSubject.trim()}\n\n${state.draftBody}`
      : state.draftBody;
    navigator.clipboard
      .writeText(fullText)
      .then(() => showToast('Draft copied to clipboard.', 'success'))
      .catch(() => showToast('Could not copy to clipboard.', 'error'));
  });

  container.querySelector('#btn-mark-sent')?.addEventListener('click', () => {
    const status: PipelineStatus =
      state.draftChannel === 'Free InMail' || state.draftChannel === 'Paid InMail'
        ? 'InMail Sent'
        : 'Message Sent';
    void handleSaveLead(profile, qualification, status, true);
  });

  container.querySelector('#btn-save-only')?.addEventListener('click', () => {
    const status: PipelineStatus = qualification.qualified ? 'Qualified' : 'New';
    void handleSaveLead(profile, qualification, status, false);
  });
}

function renderFollowUpsTab(): void {
  const container = document.getElementById('tab-followups');
  if (!container) {
    return;
  }

  const todayKey = formatIsoDate(new Date());
  const dueLeads = getDueFollowUps(state.trackedLeads, todayKey);
  const visibleLeads = state.followUpFilter === 'due' ? dueLeads : state.trackedLeads;

  const listHtml =
    visibleLeads.length === 0
      ? `<div class="empty-state">
          <h2 class="empty-title">${state.followUpFilter === 'due' ? 'No follow-ups due today' : 'No tracked leads yet'}</h2>
          <p class="empty-text">${
            state.followUpFilter === 'due'
              ? 'You are all caught up. Save leads from Sales Navigator or pull from your Google Sheet.'
              : 'Open a Sales Navigator profile and click Save Lead or Mark Sent to start tracking.'
          }</p>
        </div>`
      : visibleLeads
          .map(
            (lead) => `
          <div class="list-item">
            <div class="list-item-top">
              <div>
                <h3 class="list-item-title">${escapeHtml(lead.fullName || 'Unnamed Lead')}</h3>
                <div class="list-item-meta">${escapeHtml(lead.currentRole)}${lead.bankCompany ? ` at ${escapeHtml(lead.bankCompany)}` : ''}</div>
                <div class="list-item-meta">Score: ${lead.score} | Next Follow-Up: ${escapeHtml(lead.nextFollowUp || 'None')}</div>
              </div>
              <span class="pill ${getTierPillClass(lead.tier)}">${escapeHtml(lead.tier)}</span>
            </div>
            <div class="btn-row">
              <select class="select followup-status-select" data-key="${escapeHtml(lead.leadKey)}" style="flex:1;padding:6px 8px;font-size:12px;">
                ${PIPELINE_STATUSES.map(
                  (status) =>
                    `<option value="${escapeHtml(status)}" ${status === lead.status ? 'selected' : ''}>${escapeHtml(status)}</option>`
                ).join('')}
              </select>
              <button class="btn btn-secondary btn-sm btn-open-tracked" data-url="${escapeHtml(lead.profileUrl)}" type="button">Open</button>
            </div>
          </div>
        `
          )
          .join('');

  container.innerHTML = `
    <div class="stack">
      <div class="btn-row">
        <button id="filter-due" class="btn btn-sm ${state.followUpFilter === 'due' ? 'btn-primary' : 'btn-secondary'} btn-block" type="button">Due Today (${dueLeads.length})</button>
        <button id="filter-all" class="btn btn-sm ${state.followUpFilter === 'all' ? 'btn-primary' : 'btn-secondary'} btn-block" type="button">All Leads (${state.trackedLeads.length})</button>
      </div>
      ${listHtml}
    </div>
  `;

  container.querySelector('#filter-due')?.addEventListener('click', () => {
    state.followUpFilter = 'due';
    renderFollowUpsTab();
  });

  container.querySelector('#filter-all')?.addEventListener('click', () => {
    state.followUpFilter = 'all';
    renderFollowUpsTab();
  });

  container.querySelectorAll<HTMLButtonElement>('.btn-open-tracked').forEach((btn) => {
    btn.addEventListener('click', () => {
      const url = btn.dataset.url;
      if (url) {
        void openUrlInActiveTab(url);
      }
    });
  });

  container.querySelectorAll<HTMLSelectElement>('.followup-status-select').forEach((select) => {
    select.addEventListener('change', () => {
      const key = select.dataset.key;
      const newStatus = select.value as PipelineStatus;
      if (key) {
        void handleQuickStatusUpdate(key, newStatus);
      }
    });
  });
}

function renderPresetsTab(): void {
  const container = document.getElementById('tab-presets');
  if (!container) {
    return;
  }

  const cardsHtml = DEFAULT_SEARCH_PRESETS.map(
    (preset) => `
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="list-item-title">${escapeHtml(preset.title)}</h3>
            <p class="lead-sub">${escapeHtml(preset.summary)}</p>
          </div>
        </div>
        <div class="code-box">${escapeHtml(preset.booleanKeywords)}</div>
        <ul class="reason-list" style="margin-top:8px;">
          ${preset.recommendedFilters.map((filter) => `<li>${escapeHtml(filter)}</li>`).join('')}
        </ul>
        <div class="btn-row" style="margin-top:10px;">
          <button class="btn btn-primary btn-sm btn-copy-preset" data-keywords="${escapeHtml(preset.booleanKeywords)}" type="button">Copy Boolean</button>
          <button class="btn btn-secondary btn-sm btn-open-salesnav" type="button">Open Sales Navigator</button>
        </div>
      </div>
    `
  ).join('');

  container.innerHTML = `<div class="stack">${cardsHtml}</div>`;

  container.querySelectorAll<HTMLButtonElement>('.btn-copy-preset').forEach((btn) => {
    btn.addEventListener('click', () => {
      const keywords = btn.dataset.keywords ?? '';
      navigator.clipboard
        .writeText(keywords)
        .then(() => showToast('Boolean search copied. Paste into Sales Navigator keyword search.', 'success'))
        .catch(() => showToast('Could not copy Boolean string.', 'error'));
    });
  });

  container.querySelectorAll<HTMLButtonElement>('.btn-open-salesnav').forEach((btn) => {
    btn.addEventListener('click', () => {
      void openUrlInActiveTab('https://www.linkedin.com/sales/search/people');
    });
  });
}

function renderSettingsTab(): void {
  const container = document.getElementById('tab-settings');
  if (!container) {
    return;
  }

  const s = state.settings;
  container.innerHTML = `
    <div class="stack">
      <div class="card">
        <h3 class="section-title">Google Sheets Auto-Sync</h3>
        <div class="field">
          <label class="field-label" for="set-gas-url">Apps Script Web App URL</label>
          <input id="set-gas-url" class="input" type="url" value="${escapeHtml(s.appsScriptUrl)}" placeholder="https://script.google.com/macros/s/.../exec" />
        </div>
        <div class="field">
          <label class="field-label" for="set-gas-secret">Secret Token</label>
          <input id="set-gas-secret" class="input" type="password" value="${escapeHtml(s.syncSecret)}" placeholder="Matches SHARED_SECRET in Code.gs" />
        </div>
        <div class="btn-row" style="margin-top:10px;">
          <button id="btn-test-sheet" class="btn btn-secondary btn-sm" type="button">Test Connection</button>
          <button id="btn-export-csv" class="btn btn-secondary btn-sm" type="button">Export CSV Backup</button>
        </div>
      </div>

      <div class="card">
        <h3 class="section-title">Recruiter & Qualification Rules</h3>
        <div class="inline-grid">
          <div class="field">
            <label class="field-label" for="set-recruiter-name">Your Name</label>
            <input id="set-recruiter-name" class="input" type="text" value="${escapeHtml(s.recruiterName)}" placeholder="e.g. Carlo" />
          </div>
          <div class="field">
            <label class="field-label" for="set-agency-name">Agency Name</label>
            <input id="set-agency-name" class="input" type="text" value="${escapeHtml(s.agencyName)}" placeholder="Pru Life UK" />
          </div>
        </div>

        <div class="field">
          <label class="field-label" for="set-banks">Target Banks (one per line)</label>
          <textarea id="set-banks" class="textarea" style="min-height:95px;">${escapeHtml(s.targetBanks.join('\n'))}</textarea>
        </div>

        <div class="field">
          <label class="field-label" for="set-locations">Preferred Locations (comma-separated)</label>
          <input id="set-locations" class="input" type="text" value="${escapeHtml(s.targetLocations.join(', '))}" />
        </div>

        <div class="inline-grid">
          <div class="field">
            <label class="field-label" for="set-max-conn">Daily Connection Cap</label>
            <input id="set-max-conn" class="input" type="number" min="1" max="50" value="${s.dailyLimits.maxConnectionRequestsPerDay}" />
          </div>
          <div class="field">
            <label class="field-label" for="set-max-msg">Daily Message/InMail Cap</label>
            <input id="set-max-msg" class="input" type="number" min="1" max="60" value="${s.dailyLimits.maxMessagesAndInMailsPerDay}" />
          </div>
        </div>

        <div class="field">
          <label class="field-label" for="set-followup-days">Default Follow-Up Interval (days)</label>
          <input id="set-followup-days" class="input" type="number" min="1" max="30" value="${s.followUpDays}" />
        </div>

        <div class="btn-row" style="margin-top:12px;">
          <button id="btn-save-settings" class="btn btn-primary btn-block" type="button">Save Settings</button>
        </div>
      </div>
    </div>
  `;

  container.querySelector('#btn-save-settings')?.addEventListener('click', () => {
    void handleSaveSettingsFromForm(container);
  });

  container.querySelector('#btn-test-sheet')?.addEventListener('click', () => {
    const url = container.querySelector<HTMLInputElement>('#set-gas-url')?.value.trim() ?? '';
    const secret = container.querySelector<HTMLInputElement>('#set-gas-secret')?.value.trim() ?? '';
    void handleTestConnection(url, secret);
  });

  container.querySelector('#btn-export-csv')?.addEventListener('click', () => {
    const csv = exportLeadsToCsv(state.trackedLeads);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const downloadUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = `pru-life-leads-${formatIsoDate(new Date())}.csv`;
    link.click();
    URL.revokeObjectURL(downloadUrl);
    showToast('CSV backup downloaded.', 'success');
  });
}

async function handleSaveSettingsFromForm(container: HTMLElement): Promise<void> {
  const appsScriptUrl = container.querySelector<HTMLInputElement>('#set-gas-url')?.value.trim() ?? '';
  const syncSecret = container.querySelector<HTMLInputElement>('#set-gas-secret')?.value.trim() ?? '';
  const recruiterName = container.querySelector<HTMLInputElement>('#set-recruiter-name')?.value.trim() ?? '';
  const agencyName = container.querySelector<HTMLInputElement>('#set-agency-name')?.value.trim() || 'Pru Life UK';
  const banksRaw = container.querySelector<HTMLTextAreaElement>('#set-banks')?.value ?? '';
  const locationsRaw = container.querySelector<HTMLInputElement>('#set-locations')?.value ?? '';
  const maxConn = Number.parseInt(
    container.querySelector<HTMLInputElement>('#set-max-conn')?.value ?? '20',
    10
  );
  const maxMsg = Number.parseInt(
    container.querySelector<HTMLInputElement>('#set-max-msg')?.value ?? '25',
    10
  );
  const followUpDays = Number.parseInt(
    container.querySelector<HTMLInputElement>('#set-followup-days')?.value ?? '3',
    10
  );

  const targetBanks = banksRaw
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const targetLocations = locationsRaw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  state.settings = {
    ...state.settings,
    appsScriptUrl,
    syncSecret,
    recruiterName,
    agencyName,
    targetBanks: targetBanks.length > 0 ? targetBanks : state.settings.targetBanks,
    targetLocations,
    followUpDays: Number.isNaN(followUpDays) ? 3 : Math.max(1, Math.min(30, followUpDays)),
    dailyLimits: {
      maxConnectionRequestsPerDay: Number.isNaN(maxConn) ? 20 : Math.max(1, Math.min(50, maxConn)),
      maxMessagesAndInMailsPerDay: Number.isNaN(maxMsg) ? 25 : Math.max(1, Math.min(60, maxMsg))
    }
  };

  await saveSettings(state.settings);
  renderQuotaStrip();
  renderLeadTab();
  showToast('Settings saved.', 'success');
}

async function handleTestConnection(appsScriptUrl: string, syncSecret: string): Promise<void> {
  showToast('Testing Google Sheets connection...', 'info');
  const response = await sendToBackground({
    type: 'SYNC_TEST_CONNECTION',
    appsScriptUrl,
    syncSecret
  });
  if (response.ok) {
    showToast(response.message || 'Connected to Google Sheets.', 'success');
  } else {
    showToast(response.error, 'error');
  }
}

async function handleSyncPull(): Promise<void> {
  if (!state.settings.appsScriptUrl.trim()) {
    showToast('Add your Google Apps Script URL in Settings first.', 'error');
    return;
  }
  showToast('Syncing leads from Google Sheets...', 'info');
  const response = await sendToBackground({
    type: 'SYNC_FETCH_LEADS',
    appsScriptUrl: state.settings.appsScriptUrl,
    syncSecret: state.settings.syncSecret
  });
  if (!response.ok) {
    showToast(response.error, 'error');
    return;
  }
  state.trackedLeads = response.leads ?? [];
  await saveTrackedLeads(state.trackedLeads);
  renderQuotaStrip();
  renderLeadTab();
  renderFollowUpsTab();
  showToast(`Synced ${state.trackedLeads.length} leads from Google Sheets.`, 'success');
}

async function handleInsertDraft(): Promise<void> {
  const response = await sendToActiveTab({
    type: 'INSERT_MESSAGE',
    subject: state.draftSubject,
    body: state.draftBody
  });
  if (!response.ok) {
    showToast(response.error, 'error');
    return;
  }
  if ('inserted' in response && response.inserted) {
    showToast('Draft inserted into LinkedIn. Review and click Send.', 'success');
  } else if ('reason' in response && response.reason) {
    showToast(response.reason, 'error');
  }
}

async function handleSaveLead(
  profile: LeadProfile,
  qualification: QualificationResult,
  status: PipelineStatus,
  countsTowardDailyLimit: boolean
): Promise<void> {
  const todayKey = formatIsoDate(new Date());

  if (countsTowardDailyLimit) {
    const allowed = canSendOutreach(
      state.quota,
      state.settings.dailyLimits,
      state.draftChannel,
      todayKey
    );
    if (!allowed) {
      showToast('Daily safety limit reached for this channel. Adjust in Settings or resume tomorrow.', 'error');
      return;
    }
    const recorded = recordOutreachSent(
      state.quota,
      state.settings.dailyLimits,
      state.draftChannel,
      todayKey
    );
    state.quota = recorded.nextState;
    await saveDailyQuota(state.quota);
  }

  const existing = findTrackedLead(profile.profileUrl);
  const tracked = buildTrackedLead(profile, qualification, {
    status,
    channel: state.draftChannel,
    todayKey,
    followUpDays: state.settings.followUpDays,
    notes: state.draftNotes,
    ...(existing !== undefined ? { existing } : {})
  });

  state.trackedLeads = upsertTrackedLead(state.trackedLeads, tracked);
  await saveTrackedLeads(state.trackedLeads);
  renderQuotaStrip();
  renderLeadTab();
  renderFollowUpsTab();

  if (state.settings.appsScriptUrl.trim()) {
    const syncResult = await sendToBackground({
      type: 'SYNC_UPSERT_LEAD',
      appsScriptUrl: state.settings.appsScriptUrl,
      syncSecret: state.settings.syncSecret,
      lead: tracked
    });
    if (syncResult.ok) {
      showToast(syncResult.message || 'Lead synced to Google Sheets.', 'success');
    } else {
      showToast(`Saved locally. Sheet sync failed: ${syncResult.error}`, 'error');
    }
  } else {
    showToast('Saved locally. Configure Google Sheets in Settings for auto-sync.', 'success');
  }
}

async function handleQuickStatusUpdate(leadKey: string, status: PipelineStatus): Promise<void> {
  const existing = state.trackedLeads.find((item) => item.leadKey === leadKey);
  if (!existing) {
    return;
  }
  const updated: TrackedLead = {
    ...existing,
    status,
    nextFollowUp:
      status === 'Recruited' || status === 'Not Interested' ? '' : existing.nextFollowUp
  };

  state.trackedLeads = upsertTrackedLead(state.trackedLeads, updated);
  await saveTrackedLeads(state.trackedLeads);
  renderQuotaStrip();
  renderFollowUpsTab();

  if (state.settings.appsScriptUrl.trim()) {
    const syncResult = await sendToBackground({
      type: 'SYNC_UPSERT_LEAD',
      appsScriptUrl: state.settings.appsScriptUrl,
      syncSecret: state.settings.syncSecret,
      lead: updated
    });
    if (syncResult.ok) {
      showToast(`Updated status to ${status} in Google Sheets.`, 'success');
    } else {
      showToast(`Updated locally. Sheet sync failed: ${syncResult.error}`, 'error');
    }
  } else {
    showToast(`Status updated to ${status}.`, 'success');
  }
}

async function openUrlInActiveTab(url: string): Promise<void> {
  const tab = await getActiveTab();
  if (tab?.id) {
    await chrome.tabs.update(tab.id, { url });
  } else {
    await chrome.tabs.create({ url });
  }
}

async function scanActiveTab(): Promise<void> {
  const response = await sendToActiveTab({ type: 'SCAN_CURRENT_PAGE' });
  if (!response.ok) {
    state.currentScan = null;
    renderLeadTab();
    return;
  }

  if ('scan' in response) {
    state.currentScan = response.scan;
    if (response.scan.pageType === 'profile') {
      const profile = response.scan.profile;
      const qualification = qualifyLead(
        profile,
        state.settings.targetBanks,
        state.settings.targetLocations
      );
      const existing = findTrackedLead(profile.profileUrl);
      state.draftNotes = existing?.notes ?? '';
      const bestTemplateId = selectBestTemplateId(qualification);
      applyTemplateToDraft(profile, qualification, bestTemplateId);
    }
    renderLeadTab();
  }
}

function switchTab(tabId: TabId): void {
  state.activeTab = tabId;
  document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.tab === tabId);
  });
  (['lead', 'followups', 'presets', 'settings'] as const).forEach((id) => {
    const panel = document.getElementById(`tab-${id}`);
    if (panel) {
      panel.hidden = id !== tabId;
      panel.classList.toggle('is-active', id === tabId);
    }
  });

  if (tabId === 'followups') {
    renderFollowUpsTab();
  } else if (tabId === 'presets') {
    renderPresetsTab();
  } else if (tabId === 'settings') {
    renderSettingsTab();
  } else {
    renderLeadTab();
  }
}

async function init(): Promise<void> {
  const [settings, leads, quota] = await Promise.all([
    loadSettings(),
    loadTrackedLeads(),
    loadDailyQuota()
  ]);

  state.settings = settings;
  state.trackedLeads = leads;
  state.quota = quota;

  document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tabId = btn.dataset.tab as TabId | undefined;
      if (tabId) {
        switchTab(tabId);
      }
    });
  });

  document.getElementById('btn-rescan')?.addEventListener('click', () => {
    void scanActiveTab();
  });

  document.getElementById('btn-sync-pull')?.addEventListener('click', () => {
    void handleSyncPull();
  });

  chrome.runtime.onMessage.addListener((message: RuntimeBroadcast) => {
    if (message?.type === 'SALES_NAV_URL_CHANGED') {
      window.setTimeout(() => {
        void scanActiveTab();
      }, 900);
    }
  });

  renderQuotaStrip();
  renderPresetsTab();
  renderFollowUpsTab();
  renderSettingsTab();
  await scanActiveTab();
}

void init();
