/**
 * Philippine non-working days 2026-2027 (national only; local holidays are not included).
 * Business hours skip every date here (SYNTHESIS graft 9, DECISIONS row 12). A special (working)
 * day such as the EDSA anniversary is an ordinary working day and is not listed.
 *
 * Sources (Official Gazette / Supreme Court E-Library / PCO):
 * - 2026: Proclamation No. 1006, s. 2025 (3 Sep 2025), regular holidays, special (non-working)
 *   days and additional special (non-working) days for 2026;
 *   https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/7/99678
 *   Eid'l Fitr: Proclamation No. 1189, s. 2026 (12 Mar 2026) - Friday 20 March 2026.
 *   Eid'l Adha: Proclamation No. 1264, s. 2026 (21 May 2026) - Wednesday 27 May 2026.
 * - 2027: Proclamation No. 1427, s. 2026 (8 Sep 2026);
 *   https://pco.gov.ph/wp-content/uploads/2026/09/20260908-PROC-1427-FRM.pdf
 *   Eid'l Fitr and Eid'l Adha 2027 are proclaimed separately once the NCMF recommends the dates
 *   (Section 2); not proclaimed as of 31 Dec 2026, so they are not here yet. Add them when issued.
 *
 * Adding a year or an ad-hoc proclamation is a Staff PR: one line per date, with its source.
 */
export type HolidayKind = 'REGULAR' | 'SPECIAL_NON_WORKING';

export interface Holiday {
  date: string;
  name: string;
  kind: HolidayKind;
}

const R = 'REGULAR' as const;
const S = 'SPECIAL_NON_WORKING' as const;

export const PH_HOLIDAYS: readonly Holiday[] = [
  // 2026 - Proclamation No. 1006, s. 2025 (+ 1189, 1264 for the Eids)
  { date: '2026-01-01', name: "New Year's Day", kind: R },
  { date: '2026-02-17', name: 'Chinese New Year', kind: S },
  { date: '2026-03-20', name: "Eid'l Fitr", kind: R },
  { date: '2026-04-02', name: 'Maundy Thursday', kind: R },
  { date: '2026-04-03', name: 'Good Friday', kind: R },
  { date: '2026-04-04', name: 'Black Saturday', kind: S },
  { date: '2026-04-09', name: 'Araw ng Kagitingan', kind: R },
  { date: '2026-05-01', name: 'Labor Day', kind: R },
  { date: '2026-05-27', name: "Eid'l Adha", kind: R },
  { date: '2026-06-12', name: 'Independence Day', kind: R },
  { date: '2026-08-21', name: 'Ninoy Aquino Day', kind: S },
  { date: '2026-08-31', name: 'National Heroes Day', kind: R },
  { date: '2026-11-01', name: "All Saints' Day", kind: S },
  { date: '2026-11-02', name: "All Souls' Day", kind: S },
  { date: '2026-11-30', name: 'Bonifacio Day', kind: R },
  { date: '2026-12-08', name: 'Feast of the Immaculate Conception of Mary', kind: S },
  { date: '2026-12-24', name: 'Christmas Eve', kind: S },
  { date: '2026-12-25', name: 'Christmas Day', kind: R },
  { date: '2026-12-30', name: 'Rizal Day', kind: R },
  { date: '2026-12-31', name: 'Last Day of the Year', kind: S },
  // 2027 - Proclamation No. 1427, s. 2026
  { date: '2027-01-01', name: "New Year's Day", kind: R },
  { date: '2027-02-06', name: 'Chinese New Year', kind: S },
  { date: '2027-03-25', name: 'Maundy Thursday', kind: R },
  { date: '2027-03-26', name: 'Good Friday', kind: R },
  { date: '2027-03-27', name: 'Black Saturday', kind: S },
  { date: '2027-04-09', name: 'Araw ng Kagitingan', kind: R },
  { date: '2027-05-01', name: 'Labor Day', kind: R },
  { date: '2027-06-12', name: 'Independence Day', kind: R },
  { date: '2027-08-21', name: 'Ninoy Aquino Day', kind: S },
  { date: '2027-08-30', name: 'National Heroes Day', kind: R },
  { date: '2027-11-01', name: "All Saints' Day", kind: S },
  { date: '2027-11-02', name: "All Souls' Day", kind: S },
  { date: '2027-11-30', name: 'Bonifacio Day', kind: R },
  { date: '2027-12-08', name: 'Feast of the Immaculate Conception of Mary', kind: S },
  { date: '2027-12-24', name: 'Christmas Eve', kind: S },
  { date: '2027-12-25', name: 'Christmas Day', kind: R },
  { date: '2027-12-30', name: 'Rizal Day', kind: R },
  { date: '2027-12-31', name: 'Last Day of the Year', kind: S },
];

/** Years the list covers. Outside them only weekends are skipped. */
export const HOLIDAY_YEARS: readonly number[] = [2026, 2027];

const BY_DATE = new Map(PH_HOLIDAYS.map((h) => [h.date, h]));

/** The national holiday on a Manila calendar date ('YYYY-MM-DD'), or null. */
export const holidayOn = (date: string): Holiday | null => BY_DATE.get(date) ?? null;
