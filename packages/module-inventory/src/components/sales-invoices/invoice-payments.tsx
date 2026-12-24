"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "@cofounderai/core/ui/badge";
import { Button } from "@cofounderai/core/ui/button";
import { Input } from "@cofounderai/core/ui/input";
import { Label } from "@cofounderai/core/ui/label";
import { NativeSelect } from "@cofounderai/core/ui/native-select";
import { toast } from "@cofounderai/core/ui/sonner";
import { formatDate } from "@cofounderai/core/lib/format";
import type { PaymentMethod } from "@cofounderai/core/payments/types";
import type { InvoicePayments, RecordInvoicePaymentInput } from "../../lib/sales-invoices/types";

export type PaymentActionResult = { error: string } | { success: true };

export type InvoicePaymentsProps = {
  invoiceId: string;
  /** Reloads what is owed when a credit note is added. */
  creditNoteCount: number;
  canRecord: boolean;
  canVoid: boolean;
  recordPaymentAction: (invoiceId: string, input: RecordInvoicePaymentInput) => Promise<PaymentActionResult>;
  voidPaymentAction: (invoiceId: string, paymentId: string, reason: string) => Promise<PaymentActionResult>;
  fetchPayments: (invoiceId: string) => Promise<InvoicePayments>;
};

const METHOD_LABEL: Record<PaymentMethod, string> = {
  upi: "UPI",
  bank: "Bank transfer",
  cash: "Cash",
  cheque: "Cheque",
  card_offline: "Card (offline)",
  other: "Other",
};

// Paise matter here: a rounded "still owed" could never be paid off exactly.
const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });

function today(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

/** Money received against the invoice (D-7): what is still owed, a form to record a
 * payment, and the history, where a wrong payment is voided (SEC-7). */
export function InvoicePaymentsSection({
  invoiceId,
  creditNoteCount,
  canRecord,
  canVoid,
  recordPaymentAction,
  voidPaymentAction,
  fetchPayments,
}: InvoicePaymentsProps) {
  const [data, setData] = useState<InvoicePayments | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [recording, setRecording] = useState(false);
  const [voidingId, setVoidingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // One id per payment, kept until it succeeds, so a retry can't record it twice.
  const paymentId = useRef<string | null>(null);
  const fetchRef = useRef(fetchPayments);

  const load = useCallback(async () => {
    try {
      const next = await fetchRef.current(invoiceId);
      setData(next);
      setUnavailable(false);
      // The response was lost but the payment went through: it's in the history now.
      if (next.payments.some((p) => p.id === paymentId.current)) {
        paymentId.current = null;
        setRecording(false);
      }
    } catch {
      setUnavailable(true);
    }
  }, [invoiceId]);

  useEffect(() => {
    let active = true;
    fetchRef.current(invoiceId).then(
      (next) => {
        if (!active) return;
        setData(next);
        setUnavailable(false);
      },
      () => {
        if (active) setUnavailable(true);
      },
    );
    return () => {
      active = false;
    };
  }, [invoiceId, creditNoteCount]);

  const run = async (action: () => Promise<PaymentActionResult>, done: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    try {
      const result = await action();
      if ("error" in result) {
        toast.error(result.error);
        return false;
      }
      toast.success(done);
      return true;
    } catch {
      toast.error("Couldn't confirm that went through. Check the payments below before trying again.");
      return false;
    } finally {
      await load();
      setBusy(false);
    }
  };

  if (unavailable) {
    return (
      <p className="mt-5 text-sm text-muted-foreground" role="status">
        Payments are unavailable right now. Close this invoice and open it again.
      </p>
    );
  }
  if (!data) return <p className="mt-5 text-sm text-muted-foreground">Loading payments…</p>;

  return (
    <section aria-label="Payments" className="mt-5 space-y-3 border-t border-border pt-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Still owed</p>
          <p className="text-base font-semibold tabular-nums">{money.format(data.outstanding)}</p>
        </div>
        {canRecord && data.outstanding > 0 && !recording ? (
          <Button onClick={() => setRecording(true)}>Record payment</Button>
        ) : null}
      </div>

      {recording ? (
        <form
          className="space-y-4 rounded-lg border border-border p-4"
          onSubmit={async (event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            paymentId.current ??= crypto.randomUUID();
            const input: RecordInvoicePaymentInput = {
              paymentId: paymentId.current,
              amount: Number(form.get("amount")),
              method: form.get("method") as PaymentMethod,
              paymentDate: String(form.get("date")),
              reference: String(form.get("reference") ?? "").trim() || null,
            };
            if (await run(() => recordPaymentAction(invoiceId, input), "Payment recorded.")) {
              paymentId.current = null;
              setRecording(false);
            }
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="pay-amount">Amount received</Label>
              <Input
                id="pay-amount"
                name="amount"
                type="number"
                inputMode="decimal"
                min={0.01}
                max={data.outstanding}
                step="0.01"
                defaultValue={data.outstanding}
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="pay-date">Received on</Label>
              <Input id="pay-date" name="date" type="date" max={today()} defaultValue={today()} required />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="pay-method">Method</Label>
              <NativeSelect id="pay-method" name="method" defaultValue="" required>
                <option value="" disabled>
                  Choose
                </option>
                {Object.entries(METHOD_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="pay-reference">Reference (optional)</Label>
              <Input id="pay-reference" name="reference" placeholder="UTR or cheque number" />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                paymentId.current = null;
                setRecording(false);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Recording…" : "Record payment"}
            </Button>
          </div>
        </form>
      ) : null}

      {data.payments.length > 0 ? (
        <ul className="space-y-2">
          {data.payments.map((payment) => (
            <li key={payment.id} className="space-y-3 rounded-lg border border-border px-3 py-2">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 font-medium">
                    {METHOD_LABEL[payment.method]}
                    {payment.voided_at ? <Badge variant="secondary">Voided</Badge> : null}
                  </div>
                  <p className="text-xs break-words text-muted-foreground">
                    {[formatDate(payment.payment_date), payment.reference, payment.void_reason].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className={payment.voided_at ? "tabular-nums text-muted-foreground line-through" : "font-medium tabular-nums"}>
                    {money.format(payment.allocated_amount)}
                  </span>
                  {canVoid && !payment.voided_at && voidingId !== payment.id ? (
                    <Button variant="ghost" size="sm" disabled={busy} onClick={() => setVoidingId(payment.id)}>
                      Void
                    </Button>
                  ) : null}
                </div>
              </div>
              {voidingId === payment.id ? (
                <form
                  className="space-y-3"
                  onSubmit={async (event) => {
                    event.preventDefault();
                    const reason = String(new FormData(event.currentTarget).get("reason") ?? "");
                    if (await run(() => voidPaymentAction(invoiceId, payment.id, reason), "Payment voided.")) {
                      setVoidingId(null);
                    }
                  }}
                >
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="void-reason">Reason for voiding</Label>
                    <Input id="void-reason" name="reason" minLength={5} required placeholder="e.g. Cheque bounced" />
                    <p className="text-xs text-muted-foreground">
                      The amount becomes owed again. A voided payment can&apos;t be restored.
                    </p>
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button type="button" variant="ghost" disabled={busy} onClick={() => setVoidingId(null)}>
                      Cancel
                    </Button>
                    <Button type="submit" variant="destructive" disabled={busy}>
                      {busy ? "Voiding…" : "Void payment"}
                    </Button>
                  </div>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
