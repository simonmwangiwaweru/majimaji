import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  limit,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { AppMetaReminders, ChangeHistory, Customer, WaterEntry } from '../types';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

/** Validate Firestore connectivity on app startup. */
export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes('offline')) {
      console.warn('Firestore client is currently offline — local cache/queue active.');
    }
    return false;
  }
}

/** Strip undefined and local-only fields so Firestore validation rules pass cleanly. */
function cleanCustomerPayload(c: Customer): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: c.id,
    name: c.name.trim().slice(0, 80),
    nameLower: c.name.trim().toLowerCase().slice(0, 80),
    createdBy: c.createdBy,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
  if (typeof c.plot === 'string') out.plot = c.plot.trim().slice(0, 120);
  if (typeof c.promisedDate === 'string') out.promisedDate = c.promisedDate.trim();
  if (Array.isArray(c.promisedDateHistory)) {
    out.promisedDateHistory = c.promisedDateHistory.slice(-30);
  }
  return out;
}

function cleanEntryPayload(e: WaterEntry): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: e.id,
    customerId: e.customerId,
    customerName: e.customerName.trim().slice(0, 80),
    type: e.type,
    jerrycansTaken: Math.max(0, Math.min(500, Math.round(e.jerrycansTaken || 0))),
    amountPaid: Math.max(0, Math.min(500000, Number(e.amountPaid) || 0)),
    date: e.date,
    recordedBy: e.recordedBy,
    deleted: Boolean(e.deleted),
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
  };
  if (typeof e.description === 'string') out.description = e.description.trim().slice(0, 200);
  if (typeof e.promisedDate === 'string') out.promisedDate = e.promisedDate.trim();
  if (typeof e.offlineOwedSnapshot === 'number') {
    out.offlineOwedSnapshot = Math.max(0, Math.min(500, Math.round(e.offlineOwedSnapshot)));
  }
  if (e.source) out.source = e.source;
  if (typeof e.deletedAt === 'string') out.deletedAt = e.deletedAt;
  if (typeof e.deletedBy === 'string') out.deletedBy = e.deletedBy;
  return out;
}

function cleanHistoryPayload(h: ChangeHistory): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: h.id,
    entityType: h.entityType,
    entityId: h.entityId,
    customerId: h.customerId,
    action: h.action,
    editedBy: h.editedBy,
    editedAt: h.editedAt,
  };
  if (typeof h.summary === 'string') out.summary = h.summary.slice(0, 240);
  if (h.previousData && typeof h.previousData === 'object') out.previousData = h.previousData;
  if (h.nextData && typeof h.nextData === 'object') out.nextData = h.nextData;
  return out;
}

export function subscribeCustomers(
  onData: (rows: Customer[]) => void,
  onError: (err: unknown) => void,
): Unsubscribe {
  const q = query(collection(db, 'customers'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => d.data() as Customer);
      onData(rows);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'customers');
      } catch (wrapped) {
        onError(wrapped);
      }
    },
  );
}

export function subscribeEntries(
  onData: (rows: WaterEntry[]) => void,
  onError: (err: unknown) => void,
): Unsubscribe {
  const q = query(collection(db, 'entries'), limit(1000));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => d.data() as WaterEntry);
      onData(rows);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'entries');
      } catch (wrapped) {
        onError(wrapped);
      }
    },
  );
}

export function subscribeHistory(
  onData: (rows: ChangeHistory[]) => void,
  onError: (err: unknown) => void,
): Unsubscribe {
  const q = query(collection(db, 'changeHistory'), limit(250));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => d.data() as ChangeHistory)
        .sort((a, b) => (b.editedAt || '').localeCompare(a.editedAt || ''));
      onData(rows);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'changeHistory');
      } catch (wrapped) {
        onError(wrapped);
      }
    },
  );
}

export async function saveCustomer(customer: Customer): Promise<void> {
  const path = `customers/${customer.id}`;
  try {
    await setDoc(doc(db, 'customers', customer.id), cleanCustomerPayload(customer));
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateCustomerDoc(
  customerId: string,
  patch: Partial<Customer>,
): Promise<void> {
  const path = `customers/${customerId}`;
  try {
    const cleanPatch: Record<string, unknown> = { updatedAt: patch.updatedAt || new Date().toISOString() };
    if (patch.name !== undefined) {
      cleanPatch.name = patch.name.trim().slice(0, 80);
      cleanPatch.nameLower = patch.name.trim().toLowerCase().slice(0, 80);
    }
    if (patch.plot !== undefined) cleanPatch.plot = patch.plot.trim().slice(0, 120);
    if (patch.promisedDate !== undefined) cleanPatch.promisedDate = patch.promisedDate;
    if (patch.promisedDateHistory !== undefined) {
      cleanPatch.promisedDateHistory = patch.promisedDateHistory.slice(-30);
    }
    await updateDoc(doc(db, 'customers', customerId), cleanPatch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function saveEntry(entry: WaterEntry): Promise<void> {
  const path = `entries/${entry.id}`;
  try {
    await setDoc(doc(db, 'entries', entry.id), cleanEntryPayload(entry));
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateEntryDoc(
  entryId: string,
  patch: Partial<WaterEntry>,
): Promise<void> {
  const path = `entries/${entryId}`;
  try {
    const allowed: Record<string, unknown> = { updatedAt: patch.updatedAt || new Date().toISOString() };
    const keys: (keyof WaterEntry)[] = [
      'customerName',
      'type',
      'jerrycansTaken',
      'amountPaid',
      'description',
      'date',
      'promisedDate',
      'recordedBy',
      'deleted',
      'deletedAt',
      'deletedBy',
    ];
    for (const k of keys) {
      if (patch[k] !== undefined) allowed[k] = patch[k];
    }
    await updateDoc(doc(db, 'entries', entryId), allowed);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function saveHistoryLog(log: ChangeHistory): Promise<void> {
  const path = `changeHistory/${log.id}`;
  try {
    await setDoc(doc(db, 'changeHistory', log.id), cleanHistoryPayload(log));
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function seedSampleAccountsOnce(
  customers: Customer[],
  entries: WaterEntry[],
  seededBy: string,
): Promise<boolean> {
  const metaRef = doc(db, 'appMeta', 'seed');
  try {
    const existing = await getDoc(metaRef);
    if (existing.exists() && existing.data()?.seeded) return false;

    const batch = writeBatch(db);
    for (const c of customers) {
      batch.set(doc(db, 'customers', c.id), cleanCustomerPayload(c));
    }
    for (const e of entries) {
      batch.set(doc(db, 'entries', e.id), cleanEntryPayload(e));
    }
    batch.set(metaRef, {
      seeded: true,
      seededAt: new Date().toISOString(),
      seededBy,
    });
    await batch.commit();
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'appMeta/seed');
  }
}

export async function loadReminderMeta(): Promise<AppMetaReminders | null> {
  try {
    const snap = await getDoc(doc(db, 'appMeta', 'reminders'));
    return snap.exists() ? (snap.data() as AppMetaReminders) : null;
  } catch {
    return null;
  }
}

export async function saveReminderMeta(meta: AppMetaReminders): Promise<void> {
  try {
    await setDoc(doc(db, 'appMeta', 'reminders'), {
      lastSentDate: meta.lastSentDate || '',
      lastSentStatus: (meta.lastSentStatus || '').slice(0, 120),
      scheduledTime: '07:00 Africa/Nairobi',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'appMeta/reminders');
  }
}
