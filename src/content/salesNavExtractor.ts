import { parseDurationToYears } from '../domain/qualifier';
import type {
  ConnectionDegree,
  EducationEntry,
  ExperienceEntry,
  LeadProfile,
  PageScanResult,
  SearchResultCard
} from '../domain/types';

function cleanText(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

function queryFirstText(root: ParentNode, selectors: readonly string[]): string {
  for (const selector of selectors) {
    const el = root.querySelector(selector);
    const text = cleanText(el?.textContent);
    if (text) {
      return text;
    }
  }
  return '';
}

function parseConnectionDegree(text: string): ConnectionDegree {
  if (/\b1st\b/i.test(text)) {
    return '1st';
  }
  if (/\b2nd\b/i.test(text)) {
    return '2nd';
  }
  if (/\b3rd\b/i.test(text)) {
    return '3rd';
  }
  return 'unknown';
}

function findSectionByHeading(doc: Document, headingPattern: RegExp): Element | null {
  const sections = Array.from(doc.querySelectorAll('section, [data-sn-view-name]'));
  for (const section of sections) {
    const heading = section.querySelector('h1, h2, h3, [class*="heading"]');
    if (heading && headingPattern.test(cleanText(heading.textContent))) {
      return section;
    }
  }
  return null;
}

function extractExperiences(doc: Document): ExperienceEntry[] {
  const section =
    doc.querySelector('#experience-section') ??
    doc.querySelector('section[data-x--lead--experience]') ??
    findSectionByHeading(doc, /^experience$/i);

  if (!section) {
    return [];
  }

  const items = Array.from(
    section.querySelectorAll('li[class*="position"], li._experience-entry_1irc72, ul > li')
  );
  const results: ExperienceEntry[] = [];

  for (const item of items) {
    const title = queryFirstText(item, [
      '[data-anonymize="job-title"]',
      'h2',
      'h3',
      'span[class*="title"]',
      'p[class*="title"]'
    ]);
    const company = queryFirstText(item, [
      '[data-anonymize="company-name"]',
      'a[href*="/sales/company/"]',
      'p[class*="company"]',
      'span[class*="company"]'
    ]);
    const durationText = queryFirstText(item, [
      '[class*="duration"]',
      'p[class*="date"]',
      'span[class*="date"]',
      'time'
    ]);

    const itemText = cleanText(item.textContent);
    if (!title && !company) {
      continue;
    }

    const effectiveDuration = durationText || itemText;
    results.push({
      title,
      company,
      durationText: durationText || '',
      estimatedYears: parseDurationToYears(effectiveDuration),
      isCurrent: /\bpresent\b|\bcurrent\b/i.test(effectiveDuration)
    });
  }

  return results;
}

function extractEducation(doc: Document): { entries: EducationEntry[]; sectionVisible: boolean } {
  const section =
    doc.querySelector('#education-section') ??
    doc.querySelector('section[data-x--lead--education]') ??
    findSectionByHeading(doc, /^education$/i);

  if (!section) {
    return { entries: [], sectionVisible: false };
  }

  const items = Array.from(section.querySelectorAll('ul > li, li[class*="education"]'));
  const entries: EducationEntry[] = [];

  for (const item of items) {
    const school = queryFirstText(item, [
      '[data-anonymize="education-school-name"]',
      'h3',
      'h2',
      'a',
      'span[class*="school"]'
    ]);
    const degree = queryFirstText(item, [
      '[data-anonymize="degree-name"]',
      'dd[class*="degree"]',
      'span[class*="degree"]',
      'p[class*="degree"]'
    ]);
    const fieldOfStudy = queryFirstText(item, [
      '[data-anonymize="field-of-study"]',
      'dd[class*="field"]',
      'span[class*="field"]'
    ]);
    const yearsText = queryFirstText(item, ['[class*="date"]', 'time']);

    const fallbackText = cleanText(item.textContent);
    if (!school && !degree && !fallbackText) {
      continue;
    }

    entries.push({
      school,
      degree: degree || fallbackText,
      fieldOfStudy,
      yearsText
    });
  }

  return { entries, sectionVisible: true };
}

function extractProfilePage(doc: Document, url: string): LeadProfile {
  const fullName = queryFirstText(doc, [
    '[data-anonymize="person-name"]',
    'h1[class*="profile-topcard-person-entity__name"]',
    'h1'
  ]);
  const firstName = fullName.split(/\s+/)[0] ?? '';
  const headline = queryFirstText(doc, [
    '[data-anonymize="headline"]',
    '[class*="profile-topcard__summary-position"]',
    '[class*="lockup-headline"]'
  ]);
  const location = queryFirstText(doc, [
    '[data-anonymize="location"]',
    '[class*="profile-topcard__location-data"]'
  ]);

  const experiences = extractExperiences(doc);
  const currentExp = experiences.find((exp) => exp.isCurrent) ?? experiences[0];
  const currentTitle =
    currentExp?.title ||
    queryFirstText(doc, ['[data-anonymize="job-title"]', '[class*="current-position"]']);
  const currentCompany =
    currentExp?.company ||
    queryFirstText(doc, ['[data-anonymize="company-name"]', 'a[href*="/sales/company/"]']);

  const topCardText = cleanText(
    doc.querySelector('[class*="profile-topcard"], main')?.textContent?.slice(0, 2500)
  );
  const connectionDegree = parseConnectionDegree(topCardText);
  const openProfile =
    Boolean(doc.querySelector('[class*="open-profile"], [aria-label*="Open Profile" i]')) ||
    /\bopen profile\b|\bfree inmail\b/i.test(topCardText);
  const openToWorkSignal = /\bopen to work\b|\bseeking\b|\bopen to opportunities\b/i.test(
    topCardText
  );

  const { entries: education, sectionVisible: educationSectionVisible } = extractEducation(doc);

  return {
    profileUrl: url,
    fullName,
    firstName,
    headline,
    location,
    currentTitle,
    currentCompany,
    connectionDegree,
    openProfile,
    openToWorkSignal,
    experiences,
    education,
    educationSectionVisible
  };
}

function extractSearchResults(doc: Document): SearchResultCard[] {
  const cards = Array.from(
    doc.querySelectorAll(
      'li.artdeco-list__item, li[class*="search-results__result-item"], [data-scroll-into-view]'
    )
  );

  const seenUrls = new Set<string>();
  const results: SearchResultCard[] = [];

  for (const card of cards) {
    const link = card.querySelector<HTMLAnchorElement>(
      'a[href*="/sales/lead/"], a[href*="/sales/people/"]'
    );
    if (!link) {
      continue;
    }

    const href = link.href || link.getAttribute('href') || '';
    const absoluteUrl = href.startsWith('http')
      ? href
      : `https://www.linkedin.com${href.startsWith('/') ? '' : '/'}${href}`;

    if (seenUrls.has(absoluteUrl)) {
      continue;
    }
    seenUrls.add(absoluteUrl);

    const fullName =
      queryFirstText(card, ['[data-anonymize="person-name"]', 'a[href*="/sales/lead/"] span']) ||
      cleanText(link.textContent);

    if (!fullName) {
      continue;
    }

    const currentTitle = queryFirstText(card, ['[data-anonymize="title"]', '[data-anonymize="job-title"]']);
    const currentCompany = queryFirstText(card, ['[data-anonymize="company-name"]']);
    const location = queryFirstText(card, ['[data-anonymize="location"]']);
    const cardText = cleanText(card.textContent);

    results.push({
      profileUrl: absoluteUrl,
      fullName,
      firstName: fullName.split(/\s+/)[0] ?? '',
      currentTitle,
      currentCompany,
      location,
      connectionDegree: parseConnectionDegree(cardText),
      openProfile: /\bopen profile\b|\bfree inmail\b/i.test(cardText)
    });
  }

  return results;
}

export function scanSalesNavigatorPage(doc: Document, url: string): PageScanResult {
  if (/\/sales\/(?:lead|people)\//i.test(url)) {
    return {
      pageType: 'profile',
      profile: extractProfilePage(doc, url)
    };
  }

  if (/\/sales\/search\/people/i.test(url)) {
    return {
      pageType: 'search',
      results: extractSearchResults(doc)
    };
  }

  return {
    pageType: 'unsupported',
    url
  };
}

function setNativeInputValue(element: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const prototype =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value');
  if (descriptor?.set) {
    descriptor.set.call(element, value);
  } else {
    element.value = value;
  }
  element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
}

export function insertMessageIntoComposer(
  doc: Document,
  subject: string,
  body: string
): { inserted: boolean; reason?: string } {
  const subjectInput = doc.querySelector<HTMLInputElement>(
    'input[placeholder*="Subject" i], input[aria-label*="Subject" i], input[name="subject"]'
  );

  if (subjectInput && subject.trim()) {
    subjectInput.focus();
    setNativeInputValue(subjectInput, subject);
  }

  const textarea = doc.querySelector<HTMLTextAreaElement>(
    'textarea[placeholder*="message" i], textarea[aria-label*="message" i], textarea[name="message"], textarea.compose-form__message-field'
  );

  if (textarea) {
    textarea.focus();
    setNativeInputValue(textarea, body);
    return { inserted: true };
  }

  const editable = doc.querySelector<HTMLElement>(
    'div[role="textbox"][contenteditable="true"], [contenteditable="true"][aria-label*="message" i], .msg-form__contenteditable[contenteditable="true"]'
  );

  if (editable) {
    editable.focus();
    editable.textContent = body;
    editable.dispatchEvent(new InputEvent('input', { bubbles: true, data: body, inputType: 'insertText' }));
    return { inserted: true };
  }

  return {
    inserted: false,
    reason: 'Open the Message or InMail box on Sales Navigator first, then click Insert Draft again.'
  };
}
