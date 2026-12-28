import React, { useEffect, useState } from 'react';
import { X, Mail, Download, CheckCircle2, Loader2, Database } from 'lucide-react';
import { AppMetaReminders, DashboardSummary } from '../types';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface RemindersSheetProps {
  open: boolean;
  today: string;
  dashboard: DashboardSummary;
  reminderMeta: AppMetaReminders | null;
  hasAnyCustomers: boolean;
  onClose: () => void;
  onSendTestSuccess: (status: string) => void;
  onSeedSampleData: () => Promise<void>;
}

interface ServerReminderStatus {
  configured: boolean;
  hasGmailUser: boolean;
  hasAppPassword: boolean;
  recipientCount: number;
  hasCronSecret: boolean;
  schedule: string;
}

export const RemindersSheet: React.FC<RemindersSheetProps> = ({
  open,
  today,
  dashboard,
  reminderMeta,
  hasAnyCustomers,
  onClose,
  onSendTestSuccess,
  onSeedSampleData,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [status, setStatus] = useState<ServerReminderStatus | null>(null);
  const [sending, setSending] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFeedback(null);
    fetch('/api/reminders/status')
      .then(async (r) => {
        if (!r.ok) return null;
        const text = await r.text();
        try {
          return JSON.parse(text);
        } catch {
          return null;
        }
      })
      .then((data) => setStatus(data))
      .catch(() => setStatus(null));
  }, [open]);

  async function handleSendNow() {
    setSending(true);
    setFeedback(null);
    try {
      const flagged = dashboard.overdueCustomers.map((c) => ({
        name: c.name,
        balance: c.balance,
        jerrycansOwed: c.jerrycansOwed,
        promisedDate: c.effectivePromisedDate,
        isOverdue: c.isOverdue,
        owesOverLimit: c.owesOverLimit,
        pastPromisedDate: c.pastPromisedDate,
        daysPastDue: c.daysPastDue,
      }));

      const resp = await fetch('/api/reminders/send-daily', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'Majimaji-App',
        },
        body: JSON.stringify({
          mode: 'manual_test',
          summary: {
            today,
            totalOwed: dashboard.totalOwed,
            totalCredit: dashboard.totalCredit,
            totalCansOwed: dashboard.totalCansOwed,
            flagged,
          },
        }),
      });
      const rawText = await resp.text();
      let data: { error?: string; recipientCount?: number } = {};
      if (rawText) {
        try {
          data = JSON.parse(rawText);
        } catch {
          if (resp.status === 404) {
            throw new Error(
              'Reminder route (/api/reminders/send-daily) was not found on this deployment. Redeploy with the latest /api folder.',
            );
          }
          throw new Error(rawText.slice(0, 120) || 'Unexpected response from reminder server.');
        }
      }
      if (!resp.ok) throw new Error(data.error || 'Could not send email.');
      const msg = `Sent to ${data.recipientCount} admin email(s)`;
      setFeedback({ ok: true, msg });
      onSendTestSuccess(msg);
    } catch (err) {
      setFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : 'Failed to send reminder.',
      });
    } finally {
      setSending(false);
    }
  }

  async function handleSeed() {
    setSeeding(true);
    setFeedback(null);
    try {
      await onSeedSampleData();
      setFeedback({ ok: true, msg: 'Sample accounts loaded (Mama Lucy, Number 12, Mama Kamau).' });
    } catch (err) {
      setFeedback({ ok: false, msg: err instanceof Error ? err.message : 'Could not load samples.' });
    } finally {
      setSeeding(false);
    }
  }

  if (!open) return null;

  return (
    <div className="sheet-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="Reminders and app settings">
      <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="m-0 font-display text-[22px] text-[#11477D] leading-tight">
              Reminders &amp; App
            </h2>
            <p className="m-0 text-[12px] font-bold text-[#8F6300] mt-0.5">
              07:00 Africa/Nairobi daily email · Install offline app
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

        {/* Daily Email Reminder Card */}
        <div className="rounded-xl border-2 border-[#1E1E1E] bg-[#FDF9FA] p-3.5 flex flex-col gap-2.5 shadow-[0_4px_0_#1E1E1E]">
          <div className="flex items-center justify-between">
            <span className="font-bold text-[14px] text-[#11477D] flex items-center gap-1.5">
              <Mail size={16} /> Morning email summary
            </span>
            <span
              className={`text-[11px] font-bold uppercase px-2 py-0.5 rounded border border-[#1E1E1E] ${
                status?.configured
                  ? 'bg-[#E0ECE3] text-[#1A4B34]'
                  : 'bg-[#FFF4CC] text-[#8F6300]'
              }`}
            >
              {status?.configured ? 'Ready' : 'Setup needed'}
            </span>
          </div>

          <div className="text-[13px] text-[#5A4B45] leading-snug">
            Emails all 4 admins at <strong>07:00 EAT (04:00 UTC)</strong> listing overdue accounts, debts over KSh 100, and total owed.
          </div>

          <div className="grid grid-cols-2 gap-1.5 text-[12px] font-bold">
            <div className={status?.hasGmailUser ? 'text-[#246144]' : 'text-[#8F6300]'}>
              {status?.hasGmailUser ? '✓' : '○'} GMAIL_USER
            </div>
            <div className={status?.hasAppPassword ? 'text-[#246144]' : 'text-[#8F6300]'}>
              {status?.hasAppPassword ? '✓' : '○'} GMAIL_APP_PASSWORD
            </div>
            <div className={status?.recipientCount ? 'text-[#246144]' : 'text-[#8F6300]'}>
              {status?.recipientCount ? '✓' : '○'} ADMIN_EMAILS ({status?.recipientCount || 0})
            </div>
            <div className={status?.hasCronSecret ? 'text-[#246144]' : 'text-[#8F6300]'}>
              {status?.hasCronSecret ? '✓' : '○'} CRON_SECRET
            </div>
          </div>

          {reminderMeta?.lastSentDate && (
            <div className="text-[12px] text-[#8F6300] font-bold">
              Last sent: {reminderMeta.lastSentDate} · {reminderMeta.lastSentStatus}
            </div>
          )}

          <button
            type="button"
            onClick={handleSendNow}
            disabled={sending}
            className="glass-btn btn-yellow w-full"
          >
            {sending ? <Loader2 className="animate-spin" size={18} /> : <Mail size={18} />}
            Send test reminder now
          </button>

          <p className="m-0 text-[11px] text-[#5A4B45]">
            External cron trigger: <code>POST /api/reminders/send-daily</code> with <code>Authorization: Bearer &lt;CRON_SECRET&gt;</code> at <code>0 4 * * *</code> UTC.
          </p>
        </div>

        {/* PWA Install Prompt */}
        {!isInstalled && (
          <div className="rounded-xl border-2 border-[#1E1E1E] bg-[#EEF4FB] p-3.5 flex flex-col gap-2 shadow-[0_4px_0_#1E1E1E]">
            <div className="font-bold text-[14px] text-[#11477D] flex items-center gap-1.5">
              <Download size={16} /> Install Majimaji on this phone
            </div>
            <p className="m-0 text-[13px] text-[#5A4B45]">
              Opens instantly from the home screen and works without internet at the water point.
            </p>
            {isInstallable ? (
              <button type="button" onClick={install} className="glass-btn btn-blue w-full">
                <Download size={18} /> Install App
              </button>
            ) : isIOS ? (
              <button
                type="button"
                onClick={() => setShowIOSGuide((v) => !v)}
                className="glass-btn btn-blue w-full"
              >
                How to install on iPhone
              </button>
            ) : (
              <div className="text-[12px] font-bold text-[#11477D]">
                Use your browser menu → “Add to Home screen” or “Install app”.
              </div>
            )}
            {showIOSGuide && (
              <div className="text-[13px] bg-white rounded-lg p-2.5 border border-[#1E1E1E]">
                1. Tap the <strong>Share</strong> icon in Safari.<br />
                2. Scroll down and tap <strong>Add to Home Screen</strong>.
              </div>
            )}
          </div>
        )}

        {/* Explicit one-time sample seed action */}
        {!hasAnyCustomers && (
          <div className="rounded-xl border-2 border-[#1E1E1E] bg-[#EAF4EE] p-3.5 flex flex-col gap-2 shadow-[0_4px_0_#1E1E1E]">
            <div className="font-bold text-[14px] text-[#1A4B34] flex items-center gap-1.5">
              <Database size={16} /> Load example accounts
            </div>
            <p className="m-0 text-[13px] text-[#5A4B45]">
              Add Mama Lucy (Owes KSh 120, overdue), Number 12 (Owes KSh 40), and Mama Kamau (Credit KSh 100).
            </p>
            <button type="button" onClick={handleSeed} disabled={seeding} className="glass-btn btn-green w-full">
              {seeding ? <Loader2 className="animate-spin" size={18} /> : <CheckCircle2 size={18} />}
              Load 3 sample accounts
            </button>
          </div>
        )}

        {feedback && (
          <div className={feedback.ok ? 'review-banner !bg-[#EAF4EE] !border-[#246144] !text-[#1A4B34]' : 'flag-banner'}>
            {feedback.msg}
          </div>
        )}
      </div>
    </div>
  );
};
