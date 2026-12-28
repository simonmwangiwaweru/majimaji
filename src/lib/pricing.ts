import {
  Customer,
  CustomerSummary,
  DashboardSummary,
  EntryType,
  PRICING,
  PricingStepResult,
  WaterEntry,
} from '../types';

/** Current YYYY-MM-DD date in Nairobi (Africa/Nairobi, UTC+3). */
export function getNairobiToday(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Nairobi',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function getNairobiMonthLabel(isoDate: string): string {
  const d = new Date(`${isoDate.slice(0, 7)}-01T00:00:00Z`);
  return d.toLocaleDateString('en-KE', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function diffDays(aIso: string, bIso: string): number {
  const ms =
    new Date(`${bIso}T00:00:00Z`).getTime() - new Date(`${aIso}T00:00:00Z`).getTime();
  return Math.round(ms / 86400000);
}

export function formatShortDate(iso?: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-KE', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}

export function formatDateTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-KE', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Africa/Nairobi',
  });
}

export function formatKSh(amount: number): string {
  return `KSh ${Math.abs(Math.round(amount)).toLocaleString('en-KE')}`;
}

export function makeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

/**
 * Deterministic single-step Majimaji pricing engine.
 * Rules:
 * 1. Jerrycans owed to a customer are used FIRST at KSh 0 charge.
 * 2. Remaining billable jerrycans always round UP to whole sets of 3 for KSh 20.
 * 3. Unused jerrycans from the rounded-up set are owed back to the customer.
 * 4. Money paid reduces balance (or creates advance credit if balance < 0).
 */
export function computePricingStep(
  owedBefore: number,
  jerrycansTaken: number,
  amountPaid: number,
  offlineOwedSnapshot?: number,
): PricingStepResult {
  const safeOwedBefore = Math.max(0, Math.round(owedBefore || 0));
  const safeTaken = Math.max(0, Math.round(jerrycansTaken || 0));
  const safePaid = Math.max(0, Number(amountPaid) || 0);

  const usedFromOwed = Math.min(safeTaken, safeOwedBefore);
  const billableCans = safeTaken - usedFromOwed;
  const sets = billableCans > 0 ? Math.ceil(billableCans / PRICING.cansPerSet) : 0;
  const charge = sets * PRICING.costPerSet;
  const addedOwed = sets * PRICING.cansPerSet - billableCans;
  const owedAfter = safeOwedBefore - usedFromOwed + addedOwed;
  const moneyDelta = charge - safePaid;

  // Detect offline conflict: two phones both assumed owed cans were available
  const offlineConflict =
    typeof offlineOwedSnapshot === 'number' &&
    safeTaken > 0 &&
    offlineOwedSnapshot > safeOwedBefore &&
    Math.min(safeTaken, offlineOwedSnapshot) > usedFromOwed;

  return {
    owedBefore: safeOwedBefore,
    usedFromOwed,
    billableCans,
    sets,
    charge,
    addedOwed,
    owedAfter,
    moneyDelta,
    offlineConflict,
  };
}

export function inferEntryType(
  jerrycansTaken: number,
  amountPaid: number,
  isAdvanceFlag: boolean,
  owedBefore: number,
): EntryType {
  if (jerrycansTaken <= 0) {
    return isAdvanceFlag ? 'advance' : 'payment';
  }
  if (amountPaid <= 0 && owedBefore >= jerrycansTaken) {
    return 'collect';
  }
  return 'sale';
}

function entrySortAsc(a: WaterEntry, b: WaterEntry): number {
  if (a.date !== b.date) return a.date.localeCompare(b.date);
  return (a.createdAt || '').localeCompare(b.createdAt || '');
}

