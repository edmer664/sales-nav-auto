import type { TrackedLead } from '../domain/types';
import type { BackgroundRequest, BackgroundResponse } from '../shared/messages';

chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch(() => {});

function buildAppsScriptUrl(baseUrl: string, params: Record<string, string>): string {
  const url = new URL(baseUrl.trim());
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return url.toString();
}

async function handleSyncFetch(
  appsScriptUrl: string,
  syncSecret: string
): Promise<BackgroundResponse> {
  if (!appsScriptUrl.trim()) {
    return { ok: false, error: 'Google Apps Script URL is not configured in Settings.' };
  }

  const endpoint = buildAppsScriptUrl(appsScriptUrl, {
    action: 'list',
    token: syncSecret.trim()
  });

  const response = await fetch(endpoint, { method: 'GET', redirect: 'follow' });
  if (!response.ok) {
    return { ok: false, error: `Google Sheets returned HTTP ${response.status}.` };
  }

  const payload = (await response.json()) as {
    ok?: boolean;
    leads?: TrackedLead[];
    error?: string;
  };

  if (!payload.ok) {
    return { ok: false, error: payload.error || 'Sync failed. Check your secret token.' };
  }

  return { ok: true, leads: Array.isArray(payload.leads) ? payload.leads : [] };
}

async function handleSyncTest(
  appsScriptUrl: string,
  syncSecret: string
): Promise<BackgroundResponse> {
  if (!appsScriptUrl.trim()) {
    return { ok: false, error: 'Enter your Google Apps Script Web App URL first.' };
  }

  const endpoint = buildAppsScriptUrl(appsScriptUrl, {
    action: 'ping',
    token: syncSecret.trim()
  });

  const response = await fetch(endpoint, { method: 'GET', redirect: 'follow' });
  if (!response.ok) {
    return { ok: false, error: `Connection failed with HTTP ${response.status}.` };
  }

  const payload = (await response.json()) as {
    ok?: boolean;
    message?: string;
    error?: string;
  };

  if (!payload.ok) {
    return { ok: false, error: payload.error || 'Invalid secret token.' };
  }

  return { ok: true, message: payload.message || 'Connected to Google Sheets.' };
}

async function handleSyncUpsert(
  appsScriptUrl: string,
  syncSecret: string,
  lead: TrackedLead
): Promise<BackgroundResponse> {
  if (!appsScriptUrl.trim()) {
    return { ok: false, error: 'Google Apps Script URL is not configured in Settings.' };
  }

  const response = await fetch(appsScriptUrl.trim(), {
    method: 'POST',
    redirect: 'follow',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action: 'upsert',
      token: syncSecret.trim(),
      lead
    })
  });

  if (!response.ok) {
    return { ok: false, error: `Google Sheets returned HTTP ${response.status}.` };
  }

  const payload = (await response.json()) as {
    ok?: boolean;
    message?: string;
    error?: string;
  };

  if (!payload.ok) {
    return { ok: false, error: payload.error || 'Unable to save lead to Google Sheets.' };
  }

  return { ok: true, message: payload.message || 'Synced to Google Sheets.' };
}

chrome.runtime.onMessage.addListener(
  (
    message: BackgroundRequest,
    _sender: chrome.runtime.MessageSender,
    sendResponse: (response: BackgroundResponse) => void
  ) => {
    if (message.type === 'SYNC_TEST_CONNECTION') {
      handleSyncTest(message.appsScriptUrl, message.syncSecret)
        .then(sendResponse)
        .catch((error: unknown) =>
          sendResponse({
            ok: false,
            error: error instanceof Error ? error.message : 'Network error'
          })
        );
      return true;
    }

    if (message.type === 'SYNC_FETCH_LEADS') {
      handleSyncFetch(message.appsScriptUrl, message.syncSecret)
        .then(sendResponse)
        .catch((error: unknown) =>
          sendResponse({
            ok: false,
            error: error instanceof Error ? error.message : 'Network error'
          })
        );
      return true;
    }

    if (message.type === 'SYNC_UPSERT_LEAD') {
      handleSyncUpsert(message.appsScriptUrl, message.syncSecret, message.lead)
        .then(sendResponse)
        .catch((error: unknown) =>
          sendResponse({
            ok: false,
            error: error instanceof Error ? error.message : 'Network error'
          })
        );
      return true;
    }

    return false;
  }
);
