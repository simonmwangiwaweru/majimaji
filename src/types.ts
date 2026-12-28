export const ADMINS = ['Simon', 'Dad', 'Mom', 'Francis'] as const;
export type AdminName = (typeof ADMINS)[number];

export type EntryType = 'sale' | 'payment' | 'advance' | 'collect';
export type EntrySource = 'manual' | 'voice' | 'seed';

export const PRICING = {
  cansPerSet: 3,
  costPerSet: 20,
  debtFlagLimit: 100,
} as const;

export interface Customer {
  id: string;
  name: string;
  nameLower: string;
  plot?: string;
  promisedDate?: string; // YYYY-MM-DD or ''
  promisedDateHistory?: string[]; // previous promised dates preserved
  createdBy: AdminName;
  createdAt: string;
  updatedAt: string;
}

export interface WaterEntry {
  id: string;
  customerId: string;
  customerName: string;
  type: EntryType;
  jerrycansTaken: number;
  amountPaid: number;
  description?: string;
  date: string; // YYYY-MM-DD
  promisedDate?: string; // YYYY-MM-DD or ''
  recordedBy: AdminName;
  offlineOwedSnapshot?: number;
  source?: EntrySource;
  deleted: boolean;
  deletedAt?: string;
  deletedBy?: AdminName | '';
  createdAt: string;
  updatedAt: string;
  /** Local-only UI indicator while waiting in offline queue */
  pendingSync?: boolean;
}

export interface ChangeHistory {
  id: string;
  entityType: 'entry' | 'customer';
  entityId: string;
  customerId: string;
  action: 'edit' | 'delete' | 'restore' | 'due_date_change';
  summary?: string;
  previousData?: Record<string, unknown>;
  nextData?: Record<string, unknown>;
  editedBy: AdminName;
  editedAt: string;
}

export interface AppMetaReminders {
  lastSentDate?: string;
  lastSentStatus?: string;
  scheduledTime?: string;
}

export interface PricingStepResult {
  owedBefore: number;
  usedFromOwed: number;
  billableCans: number;
  sets: number;
  charge: number;
  addedOwed: number;
  owedAfter: number;
  moneyDelta: number;
  offlineConflict: boolean;
}

export interface ComputedEntry extends WaterEntry {
  calc: PricingStepResult;
  runningBalance: number;
}

export type AccountStatus = 'overdue' | 'owes' | 'credit' | 'settled';

export interface CustomerSummary extends Customer {
  balance: number; // >0 owes us, <0 credit we hold, 0 settled
  absBalance: number;
  jerrycansOwed: number;
  cashPaidThisMonth: number;
  owesOverLimit: boolean;
  pastPromisedDate: boolean;
  isOverdue: boolean;
  needsReview: boolean;
  reviewReason: string;
  status: AccountStatus;
  cycleStartDate: string;
  daysPastDue: number;
  daysUntilDue: number;
  effectivePromisedDate: string;
  entries: ComputedEntry[]; // newest first for display
}

export interface DashboardSummary {
  totalOwed: number;
  totalCredit: number;
  totalCansOwed: number;
  collectedThisMonth: number;
  overdueCustomers: CustomerSummary[];
  owingCustomers: CustomerSummary[];
  creditCustomers: CustomerSummary[];
  reviewCustomers: CustomerSummary[];
}

export type QueuedOp =
  | { kind: 'upsert_customer'; id: string; data: Customer; queuedAt: string }
  | { kind: 'upsert_entry'; id: string; data: WaterEntry; queuedAt: string }
  | { kind: 'update_entry'; id: string; entryId: string; patch: Partial<WaterEntry>; queuedAt: string }
  | { kind: 'update_customer'; id: string; customerId: string; patch: Partial<Customer>; queuedAt: string }
  | { kind: 'add_history'; id: string; data: ChangeHistory; queuedAt: string };

export interface VoiceParsedResult {
  transcript: string;
  parsed: {
    customerName: string;
    jerrycansTaken: number;
    amountPaid: number;
    isAdvance: boolean;
    promisedDate: string;
    description: string;
    ambiguityNote: string;
  };
}
