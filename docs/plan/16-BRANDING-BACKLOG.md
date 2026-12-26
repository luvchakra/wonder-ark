<!--
Copied verbatim from the WonderArk Branding Implementation Specification supplied on
2026-09-26, with §31a (a machine-readable story index) and §36 (implementation notes)
appended. The approved brand board is `brand/wonderark-brand-board.pdf` (rendered at 4x to
`brand/wonderark-brand-board.png`), and the logomark master is `brand/wonderark-mark.png`
(both supplied 2026-09-26, replacing the first board, whose W did not match across
panels) -- every logo asset is cut from them (scripts/build-brand-assets.mjs).
-->

# WonderArk — Branding Implementation Specification

## Purpose

Implement the approved WonderArk branding across the entire application, staying very close to the attached approved branding board.

The approved identity is:

- Minimal
- Modern
- Professional
- Enterprise-ready
- Trustworthy
- Clean
- Deep navy + blue + cyan
- Subtle blue/cyan gradient
- Stylized `W` as the primary mark
- **Small triangular wedge beneath the center of the W**
- Tagline: **BUSINESS IN ONE PLACE**

Do not introduce boats, waves, anchors, water, Noah/Ark illustrations, nautical imagery, or decorative alternatives.

---

## 1. Non-negotiable logo rule

The approved W mark consists of:

1. A continuous/ribbon-like stylized W.
2. Blue/cyan gradient treatment.
3. The distinctive lower central opening.
4. **The small triangular wedge below/inside that opening.**

The wedge is part of the logo identity.

It MUST appear consistently in:

- Primary logo
- Dark-background logo
- Horizontal logo
- Standalone mark
- App icon
- Mobile icon
- Favicon
- PWA icon
- Login/signup
- Loading/splash
- Email header
- Notification icon
- Browser tab
- Branded documents where applicable

Never create a W-only replacement.

Never remove the wedge at small sizes.

Never redraw the wedge differently for different surfaces.

Use one canonical SVG geometry everywhere.

---

# 2. Approved logo lockups

### Primary light

```text
       [ W + wedge ]

        WonderArk
   BUSINESS IN ONE PLACE
```

- `Wonder` = deep navy
- `Ark` = brand blue
- W = blue/cyan gradient
- Tagline = muted blue-gray
- White/light background

### Primary dark

```text
       [ W + wedge ]

        WonderArk
   BUSINESS IN ONE PLACE
```

- Deep navy background
- `Wonder` = white
- `Ark` = blue
- W = blue/cyan gradient
- Tagline = muted light blue-gray

### Horizontal

```text
[ W + wedge ]  WonderArk
                BUSINESS IN ONE PLACE
```

### Mark only

```text
[ W + wedge ]
```

The mark-only version is the official compact identity.

---

# 3. Approved palette

Use the attached branding board as the visual source of truth.

Canonical tokens:

```css
--brand-navy: #0B1F3B;
--brand-blue: #007BFF;
--brand-cyan: #00D1FF;
--brand-light-blue: #5CDEFF;
--brand-cool-gray: #E5EAF2;
--brand-slate: #64748B;
--brand-dark: #0F172A;
--brand-white: #FFFFFF;
```

Normalize any invalid/typographical color notation from the presentation into valid CSS.

### Gradient

Use the logo gradient consistently:

```css
--brand-gradient:
  linear-gradient(
    135deg,
    #006EFF 0%,
    #007BFF 45%,
    #00D1FF 100%
  );
```

The gradient is primarily a logo/brand treatment. Do not turn every button, card or text element into a gradient.

---

# 4. Typography

Preferred family:

```text
Inter
```

Fallback:

```text
system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif
```

Use:

- Bold for major headings
- Semibold for section headings
- Regular for body
- Medium for metadata/labels

Use the canonical logo asset rather than recreating the WonderArk wordmark as live text wherever possible.

---

# 5. Existing UI integration

The current WonderArk application already has an established design system:

- Light theme
- Soft gray-blue background
- White cards
- Blue primary actions
- Semantic success/warning/destructive colors
- Existing sidebar/topbar
- Existing responsive behavior

This task is **branding alignment, not a UI redesign**.

Claude Code must:

