"use client";

import { DEFAULT_BRAND } from "@cofounderai/core/lib/brand";
import { startTransition, useActionState, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@cofounderai/core/ui/card";
import { Input } from "@cofounderai/core/ui/input";
import { Textarea } from "@cofounderai/core/ui/textarea";
import { Label } from "@cofounderai/core/ui/label";
import { NativeSelect } from "@cofounderai/core/ui/native-select";
import { Button } from "@cofounderai/core/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@cofounderai/core/ui/collapsible";
import { ChevronDown } from "lucide-react";
import type { PlatformBrandingValues } from "@cofounderai/core/admin/platform-branding";
import { saveBrandingAction, type BrandingFormState } from "./actions";
import { ImageField } from "./image-field";

// The vendored Input/Textarea/Label read the site's shared light-theme tokens
// (border-input / bg-background / text-foreground -- see packages/core/src/ui-theme.css),
// which the customer app relies on but this hardcoded dark `/platform` chrome never opts
// into (no `.dark` class here). Same fix PLATFORM-P0-02 applied to the dashboard's
// "Not configured" badge, applied here to every text field instead of just one badge.
const FIELD_CLASS = "border-zinc-700 bg-zinc-950/60 text-zinc-50 placeholder:text-zinc-500";
const LABEL_CLASS = "text-zinc-300";

function Field({
  id,
  name,
  label,
  defaultValue,
  error,
  placeholder,
  type = "text",
}: {
  id: string;
  name: string;
  label: string;
  defaultValue: string;
  error?: string;
  placeholder?: string;
  type?: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className={LABEL_CLASS}>
        {label}
      </Label>
      <Input
        id={id}
        name={name}
        type={type}
        defaultValue={defaultValue}
        placeholder={placeholder}
        className={FIELD_CLASS}
        aria-invalid={Boolean(error)}
      />
      {error ? (
        <p role="alert" className="text-xs text-red-400">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function ColorField({
  id,
  name,
  label,
  hint,
  defaultValue,
  error,
}: {
  id: string;
  name: string;
  label: string;
  hint: string;
  defaultValue: string;
  error?: string;
}) {
  const [value, setValue] = useState(defaultValue);
  const swatch = /^#[0-9a-fA-F]{6}$/.test(value) ? value : "#000000";

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className={LABEL_CLASS}>
        {label}
      </Label>
      <div className="flex items-center gap-2">
        <input
          type="color"
          value={swatch}
          onChange={(e) => setValue(e.target.value)}
          aria-label={`Pick ${label.toLowerCase()}`}
          className="size-9 shrink-0 cursor-pointer rounded-md border border-zinc-700 bg-transparent p-0.5"
        />
        <Input
          id={id}
          name={name}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className={FIELD_CLASS}
          aria-invalid={Boolean(error)}
        />
      </div>
      {error ? (
        <p role="alert" className="text-xs text-red-400">
          {error}
        </p>
      ) : (
        <p className="text-xs text-zinc-400">{hint}</p>
      )}
    </div>
  );
}

function TextArea({ id, label, defaultValue, placeholder, error }: { id: string; label: string; defaultValue: string; placeholder?: string; error?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className={LABEL_CLASS}>
        {label}
      </Label>
      <Textarea id={id} name={id} defaultValue={defaultValue} placeholder={placeholder} className={FIELD_CLASS} rows={2} aria-invalid={Boolean(error)} />
      {error ? (
        <p role="alert" className="text-xs text-red-400">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** A folded group. Its fields stay in the form while closed, and it opens on an error. */
function Section({ title, hasError, children }: { title: string; hasError: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open || hasError} onOpenChange={setOpen} className="rounded-xl border border-zinc-800 bg-zinc-900 text-zinc-50">
      <CollapsibleTrigger className="group flex w-full items-center justify-between px-6 py-4 text-left text-sm font-semibold text-zinc-200">
        {title}
        <ChevronDown className="size-4 text-zinc-400 transition-transform group-data-[state=open]:rotate-180" aria-hidden="true" />
      </CollapsibleTrigger>
      <CollapsibleContent forceMount className="grid gap-4 px-6 pb-6 data-[state=closed]:hidden sm:grid-cols-2">
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}

const BACKGROUND_VALUE_PLACEHOLDER: Record<string, string> = {
  gradient: "#0f172a,#312e81",
  solid: "#0f172a",
  image: "https://…/login-background.jpg",
};

const BACKGROUND_VALUE_HELP: Record<string, string> = {
  gradient: "Two hex colors, comma-separated (from,to). Leave blank to keep the current default.",
  solid: "One hex color. Leave blank to keep the current default.",
  image: "An image URL. Leave blank to keep the current default.",
};

/**
 * PLATFORM-P0-03.5: `values` is the pending draft, or the published branding when there is
 * none (`getPlatformBrandingDraft()`). Saving writes a draft only; `router.refresh()` then
 * shows the draft banner above the form (publish-controls.tsx).
 *
 * BRAND-14: what people change most is open; the rest is folded.
 */
export function BrandingForm({ values }: { values: PlatformBrandingValues }) {
  const [state, formAction, pending] = useActionState<BrandingFormState, FormData>(saveBrandingAction, null);
  const errors = state?.status === "error" ? state.fieldErrors : {};
  const [backgroundStyle, setBackgroundStyle] = useState(values.loginBackgroundStyle);
  const router = useRouter();

  useEffect(() => {
    if (state?.status === "success") {
      toast.success("Draft saved. Publish it to make it live.");
      router.refresh();
    } else if (state?.status === "error") {
      toast.error("Not saved. Check the fields marked in red.");
    }
  }, [state, router]);

  const anyError = (...names: string[]) => names.some((name) => name in errors);
  const text = (name: keyof PlatformBrandingValues, label: string, placeholder?: string, type?: string) => (
    <Field id={name} name={name} label={label} type={type} placeholder={placeholder} defaultValue={values[name] ?? ""} error={errors[name]} />
  );

  return (
    <form
      // Submitted by hand: a form action would clear what was typed when a field is refused.
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => formAction(data));
      }}
      noValidate
      className="flex flex-col gap-4"
    >
      <Card className="border-zinc-800 bg-zinc-900 text-zinc-50">
        <CardHeader>
          <CardTitle className="text-sm font-semibold text-zinc-200">Name, logo and colors</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          <div className="grid gap-4 sm:grid-cols-2">
            {text("platformName", "Name")}
            {text("tagline", "Tagline", DEFAULT_BRAND.tagline)}
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <ImageField name="logoUrl" kind="logo" label="Logo" hint="Used on light backgrounds and in emails." defaultUrl={values.logoUrl ?? ""} error={errors.logoUrl} />
            <ImageField name="logoDarkUrl" kind="logo-dark" label="Logo for dark backgrounds" hint="Blank uses the logo." defaultUrl={values.logoDarkUrl ?? ""} error={errors.logoDarkUrl} dark />
            <ImageField name="faviconUrl" kind="icon" label="Icon" hint="Square. Browser tab, menu and home screen." defaultUrl={values.faviconUrl ?? ""} error={errors.faviconUrl} dark />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <ColorField id="primaryColor" name="primaryColor" label="Main color" hint="Buttons and links." defaultValue={values.primaryColor} error={errors.primaryColor} />
            <ColorField id="secondaryColor" name="secondaryColor" label="Menu color" hint="The side menu and email headings." defaultValue={values.secondaryColor || DEFAULT_BRAND.secondaryColor} error={errors.secondaryColor} />
            <ColorField id="accentColor" name="accentColor" label="Highlight color" hint="The name's second half, charts and focus rings." defaultValue={values.accentColor || DEFAULT_BRAND.accentColor} error={errors.accentColor} />
          </div>
        </CardContent>
      </Card>

      <Section title="Contact and company" hasError={anyError("supportEmail", "supportUrl", "companyName", "emailFromName")}>
        {text("supportEmail", "Contact email", DEFAULT_BRAND.supportEmail, "email")}
        {text("supportUrl", "Support page", "Blank uses the contact email")}
        {text("companyName", "Company name in the Terms", "Blank uses the name")}
        {text("emailFromName", "Email sender name", "Blank uses the one on the Keys page")}
      </Section>

      <Section title="Sign-in page" hasError={anyError("loginHeadline", "loginSupportText", "loginBackgroundValue", "loginTermsUrl", "loginPrivacyUrl")}>
        {text("loginHeadline", "Headline", "Welcome back, Founder.")}
        {text("loginSupportText", "Text below it", "Your next customer is waiting.")}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="loginBackgroundStyle" className={LABEL_CLASS}>
            Background
          </Label>
          <NativeSelect
            id="loginBackgroundStyle"
            name="loginBackgroundStyle"
            value={backgroundStyle}
            onChange={(e) => setBackgroundStyle(e.target.value as typeof backgroundStyle)}
            className={FIELD_CLASS}
          >
            <option value="gradient">Gradient</option>
            <option value="solid">Solid color</option>
            <option value="image">Image</option>
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="loginBackgroundValue" className={LABEL_CLASS}>
            Background value
          </Label>
          <Input
            id="loginBackgroundValue"
            name="loginBackgroundValue"
            defaultValue={values.loginBackgroundValue ?? ""}
            placeholder={BACKGROUND_VALUE_PLACEHOLDER[backgroundStyle]}
            className={FIELD_CLASS}
            aria-invalid={Boolean(errors.loginBackgroundValue)}
          />
          <p className="text-xs text-zinc-500">{BACKGROUND_VALUE_HELP[backgroundStyle]}</p>
          {errors.loginBackgroundValue ? (
            <p role="alert" className="text-xs text-red-400">
              {errors.loginBackgroundValue}
            </p>
          ) : null}
        </div>
        {text("loginTermsUrl", "Terms link", "Blank uses /terms")}
        {text("loginPrivacyUrl", "Privacy link", "Blank uses /privacy")}
      </Section>

      <Section title="Website footer and search results" hasError={anyError("footerText", "metaDescription")}>
        <TextArea id="footerText" label="Footer text" placeholder="Blank uses © year and name" defaultValue={values.footerText ?? ""} error={errors.footerText} />
        <TextArea id="metaDescription" label="Description for search results and shared links" placeholder="Blank uses the standard description" defaultValue={values.metaDescription ?? ""} error={errors.metaDescription} />
      </Section>

      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save draft"}
        </Button>
      </div>
    </form>
  );
}
