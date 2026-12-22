const SHEET_NAME = 'Leads';
const SHARED_SECRET = 'CHANGE_THIS_TO_YOUR_SECRET_KEY';

const HEADERS = [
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

function jsonResponse(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function isAuthorized(token) {
  return String(token || '').trim() === SHARED_SECRET;
}

function getOrCreateLeadsSheet() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = spreadsheet.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(SHEET_NAME);
  }
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold');
  }
  return sheet;
}

function rowToLead(row) {
  return {
    leadKey: String(row[0] || ''),
    dateAdded: String(row[1] || ''),
    fullName: String(row[2] || ''),
    currentRole: String(row[3] || ''),
    bankCompany: String(row[4] || ''),
    yearsInBank: Number(row[5] || 0),
    degreeStatus: String(row[6] || ''),
    school: String(row[7] || ''),
    score: Number(row[8] || 0),
    tier: String(row[9] || 'Review'),
    qualificationNotes: String(row[10] || ''),
    openProfile: String(row[11] || '').toLowerCase() === 'yes',
    outreachChannel: String(row[12] || 'LinkedIn Message'),
    status: String(row[13] || 'New'),
    lastContacted: String(row[14] || ''),
    nextFollowUp: String(row[15] || ''),
    profileUrl: String(row[16] || ''),
    notes: String(row[17] || '')
  };
}

function leadToRow(lead) {
  return [
    lead.leadKey || '',
    lead.dateAdded || '',
    lead.fullName || '',
    lead.currentRole || '',
    lead.bankCompany || '',
    Number(lead.yearsInBank || 0),
    lead.degreeStatus || '',
    lead.school || '',
    Number(lead.score || 0),
    lead.tier || 'Review',
    lead.qualificationNotes || '',
    lead.openProfile ? 'Yes' : 'No',
    lead.outreachChannel || 'LinkedIn Message',
    lead.status || 'New',
    lead.lastContacted || '',
    lead.nextFollowUp || '',
    lead.profileUrl || '',
    lead.notes || ''
  ];
}

function doGet(e) {
  const token = e && e.parameter ? e.parameter.token : '';
  const action = e && e.parameter ? e.parameter.action : 'list';

  if (!isAuthorized(token)) {
    return jsonResponse({ ok: false, error: 'Unauthorized: invalid secret token.' });
  }

  const sheet = getOrCreateLeadsSheet();

  if (action === 'ping') {
    return jsonResponse({
      ok: true,
      message: 'Connected to "' + SpreadsheetApp.getActiveSpreadsheet().getName() + '".'
    });
  }

  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) {
    return jsonResponse({ ok: true, leads: [] });
  }

  const values = sheet.getRange(2, 1, lastRow - 1, HEADERS.length).getDisplayValues();
  const leads = values
    .filter(function (row) {
      return String(row[0] || '').trim() !== '';
    })
    .map(rowToLead);

  return jsonResponse({ ok: true, leads: leads });
}

function doPost(e) {
  let payload;
  try {
    payload = JSON.parse(e.postData.contents);
  } catch (err) {
    return jsonResponse({ ok: false, error: 'Invalid JSON request body.' });
  }

  if (!isAuthorized(payload.token)) {
    return jsonResponse({ ok: false, error: 'Unauthorized: invalid secret token.' });
  }

  if (payload.action !== 'upsert' || !payload.lead || !payload.lead.leadKey) {
    return jsonResponse({ ok: false, error: 'Missing lead payload or leadKey.' });
  }

  const sheet = getOrCreateLeadsSheet();
  const rowValues = leadToRow(payload.lead);
  const lastRow = sheet.getLastRow();

  if (lastRow > 1) {
    const existingKeys = sheet.getRange(2, 1, lastRow - 1, 1).getDisplayValues();
    for (let i = 0; i < existingKeys.length; i++) {
      if (String(existingKeys[i][0]).trim() === String(payload.lead.leadKey).trim()) {
        sheet.getRange(i + 2, 1, 1, HEADERS.length).setValues([rowValues]);
        return jsonResponse({ ok: true, message: 'Updated lead in Google Sheets.' });
      }
    }
  }

  sheet.appendRow(rowValues);
  return jsonResponse({ ok: true, message: 'Added new lead to Google Sheets.' });
}
