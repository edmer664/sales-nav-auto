import type { SearchPreset } from './types';

export const DEFAULT_SEARCH_PRESETS: readonly SearchPreset[] = [
  {
    id: 'bancassurance-rm',
    title: 'Bancassurance & Relationship Managers',
    summary: 'High-conversion client-facing bankers already comfortable with financial targets and wealth products.',
    booleanKeywords:
      '("Bancassurance" OR "Relationship Manager" OR "Personal Banker" OR "Wealth Manager") AND ("BDO" OR "BPI" OR "Metrobank" OR "Security Bank" OR "UnionBank" OR "RCBC" OR "PNB" OR "Chinabank" OR "EastWest")',
    recommendedFilters: [
      'Geography: Philippines (or Metro Manila)',
      'Years in current role: 1 to 5 years',
      'Spotlights: Changed jobs recently or Posted on LinkedIn in 30 days'
    ]
  },
  {
    id: 'branch-officers-sales',
    title: 'Branch Officers & Bank Sales',
    summary: 'Branch sales officers, account officers, and loan officers seeking higher income ceilings and flexibility.',
    booleanKeywords:
      '("Branch Officer" OR "Branch Manager" OR "Account Officer" OR "Sales Officer" OR "Loan Officer") AND ("Bank" OR "Unibank" OR "Savings Bank")',
    recommendedFilters: [
      'Geography: Philippines',
      'Industry: Banking',
      'Years of experience: 2 to 8 years'
    ]
  },
  {
    id: 'tellers-csa-degree',
    title: 'Bank Tellers & New Accounts (Degree Holders)',
    summary: 'Frontline bank staff with strong client rapport who are often eager for career growth beyond branch operations.',
    booleanKeywords:
      '("Bank Teller" OR "Customer Service Assistant" OR "New Accounts" OR "Client Services") AND ("BDO" OR "BPI" OR "Metrobank" OR "LandBank" OR "PNB" OR "PSBank" OR "RCBC") AND ("Bachelor" OR "BS" OR "BSBA" OR "BSA")',
    recommendedFilters: [
      'Geography: Philippines',
      'Years in current company: 1 to 4 years',
      'Connection: 2nd-degree connections'
    ]
  }
];
