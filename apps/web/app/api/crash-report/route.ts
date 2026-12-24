import { NextResponse } from "next/server";
import { z } from "zod";
import { reportCrash } from "@cofounderai/core/admin/crash-alerts";
import { createClient } from "@cofounderai/core/db/server";

const Report = z.object({
  name: z.string().max(100),
  stack: z.string().max(4_000),
  route: z.string().max(300),
});

/**
 * HUB-03: a page that crashed in the browser reports itself here (use-report-crash.ts).
 * Signed-in people only, so a stranger can't make the platform send email. What arrives is
 * untrusted: reportCrash() keeps only values of the expected shape, and emails are limited
 * per day.
 */
export async function POST(request: Request) {
  const {
    data: { user },
  } = await (await createClient()).auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const report = Report.safeParse(await request.json().catch(() => null));
  if (!report.success) return NextResponse.json({ error: "Invalid crash report" }, { status: 400 });

  const { name, stack, route } = report.data;
  await reportCrash({ source: "browser", error: { name, stack }, route });
  return new NextResponse(null, { status: 204 });
}