export function summarizeCustomer(
  customer: Customer,
  allEntries: WaterEntry[],
  today: string,
): CustomerSummary {
  const monthPrefix = today.slice(0, 7);
  const activeEntries = allEntries
    .filter((e) => e.customerId === customer.id && !e.deleted)
    .sort(entrySortAsc);

  let runningBalance = 0;
  let owedCans = 0;
  let cashPaidThisMonth = 0;
  let needsReview = false;
  let reviewReason = '';
  let cycleStartDate = today;
  let latestEntryPromisedDate = '';

  const computedAsc = activeEntries.map((entry) => {
    const calc = computePricingStep(
      owedCans,
      entry.jerrycansTaken,
      entry.amountPaid,
      entry.offlineOwedSnapshot,
    );
    runningBalance += calc.moneyDelta;
    owedCans = calc.owedAfter;

    if (entry.date.startsWith(monthPrefix)) {
      cashPaidThisMonth += Number(entry.amountPaid) || 0;
    }
    if (entry.promisedDate) {
      latestEntryPromisedDate = entry.promisedDate;
    }
    if (calc.offlineConflict) {
      needsReview = true;
      reviewReason = `Offline sync conflict on ${formatShortDate(entry.date)}: two entries used the same owed jerrycans.`;
    }
    return { ...entry, calc, runningBalance };
  });

  if (activeEntries.length > 0) {
    const firstUnsettled = computedAsc.find((e) => e.runningBalance > 0) || computedAsc[0];
    cycleStartDate = firstUnsettled.date;
  }

  const effectivePromisedDate = customer.promisedDate || latestEntryPromisedDate || '';
  const owesOverLimit = runningBalance > PRICING.debtFlagLimit;
  const pastPromisedDate = Boolean(
    runningBalance > 0 && effectivePromisedDate && effectivePromisedDate < today,
  );
  const isOverdue = owesOverLimit || pastPromisedDate;

  const status =
    runningBalance < 0
      ? 'credit'
      : isOverdue
        ? 'overdue'
        : runningBalance > 0
          ? 'owes'
          : 'settled';

  const daysPastDue =
    effectivePromisedDate && effectivePromisedDate < today
      ? diffDays(effectivePromisedDate, today)
      : 0;
  const daysUntilDue =
    effectivePromisedDate && effectivePromisedDate >= today
      ? diffDays(today, effectivePromisedDate)
      : 0;

  return {
    ...customer,
    balance: runningBalance,
    absBalance: Math.abs(runningBalance),
    jerrycansOwed: owedCans,
    cashPaidThisMonth,
    owesOverLimit,
    pastPromisedDate,
    isOverdue,
    needsReview,
    reviewReason,
    status,
    cycleStartDate,
    daysPastDue,
    daysUntilDue,
    effectivePromisedDate,
    entries: [...computedAsc].reverse(),
  };
}

export function buildDashboardSummary(
  customers: Customer[],
  entries: WaterEntry[],
  today: string,
): { summaries: CustomerSummary[]; dashboard: DashboardSummary } {
  const summaries = customers.map((c) => summarizeCustomer(c, entries, today));

  const sorted = [...summaries].sort((a, b) => {
    const rank = (c: CustomerSummary) =>
      c.needsReview ? -1 : c.isOverdue ? 0 : c.balance > 0 ? 1 : c.balance < 0 ? 2 : 3;
    return rank(a) - rank(b) || b.balance - a.balance || a.name.localeCompare(b.name);
  });

  const totalOwed = sorted.reduce((sum, c) => sum + (c.balance > 0 ? c.balance : 0), 0);
  const totalCredit = sorted.reduce((sum, c) => sum + (c.balance < 0 ? Math.abs(c.balance) : 0), 0);
  const totalCansOwed = sorted.reduce((sum, c) => sum + c.jerrycansOwed, 0);
  const collectedThisMonth = sorted.reduce((sum, c) => sum + c.cashPaidThisMonth, 0);

  return {
    summaries: sorted,
    dashboard: {
      totalOwed,
      totalCredit,
      totalCansOwed,
      collectedThisMonth,
      overdueCustomers: sorted.filter((c) => c.isOverdue),
      owingCustomers: sorted.filter((c) => c.balance > 0),
      creditCustomers: sorted.filter((c) => c.balance < 0),
      reviewCustomers: sorted.filter((c) => c.needsReview),
    },
  };
}

