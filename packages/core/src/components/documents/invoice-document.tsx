import { formatDate, num } from "../../lib/format";
import type { InvoiceParty, InvoiceView } from "../../documents/invoice-view";
import { Badge } from "../ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";

/** Paise included: an invoice's figures must add up on paper, so `inr` (whole rupees) won't do. */
const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2 });

function Party({ label, party, children }: { label: string; party: InvoiceParty; children?: React.ReactNode }) {
  return (
    <div className="min-w-0 text-sm">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="font-semibold break-words">{party.name}</p>
      {party.address ? <p className="whitespace-pre-line break-words">{party.address}</p> : null}
      {party.state ? <p>State: {party.state}</p> : null}
      {party.gstin ? <p>GSTIN: {party.gstin}</p> : null}
      {children}
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string | null }) {
  if (!value) return null;
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-medium break-words">{value}</dd>
    </div>
  );
}

function TotalRow({ label, amount, strong = false }: { label: string; amount: string; strong?: boolean }) {
  return (
    <div className={strong ? "flex justify-between gap-6 border-t pt-1.5 text-base font-semibold" : "flex justify-between gap-6"}>
      <span>{label}</span>
      <span>{amount}</span>
    </div>
  );
}

/**
 * COMPLY-P0-04.6: the one invoice a customer sees, for Service and Inventory alike, on screen
 * and on paper. `print-area` (ui-theme.css) prints this and nothing else on the page. Compact
 * cards below `md` on screen; paper always gets the table.
 */
export function InvoiceDocument({ view }: { view: InvoiceView }) {
  const showGst = view.lines.some((l) => l.taxRate > 0);
  return (
    <article className="print-area flex flex-col gap-6 rounded-2xl border border-border bg-card p-4 text-foreground sm:p-8 print:rounded-none print:border-0">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{view.title}</h1>
          {view.isDraft ? null : <p className="text-xs text-muted-foreground">Original for recipient</p>}
        </div>
        {view.isVoided ? <Badge variant="destructive">Voided</Badge> : view.isPaid ? <Badge>Paid</Badge> : null}
      </header>

      <div className="grid gap-4 sm:grid-cols-2 print:grid-cols-2">
        <Party label="From" party={view.seller}>
          {view.seller.phone ? <p>{view.seller.phone}</p> : null}
          {view.seller.email ? <p className="break-all">{view.seller.email}</p> : null}
        </Party>
        <Party label="Bill to" party={view.buyer} />
      </div>

      <dl className="grid grid-cols-2 gap-3 rounded-lg bg-muted/40 p-3 text-sm sm:grid-cols-3 print:grid-cols-3">
        <Fact label="Invoice number" value={view.number} />
        <Fact label="Invoice date" value={view.date ? formatDate(view.date) : null} />
        <Fact label="Due date" value={view.dueDate ? formatDate(view.dueDate) : null} />
        <Fact label="Place of supply" value={view.placeOfSupply} />
        <Fact label="Tax payable on reverse charge" value={view.reverseCharge} />
        <Fact label="Deliver to" value={view.deliveryAddress} />
      </dl>

      <ul className="divide-y rounded-lg border md:hidden print:hidden">
        {view.lines.map((line) => (
          <li key={line.id} className="flex flex-col gap-1 p-3 text-sm">
            <div className="flex items-start justify-between gap-3">
              <p className="min-w-0 font-medium break-words">{line.name}</p>
              <p className="shrink-0 font-semibold">{money.format(line.total)}</p>
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
              {line.hsnCode ? <span>HSN/SAC {line.hsnCode}</span> : null}
              <span>
                {num.format(line.quantity)} {line.unit} × {money.format(line.unitPrice)}
              </span>
              <span>Taxable value {money.format(line.taxableValue)}</span>
              {showGst ? (
                <span>
                  GST {line.taxRate}%: {money.format(line.taxAmount)}
                </span>
              ) : null}
            </div>
          </li>
        ))}
      </ul>

      <div className="hidden md:block print:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Description</TableHead>
              <TableHead>HSN/SAC</TableHead>
              <TableHead className="text-right">Qty</TableHead>
              <TableHead className="text-right">Rate</TableHead>
              <TableHead className="text-right">Taxable value</TableHead>
              {showGst ? <TableHead className="text-right">GST</TableHead> : null}
              <TableHead className="text-right">Amount</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {view.lines.map((line) => (
              <TableRow key={line.id} className="break-inside-avoid">
                <TableCell className="whitespace-normal break-words">{line.name}</TableCell>
                <TableCell>{line.hsnCode}</TableCell>
                <TableCell className="text-right">
                  {num.format(line.quantity)} {line.unit}
                </TableCell>
                <TableCell className="text-right">{money.format(line.unitPrice)}</TableCell>
                <TableCell className="text-right">{money.format(line.taxableValue)}</TableCell>
                {showGst ? (
                  <TableCell className="text-right">
                    {money.format(line.taxAmount)}
                    <span className="block text-xs text-muted-foreground">{line.taxRate}%</span>
                  </TableCell>
                ) : null}
                <TableCell className="text-right font-medium">{money.format(line.total)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <div className="flex flex-col gap-6 break-inside-avoid sm:flex-row sm:items-end sm:justify-between print:flex-row print:items-end print:justify-between">
        <div className="order-2 text-sm sm:order-1 print:order-1">
          {view.declaration ? <p className="mb-6 max-w-xs">{view.declaration}</p> : null}
          {view.isDraft ? null : (
            <div className="hidden print:block">
              <p>For {view.seller.name}</p>
              <p className="mt-12 border-t pt-1 text-xs text-muted-foreground">Authorised signatory</p>
            </div>
          )}
        </div>
        <div className="order-1 flex w-full flex-col gap-1 text-sm sm:order-2 sm:w-72 print:order-2 print:w-72">
          <TotalRow label="Taxable value" amount={money.format(view.subtotal)} />
          {view.taxes.map((tax) => (
            <TotalRow key={tax.label} label={tax.label} amount={money.format(tax.amount)} />
          ))}
          {view.shipping > 0 ? <TotalRow label="Shipping" amount={money.format(view.shipping)} /> : null}
          {view.discount > 0 ? <TotalRow label="Discount" amount={`-${money.format(view.discount)}`} /> : null}
          <TotalRow label="Total" amount={money.format(view.total)} strong />
          {view.creditedAmount > 0 && !view.isVoided ? (
            <TotalRow label="Credit notes" amount={`-${money.format(view.creditedAmount)}`} />
          ) : null}
          {!view.isPaid && !view.isVoided && view.paidAmount > 0 ? (
            <TotalRow label="Paid" amount={money.format(view.paidAmount)} />
          ) : null}
          {!view.isPaid && !view.isVoided && !view.isDraft && view.balanceAmount !== null ? (
            <TotalRow label="Balance due" amount={money.format(view.balanceAmount)} />
          ) : null}
        </div>
      </div>
    </article>
  );
}