- Reuse existing components.
- Reuse existing tokens where compatible.
- Add brand tokens rather than scattering hex values.
- Preserve current application behavior.
- Preserve current navigation.
- Preserve existing Discovery implementation.
- Avoid unrelated refactors.

---

# 6. Canonical assets

Create or consolidate into one branding location, preferably:

```text
public/branding/wonderark/
```

Required assets:

```text
logo-primary.svg
logo-primary-dark.svg
logo-horizontal.svg
mark.svg
mark-dark.svg
mark-white.svg
mark-mono.svg
favicon.svg
favicon-16.png
favicon-32.png
icon-192.png
icon-512.png
```

If an equivalent existing directory exists, reuse it rather than creating a competing asset structure.

### Critical requirement

All variants must use the **same underlying W + wedge geometry**.

Only:

- color
- background treatment
- lockup orientation
- scale

may change.

---

# 7. Reusable logo component

Create/reuse:

```tsx
<WonderArkLogo
  variant="primary"
  size="md"
/>
```

Supported variants:

```text
primary
dark
horizontal
mark
mark-dark
white
mono
```

Supported sizes:

```text
xs
sm
md
lg
xl
```

The component must reference canonical assets.

Do not embed a separately drawn W in individual pages.

---

# 8. Application shell

## Desktop sidebar

Use the approved dark navy identity.

Example:

```text
┌─────────────────────────────┐
│ [W+wedge] WonderArk         │
│                             │
│ Executive Dashboard         │
│                             │
│ Discovery                ˅  │
│   Overview                  │
│   Business                  │
│   Business Offerings        │
│   Marketing                 │
│   Customer Acquisition      │
│   Funding                   │
│                             │
│ Inventory                ›  │
│ Service                  ›  │
│ CRM                      ›  │
│ Finance                  ›  │
│                             │
│ ─────────────────────────── │
│ KC  Kunal Chakraborty       │
└─────────────────────────────┘
```

Do not change the information architecture as part of this task.

Use the correct dark logo variant and retain the wedge.

---

# 9. Mobile navigation

The mobile drawer should use the same logo.

```text
┌──────────────────────────┐
│ [W+wedge] WonderArk   ×  │
│                          │
│ Executive Dashboard      │
│                          │
│ Discovery             ˅  │
│   Overview               │
│   Business               │
│   Business Offerings     │
│   Marketing              │
│   Customer Acquisition   │
│   Funding                │
│                          │
│ Inventory             ›  │
│ Service               ›  │
│ CRM                   ›  │
│ Finance               ›  │
└──────────────────────────┘
```

Never use a different mobile W.

---

# 10. Topbar

Keep the existing topbar structure.

Use:

- white/light surface
- subtle border
- navy text
- restrained blue accents
- standard notification/message icons

Do not turn the entire topbar into a gradient.

---

# 11. Buttons

Primary:

```text
background: #007BFF
text: white
```

Secondary:

```text
background: white
border: #E5EAF2
text: #0F172A
```

Do not use the logo gradient as the default background for all primary buttons.

Semantic destructive/success/warning colors remain semantic and should not be replaced by brand blue.

---

# 12. Cards

Use:

```text
background: white
border: #E5EAF2
existing WonderArk radius
```

Use subtle shadows only where the current component system already calls for them.

Avoid:

- glassmorphism
- glowing cards
- decorative waves
- excessive gradients
- nautical decoration

---

# 13. Authentication

Update:

- Login
- Signup
- Forgot password
- Reset password
- Invitation acceptance

Preferred layout:

```text
          [ W + wedge ]

           WonderArk
      BUSINESS IN ONE PLACE

        Welcome back

        Email
        Password

        [ Sign in ]
```

Dark authentication:

- Deep navy background
- White `Wonder`
- Blue `Ark`
- Blue/cyan W
- Wedge preserved

---

# 14. Loading / splash

Use the standalone:

```text
[ W + wedge ]
```

Optionally:

```text
WonderArk
```

under it.

If animated, animate the complete mark as one object.

Do not animate the wedge separately.

---

# 15. Favicon

The favicon MUST contain:

```text
W + wedge
```

Never:

```text
W only
WA
WonderArk text
```

Provide:

```text
16x16
32x32
48x48
64x64
```

At 16px, verify that the wedge remains visually present.