/** Fuzzy duplicate detection for new customer names (supports numbers & nicknames). */
export function findSimilarCustomers(name: string, customers: Customer[]): Customer[] {
  const query = name.trim().toLowerCase().replace(/\s+/g, ' ');
  if (query.length < 2) return [];

  const compactQuery = query.replace(/[^a-z0-9]/g, '');

  return customers.filter((c) => {
    const target = c.name.trim().toLowerCase().replace(/\s+/g, ' ');
    const compactTarget = target.replace(/[^a-z0-9]/g, '');
    if (target === query || compactTarget === compactQuery) return true;
    if (query.length >= 3 && (target.includes(query) || query.includes(target))) return true;
    // Simple edit-distance check for short typo variations
    if (Math.abs(compactQuery.length - compactTarget.length) <= 2 && compactQuery.length >= 4) {
      return levenshtein(compactQuery, compactTarget) <= 2;
    }
    return false;
  });
}

function levenshtein(a: string, b: string): number {
  const dp: number[][] = Array.from({ length: a.length + 1 }, () =>
    Array(b.length + 1).fill(0),
  );
  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[a.length][b.length];
}

/** Match spoken customer name against known customers. */
export function matchCustomersByVoiceName(
  spokenName: string,
  customers: Customer[],
): Customer[] {
  const clean = spokenName.trim().toLowerCase();
  if (!clean) return [];
  const exact = customers.filter((c) => c.nameLower === clean);
  if (exact.length === 1) return exact;
  const fuzzy = findSimilarCustomers(spokenName, customers);
  return fuzzy;
}

