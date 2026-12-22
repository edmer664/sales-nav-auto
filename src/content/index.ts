import type { ContentRequest, ContentResponse, RuntimeBroadcast } from '../shared/messages';
import { insertMessageIntoComposer, scanSalesNavigatorPage } from './salesNavExtractor';

let lastObservedUrl = window.location.href;

function notifyUrlChange(): void {
  const currentUrl = window.location.href;
  if (currentUrl === lastObservedUrl) {
    return;
  }
  lastObservedUrl = currentUrl;
  const broadcast: RuntimeBroadcast = {
    type: 'SALES_NAV_URL_CHANGED',
    url: currentUrl
  };
  chrome.runtime.sendMessage(broadcast).catch(() => {});
}

const urlObserver = new MutationObserver(() => {
  notifyUrlChange();
});

urlObserver.observe(document.documentElement, {
  subtree: true,
  childList: true
});

window.addEventListener('popstate', notifyUrlChange);

chrome.runtime.onMessage.addListener(
  (
    message: ContentRequest,
    _sender: chrome.runtime.MessageSender,
    sendResponse: (response: ContentResponse) => void
  ) => {
    if (message.type === 'SCAN_CURRENT_PAGE') {
      try {
        const scan = scanSalesNavigatorPage(document, window.location.href);
        sendResponse({ ok: true, scan });
      } catch (error) {
        const detail = error instanceof Error ? error.message : 'Unable to scan page';
        sendResponse({ ok: false, error: detail });
      }
      return true;
    }

    if (message.type === 'INSERT_MESSAGE') {
      try {
        const result = insertMessageIntoComposer(document, message.subject, message.body);
        if (result.reason !== undefined) {
          sendResponse({ ok: true, inserted: result.inserted, reason: result.reason });
        } else {
          sendResponse({ ok: true, inserted: result.inserted });
        }
      } catch (error) {
        const detail = error instanceof Error ? error.message : 'Unable to insert draft';
        sendResponse({ ok: false, error: detail });
      }
      return true;
    }

    return false;
  }
);