---

# 16. PWA / application icons

Provide:

```text
192x192
512x512
maskable variants where required
```

Respect safe areas.

Do not let OS masking crop the wedge.

---

# 17. Browser metadata

Canonical platform title:

```text
WonderArk — Business in One Place
```

Page title pattern:

```text
{Page} | WonderArk
```

Examples:

```text
Discovery | WonderArk
Marketing | WonderArk
Customer Acquisition | WonderArk
Funding | WonderArk
Finance | WonderArk
```

Update:

- favicon
- manifest
- theme color
- description
- Open Graph image
- social metadata

Browser/theme color:

```text
#0B1F3B
```

---

# 18. Email branding

Transactional email header:

```text
[W + wedge] WonderArk
BUSINESS IN ONE PLACE
```

Use the same canonical logo asset.

Do not recreate the logo using HTML/CSS.

Superseded by EMAIL-BRAND-02 (owner, 2026-12-25): no email may make a mail app ask to "show
images", so the header is the name and tagline as text, in the logo's colours, and no email
loads anything from the web. `no-remote-content.test.ts` checks it.

Footer should use restrained navy/slate styling.

Do not automatically overwrite business/customer branding in business-generated documents.

---

# 19. Documents and exports

Where WonderArk platform branding is appropriate, use the canonical logo.

Examples:

- Reports
- Analytics exports
- Platform PDFs
- Funding reports
- System-generated documents

Distinguish platform branding from tenant/business branding.

Do not add WonderArk branding to customer-owned documents merely because the file is processed by WonderArk.

---

# 20. Empty states

Use the W + wedge sparingly.

Example:

```text
        [ W + wedge ]

       No campaigns yet

Create your first marketing campaign
to start tracking performance.

       [Create Campaign]
```

Do not use oversized decorative logos.

---

# 21. AI surfaces

AI functionality should use WonderArk branding, not create a separate AI brand.

Acceptable:

```text
[small W+wedge]
WonderArk AI
```

Do not introduce a mascot or competing AI logo.

---

# 22. Discovery / Marketing / Customer Acquisition / Funding

All Discovery subareas must share the same WonderArk identity:

```text
Discovery
├── Overview
├── Business
├── Business Offerings
├── Marketing
├── Customer Acquisition
└── Funding
```

Do not give Marketing, Customer Acquisition or Funding independent brand colors or logo systems.

Functional module icons may remain different.

---

# 23. Module icons

Keep existing functional icons:

```text
Discovery → discovery icon
Inventory → cube
Service → wrench
CRM → CRM icon
Finance → finance icon
```

Do not replace every icon with a W.

WonderArk brand identity = W + wedge.

Module identity = functional icon.

---

# 24. App icon

Approved structure:

```text
┌───────────────────┐
│                   │
│        W          │
│       / \         │
│      wedge        │
│                   │
└───────────────────┘
```

Variants:

### Light

White/light background + blue/cyan W.

### Dark

Deep navy background + blue/cyan W.

### Blue

Blue background + white W + white wedge.

All variants retain the same geometry.

---

# 25. Monochrome

Provide:

- dark W + wedge
- white W + wedge
- gray W + wedge

Never remove the wedge in monochrome.

---

# 26. Logo clear space

Minimum recommended clear space:

```text
>= 0.25 × logo height
```

For mark-only:

```text
>= 0.20 × mark height
```

Never allow UI elements or container edges to collide with the mark.

---

# 27. Minimum size

Full logo:

```text
~120px minimum digital width
```

Horizontal:

```text
~140px minimum digital width
```

Standalone mark:

```text
~20px minimum
```

Favicon:

```text
16px
```

Test the 16px version carefully.

---

# 28. Prohibited logo modifications

Never:

- stretch
- squash
- rotate
- skew
- change W proportions
- change wedge geometry
- remove wedge
- replace wedge with a wave
- add waves
- add boat imagery
- add anchor imagery
- add water
- add Noah/ark imagery
- add clouds
- add unnecessary 3D
- add arbitrary glow
- add arbitrary shadows
- add text inside the W

The logo should remain minimal and professional.

---

# 29. Brand asset separation

Do not allow tenant business branding to replace WonderArk's platform identity in:

