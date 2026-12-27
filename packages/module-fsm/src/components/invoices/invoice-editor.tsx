"use client";

import { useRef, useState, useTransition } from "react";
import Link from "@cofounderai/core/navigation/link";
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import { Badge } from "@cofounderai/core/ui/badge";
import { Button } from "@cofounderai/core/ui/button";
import { MoreMenu, MoreMenuItem } from "@cofounderai/core/ui/more-menu";
import { Checkbox } from "@cofounderai/core/ui/checkbox";
import { Input } from "@cofounderai/core/ui/input";
import { Label } from "@cofounderai/core/ui/label";
import { NativeSelect } from "@cofounderai/core/ui/native-select";
import { SubmitButton } from "@cofounderai/core/ui/submit-button";
import { EmptyState } from "@cofounderai/core/ui/empty-state";
import { Textarea } from "@cofounderai/core/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@cofounderai/core/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@cofounderai/core/ui/alert-dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@cofounderai/core/ui/table";
import { inr, formatDate } from "@cofounderai/core/lib/format";
import type { Payment, PaymentMethod } from "@cofounderai/core/payments/types";
import type { AddChargeLineInput, ChargeableItemOption, Invoice, InvoiceLine, UpdateChargeLineInput } from "../../lib/invoices/types";
import type { JobChargeTypeOption } from "../../lib/job-charge-types/types";

const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  issued: "Issued",
  sent: "Sent",
  viewed: "Viewed by customer",
  partially_paid: "Partially paid",
  paid: "Paid",
  voided: "Voided",
};
const STATUS_VARIANT: Record<string, "secondary" | "default" | "destructive" | "success" | "warning"> = {
  draft: "secondary",
  issued: "default",
  sent: "default",
  viewed: "default",
  partially_paid: "warning",
  paid: "success",
  voided: "destructive",
};
const METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: "Cash",
  cheque: "Cheque",
  upi: "UPI",
  bank: "Bank transfer",
  card_offline: "Card (offline)",
  other: "Other",
};

/** Mirrors `EstimateBuilder` for the shared charge-line table (same reorder-by-buttons
 * choice, CLAUDE.md principle 2), plus invoice-only sections: balance, payment history,
 * and the send/record-payment/void actions PRD §1.4 lists. */
