import React, { useEffect, useMemo, useState } from 'react';
import { X, AlertTriangle, UserPlus, Calendar } from 'lucide-react';
import { AdminName, Customer } from '../types';
import { findSimilarCustomers } from '../lib/pricing';

interface CustomerSheetProps {
  open: boolean;
  mode: 'create' | 'due_date';
  customers: Customer[];
  targetCustomer?: Customer | null;
  activeAdmin: AdminName;
  onClose: () => void;
  onOpenExisting: (id: string) => void;
  onCreate: (data: { name: string; plot: string; promisedDate: string; createdBy: AdminName }) => Promise<void>;
  onUpdateDueDate: (customerId: string, newDate: string, editedBy: AdminName) => Promise<void>;
}

export const CustomerSheet: React.FC<CustomerSheetProps> = ({
  open,
  mode,
  customers,
  targetCustomer,
  activeAdmin,
  onClose,
  onOpenExisting,
  onCreate,
  onUpdateDueDate,
}) => {
  const [name, setName] = useState('');
  const [plot, setPlot] = useState('');
  const [promisedDate, setPromisedDate] = useState('');
  const [allowDuplicate, setAllowDuplicate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!open) return;
    setErrorMsg('');
    setAllowDuplicate(false);
    if (mode === 'due_date' && targetCustomer) {
      setName(targetCustomer.name);
      setPlot(targetCustomer.plot || '');
      setPromisedDate(targetCustomer.promisedDate || '');
    } else {
      setName('');
      setPlot('');
      setPromisedDate('');
    }
  }, [open, mode, targetCustomer]);

  const similar = useMemo(
    () => (mode === 'create' ? findSimilarCustomers(name, customers) : []),
    [mode, name, customers],
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');

    if (mode === 'due_date' && targetCustomer) {
      setSaving(true);
      try {
        await onUpdateDueDate(targetCustomer.id, promisedDate, activeAdmin);
        onClose();
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Could not update due date.');
      } finally {
        setSaving(false);
      }
      return;
    }

    if (!name.trim()) {
      setErrorMsg('Please enter a name, number, or nickname.');
      return;
    }
    if (similar.length > 0 && !allowDuplicate) {
      setErrorMsg('A similar customer already exists. Open them or tick "Create anyway" below.');
      return;
    }

    setSaving(true);
    try {
      await onCreate({
        name: name.trim(),
        plot: plot.trim(),
        promisedDate,
        createdBy: activeAdmin,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not create customer.');
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  return (
    <div className="sheet-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="m-0 font-display text-[22px] text-[#11477D] leading-tight">
              {mode === 'due_date' ? 'Update promised date' : 'New customer'}
            </h2>
            <p className="m-0 text-[12px] font-bold text-[#8F6300] mt-0.5">
              {mode === 'due_date'
                ? 'Earlier dates stay saved in history'
                : 'Names, numbers & nicknames welcome (e.g. Number 12)'}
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

        {errorMsg && <div className="flag-banner">{errorMsg}</div>}

        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          {mode === 'create' ? (
            <>
              <div>
                <label className="field-label" htmlFor="cust-name">Customer name</label>
                <input
                  id="cust-name"
                  className="field-input"
                  placeholder="e.g. Mama Njeri or Number 14"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setAllowDuplicate(false);
                  }}
                  maxLength={80}
                />
              </div>

              {similar.length > 0 && (
                <div className="review-banner flex flex-col gap-2">
                  <div className="flex items-center gap-1.5">
                    <AlertTriangle size={16} />
                    <span>Looks similar to an existing customer:</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {similar.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          onOpenExisting(s.id);
                          onClose();
                        }}
                        className="admin-pill is-active"
                      >
                        Open {s.name}
                      </button>
                    ))}
                  </div>
                  <label className="flex items-center gap-2 text-[13px] font-bold">
                    <input
                      type="checkbox"
                      checked={allowDuplicate}
                      onChange={(e) => setAllowDuplicate(e.target.checked)}
                      className="w-4 h-4 accent-[#8F6300]"
                    />
                    Create anyway as a separate account
                  </label>
                </div>
              )}

              <div>
                <label className="field-label" htmlFor="cust-plot">House / gate note (optional, no phone needed)</label>
                <input
                  id="cust-plot"
                  className="field-input"
                  placeholder="e.g. Blue Gate, Top Row"
                  value={plot}
                  onChange={(e) => setPlot(e.target.value)}
                  maxLength={120}
                />
              </div>
            </>
          ) : (
            <div className="rounded-xl border-2 border-[#1E1E1E] bg-[#FDF9FA] p-3 font-bold text-[#11477D]">
              Customer: {targetCustomer?.name}
            </div>
          )}

          <div>
            <label className="field-label" htmlFor="cust-due">Promised payment date (optional)</label>
            <input
              id="cust-due"
              type="date"
              className="field-input"
              value={promisedDate}
              onChange={(e) => setPromisedDate(e.target.value)}
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="glass-btn btn-yellow w-full !min-h-[52px]"
          >
            {mode === 'due_date' ? <Calendar size={18} /> : <UserPlus size={18} />}
            {saving
              ? 'Saving…'
              : mode === 'due_date'
                ? 'Save promised date'
                : 'Create customer'}
          </button>
        </form>
      </div>
    </div>
  );
};
