import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Home,
  Folder,
  Mic,
  PlusSquare,
  Trash2,
  ChevronLeft,
  Search,
  UserPlus,
  Edit3,
  RotateCcw,
  Bell,
  Download,
  WifiOff,
  Clock,
  Calendar,
  History,
  AlertTriangle,
  Database,
} from 'lucide-react';
import {
  ADMINS,
  AdminName,
  AppMetaReminders,
  ChangeHistory,
  Customer,
  QueuedOp,
  WaterEntry,
} from './types';
import {
  buildDashboardSummary,
  createSeedData,
  diffDays,
  formatDateTime,
  formatKSh,
  formatShortDate,
  getNairobiMonthLabel,
  getNairobiToday,
  inferEntryType,
  makeId,
} from './lib/pricing';
import {
  loadReminderMeta,
  saveCustomer,
  saveEntry,
  saveHistoryLog,
  saveReminderMeta,
  seedSampleAccountsOnce,
  subscribeCustomers,
  subscribeEntries,
  subscribeHistory,
  testConnection,
  updateCustomerDoc,
  updateEntryDoc,
} from './lib/firebase';
import {
  enqueueOp,
  getSavedAdmin,
  loadCachedLedger,
  loadOfflineQueue,
  saveActiveAdmin,
  saveCachedLedger,
  saveOfflineQueue,
} from './lib/offlineQueue';
import { useOnlineStatus, usePWAInstall } from './hooks/usePWAInstall';
import {
  BrandHeader,
  JerrycansArtSvg,
  SharedSvgDefs,
  WaterRipplesSvg,
} from './components/MajimajiArt';
import { EntrySheet } from './components/EntrySheet';
import { CustomerSheet } from './components/CustomerSheet';
import { RemindersSheet } from './components/RemindersSheet';