- platform navigation
- authentication
- platform billing
- system notifications
- platform error pages
- platform administration

Business branding can be used in business-owned documents and customer-facing material according to existing product rules.

---

# 30. Accessibility

Meaningful logo:

```html
alt="WonderArk"
```

Decorative repeated logo:

```html
alt=""
```

If a nearby text label already says WonderArk, the icon can be:

```html
aria-hidden="true"
```

Ensure sufficient contrast for:

- logo
- text
- active navigation
- dark mode
- light mode

---

# 31. Implementation stories

## BRAND-01 — Audit existing branding

Search for:

```text
logo
WonderArk
favicon
manifest
metadata
theme
brand
```

Map all current branding assets/usages before changing anything.

Acceptance:

- existing assets identified
- duplicated implementations identified
- canonical replacement plan created

## BRAND-02 — Brand tokens

Create central WonderArk tokens and map compatible existing UI tokens.

Acceptance:

- no new scattered brand hex values
- gradient centralized
- colors centralized

## BRAND-03 — Canonical assets

Create/consolidate:

- primary logo
- dark logo
- horizontal logo
- mark
- monochrome variants
- favicon
- PWA icons

Acceptance:

- all use identical W + wedge geometry

## BRAND-04 — Logo component

Create/reuse `WonderArkLogo`.

Acceptance:

- all variants use canonical assets
- responsive sizes
- accessible
- no duplicated SVG logo implementations

## BRAND-05 — Application shell

Update:

- sidebar
- topbar
- mobile drawer
- authentication shell

Acceptance:

- approved branding
- wedge preserved
- current navigation unchanged

## BRAND-06 — Favicon / PWA

Update:

- favicon
- Apple icon
- manifest
- maskable icons
- theme color

Acceptance:

- wedge present in all variants

## BRAND-07 — Metadata

Update titles, descriptions and social metadata.

## BRAND-08 — Authentication

Update login/signup/password/invitation screens.

## BRAND-09 — Existing component mapping

Validate:

- buttons
- cards
- inputs
- tabs
- tables
- badges
- dialogs
- empty states
- banners

Do not redesign functionality.

## BRAND-10 — Module validation

Validate:

- Discovery
- Marketing
- Customer Acquisition
- Funding
- Inventory
- Service
- CRM
- Finance

All must use the same WonderArk identity.

## BRAND-11 — Email/documents

Update existing templates with canonical assets where applicable.

## BRAND-12 — Visual QA

Test:

- desktop
- tablet
- mobile
- light mode
- dark mode
- login
- sidebar
- topbar
- Discovery
- Marketing
- Customer Acquisition
- Funding
- Inventory
- Service
- CRM
- Finance
- favicon
- app icon
- browser tab

---

# 32. Automated validation

Add appropriate tests for:

```text
WonderArkLogo variant rendering
canonical asset paths
favicon metadata
manifest icon paths
theme color
page metadata
```

Avoid brittle pixel-perfect automated tests.

Perform visual inspection for final logo consistency.

---

# 33. Claude Code implementation protocol

Before implementation:

1. Pull latest `main`.
2. Inspect current repository.
3. Read `CLAUDE.md`.
4. Read `docs/design/claude-ui-design-rules.md`.
5. Inspect existing branding assets and UI tokens.
6. Reuse existing components.
7. Do not change application information architecture.
8. Do not alter Discovery functionality.
9. Do not create a second logo system.
10. Do not remove the wedge.
11. Implement canonical assets first.
12. Implement the reusable logo component.
13. Apply branding incrementally.
14. Run tests/typecheck/lint/build.
15. Test desktop and mobile.
16. Update progress tracker.
17. Commit focused changes.
18. Push according to repository workflow.

---

# 34. Final acceptance checklist

## Logo

- [ ] W matches approved reference
- [ ] W has blue/cyan gradient
- [ ] lower central wedge is present
- [ ] wedge geometry is identical everywhere
- [ ] no waves
- [ ] no boat
- [ ] no nautical decoration
- [ ] no alternate W drawing

## Identity

- [ ] Deep Navy
- [ ] Bold Blue
- [ ] Bright Cyan
- [ ] Cool Gray
- [ ] Inter/system typography
- [ ] `BUSINESS IN ONE PLACE`

## Application

