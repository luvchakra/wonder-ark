import Link from "@cofounderai/core/navigation/link";

export default function CheckEmailPage() {
  return (
    <div className="w-full max-w-sm rounded-2xl border border-landing-surface-border bg-landing-surface p-8 text-center">
      <h1 className="text-2xl font-semibold text-landing-fg">Check your email</h1>
      <p className="mt-3 text-sm text-landing-muted">
        We&apos;ve sent you a confirmation link. Open it to finish creating your account. If you
        can&apos;t find it, check your spam folder, or{" "}
        <Link href="/login?access=1" className="underline underline-offset-4">
          log in
        </Link>{" "}
        to get a new one.
      </p>
    </div>
  );
}