/** Build the 3 sample accounts from the project brief (explicit one-time seed action). */
export function createSeedData(today: string): { customers: Customer[]; entries: WaterEntry[] } {
  const nowIso = new Date().toISOString();
  const shift = (days: number) => {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };

  const customers: Customer[] = [
    {
      id: 'mama-lucy',
      name: 'Mama Lucy',
      nameLower: 'mama lucy',
      plot: 'Gate 4, Lower Lane',
      promisedDate: shift(-4),
      promisedDateHistory: [],
      createdBy: 'Mom',
      createdAt: `${shift(-18)}T08:00:00.000Z`,
      updatedAt: nowIso,
    },
    {
      id: 'number-12',
      name: 'Number 12',
      nameLower: 'number 12',
      plot: 'Plot 12, Corner Flat',
      promisedDate: shift(6),
      promisedDateHistory: [],
      createdBy: 'Dad',
      createdAt: `${shift(-6)}T09:00:00.000Z`,
      updatedAt: nowIso,
    },
    {
      id: 'mama-kamau',
      name: 'Mama Kamau',
      nameLower: 'mama kamau',
      plot: 'Blue Door, Top Row',
      promisedDate: '',
      promisedDateHistory: [],
      createdBy: 'Simon',
      createdAt: `${shift(-10)}T10:00:00.000Z`,
      updatedAt: nowIso,
    },
  ];

  // Balances verified with owed-first pricing:
  // Mama Lucy: 6 cans (+40, 0 owed) + 4 cans (+40, 2 owed) - 20 paid + 11 cans (2 used, 9 billable -> +60, 2 owed) = Owes 120, 2 owed
  // Number 12: 5 cans (+40, 1 owed) + 4 cans (1 used, 3 billable -> +20, paid 20) = Owes 40, 0 owed (or 2+0 etc)
  // Let's keep exact simple counts:
  // Mama Lucy: 6 (+40, 0 owed), 4 (+40, 2 owed), payment 20 (-20), 11 (2 owed used -> 9 billable -> +60, 0 owed) => wait, to leave 2 owed:
  //   6 (+40, 0 owed), 4 (+40, 2 owed), pay 20 (-20), 9 (2 owed used -> 7 billable -> 3 sets = +60, 2 owed!) -> Total Owes KSh 120, 2 cans owed!
  // Number 12: 5 (+40, 1 owed), 2 (1 used, 1 billable -> +20, paid 20, 2 owed? Wait: 3 billable + 1 paid):
  //   5 (+40, 1 owed), 3 (1 used, 2 billable -> +20, paid 20, 1 owed!) -> Total Owes KSh 40, 1 can owed!
  // Mama Kamau: advance 140 (-140, 0 owed), 4 cans (+40, 2 owed) -> Total Credit KSh 100, 2 cans owed!
  const entries: WaterEntry[] = [
    {
      id: 'seed_ml_1',
      customerId: 'mama-lucy',
      customerName: 'Mama Lucy',
      type: 'sale',
      jerrycansTaken: 6,
      amountPaid: 0,
      description: 'Two sets on account',
      date: shift(-18),
      promisedDate: '',
      recordedBy: 'Mom',
      source: 'seed',
      deleted: false,
      createdAt: `${shift(-18)}T08:15:00.000Z`,
      updatedAt: `${shift(-18)}T08:15:00.000Z`,
    },
    {
      id: 'seed_ml_2',
      customerId: 'mama-lucy',
      customerName: 'Mama Lucy',
      type: 'sale',
      jerrycansTaken: 4,
      amountPaid: 0,
      description: 'Four jerrycans (2 owed back)',
      date: shift(-14),
      promisedDate: shift(-4),
      recordedBy: 'Dad',
      source: 'seed',
      deleted: false,
      createdAt: `${shift(-14)}T11:00:00.000Z`,
      updatedAt: `${shift(-14)}T11:00:00.000Z`,
    },
    {
      id: 'seed_ml_3',
      customerId: 'mama-lucy',
      customerName: 'Mama Lucy',
      type: 'payment',
      jerrycansTaken: 0,
      amountPaid: 20,
      description: 'Part payment',
      date: shift(-9),
      promisedDate: '',
      recordedBy: 'Simon',
      source: 'seed',
      deleted: false,
      createdAt: `${shift(-9)}T14:20:00.000Z`,
      updatedAt: `${shift(-9)}T14:20:00.000Z`,
    },
    {
      id: 'seed_ml_4',
      customerId: 'mama-lucy',
      customerName: 'Mama Lucy',
      type: 'sale',
      jerrycansTaken: 9,
      amountPaid: 0,
      description: 'Morning fetch (used 2 owed first)',
      date: shift(-7),
      promisedDate: '',
      recordedBy: 'Francis',
      source: 'seed',
      deleted: false,
      createdAt: `${shift(-7)}T07:45:00.000Z`,
      updatedAt: `${shift(-7)}T07:45:00.000Z`,
    },
    {
      id: 'seed_n12_1',
      customerId: 'number-12',
      customerName: 'Number 12',
      type: 'sale',
      jerrycansTaken: 5,
      amountPaid: 0,
      description: 'Five jerrycans (1 owed back)',
      date: shift(-6),
      promisedDate: shift(6),
      recordedBy: 'Dad',
      source: 'seed',
      deleted: false,
      createdAt: `${shift(-6)}T09:10:00.000Z`,
      updatedAt: `${shift(-6)}T09:10:00.000Z`,
    },
    {
      id: 'seed_n12_2',
      customerId: 'number-12',
      customerName: 'Number 12',
      type: 'sale',
      jerrycansTaken: 3,
      amountPaid: 20,
      description: 'Paid one set, used 1 owed',
      date: shift(-3),
      promisedDate: '',
      recordedBy: 'Mom',
      source: 'seed',
      deleted: false,
      createdAt: `${shift(-3)}T16:30:00.000Z`,
      updatedAt: `${shift(-3)}T16:30:00.000Z`,
    },
    {
      id: 'seed_mk_1',
      customerId: 'mama-kamau',
      customerName: 'Mama Kamau',
      type: 'advance',
      jerrycansTaken: 0,
      amountPaid: 140,
      description: 'Advance payment',
      date: shift(-10),
      promisedDate: '',
      recordedBy: 'Simon',
      source: 'seed',
      deleted: false,
      createdAt: `${shift(-10)}T10:05:00.000Z`,
      updatedAt: `${shift(-10)}T10:05:00.000Z`,
    },
    {
      id: 'seed_mk_2',
      customerId: 'mama-kamau',
      customerName: 'Mama Kamau',
      type: 'sale',
      jerrycansTaken: 4,
      amountPaid: 0,
      description: 'Took 4 cans against credit',
      date: shift(-5),
      promisedDate: '',
      recordedBy: 'Francis',
      source: 'seed',
      deleted: false,
      createdAt: `${shift(-5)}T12:15:00.000Z`,
      updatedAt: `${shift(-5)}T12:15:00.000Z`,
    },
  ];

  return { customers, entries };
}
