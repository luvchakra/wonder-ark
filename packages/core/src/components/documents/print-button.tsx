"use client";

import { Printer } from "lucide-react";
import { Button } from "../ui/button";

/** The browser's own print dialog, which also saves a PDF: no PDF library, no cost. */
export function PrintButton({ variant = "default" }: { variant?: "default" | "outline" }) {
  return (
    <Button type="button" size="sm" variant={variant} className="no-print" onClick={() => window.print()}>
      <Printer className="size-4" aria-hidden="true" />
      Print or save as PDF
    </Button>
  );
}
