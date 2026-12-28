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
  prefillAmountPaid?: number | null;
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
  prefillAmountPaid,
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
      setAmountPaid(
        typeof prefillAmountPaid === 'number' && prefillAmountPaid > 0
          ? String(Math.round(prefillAmountPaid))
          : '0',
      );
      setIsAdvance(false);
      setDescription(
        typeof prefillAmountPaid === 'number' && prefillAmountPaid > 0
          ? 'Payment'
          : '',
      );
      setDate(today);
      setPromisedDate('');
      setSource('manual');
    }
  }, [open, initialMode, editingEntry, preselectedCustomerId, prefillAmountPaid, today, customers]);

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

      const rawText = await resp.text();
      let data: Partial<VoiceParsedResult> & { error?: string } = {};
      if (rawText) {
        try {
          data = JSON.parse(rawText);
        } catch {
          if (resp.status === 404) {
            throw new Error(
              'Voice AI route (/api/voice/parse) was not found on this deployment. Redeploy with the latest /api folder or use Fill manually.',
            );
          }
          throw new Error(
            rawText.slice(0, 120) || 'Voice AI returned an unexpected response. Please try again or fill manually.',
          );
        }
      }
      if (!resp.ok) {
        throw new Error(data.error || 'Could not process voice note.');
      }
      if (!data.parsed) {
        throw new Error('Could not understand the voice response. Please try again or fill manually.');
      }

      setTranscript(data.transcript || '');
      const p = data.parsed;

      setJerrycans(String(p.jerrycansTaken || 0));
      setAmountPaid(String(p.amountPaid || 0));
      setIsAdvance(Boolean(p.isAdvance));
      setDescription(p.description || '');
      if (p.promisedDate) setPromisedDate(p.promisedDate);
      setSource('voice');

      let note = p.ambiguityNote || '';
      if (p.customerName) {
        const matches = matchCustomersByVoiceName(p.customerName, customers);
        if (matches.length === 1) {
          setCustomerId(matches[0].id);
          setNewCustomerName('');
          setVoiceCandidates([]);
        } else if (matches.length > 1) {
          setVoiceCandidates(matches);
          note = note || `"${p.customerName}" matches multiple customers. Please pick one below.`;
        } else {
          setCustomerId('__new__');
          setNewCustomerName(p.customerName);
          note = note || `"${p.customerName}" is not yet in the book — confirm to create or pick an existing customer.`;
        }
      } else {
        note = note || 'Please choose the customer before saving.';
      }
      setAmbiguityNote(note);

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

  return (
    <div className="sheet-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label={editingEntry ? 'Edit entry' : 'Add water entry'}>
      <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            {editingEntry && (
              <h2 className="m-0 font-display text-[21px] text-[#11477D] leading-tight">
                Edit entry
              </h2>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="glass-btn !min-h-[44px] !min-w-[44px] !p-0 text-[#7F1B1B] ml-auto"
            aria-label="Close"
          >
            <X size={20} />
          </button>
        </div>

        {/* Admin selector (no label text) */}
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

        {/* Manual / Voice Mode Switch (icons only) */}
        {!editingEntry && (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMode('manual')}
              className={`glass-btn ${mode === 'manual' ? 'btn-blue' : 'text-[#785200]'}`}
              aria-label="Fill manually"
              title="Fill manually"
            >
              <svg
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L8 18l-4 1 1-4Z" />
                <path d="M5 12c1.2-1.2 2.8-1.2 4 0l2.5 2.5" />
                <path d="M7.5 14.5 5 17" />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => setMode('voice')}
              className={`glass-btn ${mode === 'voice' ? 'btn-yellow' : 'text-[#785200]'}`}
              aria-label="Speak to AI"
              title="Speak to AI"
            >
              <Mic size={22} />
            </button>
          </div>
        )}

        {/* Voice Recording Panel */}
        {mode === 'voice' && !editingEntry && (
          <div className="rounded-2xl border-2 border-[#1E1E1E] bg-[#FFF8EA] p-5 flex flex-col items-center gap-4 text-center shadow-[0_4px_0_#1E1E1E]">
            {!isOnline ? (
              <div className="review-banner w-full text-center">
                AI needs internet. Tap the pen icon offline.
              </div>
            ) : processingVoice ? (
              <div className="flex items-center gap-2 py-4 font-bold text-[#11477D]">
                <Loader2 className="animate-spin" size={20} />
                Transcribing &amp; filling form…
              </div>
            ) : recording ? (
              <button
                type="button"
                onClick={stopRecording}
                className="w-24 h-24 rounded-full border-[3px] border-[#1E1E1E] bg-[#AE2525] text-white shadow-[0_5px_0_#1E1E1E] flex flex-col items-center justify-center gap-1"
                aria-label="Stop recording"
              >
                <Square size={26} fill="currentColor" />
                <span className="text-[12px] font-bold">Stop</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={startRecording}
                className="w-24 h-24 rounded-full border-[3px] border-[#1E1E1E] bg-[#F6B800] text-[#1E1E1E] shadow-[0_5px_0_#1E1E1E] flex flex-col items-center justify-center gap-1"
                aria-label="Start recording"
              >
                <Mic size={30} />
                <span className="text-[12px] font-bold">Speak</span>
              </button>
            )}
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
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={200}
              />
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