export function InvoiceEditor({
  invoice,
  documentHref,
  businessName,
  lines,
  items,
  jobChargeTypes,
  payments,
  balanceAmount,
  paidAmount,
  canEdit,
  canRecordPayment,
  canVoid,
  addLineAction,
  updateLineAction,
  deleteLineAction,
  reorderAction,
  sendAction,
  recordPaymentAction,
  voidAction,
  canVoidPayment = false,
  voidPaymentAction,
}: {
  invoice: Invoice;
  /** The invoice as the customer sees it, to check, issue and print. */
  documentHref: string;
  businessName: string;
  lines: InvoiceLine[];
  items: ChargeableItemOption[];
  jobChargeTypes: JobChargeTypeOption[];
  payments: (Payment & { allocated_amount: number })[];
  balanceAmount: number;
  paidAmount: number;
  canEdit: boolean;
  canRecordPayment: boolean;
  canVoid: boolean;
  addLineAction: (input: AddChargeLineInput) => Promise<void>;
  updateLineAction: (lineId: string, patch: UpdateChargeLineInput) => Promise<void>;
  deleteLineAction: (lineId: string) => Promise<void>;
  reorderAction: (orderedLineIds: string[]) => Promise<void>;
  sendAction: () => Promise<{ error: string } | void>;
  recordPaymentAction: (method: PaymentMethod, amount: number, reference: string, notes: string, paymentId: string) => Promise<void>;
  voidAction: (reason: string) => Promise<void>;
  /** SEC-7: payments are corrected by voiding, never edited or deleted. */
  canVoidPayment?: boolean;
  voidPaymentAction?: (paymentId: string, reason: string) => Promise<void>;
}) {
  const [pending, startTransition] = useTransition();
  const [addOpen, setAddOpen] = useState(false);
  const [adHoc, setAdHoc] = useState(items.length === 0);
  const [paymentOpen, setPaymentOpen] = useState(false);
  /** ARK-63: one id per payment typed in, kept across retries, so it is recorded once. */
  const paymentId = useRef<string | null>(null);
  const [voidOpen, setVoidOpen] = useState(false);
  const [voidReason, setVoidReason] = useState("");
  const [voidingPayment, setVoidingPayment] = useState<(Payment & { allocated_amount: number }) | null>(null);
  const [paymentVoidReason, setPaymentVoidReason] = useState("");
  const [editingLine, setEditingLine] = useState<InvoiceLine | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const run = (fn: () => Promise<{ error: string } | void>, onSuccessNotice?: string) => {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      try {
        const result = await fn();
        if (result) setError(result.error);
        else if (onSuccessNotice) setNotice(onSuccessNotice);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Something went wrong.");
      }
    });
  };

  const move = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= lines.length) return;
    const ordered = [...lines];
    const [moved] = ordered.splice(index, 1);
    ordered.splice(target, 0, moved!);
    run(() => reorderAction(ordered.map((l) => l.id)));
  };

  const isVoided = invoice.status === "voided";
  const canSend = canEdit && !isVoided && lines.length > 0;
  const isDraft = invoice.status === "draft";
  // ARK-28: charges are fixed once the invoice is issued.
  const canEditCharges = canEdit && isDraft;
  const canPay = canRecordPayment && !isDraft && !isVoided && balanceAmount > 0;
  const showPaymentActions = canVoidPayment && Boolean(voidPaymentAction);
  const openVoidPayment = (p: Payment & { allocated_amount: number }) => {
    setPaymentVoidReason("");
    setVoidingPayment(p);
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:flex-row sm:items-start sm:justify-between sm:p-6">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Invoice</p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight break-words sm:text-2xl">{businessName}</h1>
            <Badge variant={STATUS_VARIANT[invoice.status] ?? "secondary"}>{STATUS_LABEL[invoice.status] ?? invoice.status}</Badge>
          </div>
          {invoice.number ? <p className="mt-1 text-xs text-muted-foreground">{invoice.number}</p> : null}
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          {canSend ? (
            <Button
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() => run(sendAction, invoice.status === "draft" ? "Invoice sent." : "Invoice resent.")}
            >
              {invoice.status === "draft" ? "Send invoice" : "Resend invoice"}
            </Button>
          ) : null}
          {canPay ? (
            <Button variant="outline" size="sm" disabled={pending} onClick={() => {
              paymentId.current = null;
              setPaymentOpen(true);
            }}>
              Record payment
            </Button>
          ) : null}
          {canEditCharges ? (
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="size-4" aria-hidden="true" />
              Add charge
            </Button>
          ) : null}
          <MoreMenu disabled={pending}>
            <MoreMenuItem asChild>
              <Link href={documentHref}>View and print</Link>
            </MoreMenuItem>
            {canVoid && !isDraft && !isVoided ? (
              <MoreMenuItem className="text-destructive" onSelect={() => setVoidOpen(true)}>
                Void
              </MoreMenuItem>
            ) : null}
          </MoreMenu>
        </div>
      </div>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {notice ? <p className="text-sm text-muted-foreground">{notice}</p> : null}
      {canEdit && !isDraft && !isVoided ? (
        <p className="text-sm text-muted-foreground">
          This invoice is issued, so its charges are fixed. To change them, void it, then choose Invoice on the job for a new draft.
        </p>
      ) : null}

      {lines.length === 0 ? (
        <EmptyState variant="inline" message="No charges added yet." />
      ) : (
        <div className="rounded-2xl border border-border">
          {/* Compact cards below `md` -- this platform's own rule that a table of rows
              never gets cropped or scrolled sideways on a small screen (same fix as
              EstimateBuilder's own charge-line table). */}
          <ul className="divide-y md:hidden">
            {lines.map((line, i) => (
              <li key={line.id} className="flex min-w-0 flex-col gap-2 p-3 text-sm">
                <div className="flex min-w-0 items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium break-words">{line.item_name}</p>
                    {line.item_sku ? <p className="text-xs text-muted-foreground">{line.item_sku}</p> : null}
                    {line.job_charge_type_name ? (
                      <p className="text-xs text-muted-foreground">{line.job_charge_type_name}</p>
                    ) : null}
                  </div>
                  {canEditCharges ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={pending}
                        aria-label="Edit charge"
                        onClick={() => setEditingLine(line)}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button variant="ghost" size="icon" disabled={pending} aria-label="Remove charge">
                            <Trash2 className="size-4" />
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Remove &quot;{line.item_name}&quot;?</AlertDialogTitle>
                            <AlertDialogDescription>
                              This removes the charge line from the invoice and cannot be undone.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Keep charge</AlertDialogCancel>
                            <AlertDialogAction
                              onClick={() => run(() => deleteLineAction(line.id))}
                              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                            >
                              Remove
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                  <span>Qty {line.quantity}</span>
                  <span>{inr.format(line.unit_price)} each</span>
                  <label className="flex items-center gap-1.5">
                    <Checkbox
                      checked={line.taxable}
                      disabled={!canEditCharges || pending}
                      onCheckedChange={(checked) => run(() => updateLineAction(line.id, { taxable: checked === true }))}
                    />
                    Taxable
                  </label>
                </div>

                <div className="flex items-center justify-between">
                  <p className="text-base font-semibold">
                    {inr.format(line.quantity * line.unit_price + line.cgst_amount + line.sgst_amount + line.igst_amount)}
                  </p>
                  {canEditCharges ? (
                    <div className="flex gap-1">
                      <button
                        type="button"
                        disabled={pending || i === 0}
                        onClick={() => move(i, -1)}
                        aria-label="Move up"
                        className="text-muted-foreground hover:text-foreground disabled:opacity-30"
                      >
                        <ArrowUp className="size-4" />
                      </button>
                      <button
                        type="button"
                        disabled={pending || i === lines.length - 1}
                        onClick={() => move(i, 1)}
                        aria-label="Move down"
                        className="text-muted-foreground hover:text-foreground disabled:opacity-30"
                      >
                        <ArrowDown className="size-4" />
                      </button>
                    </div>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>

          <Table className="hidden md:table">
            <TableHeader>
              <TableRow>
                <TableHead />
                <TableHead>Item</TableHead>
                <TableHead>Charge type</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead className="text-right">Unit price</TableHead>
                <TableHead>Taxable</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                {canEditCharges ? <TableHead /> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {lines.map((line, i) => (
                <TableRow key={line.id}>
                  <TableCell>
                    {canEditCharges ? (
                      <div className="flex flex-col">
                        <button
                          type="button"
                          disabled={pending || i === 0}
                          onClick={() => move(i, -1)}
                          aria-label="Move up"
                          className="text-muted-foreground hover:text-foreground disabled:opacity-30"
                        >
                          <ArrowUp className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={pending || i === lines.length - 1}
                          onClick={() => move(i, 1)}
                          aria-label="Move down"
                          className="text-muted-foreground hover:text-foreground disabled:opacity-30"
                        >
                          <ArrowDown className="size-3.5" />
                        </button>
                      </div>
                    ) : null}
                  </TableCell>
                  <TableCell className="max-w-64">
                    <p className="font-medium break-words">{line.item_name}</p>
                    {line.item_sku ? <p className="text-xs text-muted-foreground">{line.item_sku}</p> : null}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">{line.job_charge_type_name ?? "-"}</TableCell>
                  <TableCell className="text-right">{line.quantity}</TableCell>
                  <TableCell className="text-right">{inr.format(line.unit_price)}</TableCell>
                  <TableCell>
                    <Checkbox
                      checked={line.taxable}
                      disabled={!canEditCharges || pending}
                      onCheckedChange={(checked) => run(() => updateLineAction(line.id, { taxable: checked === true }))}
                    />
                  </TableCell>
                  <TableCell className="text-right font-medium">
                    {inr.format(line.quantity * line.unit_price + line.cgst_amount + line.sgst_amount + line.igst_amount)}
                  </TableCell>
                  {canEditCharges ? (
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          disabled={pending}
                          aria-label="Edit charge"
                          onClick={() => setEditingLine(line)}
                        >
                          <Pencil className="size-4" />
                        </Button>
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button variant="ghost" size="icon" disabled={pending} aria-label="Remove charge">
                              <Trash2 className="size-4" />
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>Remove &quot;{line.item_name}&quot;?</AlertDialogTitle>
                              <AlertDialogDescription>
                                This removes the charge line from the invoice and cannot be undone.
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>Keep charge</AlertDialogCancel>
                              <AlertDialogAction
                                onClick={() => run(() => deleteLineAction(line.id))}
                                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                              >
                                Remove
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </div>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {lines.length > 0 ? (
        <div className="flex flex-col gap-1 rounded-2xl border border-border p-4 text-sm sm:items-end sm:p-6">
          <p>Subtotal: {inr.format(invoice.subtotal)}</p>
          {invoice.cgst_amount > 0 ? <p>CGST: {inr.format(invoice.cgst_amount)}</p> : null}
          {invoice.sgst_amount > 0 ? <p>SGST: {inr.format(invoice.sgst_amount)}</p> : null}
          {invoice.igst_amount > 0 ? <p>IGST: {inr.format(invoice.igst_amount)}</p> : null}
          <p className="text-base font-semibold">Total: {inr.format(invoice.total_amount)}</p>
          <p>Paid: {inr.format(paidAmount)}</p>
          <p className="font-semibold">Balance due: {inr.format(balanceAmount)}</p>
        </div>
      ) : null}

      {payments.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">Payment history</h3>
          <div className="rounded-2xl border border-border">
            <ul className="divide-y md:hidden">
              {payments.map((p) => (
                <li key={p.id} className="flex flex-col gap-1 p-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 font-medium">
                      {formatDate(p.payment_date)}
                      {p.voided_at ? <Badge variant="secondary">Voided</Badge> : null}
                    </span>
                    <span className={p.voided_at ? "font-semibold text-muted-foreground line-through" : "font-semibold"}>
                      {inr.format(p.allocated_amount)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                    <span>{METHOD_LABEL[p.method]}</span>
                    {p.reference ? <span className="break-all">{p.reference}</span> : null}
                  </div>
                  {p.void_reason ? <p className="text-xs text-muted-foreground break-words">Voided: {p.void_reason}</p> : null}
                  {showPaymentActions && !p.voided_at ? (
                    <div className="flex justify-end">
                      <Button variant="ghost" size="sm" disabled={pending} onClick={() => openVoidPayment(p)}>
                        Void payment
                      </Button>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
            <Table className="hidden md:table">
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Method</TableHead>
                  <TableHead>Reference</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  {showPaymentActions ? <TableHead className="w-0"><span className="sr-only">Actions</span></TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {payments.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        {formatDate(p.payment_date)}
                        {p.voided_at ? <Badge variant="secondary">Voided</Badge> : null}
                      </div>
                      {p.void_reason ? <p className="text-xs text-muted-foreground">{p.void_reason}</p> : null}
                    </TableCell>
                    <TableCell>{METHOD_LABEL[p.method]}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{p.reference ?? "-"}</TableCell>
                    <TableCell className={p.voided_at ? "text-right text-muted-foreground line-through" : "text-right"}>
                      {inr.format(p.allocated_amount)}
                    </TableCell>
                    {showPaymentActions ? (
                      <TableCell className="text-right">
                        {!p.voided_at ? (
                          <Button variant="ghost" size="sm" disabled={pending} onClick={() => openVoidPayment(p)}>
                            Void
                          </Button>
                        ) : null}
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      ) : null}

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Add a charge</DialogTitle>
          </DialogHeader>
          <form
            className="flex flex-col gap-4"
            action={async (form: FormData) => {
              const input: AddChargeLineInput = adHoc
                ? {
                    adHoc: {
                      name: String(form.get("adhoc_name") ?? ""),
                      unitPrice: Number(form.get("unit_price") ?? 0),
                      taxRate: Number(form.get("tax_rate") ?? 0),
                      hsnCode: String(form.get("hsn_code") ?? "") || null,
                    },
                    quantity: Number(form.get("quantity") ?? 1),
                    taxable: form.get("taxable") === "on",
                    jobChargeTypeId: String(form.get("job_charge_type_id") ?? "") || null,
                  }
                : {
                    itemId: String(form.get("item_id") ?? ""),
                    quantity: Number(form.get("quantity") ?? 1),
                    taxable: form.get("taxable") === "on",
                    jobChargeTypeId: String(form.get("job_charge_type_id") ?? "") || null,
                  };
              setError(null);
              setNotice(null);
              try {
                await addLineAction(input);
                setAddOpen(false);
              } catch (err) {
                setError(err instanceof Error ? err.message : "Something went wrong.");
              }
            }}
          >
            {items.length > 0 ? (
              <button type="button" className="self-end text-xs text-muted-foreground underline" onClick={() => setAdHoc((v) => !v)}>
                {adHoc ? "Pick an existing item instead" : "Ad-hoc charge instead"}
              </button>
            ) : null}

            {adHoc ? (
              <div className="grid gap-2 sm:grid-cols-2">
                <Input name="adhoc_name" placeholder="Charge description" required className="sm:col-span-2" />
                <Input name="unit_price" type="number" step="0.01" placeholder="Price" required />
                <Input name="tax_rate" type="number" step="0.01" placeholder="Tax rate %" defaultValue={18} />
                <Input name="hsn_code" inputMode="numeric" placeholder="HSN/SAC code (optional)" className="sm:col-span-2" />
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="add-item">Item</Label>
                <NativeSelect id="add-item" name="item_id" required>
                  <option value="">Select item</option>
                  {items.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            )}

            <div className="grid gap-2 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="add-qty">Quantity</Label>
                <Input id="add-qty" name="quantity" type="number" step="0.01" defaultValue={1} required />
              </div>
              {jobChargeTypes.length > 0 ? (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="add-charge-type">Charge type</Label>
                  <NativeSelect id="add-charge-type" name="job_charge_type_id">
                    <option value="">None</option>
                    {jobChargeTypes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              ) : null}
            </div>

            <label className="flex items-center gap-2 text-sm">
              <Checkbox name="taxable" defaultChecked />
              Taxable
            </label>

            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setAddOpen(false)}>
                Cancel
              </Button>
              <SubmitButton pendingText="Adding...">Add charge</SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={paymentOpen} onOpenChange={setPaymentOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Record a payment</DialogTitle>
          </DialogHeader>
          <form
            className="flex flex-col gap-4"
            action={async (form: FormData) => {
              setError(null);
              setNotice(null);
              paymentId.current ??= crypto.randomUUID();
              try {
                await recordPaymentAction(
                  form.get("method") as PaymentMethod,
                  Number(form.get("amount") ?? 0),
                  String(form.get("reference") ?? ""),
                  String(form.get("notes") ?? ""),
                  paymentId.current,
                );
                paymentId.current = null;
                setPaymentOpen(false);
                setNotice("Payment recorded.");
              } catch (err) {
                setError(err instanceof Error ? err.message : "Something went wrong.");
              }
            }}
          >
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="pay-method">Method</Label>
                <NativeSelect id="pay-method" name="method" defaultValue="cash" required>
                  {Object.entries(METHOD_LABEL).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="pay-amount">Amount</Label>
                <Input id="pay-amount" name="amount" type="number" step="0.01" min="0.01" max={balanceAmount} defaultValue={balanceAmount} required />
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="pay-reference">Reference (optional)</Label>
              <Input id="pay-reference" name="reference" placeholder="Cheque no., UTR, ..." />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="pay-notes">Notes (optional)</Label>
              <Textarea id="pay-notes" name="notes" rows={2} />
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setPaymentOpen(false)}>
                Cancel
              </Button>
              <SubmitButton pendingText="Recording...">Record payment</SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={voidingPayment !== null} onOpenChange={(open) => { if (!open) setVoidingPayment(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Void this payment?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            {voidingPayment
              ? `${inr.format(Number(voidingPayment.amount))} received ${formatDate(voidingPayment.payment_date)} by ${METHOD_LABEL[voidingPayment.method]}. `
              : null}
            Everything it paid becomes owed again and the accounts are reversed. The payment stays on record, marked voided.
            This can&apos;t be undone.
          </p>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="payment-void-reason">Reason</Label>
            <Textarea
              id="payment-void-reason"
              value={paymentVoidReason}
              onChange={(e) => setPaymentVoidReason(e.target.value)}
              rows={2}
              placeholder="e.g. Cheque bounced"
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setVoidingPayment(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={pending || paymentVoidReason.trim().length < 5}
              onClick={() => {
                const target = voidingPayment;
                if (!target || !voidPaymentAction) return;
                run(async () => {
                  await voidPaymentAction(target.id, paymentVoidReason);
                  setVoidingPayment(null);
                }, "Payment voided.");
              }}
            >
              {pending ? "Voiding..." : "Void payment"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={voidOpen} onOpenChange={setVoidOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Void this invoice?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            This issues a credit note for the full amount and marks the invoice voided. This can't be undone.
          </p>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="void-reason">Reason (optional)</Label>
            <Textarea id="void-reason" value={voidReason} onChange={(e) => setVoidReason(e.target.value)} rows={2} />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setVoidOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={pending}
              onClick={() =>
                run(async () => {
                  await voidAction(voidReason);
                  setVoidOpen(false);
                }, "Invoice voided.")
              }
            >
              {pending ? "Voiding..." : "Void invoice"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={editingLine !== null} onOpenChange={(open) => { if (!open) setEditingLine(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Edit charge</DialogTitle>
          </DialogHeader>
          {editingLine ? (
            <form
              className="flex flex-col gap-4"
              action={async (form: FormData) => {
                const lineId = editingLine.id;
                const patch: UpdateChargeLineInput = {
                  quantity: Number(form.get("quantity") ?? 0),
                  unitPrice: Number(form.get("unit_price") ?? 0),
                  taxRate: Number(form.get("tax_rate") ?? 0),
                  taxable: form.get("taxable") === "on",
                  jobChargeTypeId: String(form.get("job_charge_type_id") ?? "") || null,
                  hsnCode: String(form.get("hsn_code") ?? "") || null,
                };
                setError(null);
                setNotice(null);
                try {
                  await updateLineAction(lineId, patch);
                  setEditingLine(null);
                } catch (err) {
                  setError(err instanceof Error ? err.message : "Something went wrong.");
                }
              }}
            >
              <div>
                <p className="text-sm font-medium break-words">{editingLine.item_name}</p>
                {editingLine.item_sku ? <p className="text-xs text-muted-foreground">{editingLine.item_sku}</p> : null}
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="edit-qty">Quantity</Label>
                  <Input id="edit-qty" name="quantity" type="number" step="0.01" defaultValue={editingLine.quantity} required />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="edit-price">Unit price</Label>
                  <Input id="edit-price" name="unit_price" type="number" step="0.01" defaultValue={editingLine.unit_price} required />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="edit-tax-rate">Tax rate %</Label>
                  <Input id="edit-tax-rate" name="tax_rate" type="number" step="0.01" defaultValue={editingLine.tax_rate} required />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="edit-hsn">HSN/SAC code</Label>
                  <Input id="edit-hsn" name="hsn_code" inputMode="numeric" defaultValue={editingLine.hsn_code ?? ""} />
                </div>
                {jobChargeTypes.length > 0 ? (
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="edit-charge-type">Charge type</Label>
                    <NativeSelect id="edit-charge-type" name="job_charge_type_id" defaultValue={editingLine.job_charge_type_id ?? ""}>
                      <option value="">None</option>
                      {jobChargeTypes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                ) : null}
              </div>

              <label className="flex items-center gap-2 text-sm">
                <Checkbox name="taxable" defaultChecked={editingLine.taxable} />
                Taxable
              </label>

              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setEditingLine(null)}>
                  Cancel
                </Button>
                <SubmitButton pendingText="Saving...">Save changes</SubmitButton>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