- [ ] Sidebar
- [ ] Topbar
- [ ] Mobile drawer
- [ ] Login
- [ ] Signup
- [ ] Loading
- [ ] Empty states
- [ ] Emails
- [ ] Metadata
- [ ] PWA
- [ ] Favicon

## Consistency

- [ ] One canonical W
- [ ] One canonical wedge
- [ ] One canonical gradient
- [ ] One canonical wordmark
- [ ] One canonical tagline
- [ ] No duplicate logo geometry

---

# 35. Final brand principle

WonderArk should communicate:

```text
Professional
+
Modern
+
Trustworthy
+
Simple
+
Intelligent
```

The identity should remain understated.

The meaning of "Ark" should be subtle and embedded in the W geometry. Do not explain it visually with boats, waves or nautical graphics.

## Most important implementation rule

> **Every WonderArk logo, mark, favicon, app icon and branded surface must use the same canonical W + wedge geometry. The wedge is part of the WonderArk logo, not an optional decoration.**

---

# 31a. Story index

Machine-readable index of §31's stories for `npm run build:progress`; code and tests cite
these ids (e.g. `BRAND-04`) as evidence of implementation. Brand board:
`brand/wonderark-brand-board.png` (from `.pdf`); logomark: `brand/wonderark-mark.png`.

| Story | Title |
|---|---|
| `BRAND-01` | Audit existing branding |
| `BRAND-02` | Brand tokens |
| `BRAND-03` | Canonical assets |
| `BRAND-04` | Logo component |
| `BRAND-05` | Application shell |
| `BRAND-06` | Favicon / PWA |
| `BRAND-07` | Metadata |
| `BRAND-08` | Authentication |
| `BRAND-09` | Existing component mapping |
| `BRAND-10` | Module validation |
| `BRAND-11` | Email/documents |
| `BRAND-12` | Visual QA |
| `BRAND-13` | Install banner (phones and tablets) |
| `BRAND-14` | Name, logo and colours managed from the admin portal |

---

# 36. Implementation notes (2026-09-26)

Where the implementation deliberately departs from, or had to interpret, the text above.

- **BRAND-01 audit.** Before this work the platform served an older logo (a ribbon W with a
  swoosh and sparkle, tagline "Accelerate. Revenue. Knowledge.") from two raster masters,
  through `BRAND_LOCKUP` / `BRAND_MARK` and a `LogoMark` component used by the rail and
  the platform admin header; the navbar, footer and auth header used the lockup directly;
  `app/icon.png` / `app/apple-icon.png` were the tab and home-screen icons; titles read
  "WonderArk Platform" / "{Page} — WonderArk"; the font was Geist. All of it is replaced;
  `LogoMark` is deleted, so there is one logo component.
- **Every asset is a crop of the approved board** (product owner's direction: "just use
  the attached images that I provided" / "remove any logo you have drawn"). No logo is
  drawn, recoloured or composed — an earlier iteration that composed horizontal/inline
  lockups and recoloured monochrome marks was replaced the same day. The board is raster,
  so the assets are PNGs (`apps/web/public/brand/`), not the SVG filenames §6 lists;
  `favicon.svg` is not provided.
- **Asset location.** §6 prefers `public/branding/wonderark/`; the existing brand directory
  `public/brand/` is reused instead, as §6 allows.
- **Variants** follow what the board contains: `primary`, `dark`, `horizontal`, `mark`,
  `mark-dark`, `mono`, `gray`. §7's `white` (a white mark alone) is not on the board — its
  white W exists only inside the blue app-icon tile — so it is not offered.
- **Rail and mobile drawer** show the board's navy-ground mark beside the product name as
  text: the board has no mark-and-wordmark lockup on navy that fits a 28px row.
- **Icons** are the board's own tiles: favicons from its Favicon panel (16/32 white, 64
  navy; 48 from the 256 tile), app icons from its light app-icon tile. They are enlarged
  from ~108px, so the 512px icon is soft; a higher-resolution board fixes that on the next
  `npm run build:brand`. No maskable icon: the board's icon is a finished rounded tile.
- **Primary blue.** #007BFF on white is 3.98:1, below WCAG AA's 4.5:1 for normal text;
  superseded by the QA corrections (§37): filled controls use action blue #0067D9.
