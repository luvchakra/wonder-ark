# The test environment (ARK-01)

A second copy of WonderArk to try changes on before they go live. It has its own address and
its own database, so nothing done there touches the live site.

| | Test | Live |
|---|---|---|
| Address | https://wonderark-test.vercel.app | https://ark.wonderapps.biz |
| Database (Supabase project) | `wonder-ark-test`, `sguptirnadimaibenlyz` | `wonder-ark`, `jazdtomcgqjxjueedmck` |
| What it shows | The branch last put on it | `main` |
| Emails, WhatsApp, Instagram, Messenger, Google review replies | Refused, and shown as not sent | Sent |
| Scheduled jobs | Never start by themselves | Daily |
| Who can open it | Someone signed in to Vercel with access to the project | Anyone |

A black bar at the top of every page says "Test site".

## Rules

- **Made-up data only.** Never copy live data into it.
- **No real credentials.** Don't save a real mailbox, payment, GST or messaging account there.
  Sending is refused in the code (`packages/core/src/lib/test-site.ts`), but payments and
  government filing are not: use the provider's own test keys.
- **Nothing that costs money.** Both Supabase projects are on the free plan, which allows two
  active projects.
- **Check the project ref before running SQL.** The two databases have the same structure.

## Using it

**Put a change on it:** push the branch, then

```
npm run deploy:test -- <branch>     # without a branch: the latest main
```

The script refuses to run if previews point at the live database, builds the branch, and moves
the test address to it once the build is ready. It uses one of the shared daily deployments
(`vercel-build-slots.md`). The branch must contain ARK-01, so bring older branches up to date
with `main` first. On your own computer it needs `VERCEL_TOKEN`; in a Claude thread, run it
with `NODE_USE_ENV_PROXY=1`.

**A change with a migration:** run the new SQL on the test database first, in filename order,
then deploy. If the change is dropped, undo its SQL there too, or the test database drifts from
the code. **Platform Admin → System Health** on the test site names any difference.

**Sign in:** accounts are separate from live, so sign up again. No confirmation email is sent;
the account works at once. The live platform admins' addresses are platform admins there too.
Password-reset emails go only to members of the Supabase organization, a few an hour.

**Automated tests against it:** `playwright.config.ts` accepts this database with
`E2E_REMOTE_IS_NOT_PRODUCTION=1`, and still refuses live. The fixtures switch every
launch-hidden feature on, so delete the rows of `platform.feature_flags` afterwards if the test
site should match live.

## What differs from live

- Organization addresses (`<business>.ark.wonderapps.biz`) are off; a business opens at
  `/<business>` instead.
- There is no AI key or prospect-data key, so those features show as needing setup.
- Google sign-in isn't set up.
- Supabase pauses a free project after about a week without use. Open the project in Supabase
  and press **Restore project**; the data is kept.

## The flow, once it is switched on

Until the owner says to test here first, changes keep going straight to live. After that:

1. Build the change on a branch, with the automated checks green.
2. Run its SQL on the test database and put the branch on the test site.
3. The owner tries it there and says it is good, or lists what to fix.
4. Merge to `main`, which deploys live, and run the same SQL on the live database.

There is no long-lived `test` branch: it would drift from `main`, because every pull request is
squash-merged.

## Settings

In Vercel, the **Preview** values of `NEXT_PUBLIC_SUPABASE_URL`,
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SITE_URL`,
`CRON_SECRET`, `PLATFORM_ADMIN_EMAILS` and `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` belong to the test site. The **Production** values
belong to live. Never tick both for the database ones.
