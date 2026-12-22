import type { PageScanResult, TrackedLead } from '../domain/types';

export type ContentRequest =
  | { type: 'SCAN_CURRENT_PAGE' }
  | { type: 'INSERT_MESSAGE'; subject: string; body: string };

export type ContentResponse =
  | { ok: true; scan: PageScanResult }
  | { ok: true; inserted: boolean; reason?: string }
  | { ok: false; error: string };

export type BackgroundRequest =
  | { type: 'SYNC_TEST_CONNECTION'; appsScriptUrl: string; syncSecret: string }
  | { type: 'SYNC_FETCH_LEADS'; appsScriptUrl: string; syncSecret: string }
  | { type: 'SYNC_UPSERT_LEAD'; appsScriptUrl: string; syncSecret: string; lead: TrackedLead };

export type BackgroundResponse =
  | { ok: true; leads?: TrackedLead[]; message?: string }
  | { ok: false; error: string };

export type RuntimeBroadcast = {
  type: 'SALES_NAV_URL_CHANGED';
  url: string;
};