- **Auth screens** show the stacked lockup above the form (§13); the header carries only
  navigation, so no screen shows the logo twice. A superadmin's login-logo override
  (Platform portal → Branding) still wins, as before.
- **Emails.** Platform mail (invitations, access changes, billing) carries the board's
  horizontal lockup as its header image; a business's own mail to its customers is
  unchanged (§19).
- **Dark theme.** The rail, platform header and link-preview card use the board's
  navy-ground artwork; the logo component's `adaptive` mode swaps light/navy twins with
  the theme.

---

# 37. Branding QA corrections (2026-09-26)

Source: "WonderArk — Branding QA Corrections for Claude Code", supplied 2026-09-26.

| Correction | Status |
|---|---|
| §7-§8 Button contrast: `--brand-blue-action` #0067D9 (5.33:1) for primary buttons and white-text fills, hover #005CBF; #007BFF kept as the brand accent (logo, charts, focus ring, gradient) | Done — `ui-theme.css` (`--primary`, `--primary-hover`, `--sidebar-primary`), `globals.css` (`--landing-accent`), `BRAND_HEX.blueAction` for email, hosted checkout and the root error page |
| §3, §9 Sidebar: canonical mark + live "WonderArk" text, "Wonder" white, "Ark" brand blue | Done — `app-sidebar.tsx` (desktop rail and mobile drawer share it) |
| §1, §2, §4, §5, §10-§12 Vector/high-resolution assets (`wonderark-mark*.svg`, `wonderark-horizontal*.svg`, `wonderark-icon-light-*.png`, `wonderark-maskable-*-1024.png`), white/navy mark variants, maskable manifest icons | **Waiting on new files** — the first asset pack (2026-09-26) was checked and not applied: its W is a different shape from the board (narrower, straight arms, a spike wedge) and the SVG paths are stair-stepped traces. The product owner is supplying new assets; until then the platform keeps serving crops of the approved board, and nothing is redrawn or upscaled |

---

# 38. Install banner (BRAND-13, 2026-10-10)

Field crews run Service from their phones, so phones and tablets get a banner at the very
top of the app inviting them to install it. Rules, all in
`apps/web/lib/install-banner/eligibility.ts` (unit-tested):

- **Only phones and tablets** (Client Hints / user agent, iPadOS-as-Mac, and a coarse
  pointer); never desktops, touchscreen laptops included.
- **Only when the browser can install and the app is not installed**: Chromium shows a
  one-tap Install button only after `beforeinstallprompt` (captured by an inline script in
  `<head>` so it is not missed before React mounts); iOS/iPadOS Safari, and Chrome/Firefox/
  Edge/Opera on iOS 16.4+, get the two-step Share -> Add to Home Screen instructions.
  Hidden when running installed (display mode or `navigator.standalone`), when
  `getInstalledRelatedApps()` finds the app (the manifest lists itself in
  `related_applications`), in in-app browsers and WebViews, and in Firefox on Android.
- **Remembered per browser** (`wonderark:install-banner`): installed or "I've added it" ->
  never again; closed or install prompt declined -> 14 days.
- **Where**: public pages and the signed-in app, pushing the page down (the `lg` rail starts
  below it). Never on customer pages (`/p/...`), auth/invite hand-offs, the Platform portal,
  or a Service job/assessment being worked on site.
- **Manifest**: explicit `id` (`/dashboard`, what browsers already derived), `scope`,
  `related_applications`; iOS gets `apple-mobile-web-app-capable`/title/status-bar meta.
  Still **no maskable icon** (§37: waiting on the owner's new files) and no manifest
  screenshots (the landing mock-ups are device-framed marketing images, not app captures).
  No service worker: none is needed to install, so the banner claims no offline use.

---

# 39. Branding managed from the admin portal (BRAND-14, 2026-12-25)

Owner's request: enter a name, logo and colours in one place in the platform admin portal and
have every screen and email follow. The Branding page existed (PLATFORM-P0-03) but only the
sign-in page read it. Now `platform.branding` drives the product at run time; how, and what
can't follow, is in `docs/DESIGN.md`, "Branding from the admin portal". This replaces the
fixed identity of §3 and §7 with a default: an unbranded platform looks exactly as before.
