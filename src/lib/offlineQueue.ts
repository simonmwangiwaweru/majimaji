import { AdminName, ChangeHistory, Customer, QueuedOp, WaterEntry } from '../types';

const KEYS = {
  admin: 'majimaji_active_admin_v1',
  queue: 'majimaji_offline_queue_v1',
  customers: 'majimaji_cache_customers_v1',
  entries: 'majimaji_cache_entries_v1',
  history: 'majimaji_cache_history_v1',
};

function safeRead<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWrite(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota failures
  }
}

export function getSavedAdmin(): AdminName {
  const raw = localStorage.getItem(KEYS.admin);
  if (raw === 'Simon' || raw === 'Dad' || raw === 'Mom' || raw === 'Francis') return raw;
  return 'Simon';
}

export function saveActiveAdmin(admin: AdminName): void {
  try {
    localStorage.setItem(KEYS.admin, admin);
  } catch {
    // ignore
  }
}

export function loadOfflineQueue(): QueuedOp[] {
  return safeRead<QueuedOp[]>(KEYS.queue, []);
}

export function saveOfflineQueue(queue: QueuedOp[]): void {
  safeWrite(KEYS.queue, queue);
}

export function enqueueOp(op: QueuedOp): QueuedOp[] {
  const current = loadOfflineQueue();
  const next = [...current.filter((item) => item.id !== op.id), op];
  saveOfflineQueue(next);
  return next;
}

export function loadCachedLedger(): {
  customers: Customer[];
  entries: WaterEntry[];
  history: ChangeHistory[];
} {
  return {
    customers: safeRead<Customer[]>(KEYS.customers, []),
    entries: safeRead<WaterEntry[]>(KEYS.entries, []),
    history: safeRead<ChangeHistory[]>(KEYS.history, []),
  };
}

export function saveCachedLedger(data: {
  customers?: Customer[];
  entries?: WaterEntry[];
  history?: ChangeHistory[];
}): void {
  if (data.customers) safeWrite(KEYS.customers, data.customers);
  if (data.entries) safeWrite(KEYS.entries, data.entries);
  if (data.history) safeWrite(KEYS.history, data.history);
}
