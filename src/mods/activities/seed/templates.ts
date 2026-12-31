// Demo wording for seeded activities (plan C section 7). Plain business English with Philippine
// context; never a placeholder sentence.

export const SUBJECTS = {
  CALL: [
    'Discovery call',
    'Pricing follow-up',
    'Delivery schedule check',
    'Renewal check-in',
    'Payment terms discussion',
    'Demo scheduling',
    'Order status update',
  ],
  EMAIL: [
    'Sent quotation',
    'Proposal revisions',
    'Product brochure and price list',
    'Meeting recap',
    'Statement of account',
    'Contract draft for review',
  ],
  MEETING: [
    'Site visit',
    'Product demo',
    'Quarterly business review',
    'Kick-off meeting',
    'Contract walkthrough',
  ],
  NOTE: [
    'Prefers Viber over email',
    'Budget approval moves to next quarter',
    'Decision maker is the CFO',
    'Asked for local references',
    'Needs a BIR-registered official receipt',
  ],
  TASK: [
    'Send revised quotation',
    'Prepare proposal deck',
    'Call back about delivery',
    'Follow up on payment',
    'Book site visit',
    'Send contract for signature',
  ],
} as const;

export const BODIES = {
  CALL: [
    'Confirmed the volume for the first quarter. Will send updated pricing.',
    'Asked about delivery lead times to their provincial branches.',
    'Wants installment terms over six months.',
    'Spoke with purchasing; approval sits with the general manager.',
    '',
  ],
  EMAIL: [
    'Attached the quotation valid for 30 days.',
    'Sent the revised scope with the second site included.',
    'Shared the price list and product sheets.',
    '',
  ],
  MEETING: [
    'Walked the warehouse and agreed on the installation plan.',
    'Demo went well; the operations team asked for a trial.',
    'Reviewed last quarter and the renewal timeline.',
    '',
  ],
  NOTE: [
    'Reach the owner through Viber in the morning.',
    'Fiscal year starts in April for this account.',
    '',
  ],
  TASK: ['', 'Include the volume discount discussed on the last call.'],
} as const;

export const CALL_OUTCOMES = [
  'CONNECTED',
  'CONNECTED',
  'NO_ANSWER',
  'CONNECTED',
  'VOICEMAIL',
  'CONNECTED',
  'BUSY',
] as const;

/** 20-step kind rhythm: CALL 7, EMAIL 5, MEETING 3, NOTE 2, TASK 3 (300 rows: 45 tasks). */
export const KIND_RHYTHM = [
  'CALL',
  'EMAIL',
  'CALL',
  'MEETING',
  'EMAIL',
  'CALL',
  'NOTE',
  'TASK',
  'CALL',
  'EMAIL',
  'MEETING',
  'CALL',
  'TASK',
  'EMAIL',
  'CALL',
  'NOTE',
  'CALL',
  'TASK',
  'EMAIL',
  'MEETING',
] as const;

export const pick = <T>(list: readonly T[], i: number): T => list[i % list.length]!;
