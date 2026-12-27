import Link from "../navigation/link";
import type { InvoiceMissing } from "../../documents/invoice-view";

/** What the business should fill in before giving this invoice out. Never shown to a customer. */
export function InvoiceMissingDetails({ missing, links }: { missing: InvoiceMissing[]; links: Record<InvoiceMissing["where"], string> }) {
  if (missing.length === 0) return null;
  return (
    <div className="no-print rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
      <p className="font-medium">Check before you give this to your customer</p>
      <ul className="mt-1 list-disc pl-5">
        {missing.map((item) => (
          <li key={item.message}>
            {item.message}.{" "}
            <Link href={links[item.where]} className="underline underline-offset-2">
              Open
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