type Screen = 'home' | 'customers' | 'customer' | 'bin';
type CustomerFilter = 'all' | 'overdue' | 'owes' | 'credit';

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div className="p-6 max-w-md mx-auto mt-10 rounded-2xl border-2 border-[#1E1E1E] bg-[#FDF5F6] shadow-[0_6px_0_#1E1E1E]">
          <h1 className="font-display text-xl text-[#7F1B1B] m-0">Something went wrong</h1>
          <p className="text-sm text-[#5A4B45] mt-2 break-words">{this.state.error.message}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="glass-btn btn-yellow mt-4 w-full"
          >
            Reload Majimaji
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function MajimajiApp() {
  const today = useMemo(() => getNairobiToday(), []);
  const monthLabel = useMemo(() => getNairobiMonthLabel(today), [today]);
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, install } = usePWAInstall();

  // Persistent state
  const [activeAdmin, setActiveAdmin] = useState<AdminName>(() => getSavedAdmin());
  const [customers, setCustomers] = useState<Customer[]>(() => loadCachedLedger().customers);
  const [entries, setEntries] = useState<WaterEntry[]>(() => loadCachedLedger().entries);
  const [historyLogs, setHistoryLogs] = useState<ChangeHistory[]>(() => loadCachedLedger().history);
  const [offlineQueue, setOfflineQueue] = useState<QueuedOp[]>(() => loadOfflineQueue());
  const [reminderMeta, setReminderMeta] = useState<AppMetaReminders | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [dbError, setDbError] = useState('');
  const [loadingInitial, setLoadingInitial] = useState(true);

  // Navigation & UI
  const [screen, setScreen] = useState<Screen>('home');
  const [activeCustomerId, setActiveCustomerId] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [customerFilter, setCustomerFilter] = useState<CustomerFilter>('all');
  const [toast, setToast] = useState<string | null>(null);
  const [showAuditLogs, setShowAuditLogs] = useState(false);

  // Modal sheets
  const [entrySheetOpen, setEntrySheetOpen] = useState(false);
  const [entrySheetMode, setEntrySheetMode] = useState<'manual' | 'voice'>('manual');
  const [entryPrefillPaid, setEntryPrefillPaid] = useState<number | null>(null);
  const [editingEntry, setEditingEntry] = useState<WaterEntry | null>(null);
  const [customerSheetOpen, setCustomerSheetOpen] = useState(false);
  const [customerSheetMode, setCustomerSheetMode] = useState<'create' | 'due_date'>('create');
  const [remindersOpen, setRemindersOpen] = useState(false);

  const bgVideoRef = useRef<HTMLVideoElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const flushingRef = useRef(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  // Persist remembered admin choice on this phone
  const handleAdminChange = (name: AdminName) => {
    setActiveAdmin(name);
    saveActiveAdmin(name);
    showToast(`Recording as ${name}`);
  };

  // Respect prefers-reduced-motion for looping background video
  useEffect(() => {
    const vid = bgVideoRef.current;
    if (!vid) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      vid.pause();
    } else {
      vid.play().catch(() => {});
    }
  }, []);

  // Cache ledger locally so app opens immediately offline
  useEffect(() => {
    saveCachedLedger({ customers, entries, history: historyLogs });
  }, [customers, entries, historyLogs]);

  // Startup connection check + real-time Firestore listeners
  useEffect(() => {
    let active = true;
    testConnection().then(() => {
      if (active) setLoadingInitial(false);
    });
    loadReminderMeta().then((meta) => {
      if (active && meta) setReminderMeta(meta);
    });

    const unsubCust = subscribeCustomers(
      (rows) => {
        setDbError('');
        setLoadingInitial(false);
        setCustomers((prev) => {
          // Keep any local-only queued customers until synced
          const queuedIds = new Set(
            loadOfflineQueue()
              .filter((op) => op.kind === 'upsert_customer')
              .map((op) => op.data.id),
          );
          const pending = prev.filter((c) => queuedIds.has(c.id) && !rows.some((r) => r.id === c.id));
          return [...rows, ...pending];
        });
      },
      () => {
        setLoadingInitial(false);
        setDbError('Working offline with saved data — will sync when online.');
      },
    );

    const unsubEntries = subscribeEntries(
      (rows) => {
        setLoadingInitial(false);
        setEntries(() => {
          const pendingIds = new Set(
            loadOfflineQueue()
              .filter((op) => op.kind === 'upsert_entry')
              .map((op) => op.data.id),
          );
          const queuedEntries = loadOfflineQueue()
            .filter((op): op is Extract<QueuedOp, { kind: 'upsert_entry' }> => op.kind === 'upsert_entry')
            .map((op) => ({ ...op.data, pendingSync: true }))
            .filter((qe) => !rows.some((r) => r.id === qe.id));

          return [
            ...rows.map((r) => (pendingIds.has(r.id) ? { ...r, pendingSync: true } : r)),
            ...queuedEntries,
          ];
        });
      },
      () => {
        setLoadingInitial(false);
      },
    );

    const unsubHist = subscribeHistory(
      (rows) => setHistoryLogs(rows),
      () => {},
    );

    return () => {
      active = false;
      unsubCust();
      unsubEntries();
      unsubHist();
    };
  }, []);

  // Flush offline queue automatically when back online
  const flushOfflineQueue = useCallback(async () => {
    if (!isOnline || flushingRef.current) return;
    const queue = loadOfflineQueue();
    if (queue.length === 0) return;

    flushingRef.current = true;
    setSyncing(true);
    const remaining: QueuedOp[] = [];
    let syncedCount = 0;

    for (const op of queue) {
      try {
        if (op.kind === 'upsert_customer') {
          await saveCustomer(op.data);
        } else if (op.kind === 'upsert_entry') {
          await saveEntry(op.data);
        } else if (op.kind === 'update_entry') {
          await updateEntryDoc(op.entryId, op.patch);
        } else if (op.kind === 'update_customer') {
          await updateCustomerDoc(op.customerId, op.patch);
        } else if (op.kind === 'add_history') {
          await saveHistoryLog(op.data);
        }
        syncedCount += 1;
      } catch {
        remaining.push(op);
      }
    }

    saveOfflineQueue(remaining);
    setOfflineQueue(remaining);
    setSyncing(false);
    flushingRef.current = false;

    if (syncedCount > 0) {
      setEntries((prev) =>
        prev.map((e) =>
          remaining.some((r) => r.kind === 'upsert_entry' && r.data.id === e.id)
            ? e
            : { ...e, pendingSync: false },
        ),
      );
      showToast(`Synced ${syncedCount} waiting ${syncedCount === 1 ? 'change' : 'changes'}`);
    }
  }, [isOnline, showToast]);

  useEffect(() => {
    if (isOnline && offlineQueue.length > 0) {
      flushOfflineQueue();
    }
  }, [isOnline, offlineQueue.length, flushOfflineQueue]);

  // Helper to commit immediately when online or queue cleanly when offline
  const runOrQueue = useCallback(
    async (op: QueuedOp, exec: () => Promise<void>) => {
      if (!isOnline) {
        const next = enqueueOp(op);
        setOfflineQueue(next);
        return false; // queued offline
      }
      try {
        await exec();
        return true;
      } catch {
        const next = enqueueOp(op);
        setOfflineQueue(next);
        return false;
      }
    },
    [isOnline],
  );

  // Derived balances & KPIs (single source of truth)
  const { summaries, dashboard } = useMemo(
    () => buildDashboardSummary(customers, entries, today),
    [customers, entries, today],
  );

  const activeCustomer = useMemo(
    () => summaries.find((c) => c.id === activeCustomerId) || summaries[0] || null,
    [summaries, activeCustomerId],
  );

  const deletedEntries = useMemo(
    () =>
      entries
        .filter((e) => e.deleted)
        .sort((a, b) => (b.deletedAt || b.updatedAt).localeCompare(a.deletedAt || a.updatedAt)),
    [entries],
  );

  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return summaries.filter((c) => {
      if (customerFilter === 'overdue' && !c.isOverdue) return false;
      if (customerFilter === 'owes' && c.balance <= 0) return false;
      if (customerFilter === 'credit' && c.balance >= 0) return false;
      if (!q) return true;
      return (
        c.nameLower.includes(q) ||
        (c.plot || '').toLowerCase().includes(q)
      );
    });
  }, [summaries, searchQuery, customerFilter]);

  const customerAuditLogs = useMemo(() => {
    if (!activeCustomer) return [];
    return historyLogs.filter((h) => h.customerId === activeCustomer.id);
  }, [historyLogs, activeCustomer]);

  // ── Mutations ──────────────────────────────────────────────────
  async function handleSeedSamples() {
    const { customers: seedCusts, entries: seedEntries } = createSeedData(today);
    const created = await seedSampleAccountsOnce(seedCusts, seedEntries, activeAdmin);
    if (created) {
      setCustomers(seedCusts);
      setEntries(seedEntries);
      showToast('Loaded Mama Lucy, Number 12 & Mama Kamau');
    } else {
      showToast('Sample accounts were already loaded once.');
    }
  }

  async function handleCreateCustomer(data: {
    name: string;
    plot: string;
    promisedDate: string;
    createdBy: AdminName;
  }) {
    const nowIso = new Date().toISOString();
    const cust: Customer = {
      id: makeId('cust'),
      name: data.name,
      nameLower: data.name.toLowerCase(),
      plot: data.plot,
      promisedDate: data.promisedDate,
      promisedDateHistory: [],
      createdBy: data.createdBy,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    setCustomers((prev) => [...prev, cust]);
    const synced = await runOrQueue(
      { kind: 'upsert_customer', id: cust.id, data: cust, queuedAt: nowIso },
      () => saveCustomer(cust),
    );
    setActiveCustomerId(cust.id);
    setScreen('customer');
    showToast(synced ? `Added ${cust.name}` : `Saved ${cust.name} offline (waiting to sync)`);
  }

  async function handleUpdateDueDate(customerId: string, newDate: string, editedBy: AdminName) {
    const target = customers.find((c) => c.id === customerId);
    if (!target) return;
    const oldDate = target.promisedDate || '';
    if (oldDate === newDate) return;

    const nowIso = new Date().toISOString();
    const prevHistory = Array.isArray(target.promisedDateHistory) ? target.promisedDateHistory : [];
    const nextHistory = oldDate ? [...prevHistory, oldDate].slice(-30) : prevHistory;

    const patch: Partial<Customer> = {
      promisedDate: newDate,
      promisedDateHistory: nextHistory,
      updatedAt: nowIso,
    };

    setCustomers((prev) => prev.map((c) => (c.id === customerId ? { ...c, ...patch } : c)));

    await runOrQueue(
      { kind: 'update_customer', id: makeId('upd'), customerId, patch, queuedAt: nowIso },
      () => updateCustomerDoc(customerId, patch),
    );

    const log: ChangeHistory = {
      id: makeId('hist'),
      entityType: 'customer',
      entityId: customerId,
      customerId,
      action: 'due_date_change',
      summary: `Due date changed from ${oldDate || 'none'} to ${newDate || 'none'}`,
      previousData: { promisedDate: oldDate },
      nextData: { promisedDate: newDate },
      editedBy,
      editedAt: nowIso,
    };
    setHistoryLogs((prev) => [log, ...prev]);
    await runOrQueue(
      { kind: 'add_history', id: log.id, data: log, queuedAt: nowIso },
      () => saveHistoryLog(log),
    );
    showToast('Promised date updated (previous date kept in history)');
  }

  async function handleSaveEntry(payload: {
    editingId?: string;
    customerId: string;
    customerName: string;
    newCustomerName?: string;
    jerrycansTaken: number;
    amountPaid: number;
    isAdvance: boolean;
    description: string;
    date: string;
    promisedDate: string;
    recordedBy: AdminName;
    source: 'manual' | 'voice';
    offlineOwedSnapshot: number;
  }) {
    const nowIso = new Date().toISOString();

    // Edit existing entry (save immutable snapshot to changeHistory)
    if (payload.editingId) {
      const prev = entries.find((e) => e.id === payload.editingId);
      if (!prev) return;
      const newType = inferEntryType(
        payload.jerrycansTaken,
        payload.amountPaid,
        payload.isAdvance,
        payload.offlineOwedSnapshot,
      );
      const patch: Partial<WaterEntry> = {
        type: newType,
        jerrycansTaken: payload.jerrycansTaken,
        amountPaid: payload.amountPaid,
        description: payload.description,
        date: payload.date,
        promisedDate: payload.promisedDate,
        recordedBy: payload.recordedBy,
        updatedAt: nowIso,
      };
      setEntries((list) => list.map((e) => (e.id === prev.id ? { ...e, ...patch } : e)));

      const synced = await runOrQueue(
        { kind: 'update_entry', id: makeId('upd'), entryId: prev.id, patch, queuedAt: nowIso },
        () => updateEntryDoc(prev.id, patch),
      );

      const log: ChangeHistory = {
        id: makeId('hist'),
        entityType: 'entry',
        entityId: prev.id,
        customerId: prev.customerId,
        action: 'edit',
        summary: `Edited ${prev.customerName}: ${prev.jerrycansTaken}→${payload.jerrycansTaken} cans, KSh ${prev.amountPaid}→${payload.amountPaid}`,
        previousData: {
          type: prev.type,
          jerrycansTaken: prev.jerrycansTaken,
          amountPaid: prev.amountPaid,
          description: prev.description || '',
          date: prev.date,
          promisedDate: prev.promisedDate || '',
          recordedBy: prev.recordedBy,
        },
        nextData: {
          type: newType,
          jerrycansTaken: payload.jerrycansTaken,
          amountPaid: payload.amountPaid,
          description: payload.description,
          date: payload.date,
          promisedDate: payload.promisedDate,
          recordedBy: payload.recordedBy,
        },
        editedBy: payload.recordedBy,
        editedAt: nowIso,
      };
      setHistoryLogs((h) => [log, ...h]);
      await runOrQueue(
        { kind: 'add_history', id: log.id, data: log, queuedAt: nowIso },
        () => saveHistoryLog(log),
      );
      showToast(synced ? 'Entry updated' : 'Edit saved offline (waiting to sync)');
      return;
    }

    // Create new customer inline if voice/manual requested __new__
    let targetCustomerId = payload.customerId;
    let targetCustomerName = payload.customerName;
    if (targetCustomerId === '__new__') {
      const cust: Customer = {
        id: makeId('cust'),
        name: payload.newCustomerName || payload.customerName,
        nameLower: (payload.newCustomerName || payload.customerName).toLowerCase(),
        plot: '',
        promisedDate: payload.promisedDate,
        promisedDateHistory: [],
        createdBy: payload.recordedBy,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      setCustomers((prev) => [...prev, cust]);
      await runOrQueue(
        { kind: 'upsert_customer', id: cust.id, data: cust, queuedAt: nowIso },
        () => saveCustomer(cust),
      );
      targetCustomerId = cust.id;
      targetCustomerName = cust.name;
    }

    const entryType = inferEntryType(
      payload.jerrycansTaken,
      payload.amountPaid,
      payload.isAdvance,
      payload.offlineOwedSnapshot,
    );

    const newEntry: WaterEntry = {
      id: makeId('ent'),
      customerId: targetCustomerId,
      customerName: targetCustomerName,
      type: entryType,
      jerrycansTaken: payload.jerrycansTaken,
      amountPaid: payload.amountPaid,
      description: payload.description,
      date: payload.date,
      promisedDate: payload.promisedDate,
      recordedBy: payload.recordedBy,
      offlineOwedSnapshot: payload.offlineOwedSnapshot,
      source: payload.source,
      deleted: false,
      deletedAt: '',
      deletedBy: '',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    setEntries((prev) => [
      ...prev,
      isOnline ? newEntry : { ...newEntry, pendingSync: true },
    ]);

    const synced = await runOrQueue(
      { kind: 'upsert_entry', id: newEntry.id, data: newEntry, queuedAt: nowIso },
      () => saveEntry(newEntry),
    );

    // If a new promised date was set on this entry, keep the previous date in customer history
    const custRef = customers.find((c) => c.id === targetCustomerId);
    if (custRef && payload.promisedDate && payload.promisedDate !== (custRef.promisedDate || '')) {
      const oldDate = custRef.promisedDate || '';
      const prevHist = Array.isArray(custRef.promisedDateHistory) ? custRef.promisedDateHistory : [];
      const nextHist = oldDate ? [...prevHist, oldDate].slice(-30) : prevHist;
      const patch: Partial<Customer> = {
        promisedDate: payload.promisedDate,
        promisedDateHistory: nextHist,
        updatedAt: nowIso,
      };
      setCustomers((prev) => prev.map((c) => (c.id === targetCustomerId ? { ...c, ...patch } : c)));
      await runOrQueue(
        { kind: 'update_customer', id: makeId('upd'), customerId: targetCustomerId, patch, queuedAt: nowIso },
        () => updateCustomerDoc(targetCustomerId, patch),
      );
    }

    setActiveCustomerId(targetCustomerId);
    setScreen('customer');
    showToast(synced ? `Saved for ${targetCustomerName}` : `Saved offline — waiting to sync`);
  }

  async function handleSoftDeleteEntry(entry: WaterEntry) {
    const nowIso = new Date().toISOString();
    const patch: Partial<WaterEntry> = {
      deleted: true,
      deletedAt: nowIso,
      deletedBy: activeAdmin,
      updatedAt: nowIso,
    };
    setEntries((prev) => prev.map((e) => (e.id === entry.id ? { ...e, ...patch } : e)));
    await runOrQueue(
      { kind: 'update_entry', id: makeId('del'), entryId: entry.id, patch, queuedAt: nowIso },
      () => updateEntryDoc(entry.id, patch),
    );

    const log: ChangeHistory = {
      id: makeId('hist'),
      entityType: 'entry',
      entityId: entry.id,
      customerId: entry.customerId,
      action: 'delete',
      summary: `Moved to recycle bin: ${entry.jerrycansTaken} cans, KSh ${entry.amountPaid}`,
      previousData: { deleted: false, date: entry.date, recordedBy: entry.recordedBy },
      nextData: { deleted: true, deletedBy: activeAdmin },
      editedBy: activeAdmin,
      editedAt: nowIso,
    };
    setHistoryLogs((prev) => [log, ...prev]);
    await runOrQueue(
      { kind: 'add_history', id: log.id, data: log, queuedAt: nowIso },
      () => saveHistoryLog(log),
    );
    showToast('Moved to Bin (can be restored anytime)');
  }

  async function handleRestoreEntry(entry: WaterEntry) {
    const nowIso = new Date().toISOString();
    const patch: Partial<WaterEntry> = {
      deleted: false,
      deletedAt: '',
      deletedBy: '',
      updatedAt: nowIso,
    };
    setEntries((prev) => prev.map((e) => (e.id === entry.id ? { ...e, ...patch } : e)));
    await runOrQueue(
      { kind: 'update_entry', id: makeId('res'), entryId: entry.id, patch, queuedAt: nowIso },
      () => updateEntryDoc(entry.id, patch),
    );

    const log: ChangeHistory = {
      id: makeId('hist'),
      entityType: 'entry',
      entityId: entry.id,
      customerId: entry.customerId,
      action: 'restore',
      summary: `Restored from recycle bin: ${entry.jerrycansTaken} cans, KSh ${entry.amountPaid}`,
      previousData: { deleted: true },
      nextData: { deleted: false },
      editedBy: activeAdmin,
      editedAt: nowIso,
    };
    setHistoryLogs((prev) => [log, ...prev]);
    await runOrQueue(
      { kind: 'add_history', id: log.id, data: log, queuedAt: nowIso },
      () => saveHistoryLog(log),
    );
    showToast(`Restored entry for ${entry.customerName}`);
  }

  function openCustomer(id: string) {
    setActiveCustomerId(id);
    setShowAuditLogs(false);
    setScreen('customer');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openAddSheet(mode: 'manual' | 'voice', customerId?: string, prefillPaid?: number) {
    setEditingEntry(null);
    setEntryPrefillPaid(typeof prefillPaid === 'number' && prefillPaid > 0 ? prefillPaid : null);
    if (customerId) setActiveCustomerId(customerId);
    setEntrySheetMode(mode);
    setEntrySheetOpen(true);
  }

  // ── Screens ────────────────────────────────────────────────────
  const renderHomeScreen = () => (
    <div className="screen-enter">
      <BrandHeader onHome={() => setScreen('home')} />

      {/* Active Admin Switcher + Quick Reminders / Install */}
      <div className="admin-strip">
        <div className="admin-pills" aria-label="Active family admin">
          {ADMINS.map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => handleAdminChange(name)}
              className={`admin-pill ${activeAdmin === name ? 'is-active' : ''}`}
            >
              {name}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          {!isInstalled && isInstallable && (
            <button type="button" onClick={install} className="util-btn" aria-label="Install app">
              <Download size={14} /> Install
            </button>
          )}
          <button
            type="button"
            onClick={() => setRemindersOpen(true)}
            className="util-btn"
            aria-label="Reminders and settings"
          >
            <Bell size={14} /> Reminders
          </button>
        </div>
      </div>

      {/* Offline / Waiting to Sync indicator */}
      {(!isOnline || offlineQueue.length > 0 || dbError) && (
        <div className="review-banner flex items-center justify-between gap-2 text-[13px]">
          <span className="flex items-center gap-1.5">
            {!isOnline ? <WifiOff size={16} /> : <Clock size={16} />}
            {!isOnline
              ? `Offline mode · ${offlineQueue.length} waiting`
              : syncing
                ? 'Syncing waiting entries…'
                : offlineQueue.length > 0
                  ? `${offlineQueue.length} waiting to sync`
                  : dbError}
          </span>
          {isOnline && offlineQueue.length > 0 && (
            <button type="button" onClick={flushOfflineQueue} className="admin-pill !min-h-[34px] !py-1 !text-[12px]">
              Sync now
            </button>
          )}
        </div>
      )}

      {/* Primary KPI Grid */}
      <div className="kpi-grid">
        <div className="metric-card metric-card--owed">
          <p className="metric-label">Total owed</p>
          <p className="metric-value">{formatKSh(dashboard.totalOwed)}</p>
        </div>
        <div className="metric-card metric-card--collected">
          <p className="metric-label">Collected</p>
          <p className="metric-value">{formatKSh(dashboard.collectedThisMonth)}</p>
        </div>
        <div className="metric-card metric-card--credit">
          <p className="metric-label">Credit held</p>
          <p className="metric-value">{formatKSh(dashboard.totalCredit)}</p>
        </div>
        <div className="metric-card metric-card--cans">
          <p className="metric-label">Cans owed</p>
          <p className="metric-value">{dashboard.totalCansOwed}</p>
        </div>
      </div>

      {/* Status Filter Chips */}
      <div className="label-strip" aria-label="Account summary">
        <button
          type="button"
          className="label-chip label-chip--red"
          onClick={() => {
            setCustomerFilter('overdue');
            setScreen('customers');
          }}
        >
          <span className="label-chip-top">Overdue</span>
          <span className="label-chip-num">{dashboard.overdueCustomers.length}</span>
        </button>
        <button
          type="button"
          className="label-chip label-chip--blue"
          onClick={() => {
            setCustomerFilter('owes');
            setScreen('customers');
          }}
        >
          <span className="label-chip-top">Owing</span>
          <span className="label-chip-num">{dashboard.owingCustomers.length}</span>
        </button>
        <button
          type="button"
          className="label-chip label-chip--green"
          onClick={() => {
            setCustomerFilter('credit');
            setScreen('customers');
          }}
        >
          <span className="label-chip-top">Credit</span>
          <span className="label-chip-num">{dashboard.creditCustomers.length}</span>
        </button>
      </div>

      {/* Biggest Debtors & Overdue List */}
      <div className="section-head">
        <h2 className="section-title">Customer folders</h2>
        <div className="flex items-center gap-2">
          <span className="date-tag">{formatShortDate(today)}</span>
          <button
            type="button"
            onClick={() => {
              setCustomerSheetMode('create');
              setCustomerSheetOpen(true);
            }}
            className="util-btn"
          >
            <UserPlus size={14} /> New
          </button>
        </div>
      </div>

      {loadingInitial && summaries.length === 0 ? (
        <div className="glass-card p-6 text-center text-[#11477D] font-bold">
          Loading water book…
        </div>
      ) : summaries.length === 0 ? (
        <div className="glass-card p-5 flex flex-col items-center gap-3 text-center">
          <p className="m-0 font-bold text-[#11477D]">Your Majimaji water book is empty.</p>
          <p className="m-0 text-[14px] text-[#5A4B45]">
            Add your first customer or load the 3 example accounts from the documentation.
          </p>
          <div className="grid grid-cols-2 gap-2 w-full">
            <button
              type="button"
              onClick={() => {
                setCustomerSheetMode('create');
                setCustomerSheetOpen(true);
              }}
              className="glass-btn btn-yellow w-full"
            >
              <UserPlus size={17} /> Add customer
            </button>
            <button type="button" onClick={handleSeedSamples} className="glass-btn btn-blue w-full">
              <Database size={17} /> Load examples
            </button>
          </div>
        </div>
      ) : (
        <div className="customer-list">
          {summaries.map((c) => {
            const statusWord = c.needsReview
              ? 'Review'
              : c.isOverdue
                ? 'Overdue · Owes'
                : c.balance > 0
                  ? 'Owes'
                  : c.balance < 0
                    ? 'Credit'
                    : 'Settled';
            const meta = c.effectivePromisedDate && c.balance > 0
              ? `Due ${formatShortDate(c.effectivePromisedDate)} · ${c.jerrycansOwed} ${c.jerrycansOwed === 1 ? 'can' : 'cans'} owed`
              : `${c.jerrycansOwed} ${c.jerrycansOwed === 1 ? 'can' : 'cans'} owed`;

            return (
              <button
                key={c.id}
                type="button"
                className={`customer-row customer-row--${c.status}`}
                onClick={() => openCustomer(c.id)}
              >
                <span className="min-w-0 flex-1">
                  <span className="row-name">{c.name}</span>
                  <span className="row-meta">{meta}</span>
                </span>
                <span className="row-right">
                  <span className="row-status">{statusWord}</span>
                  <span className="row-amount">
                    {c.balance === 0 ? 'KSh 0' : formatKSh(c.absBalance)}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Footer Art */}
      <div className="home-footer-card">
        <div className="flex flex-col gap-1.5">
          <span className="footer-stat-tag">{monthLabel}</span>
          <span className="footer-stat-tag !text-[#11477D]">
            {summaries.length} {summaries.length === 1 ? 'account' : 'accounts'}
          </span>
        </div>
        <JerrycansArtSvg />
      </div>
    </div>
  );

  const renderCustomersDirectory = () => (
    <div className="screen-enter">
      <BrandHeader onHome={() => setScreen('home')} />

      <div className="flex items-center justify-between gap-2">
        <h1 className="section-title !text-[20px] m-0">Customers</h1>
        <button
          type="button"
          onClick={() => {
            setCustomerSheetMode('create');
            setCustomerSheetOpen(true);
          }}
          className="glass-btn btn-yellow !min-h-[44px]"
        >
          <UserPlus size={17} /> New customer
        </button>
      </div>

      <div className="relative">
        <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8F6300] pointer-events-none" />
        <input
          type="search"
          className="field-input !pl-10"
          placeholder="Search name, number, or plot…"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
      </div>

      <div className="grid grid-cols-4 gap-1.5">
        {(
          [
            ['all', 'All'],
            ['overdue', 'Overdue'],
            ['owes', 'Owing'],
            ['credit', 'Credit'],
          ] as [CustomerFilter, string][]
        ).map(([val, label]) => (
          <button
            key={val}
            type="button"
            onClick={() => setCustomerFilter(val)}
            className={`admin-pill !min-h-[42px] ${customerFilter === val ? 'is-active' : ''}`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="customer-list">
        {filteredCustomers.length === 0 ? (
          <div className="glass-card p-5 text-center text-[#5A4B45] font-bold">
            No matching customers found.
          </div>
        ) : (
          filteredCustomers.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`customer-row customer-row--${c.status}`}
              onClick={() => openCustomer(c.id)}
            >
              <span className="min-w-0 flex-1">
                <span className="row-name">{c.name}</span>
                <span className="row-meta">
                  {c.plot ? `${c.plot} · ` : ''}
                  {c.jerrycansOwed} {c.jerrycansOwed === 1 ? 'can' : 'cans'} owed
                </span>
              </span>
              <span className="row-right">
                <span className="row-status">
                  {c.isOverdue ? 'Overdue' : c.balance > 0 ? 'Owes' : c.balance < 0 ? 'Credit' : 'Settled'}
                </span>
                <span className="row-amount">
                  {c.balance === 0 ? 'KSh 0' : formatKSh(c.absBalance)}
                </span>
              </span>
            </button>
          ))
        )}
      </div>
    </div>
  );

  const renderCustomerCard = () => {
    if (!activeCustomer) {
      return (
        <div className="screen-enter">
          <BrandHeader onHome={() => setScreen('home')} />
          <div className="glass-card p-6 text-center">
            <p className="font-bold text-[#11477D]">No customer selected yet.</p>
            <button type="button" onClick={() => setScreen('home')} className="glass-btn btn-yellow mt-3">
              Go Home
            </button>
          </div>
        </div>
      );
    }

    const statusColor =
      activeCustomer.status === 'overdue'
        ? '#AE2525'
        : activeCustomer.status === 'owes'
          ? '#155FA8'
          : activeCustomer.status === 'credit'
            ? '#246144'
            : '#8F6300';

    const balanceWord =
      activeCustomer.balance > 0
        ? 'Owes'
        : activeCustomer.balance < 0
          ? 'Credit'
          : 'Settled';

    const statusText = activeCustomer.needsReview
      ? 'Review'
      : activeCustomer.isOverdue
        ? 'Overdue'
        : activeCustomer.balance > 0
          ? 'Owing'
          : activeCustomer.balance < 0
            ? 'Credit'
            : 'No debt';

    const flagReasons: string[] = [];
    if (activeCustomer.owesOverLimit) flagReasons.push('Over KSh 100');
    if (activeCustomer.pastPromisedDate) flagReasons.push(`${activeCustomer.daysPastDue}d past date`);

    // Only show due-date progress bar when customer actually owes money AND has a promised date
    const hasDueBar = activeCustomer.balance > 0 && Boolean(activeCustomer.effectivePromisedDate);
    let barWidth = 0;
    let markerPct = 100;
    let barTitle = '';
    let barState = '';
    let leftLabel = '';
    let rightLabel = '';

    if (hasDueBar) {
      const total = Math.max(1, diffDays(activeCustomer.cycleStartDate, activeCustomer.effectivePromisedDate));
      const elapsed = Math.max(0, diffDays(activeCustomer.cycleStartDate, today));
      if (activeCustomer.pastPromisedDate) {
        markerPct = Math.round(Math.max(48, Math.min(82, (total / Math.max(1, elapsed)) * 100)));
        barWidth = 100;
        barTitle = `Promised ${formatShortDate(activeCustomer.effectivePromisedDate)}`;
        barState = `${activeCustomer.daysPastDue}d late`;
      } else {
        markerPct = 100;
        barWidth = Math.round(Math.max(14, Math.min(100, (elapsed / total) * 100)));
        barTitle = `Promised ${formatShortDate(activeCustomer.effectivePromisedDate)}`;
        barState = `${activeCustomer.daysUntilDue}d left`;
      }
      leftLabel = formatShortDate(activeCustomer.cycleStartDate);
      rightLabel = formatShortDate(activeCustomer.effectivePromisedDate);
    }

    return (
      <div className="screen-enter">
        <BrandHeader onHome={() => setScreen('home')} />

        <div className="flex items-center justify-between gap-2">
          <button type="button" className="glass-btn !text-[#11477D]" onClick={() => setScreen('home')}>
            <ChevronLeft size={20} /> Home
          </button>
          <button
            type="button"
            className="util-btn"
            onClick={() => {
              setCustomerSheetMode('due_date');
              setCustomerSheetOpen(true);
            }}
            aria-label="Set due date"
          >
            <Calendar size={14} /> {activeCustomer.effectivePromisedDate ? formatShortDate(activeCustomer.effectivePromisedDate) : 'Due date'}
          </button>
        </div>

        {/* Clean horizontal customer switcher (up to 6 recent/top) */}
        <div className="flex gap-2 overflow-x-auto pb-1">
          {summaries.slice(0, 6).map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => openCustomer(c.id)}
              className={`admin-pill shrink-0 !min-h-[44px] ${c.id === activeCustomer.id ? 'is-active' : ''}`}
            >
              {c.name}
            </button>
          ))}
        </div>

        <article className="detail-card">
          <div className="detail-header">
            <div className="min-w-0 flex-1">
              <h1 className="detail-name">{activeCustomer.name}</h1>
              {activeCustomer.plot && <p className="detail-plot">{activeCustomer.plot}</p>}
            </div>
            <div className={`balance-badge balance-badge--${activeCustomer.status}`}>
              <span className="balance-badge-word">{balanceWord}</span>
              <span className="balance-badge-amt">
                {activeCustomer.balance === 0 ? 'KSh 0' : formatKSh(activeCustomer.absBalance)}
              </span>
            </div>
          </div>

          {activeCustomer.needsReview && (
            <div className="review-banner flex items-start gap-2">
              <AlertTriangle size={18} className="shrink-0 mt-0.5" />
              <span>{activeCustomer.reviewReason}</span>
            </div>
          )}

          {flagReasons.length > 0 && (
            <div className="flag-banner">Flagged: {flagReasons.join(' · ')}</div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <div className="promised-box !p-2.5">
              <span className="block text-[11px] font-bold uppercase tracking-wider text-[#785200]">
                Cans owed
              </span>
              <span className="block mt-1 font-display text-[20px] text-[#11477D]">
                {activeCustomer.jerrycansOwed}
              </span>
            </div>
            <div className="promised-box !p-2.5">
              <span className="block text-[11px] font-bold uppercase tracking-wider text-[#785200]">
                Status
              </span>
              <span className="block mt-1 font-mono text-[17px] font-bold" style={{ color: statusColor }}>
                {statusText}
              </span>
            </div>
          </div>

          {/* Direct actions to record amount owed or settle exact balance */}
          <div className={activeCustomer.balance > 0 ? 'grid grid-cols-2 gap-2' : 'flex'}>
            <button
              type="button"
              className="glass-btn btn-yellow w-full"
              onClick={() => openAddSheet('manual', activeCustomer.id)}
            >
              <PlusSquare size={18} /> Add amount owed
            </button>
            {activeCustomer.balance > 0 && (
              <button
                type="button"
                className="glass-btn btn-green w-full"
                onClick={() => openAddSheet('manual', activeCustomer.id, activeCustomer.absBalance)}
              >
                Pay {formatKSh(activeCustomer.absBalance)}
              </button>
            )}
          </div>

          {hasDueBar && (
            <div className="promised-box">
              <div className="flex items-baseline justify-between gap-2 mb-2 text-[14px] font-bold text-[#11477D]">
                <span>{barTitle}</span>
                <span style={{ color: statusColor }}>{barState}</span>
              </div>
              <div className="progress-track" role="progressbar" aria-valuenow={barWidth} aria-valuemin={0} aria-valuemax={100}>
                <div className={`progress-fill progress-fill--${activeCustomer.status}`} style={{ width: `${barWidth}%` }} />
                <div className="progress-marker" style={{ left: `${markerPct}%` }} />
              </div>
              <div className="flex justify-between mt-1.5 text-[12px] font-bold text-[#785200]">
                <span>{leftLabel}</span>
                <span>{rightLabel}</span>
              </div>
            </div>
          )}

          {Array.isArray(activeCustomer.promisedDateHistory) &&
            activeCustomer.promisedDateHistory.length > 0 && (
              <div className="text-[12px] text-[#4B4742]">
                <strong className="text-[#785200]">Earlier due dates:</strong>{' '}
                {activeCustomer.promisedDateHistory.map((d) => formatShortDate(d)).join(', ')}
              </div>
            )}

          {/* Toggle between Entry History & Change Audit Log */}
          <div className="flex items-center justify-between gap-2 pt-1">
            <h2 className="m-0 font-mono text-[15px] font-bold text-[#11477D]">
              {showAuditLogs ? 'Change history' : 'History'} ({showAuditLogs ? customerAuditLogs.length : activeCustomer.entries.length})
            </h2>
            <button
              type="button"
              onClick={() => setShowAuditLogs((v) => !v)}
              className="util-btn !min-h-[36px] !text-[11px]"
            >
              <History size={13} />
              {showAuditLogs ? 'Show entries' : 'Audit log'}
            </button>
          </div>

          {showAuditLogs ? (
            customerAuditLogs.length === 0 ? (
              <p className="m-0 text-[14px] text-[#5A4B45]">No edits or date changes logged yet.</p>
            ) : (
              <ul className="list-none m-0 p-0 divide-y divide-[#1E1E1E]/15">
                {customerAuditLogs.map((log) => (
                  <li key={log.id} className="py-2.5 text-[13px]">
                    <div className="font-bold text-[#11477D] uppercase text-[11px]">
                      {log.action.replace('_', ' ')} · <span className="text-[#8F6300]">{log.editedBy}</span>
                    </div>
                    <div className="text-[#1E1E1E] mt-0.5">{log.summary}</div>
                    <div className="text-[11px] text-[#5A4B45] mt-0.5">{formatDateTime(log.editedAt)}</div>
                  </li>
                ))}
              </ul>
            )
          ) : activeCustomer.entries.length === 0 ? (
            <p className="m-0 text-[13px] text-[#4B4742]">No entries yet</p>
          ) : (
            <ul className="list-none m-0 p-0 divide-y divide-[#1E1E1E]/15">
              {activeCustomer.entries.map((entry) => {
                const what =
                  entry.jerrycansTaken > 0
                    ? `${entry.jerrycansTaken} ${entry.jerrycansTaken === 1 ? 'can' : 'cans'}`
                    : entry.type === 'advance'
                      ? 'Advance'
                      : 'Payment';
                const amtText =
                  entry.calc.moneyDelta < 0
                    ? `−${formatKSh(entry.calc.moneyDelta)}`
                    : entry.calc.moneyDelta === 0
                      ? entry.amountPaid > 0
                        ? `Paid ${formatKSh(entry.amountPaid)}`
                        : 'Free (owed)'
                      : `+${formatKSh(entry.calc.moneyDelta)}`;
                const amtColor = entry.calc.moneyDelta > 0 ? 'text-[#AE2525]' : 'text-[#246144]';

                return (
                  <li key={entry.id} className="py-2.5 flex flex-col gap-1">
                    <div className="flex items-baseline justify-between gap-2 text-[15px] font-bold">
                      <span className="text-[#11477D]">
                        {what}
                        {entry.pendingSync && (
                          <span className="ml-2 text-[11px] px-1.5 py-0.5 rounded bg-[#FFF4CC] border border-[#8F6300] text-[#8F6300]">
                            Waiting
                          </span>
                        )}
                      </span>
                      <span className={amtColor}>{amtText}</span>
                    </div>
                    <div className="text-[13px] text-[#5A4B45]">
                      {formatShortDate(entry.date)} ·{' '}
                      <strong className="text-[#8F6300]">{entry.recordedBy}</strong>
                      {entry.calc.usedFromOwed > 0 && ` · used ${entry.calc.usedFromOwed} owed`}
                      {entry.calc.addedOwed > 0 && ` · +${entry.calc.addedOwed} owed`}
                      {entry.source === 'voice' && ' · voice'}
                    </div>
                    {entry.description && (
                      <div className="text-[13px] text-[#1E1E1E]/85">{entry.description}</div>
                    )}
                    <div className="flex items-center gap-2 mt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingEntry(entry);
                          setEntrySheetMode('manual');
                          setEntrySheetOpen(true);
                        }}
                        className="util-btn !min-h-[36px] !text-[12px] !text-[#11477D]"
                      >
                        <Edit3 size={13} /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSoftDeleteEntry(entry)}
                        className="util-btn !min-h-[36px] !text-[12px] !text-[#7F1B1B]"
                      >
                        <Trash2 size={13} /> Delete
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="flex items-end justify-between gap-2 pt-2 border-t border-[#1E1E1E]/15">
            <div className="flex flex-col items-start gap-1.5">
              <WaterRipplesSvg color={statusColor} />
              <span className="rate-pill">3 cans = KSh 20</span>
            </div>
            <JerrycansArtSvg />
          </div>
        </article>
      </div>
    );
  };

  const renderBinScreen = () => (
    <div className="screen-enter">
      <BrandHeader onHome={() => setScreen('home')} />

      <div className="flex items-center justify-between gap-2">
        <h1 className="section-title !text-[20px] m-0">Recycle bin</h1>
        <span className="date-tag">Nothing permanently deleted</span>
      </div>

      {deletedEntries.length === 0 ? (
        <div className="glass-card p-6 text-center text-[#4B4742] font-bold">
          Bin is empty
        </div>
      ) : (
        <div className="customer-list">
          {deletedEntries.map((entry) => (
            <div key={entry.id} className="glass-card p-4 flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="font-display text-[17px] text-[#7F1B1B]">{entry.customerName}</div>
                <div className="text-[13px] font-bold text-[#11477D]">
                  {entry.jerrycansTaken} cans · KSh {entry.amountPaid} paid
                </div>
                <div className="text-[12px] text-[#8F6300] mt-0.5">
                  {formatShortDate(entry.date)} · Removed by {entry.deletedBy || entry.recordedBy}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleRestoreEntry(entry)}
                className="glass-btn btn-green !min-h-[46px] shrink-0"
              >
                <RotateCcw size={16} /> Restore
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-dvh relative">
      <SharedSvgDefs />

      {/* Seamless Looping Pinkish-White Water Background */}
      <div className="bg-video-wrap" aria-hidden="true">
        <video
          ref={bgVideoRef}
          className="bg-video"
          src="/assets/majimaji_bg_loop.mp4"
          autoPlay
          loop
          muted
          playsInline
          preload="auto"
        />
        <div className="bg-video-veil" />
      </div>

      <main className="app-shell">
        {screen === 'home' && renderHomeScreen()}
        {screen === 'customers' && renderCustomersDirectory()}
        {screen === 'customer' && renderCustomerCard()}
        {screen === 'bin' && renderBinScreen()}
      </main>

      {/* Fixed Thumb-Zone Bottom Bar */}
      <div className="bottom-bar-wrap">
        <nav className="bottom-bar" aria-label="Primary navigation">
          <button
            type="button"
            className={`nav-btn ${screen === 'home' ? 'is-active' : ''}`}
            onClick={() => setScreen('home')}
            aria-label="Home"
          >
            <Home size={23} />
          </button>

          <button
            type="button"
            className={`nav-btn ${screen === 'customers' || screen === 'customer' ? 'is-active' : ''}`}
            onClick={() => setScreen('customers')}
            aria-label="Customers"
          >
            <Folder size={21} />
            <span>Customers</span>
          </button>

          <div className="flex justify-center items-end">
            <button
              type="button"
              className="mic-btn"
              onClick={() => openAddSheet('voice', activeCustomer?.id)}
              aria-label="Speak to AI"
            >
              <Mic size={27} />
            </button>
          </div>

          <button
            type="button"
            className="nav-btn"
            onClick={() => openAddSheet('manual', activeCustomer?.id)}
            aria-label="Add entry"
          >
            <PlusSquare size={23} />
          </button>

          <button
            type="button"
            className={`nav-btn ${screen === 'bin' ? 'is-active' : ''}`}
            onClick={() => setScreen('bin')}
            aria-label={deletedEntries.length > 0 ? `Bin (${deletedEntries.length})` : 'Bin'}
          >
            <Trash2 size={23} />
            {deletedEntries.length > 0 && (
              <span className="nav-badge" aria-hidden="true">
                {deletedEntries.length}
              </span>
            )}
          </button>
        </nav>
      </div>

      {/* Entry Sheet (Manual + Gemini Voice) */}
      <EntrySheet
        open={entrySheetOpen}
        initialMode={entrySheetMode}
        activeAdmin={activeAdmin}
        onChangeAdmin={handleAdminChange}
        today={today}
        customers={summaries}
        preselectedCustomerId={activeCustomer?.id}
        prefillAmountPaid={entryPrefillPaid}
        editingEntry={editingEntry}
        isOnline={isOnline}
        onClose={() => {
          setEntrySheetOpen(false);
          setEditingEntry(null);
          setEntryPrefillPaid(null);
        }}
        onSave={handleSaveEntry}
      />

      {/* Customer Create / Due Date Sheet */}
      <CustomerSheet
        open={customerSheetOpen}
        mode={customerSheetMode}
        customers={customers}
        targetCustomer={activeCustomer}
        activeAdmin={activeAdmin}
        onClose={() => setCustomerSheetOpen(false)}
        onOpenExisting={openCustomer}
        onCreate={handleCreateCustomer}
        onUpdateDueDate={handleUpdateDueDate}
      />

      {/* Reminders & App Controls Sheet */}
      <RemindersSheet
        open={remindersOpen}
        today={today}
        dashboard={dashboard}
        reminderMeta={reminderMeta}
        hasAnyCustomers={customers.length > 0}
        onClose={() => setRemindersOpen(false)}
        onSendTestSuccess={async (status) => {
          const meta: AppMetaReminders = {
            lastSentDate: today,
            lastSentStatus: status,
            scheduledTime: '07:00 Africa/Nairobi',
          };
          setReminderMeta(meta);
          try {
            await saveReminderMeta(meta);
          } catch {
            // non-blocking metadata write
          }
          showToast(status);
        }}
        onSeedSampleData={handleSeedSamples}
      />

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <MajimajiApp />
    </AppErrorBoundary>
  );
}
