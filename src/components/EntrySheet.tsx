import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Mic, Square, X, AlertTriangle, CheckCircle2, Loader2, Sparkles } from 'lucide-react';
import {
  ADMINS,
  AdminName,
  Customer,
  CustomerSummary,
  PRICING,
  VoiceParsedResult,
  WaterEntry,
} from '../types';
import {
  computePricingStep,
  formatKSh,
  inferEntryType,
  matchCustomersByVoiceName,
} from '../lib/pricing';

interface EntrySheetProps {
  open: boolean;
  initialMode: 'manual' | 'voice';
  activeAdmin: AdminName;
  onChangeAdmin: (admin: AdminName) => void;
  today: string;
  customers: CustomerSummary[];
  preselectedCustomerId?: string;
  editingEntry?: WaterEntry | null;
  isOnline: boolean;
  onClose: () => void;
  onSave: (payload: {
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
  }) => Promise<void>;
}

export const EntrySheet: React.FC<EntrySheetProps> = ({
  open,
  initialMode,
  activeAdmin,
  onChangeAdmin,
  today,
  customers,
  preselectedCustomerId,
  editingEntry,
  isOnline,
  onClose,
  onSave,
}) => {
  const [mode, setMode] = useState<'manual' | 'voice'>(initialMode);
  const [customerId, setCustomerId] = useState('');
  const [newCustomerName, setNewCustomerName] = useState('');
  const [jerrycans, setJerrycans] = useState('0');
  const [amountPaid, setAmountPaid] = useState('0');
  const [isAdvance, setIsAdvance] = useState(false);
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(today);
  const [promisedDate, setPromisedDate] = useState('');
  const [source, setSource] = useState<'manual' | 'voice'>('manual');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Voice recording state
  const [recording, setRecording] = useState(false);
  const [processingVoice, setProcessingVoice] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [ambiguityNote, setAmbiguityNote] = useState('');
  const [voiceCandidates, setVoiceCandidates] = useState<Customer[]>([]);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    if (!open) return;
    setErrorMsg('');
    setTranscript('');
    setAmbiguityNote('');
    setVoiceCandidates([]);
    setProcessingVoice(false);
    setRecording(false);

    if (editingEntry) {
      setMode('manual');
      setCustomerId(editingEntry.customerId);
      setNewCustomerName('');
      setJerrycans(String(editingEntry.jerrycansTaken));
      setAmountPaid(String(editingEntry.amountPaid));
      setIsAdvance(editingEntry.type === 'advance');
      setDescription(editingEntry.description || '');
      setDate(editingEntry.date);
      setPromisedDate(editingEntry.promisedDate || '');
      setSource(editingEntry.source === 'voice' ? 'voice' : 'manual');
    } else {
      setMode(initialMode);
      setCustomerId(preselectedCustomerId || customers[0]?.id || '');
      setNewCustomerName('');
      setJerrycans('0');
      setAmountPaid('0');
      setIsAdvance(false);
      setDescription('');
      setDate(today);
      setPromisedDate('');
      setSource('manual');
    }
  }, [open, initialMode, editingEntry, preselectedCustomerId, today, customers]);

  // Cleanup recorder if sheet closes
  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === customerId) || null,
    [customers, customerId],
  );

  // When editing an existing entry, compute owedBefore excluding that entry
  const baseOwedBefore = useMemo(() => {
    if (!selectedCustomer) return 0;
    if (!editingEntry) return selectedCustomer.jerrycansOwed;
    const match = selectedCustomer.entries.find((e) => e.id === editingEntry.id);
    return match ? match.calc.owedBefore : selectedCustomer.jerrycansOwed;
  }, [selectedCustomer, editingEntry]);

  const baseBalanceBefore = useMemo(() => {
    if (!selectedCustomer) return 0;
    if (!editingEntry) return selectedCustomer.balance;
    const match = selectedCustomer.entries.find((e) => e.id === editingEntry.id);
    return match ? match.runningBalance - match.calc.moneyDelta : selectedCustomer.balance;
  }, [selectedCustomer, editingEntry]);

  const takenNum = Math.max(0, Math.round(Number(jerrycans) || 0));
  const paidNum = Math.max(0, Number(amountPaid) || 0);

  const preview = useMemo(
    () => computePricingStep(baseOwedBefore, takenNum, paidNum),
    [baseOwedBefore, takenNum, paidNum],
  );

  const projectedBalance = baseBalanceBefore + preview.moneyDelta;
  const triggersDebtFlag = projectedBalance > PRICING.debtFlagLimit;
  const missingPromisedDateOnDebt = projectedBalance > 0 && !promisedDate && !selectedCustomer?.effectivePromisedDate;

  async function startRecording() {
    setErrorMsg('');
    setTranscript('');
    setAmbiguityNote('');
    setVoiceCandidates([]);

    if (!isOnline) {
      setErrorMsg('Voice AI needs internet. Please switch to Fill manually.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
      const mimeType = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 400) {
          setErrorMsg('Recording was too short. Please try again.');
          return;
        }
        await sendVoiceToServer(blob);
      };

      recorder.start();
      setRecording(true);
    } catch {
      setErrorMsg('Microphone permission is required to speak an entry. You can still fill manually.');
    }
  }

  function stopRecording() {
    setRecording(false);
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  }

  async function sendVoiceToServer(blob: Blob) {
    setProcessingVoice(true);
    setErrorMsg('');
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read audio'));
        reader.readAsDataURL(blob);
      });

      const resp = await fetch('/api/voice/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64: base64,
          mimeType: blob.type || 'audio/webm',
          knownCustomers: customers.map((c) => c.name),
          today,
        }),
      });

      const data = (await resp.json()) as VoiceParsedResult & { error?: string };
      if (!resp.ok) {
        throw new Error(data.error || 'Could not process voice note.');
      }

      setTranscript(data.transcript || '');
      const p = data.parsed;

      setJerrycans(String(p.jerrycansTaken || 0));
      setAmountPaid(String(p.amountPaid || 0));
      setIsAdvance(Boolean(p.isAdvance));
      setDescription(p.description || '');
      if (p.promisedDate) setPromisedDate(p.promisedDate);
      setSource('voice');

      if (p.customerName) {
        const matches = matchCustomersByVoiceName(p.customerName, customers);
        if (matches.length === 1) {
          setCustomerId(matches[0].id);
          setNewCustomerName('');
          setVoiceCandidates([]);
        } else if (matches.length > 1) {
          setVoiceCandidates(matches);
          setAmbiguityNote(
            p.ambiguityNote || `"${p.customerName}" matches multiple customers. Please pick one below.`,
          );
        } else {
          setCustomerId('__new__');
          setNewCustomerName(p.customerName);
          setAmbiguityNote(
            p.ambiguityNote || `"${p.customerName}" is not yet in the book — confirm to create or pick an existing customer.`,
          );
        }
      } else {
        setAmbiguityNote(p.ambiguityNote || 'Please choose the customer before saving.');
      }

      if (p.ambiguityNote && !ambiguityNote) {
        setAmbiguityNote(p.ambiguityNote);
      }

      // Move to manual review form so the admin ALWAYS checks before saving
      setMode('manual');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not reach Voice AI.');
    } finally {
      setProcessingVoice(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');

    const isNew = customerId === '__new__';
    if (isNew && !newCustomerName.trim()) {
      setErrorMsg('Please enter the new customer name.');
      return;
    }
    if (!isNew && !selectedCustomer) {
      setErrorMsg('Please pick a customer.');
      return;
    }
    if (takenNum === 0 && paidNum === 0) {
      setErrorMsg('Enter jerrycans taken or cash paid.');
      return;
    }

    setSaving(true);
    try {
      await onSave({
        editingId: editingEntry?.id,
        customerId: isNew ? '__new__' : selectedCustomer!.id,
        customerName: isNew ? newCustomerName.trim() : selectedCustomer!.name,
        newCustomerName: isNew ? newCustomerName.trim() : undefined,
        jerrycansTaken: takenNum,
        amountPaid: paidNum,
        isAdvance,
        description: description.trim(),
        date,
        promisedDate,
        recordedBy: activeAdmin,
        source,
        offlineOwedSnapshot: baseOwedBefore,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save entry.');
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  const entryTypeLabel = inferEntryType(takenNum, paidNum, isAdvance, baseOwedBefore);

  return (
    <div className="sheet-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label={editingEntry ? 'Edit entry' : 'Add water entry'}>
      <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="m-0 font-display text-[22px] text-[#11477D] leading-tight">
              {editingEntry ? 'Edit entry' : 'Record water entry'}
            </h2>
            <p className="m-0 text-[12px] font-bold text-[#8F6300] uppercase tracking-wider mt-0.5">
              3 jerrycans = KSh 20 · Owed cans used first
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="glass-btn !min-h-[44px] !min-w-[44px] !p-0 text-[#7F1B1B]"
            aria-label="Close"
          >
            <X size={20} />
          </button>
        </div>

        {/* Recorded By (Remembered per phone) */}
        <div>
          <span className="field-label">Recorded by</span>
          <div className="grid grid-cols-4 gap-1.5">
            {ADMINS.map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => onChangeAdmin(name)}
                className={`admin-pill !min-h-[44px] ${activeAdmin === name ? 'is-active' : ''}`}
              >
                {name}
              </button>
            ))}
          </div>
        </div>

        {/* Manual / Speak to AI Mode Switch */}
        {!editingEntry && (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMode('manual')}
              className={`glass-btn ${mode === 'manual' ? 'btn-blue' : 'text-[#8F6300]'}`}
            >
              Fill manually
            </button>
            <button
              type="button"
              onClick={() => setMode('voice')}
              className={`glass-btn ${mode === 'voice' ? 'btn-yellow' : 'text-[#8F6300]'}`}
            >
              <Mic size={18} />
              Speak to AI
            </button>
          </div>
        )}

        {/* Voice Recording Panel */}
        {mode === 'voice' && !editingEntry && (
          <div className="rounded-2xl border-2 border-[#1E1E1E] bg-[#FFF8EA] p-4 flex flex-col items-center gap-3 text-center shadow-[0_4px_0_#1E1E1E]">
            <div className="text-[13px] font-bold text-[#8F6300]">
              Speak naturally in English, Swahili, or a mix:
            </div>
            <div className="text-[13px] text-[#5A4B45] leading-snug">
              “Mama Lucy alikuja akachota mitungi 3, hakulipa 20.”<br />
              “Number 12 alichota mitungi 2, akalipa 20.”
            </div>

            {!isOnline ? (
              <div className="review-banner w-full text-center">
                AI needs internet. Tap “Fill manually” to record offline.
              </div>
            ) : processingVoice ? (
              <div className="flex items-center gap-2 py-3 font-bold text-[#11477D]">
                <Loader2 className="animate-spin" size={20} />
                Transcribing &amp; filling form…
              </div>
            ) : recording ? (
              <button
                type="button"
                onClick={stopRecording}
                className="w-20 h-20 rounded-full border-[3px] border-[#1E1E1E] bg-[#AE2525] text-white shadow-[0_5px_0_#1E1E1E] flex flex-col items-center justify-center gap-1"
                aria-label="Stop recording"
              >
                <Square size={24} fill="currentColor" />
                <span className="text-[11px] font-bold">Stop</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={startRecording}
                className="w-20 h-20 rounded-full border-[3px] border-[#1E1E1E] bg-[#F6B800] text-[#1E1E1E] shadow-[0_5px_0_#1E1E1E] flex flex-col items-center justify-center gap-1"
                aria-label="Start recording"
              >
                <Mic size={28} />
                <span className="text-[11px] font-bold">Tap</span>
              </button>
            )}

            <p className="m-0 text-[12px] text-[#5A4B45]">
              Nothing is saved until you review the filled form and tap Save.
            </p>
          </div>
        )}

        {/* Transcript / Ambiguity Review Banner */}
        {(transcript || ambiguityNote) && (
          <div className="rounded-xl border-2 border-[#1E1E1E] bg-[#FFF4CC] p-3 flex flex-col gap-1.5">
            {transcript && (
              <div className="flex items-start gap-1.5 text-[13px] text-[#11477D]">
                <Sparkles size={15} className="shrink-0 mt-0.5 text-[#8F6300]" />
                <span><strong>Heard:</strong> “{transcript}”</span>
              </div>
            )}
            {ambiguityNote && (
              <div className="text-[13px] font-bold text-[#7F1B1B]">{ambiguityNote}</div>
            )}
            {voiceCandidates.length > 1 && (
              <div className="flex flex-wrap gap-1.5 mt-1">
                {voiceCandidates.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setCustomerId(c.id);
                      setVoiceCandidates([]);
                      setAmbiguityNote('');
                    }}
                    className="admin-pill is-active"
                  >
                    {c.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {errorMsg && <div className="flag-banner">{errorMsg}</div>}

        {/* Review / Manual Entry Form */}
        {mode === 'manual' && (
          <form onSubmit={handleSubmit} className="flex flex-col gap-3">
            <div>
              <label className="field-label" htmlFor="entry-customer">Customer</label>
              <select
                id="entry-customer"
                className="field-input"
                value={customerId}
                disabled={Boolean(editingEntry)}
                onChange={(e) => setCustomerId(e.target.value)}
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.balance > 0 ? `Owes ${formatKSh(c.balance)}` : c.balance < 0 ? `Credit ${formatKSh(c.absBalance)}` : 'Settled'} · {c.jerrycansOwed} owed)
                  </option>
                ))}
                {!editingEntry && <option value="__new__">+ New customer…</option>}
              </select>
            </div>

            {customerId === '__new__' && !editingEntry && (
              <div>
                <label className="field-label" htmlFor="new-cust-name">New customer name (or number)</label>
                <input
                  id="new-cust-name"
                  className="field-input"
                  placeholder="e.g. Number 14, Mama Njeri"
                  value={newCustomerName}
                  onChange={(e) => setNewCustomerName(e.target.value)}
                  maxLength={80}
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="field-label" htmlFor="entry-cans">Jerrycans taken</label>
                <input
                  id="entry-cans"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={500}
                  className="field-input font-display text-[20px]"
                  value={jerrycans}
                  onChange={(e) => setJerrycans(e.target.value)}
                />
              </div>
              <div>
                <label className="field-label" htmlFor="entry-paid">Amount paid (KSh)</label>
                <input
                  id="entry-paid"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={500000}
                  className="field-input font-display text-[20px]"
                  value={amountPaid}
                  onChange={(e) => setAmountPaid(e.target.value)}
                />
              </div>
            </div>

            {/* Quick preset buttons */}
            <div className="flex flex-wrap gap-1.5">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setJerrycans(String(n))}
                  className="admin-pill !min-h-[38px] !px-2.5 !text-[12px]"
                >
                  {n} {n === 1 ? 'can' : 'cans'}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setJerrycans('0');
                  setAmountPaid('100');
                  setIsAdvance(true);
                }}
                className="admin-pill !min-h-[38px] !px-2.5 !text-[12px] !text-[#1A4B34]"
              >
                +100 adv
              </button>
            </div>

            {takenNum === 0 && paidNum > 0 && (
              <label className="flex items-center gap-2 text-[14px] font-bold text-[#1A4B34]">
                <input
                  type="checkbox"
                  checked={isAdvance}
                  onChange={(e) => setIsAdvance(e.target.checked)}
                  className="w-5 h-5 accent-[#246144]"
                />
                Mark as advance payment (credit for future water)
              </label>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="field-label" htmlFor="entry-date">Date</label>
                <input
                  id="entry-date"
                  type="date"
                  className="field-input text-[15px]"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </div>
              <div>
                <label className="field-label" htmlFor="entry-due">Promised date (optional)</label>
                <input
                  id="entry-due"
                  type="date"
                  className="field-input text-[15px]"
                  value={promisedDate}
                  onChange={(e) => setPromisedDate(e.target.value)}
                />
              </div>
            </div>

            {missingPromisedDateOnDebt && (
              <div className="text-[12px] font-bold text-[#8F6300] bg-[#FFF4CC] border border-[#8F6300] rounded-lg px-2.5 py-1.5">
                Tip: Add a promised payment date above so reminders know when this debt is overdue (optional).
              </div>
            )}

            <div>
              <label className="field-label" htmlFor="entry-desc">Short note (optional)</label>
              <input
                id="entry-desc"
                className="field-input"
                placeholder="e.g. Morning fetch, part payment"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={200}
              />
            </div>

            {/* Deterministic Live Pricing Calculation Box */}
            <div className="rounded-xl border-2 border-[#1E1E1E] bg-[#FDF9FA] p-3 text-[13px] flex flex-col gap-1.5 shadow-[0_3px_0_#1E1E1E]">
              <div className="flex justify-between font-bold text-[#11477D]">
                <span>Entry type</span>
                <span className="uppercase">{entryTypeLabel}</span>
              </div>
              {preview.usedFromOwed > 0 && (
                <div className="flex justify-between text-[#246144] font-bold">
                  <span>Used from owed cans (free)</span>
                  <span>{preview.usedFromOwed}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-[#5A4B45]">Sets charged ({preview.billableCans} billable)</span>
                <span className="font-bold text-[#11477D]">
                  {preview.sets} × KSh 20 = {formatKSh(preview.charge)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5A4B45]">Cash paid</span>
                <span className="font-bold text-[#246144]">−{formatKSh(paidNum)}</span>
              </div>
              <div className="border-t border-[#1E1E1E]/15 pt-1.5 flex justify-between text-[15px] font-bold">
                <span className="text-[#11477D]">New balance</span>
                <span
                  className={
                    projectedBalance > PRICING.debtFlagLimit
                      ? 'text-[#AE2525]'
                      : projectedBalance > 0
                        ? 'text-[#155FA8]'
                        : 'text-[#246144]'
                  }
                >
                  {projectedBalance > 0
                    ? `Owes ${formatKSh(projectedBalance)}`
                    : projectedBalance < 0
                      ? `Credit ${formatKSh(projectedBalance)}`
                      : 'Settled'}
                </span>
              </div>
              <div className="flex justify-between text-[#8F6300] font-bold">
                <span>Cans we owe after</span>
                <span>{preview.owedAfter} {preview.owedAfter === 1 ? 'can' : 'cans'}</span>
              </div>
            </div>

            {triggersDebtFlag && (
              <div className="flag-banner flex items-center gap-2">
                <AlertTriangle size={18} className="shrink-0" />
                <span>Flagged: balance will exceed KSh {PRICING.debtFlagLimit}.</span>
              </div>
            )}

            <button
              type="submit"
              disabled={saving}
              className="glass-btn btn-yellow w-full !min-h-[54px] text-[17px]"
            >
              {saving ? (
                <>
                  <Loader2 className="animate-spin" size={18} />
                  Saving…
                </>
              ) : (
                <>
                  <CheckCircle2 size={20} />
                  {editingEntry ? 'Save changes' : 'Save entry'}
                </>
              )}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
