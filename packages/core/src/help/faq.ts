import type { HelpGuide } from "./types";

/**
 * The questions people actually arrive with, answered in a couple of sentences and then
 * pointed at the section that covers them properly.
 *
 * Hand-written rather than generated: a FAQ is not a summary of the documentation, it is
 * the set of things the documentation's structure makes hard to find. Every entry has to
 * point at a real section -- `faq.test.ts` fails the build if one doesn't, so a renamed
 * heading can't quietly leave a dead answer behind.
 */

import { withBrandName } from "../lib/brand";

export type FaqCategory =
  | "Account & access"
  | "Businesses & modules"
  | "Billing & AI"
  | "Day to day"
  | "For administrators";

export type FaqEntry = {
  question: string;
  answer: string;
  guideSlug: HelpGuide["slug"];
  sectionId: string;
  category: FaqCategory;
};

export const FAQ: FaqEntry[] = [
  {
    category: "Account & access",
    question: "I forgot my password. How do I get back in?",
    answer:
      "Use the \"Forgot password?\" link next to the password box on the login page. You'll get an email with a link to set a new one. If the link says it's invalid or expired, request a fresh one — a reset link works once, for one hour, on any device.",
    guideSlug: "getting-started",
    sectionId: "creating-an-account",
  },
  {
    category: "Account & access",
    question: "How do I change my password while signed in?",
    answer:
      "Open the avatar menu, choose Profile, and under Password open Change password. Enter your current password and the new one twice, then press Save new password. You stay signed in here and your other devices are signed out. If you don't know the current one, or you sign in with Google, Microsoft or LinkedIn and never had one, Email me a link sends a link to set a new password.",
    guideSlug: "getting-started",
    sectionId: "your-profile-your-data-and-appearance",
  },
  {
    category: "Account & access",
    question: "Can I sign in with Google, Microsoft or LinkedIn instead of a password?",
    answer:
      "Yes, when the deployment you're using has them switched on: the login and sign-up pages then show Continue with Google, Continue with Microsoft and Continue with LinkedIn. There is no separate sign-up step — your first sign-in creates the account and takes you to your dashboard (or back to your invitation, if you came from one). You can add a password later with \"Forgot password?\".",
    guideSlug: "getting-started",
    sectionId: "creating-an-account",
  },
  {
    category: "Account & access",
    question: "Why can't I see the \"Continue with Google\", \"Microsoft\" or \"LinkedIn\" button?",
    answer:
      "A button only appears when that sign-in method has been switched on for this deployment, so you are never shown one that can't work. Use your email and password in the meantime. Whoever operates the deployment can switch each one on with a configuration change — no redeploy needed, and the button appears within a few minutes.",
    guideSlug: "getting-started",
    sectionId: "creating-an-account",
  },
  {
    category: "Account & access",
    question: "How do I download a copy of my own personal data?",
    answer:
      "Open the avatar menu → Profile and choose Download my data at the bottom. You get a JSON file with your sign-in details, profile, memberships and the actions recorded under your name. Records you created for a business, such as its customers or invoices, belong to that business and are exported from each module with its Export button.",
    guideSlug: "getting-started",
    sectionId: "your-profile-your-data-and-appearance",
  },
  {
    category: "Account & access",
    question: "How do I delete my account?",
    answer:
      "Open the avatar menu → Profile and open Delete account at the bottom. It lists what happens to each business you belong to: one that other people own too carries on without you, and one only you belong to is switched off with its records kept. If you are the only owner of a business other people work in, transfer ownership first. Enter your password and press Delete my account. It can't be undone, and we send you a confirmation email.",
    guideSlug: "getting-started",
    sectionId: "your-profile-your-data-and-appearance",
  },
  {
    category: "Account & access",
    question: "Can I see what I'm typing in the password box?",
    answer:
      "Yes — the eye icon at the right-hand end of any password box reveals what you've typed, and hides it again. It always starts hidden, on every page and every visit.",
    guideSlug: "getting-started",
    sectionId: "creating-an-account",
  },
  {
    category: "Account & access",
    question: "Someone on my team can't see a page I can see. Why?",
    answer:
      "Two things gate every page: whether the business has that module licensed, and whether the person's role carries the permission. In the sidebar both look the same — the module is locked. An unlicensed module's page says it \"isn't turned on yet\"; opening a page their role doesn't allow says they don't have permission. Check the member's role under avatar menu → Admin → your business → Users & access.",
    guideSlug: "getting-started",
    sectionId: "users-roles-and-invitations",
  },
  {
    category: "Account & access",
    question: "How do I invite someone to my business?",
    answer:
      "Avatar menu → Admin → your business → Users & access → Invite user. Enter their email and choose a role. The invitation link works for 7 days, only for that email address, and only once; someone without an account can sign up from the link and is brought straight back to accept it.",
    guideSlug: "getting-started",
    sectionId: "users-roles-and-invitations",
  },
  {
    category: "Account & access",
    question: "Can I create a role that fits my team exactly?",
    answer:
      "Yes. Under Users & access → Roles, Create role starts a custom role, blank or from a template (Business Admin, Sales Manager, Finance Manager, Field Technician and others), that you then adjust. You can't grant permissions you don't hold yourself.",
    guideSlug: "getting-started",
    sectionId: "users-roles-and-invitations",
  },
  {
    category: "Businesses & modules",
    question: "What's the difference between a business and an offering?",
    answer:
      "A business is the company — one inventory, one tax registration, one crew, one customer ledger. An offering is a product or service line you market, and only Discovery works per-offering. Most modules are per-business; Discovery is the exception.",
    guideSlug: "getting-started",
    sectionId: "businesses-offerings-and-why-there-are-two-concepts",
  },
  {
    category: "Businesses & modules",
    question: "How do I switch between businesses?",
    answer:
      "Use the business switcher in the top bar. It shows each business's own logo (or a generic icon) and your role on it, and chips switch between an organization's environments. The sidebar and everything in it reloads for the business you pick.",
    guideSlug: "getting-started",
    sectionId: "switching-between-businesses-and-modules",
  },
  {
    category: "Businesses & modules",
    question: "How do I turn a module on or off for a business?",
    answer:
      "Open avatar menu → Admin (or Licenses on the Executive Dashboard), expand the business's Licenses chip and use Activate, Cancel or Reactivate on the module. You need permission to manage billing, and every module is free to turn on until 31 March 2027. Cancelling never deletes data: you get a read-only grace period (30 days unless the platform sets longer), after which access stops but every row is kept. Reactivating restores everything, including events that were parked while it was off.",
    guideSlug: "getting-started",
    sectionId: "licensing-a-module",
  },
  {
    category: "Businesses & modules",
    question: "Do I have to license every module for the platform to work?",
    answer:
      "No. Nothing hard-depends on anything else. A feature that would normally show another module's data just leaves that section out when it isn't licensed, rather than failing. Finance works with hand-entered bills whether or not Inventory or Service is on.",
    guideSlug: "finance",
    sectionId: "working-without-the-other-modules",
  },
  {
    category: "Billing & AI",
    question: "Do I need my own AI API key?",
    answer:
      "Only if you want your AI usage billed to your own provider account. Otherwise the included credits are used automatically. Connect your own OpenAI, Anthropic or Google Gemini key from avatar menu → Billing if you'd rather use it; your own key always wins when one is connected. With your own key there's no monthly allowance; on the included credits it's 200 AI runs or $20 per offering.",
    guideSlug: "discovery",
    sectionId: "connecting-an-ai-provider",
  },
  {
    category: "Billing & AI",
    question: "Where do I see what AI has cost me?",
    answer:
      "Avatar menu → Usage breaks down AI runs and credit consumption per business and offering (each business's Business page also has an AI usage button). Repeatable AI operations are cached, so asking for the same thing twice doesn't bill twice.",
    guideSlug: "getting-started",
    sectionId: "plans-billing-and-ai-credits",
  },
  {
    category: "Billing & AI",
    question: "What does it cost, and how do I change my plan?",
    answer:
      "Nothing for now. Everything is free to use until 31 March 2027, with no card needed: an owner or admin can turn on any module. Payment plans will be published after that. Until then, use it, enjoy it and send us your feedback. Once plans are published, use your business's Billing page. Change plan (Upgrade plan on a free plan) takes you through choosing a plan, reviewing it and paying securely; Cancel subscription keeps full access until the end of the paid period, then the modules become read-only for 30 days. Your data is never deleted.",
    guideSlug: "getting-started",
    sectionId: "plans-billing-and-ai-credits",
  },
  {
    category: "Billing & AI",
    question: "What happens when I use up the free AI allowance, and how do I buy more?",
    answer:
      "Each offering has a monthly allowance of 200 AI runs or $20 of AI cost, whichever comes first. When it is used up, credits you have bought are spent automatically, one run at a time; with none left, AI features pause until next month. Credit packs aren't on sale yet, because everything is free until 31 March 2027; prices will be published after that. Credits are shared by every business and offering on your account. If you connect your own provider key there is no cap from WonderArk.",
    guideSlug: "getting-started",
    sectionId: "plans-billing-and-ai-credits",
  },
  {
    category: "Billing & AI",
    question: "My payment didn't go through. Was I charged?",
    answer:
      "No. Everything is free until 31 March 2027, so nobody is charged. Once payment plans are published, a checkout that is cancelled or fails changes nothing: you stay on your current plan and the page says \"Checkout cancelled\" or \"Payment didn't go through\", with a Try again button. If your plan renewal is what failed, the Billing page shows a \"Payment needs attention\" banner and Update payment method. Your subscription only shows as active once the payment is confirmed.",
    guideSlug: "getting-started",
    sectionId: "plans-billing-and-ai-credits",
  },
  {
    category: "Day to day",
    question: "My balance sheet doesn't balance. What's wrong?",
    answer:
      "Almost always a missing line rather than a broken ledger: until the year is closed, the period's own profit hasn't moved into retained earnings. WonderArk shows it as its own equity line for exactly this reason — check you're reading that line, and check the trial balance agrees.",
    guideSlug: "finance",
    sectionId: "financial-reports",
  },
  {
    category: "Day to day",
    question: "I made a mistake in a journal entry. Can I edit it?",
    answer:
      "No, and that's deliberate. Correction is by reversal: reverse the entry and post a correct one, so both halves stay in the account's history where an audit can see them. A locked period can be reopened; a filed or closed one can't.",
    guideSlug: "finance",
    sectionId: "accounting-periods",
  },
  {
    category: "Day to day",
    question: "An invoice didn't show up in my ledger. Why not?",
    answer:
      "Check the Finance dashboard's unposted documents list — it names the reason. The two common ones are a chart of accounts that hasn't been set up yet, and a document with no accounting consequence. Neither is a retryable error, so they surface on screen instead of being retried silently.",
    guideSlug: "finance",
    sectionId: "the-journal-and-automatic-posting",
  },
  {
    category: "Day to day",
    question: "Why isn't my purchase order in the GST purchase register?",
    answer:
      "Input credit needs the supplier's bill, so the purchase register counts bills and expenses, not purchase orders. When the supplier's bill arrives, enter it under Finance → Bills with its GST, and it appears for that month.",
    guideSlug: "finance",
    sectionId: "tax-day-to-day-workflows",
  },
  {
    category: "Day to day",
    question: "Does WonderArk file my tax return for me?",
    answer:
      "No. It prepares the return — the sales and purchase registers, the reconciliation against GSTR-2B, and a readiness check across the ledger, bank and period lock. Submitting to the tax authority is still something you or your accountant do.",
    guideSlug: "finance",
    sectionId: "tax-day-to-day-workflows",
  },
  {
    category: "Day to day",
    question: "Why won't the bank import match my transactions automatically?",
    answer:
      "It suggests, it never decides. A wrong automatic match hides a real missing entry behind a plausible one, and nobody re-checks a transaction already ticked off. The amount is a gate, candidates come back ranked with reasons, and you confirm each one.",
    guideSlug: "finance",
    sectionId: "banking",
  },
  {
    category: "Day to day",
    question: "How do I import my products or my prospect list?",
    answer:
      "Both have a bulk import. Inventory takes pasted CSV text with at least `sku` and `name` (Products → More → Import); Discovery accepts CSV, Excel or PDF and uses AI to map whatever columns your file has onto its own fields.",
    guideSlug: "inventory",
    sectionId: "setup-order",
  },
  {
    category: "Day to day",
    question: "A payment was recorded by mistake. Can I edit or delete it?",
    answer:
      "No — recorded payments are never edited or deleted. Void it instead: on a Service invoice choose Void payment on that payment, or on an Inventory sales invoice choose Void next to it, give a reason, and confirm. What it paid becomes owed again, Finance reverses the entries it posted, and the payment stays in the history marked Voided. You need the permission to void payments (Owner, Admin and Accountant by default), and the person who recorded the payment can't void it themselves unless they are an Owner or Admin.",
    guideSlug: "service-fsm",
    sectionId: "correcting-a-payment-void-never-edit",
  },
  {
    category: "Day to day",
    question: "Why did my outreach email fail with \"unsubscribed\"?",
    answer:
      "The recipient used the unsubscribe link (or their mail app's one-click unsubscribe) in an earlier email from your business, so WonderArk will not email that address again. The message is not sent and shows as failed with that reason. Opt-outs apply to all of the business's outreach, prospects and investors alike.",
    guideSlug: "discovery",
    sectionId: "outreach-replies-and-unsubscribes",
  },
  {
    category: "Day to day",
    question: "Why did Run AI Discovery stop and leave my ICP as a draft?",
    answer:
      "Your business's AI approvals setting is Review each step (the default), so the AI's own results wait for you: approve the ICP on the offering's Ideal customer page (under Setup), add the accounts it found under Find, in To review, then click Resume AI Discovery. An owner or admin can switch to Approve automatically on the Business page under AI approvals. Neither mode sends anything to anyone; that is a separate setting, Send automatically, which is off unless you turn it on.",
    guideSlug: "discovery",
    sectionId: "ai-approvals",
  },
  {
    category: "Day to day",
    question: "Why does WorksLake business data say Needs setup or Unavailable?",
    answer:
      "On an offering's Search tab, WorksLake business data is one of the sources you can search. Needs setup means the WorksLake connection hasn't been set up for this workspace yet; Unavailable means it didn't answer. WonderArk never fills in sample results in its place. Web search (AI) and Import keep working either way.",
    guideSlug: "discovery",
    sectionId: "working-an-offering",
  },
  {
    category: "Day to day",
    question: "What is the quickest way to start getting customers?",
    answer:
      "Open Discovery → Acquisition, type your website address and press Find customers. WonderArk reads the site, works out who buys from you, finds companies, looks on their websites for an address such as info@, and writes the emails. You check the profile, pick the companies, connect your mailbox and press Start sending. Nothing is sent before that. If you leave part-way, the offering's card says Not finished, carry on.",
    guideSlug: "discovery",
    sectionId: "from-a-website-to-a-running-campaign",
  },
  {
    category: "Day to day",
    question: "I sell to consumers, not companies. How do I get customers?",
    answer:
      "Start the same way: Discovery → Acquisition, type your website address and press Find customers. For something sold to consumers, WonderArk opens a sign-up page for you and writes posts for WhatsApp, Instagram and Facebook that you share yourself. Each post has its own link, so you see where people joined from. WonderArk doesn't look up or email private people who haven't signed up. If it took you for a business that sells to companies, press It sells to consumers instead.",
    guideSlug: "discovery",
    sectionId: "from-a-website-to-people-signing-up-selling-to-consumers",
  },
  {
    category: "Day to day",
    question: "What does activating a campaign do, and how do I stop it?",
    answer:
      "On an offering's Prospects tab, the Companies list's Campaigns section sends a short sequence of emails to your prospects from a mailbox you connect under Sending from. First open Preview: it shows who would be enrolled, the schedule, and the actual email for a real prospect in each line of work, and Send me a test sends that email to your own mailbox. Press This looks right, and Activate appears. Activate enrols those prospects and then sends without you approving each email, at most the daily limit (the mailbox's 30 a day unless you change it, or fewer if you set one for the campaign under Schedule), within the days and hours under Schedule. Follow-ups to a prospect stop when it replies, its email bounces, it unsubscribes, or you mark it won or lost. Pause stops all sending at once and Resume starts it again. Campaigns send only email; a call, WhatsApp or LinkedIn step is yours to do from the Prospects tab.",
    guideSlug: "discovery",
    sectionId: "working-an-offering",
  },
  {
    category: "Day to day",
    question: "How do I change how often a campaign sends?",
    answer:
      "Open Schedule on the campaign. You can set how many emails a day this campaign may send (leave it blank to use the mailbox's limit), the days and hours emails go out, and how many steps the sequence has with the days between each (1 to 30). The schedule can be changed while the campaign is a draft or paused; pause a running campaign first. After a change, open Preview and confirm it again before the campaign can send.",
    guideSlug: "discovery",
    sectionId: "working-an-offering",
  },
  {
    category: "Day to day",
    question: "Can a campaign include calls, WhatsApp or LinkedIn messages?",
    answer:
      "Yes, as steps you do yourself. Open Schedule on a draft or paused campaign and choose Call, WhatsApp or LinkedIn for any step after the first. Write messages drafts talking points for a call or a short message for WhatsApp or LinkedIn, which you can edit. WonderArk never sends or dials these. When the step is due for a prospect it appears on the offering's Prospects tab with the draft and the phone number or LinkedIn page. Do it yourself, press Mark done and choose Done or Couldn't reach; the prospect then moves to its next step. Later steps wait until you do. A call or WhatsApp step for a prospect with no phone number is passed over with the reason shown in the campaign's results.",
    guideSlug: "discovery",
    sectionId: "working-an-offering",
  },
  {
    category: "Day to day",
    question: "Why does a campaign say Needs setup: connect a mailbox?",
    answer:
      "Campaign emails go out from your own mailbox, not from WonderArk's. Open Sending from on the campaign, choose your email provider, enter the email address and password, and click Connect. The mail servers are filled in for you; only Another provider asks for them. Gmail, Yahoo and iCloud need an app password instead of your normal one, and the form links to the page that makes it. Outlook.com, Hotmail and Live mailboxes can't be connected, because Microsoft no longer accepts a password from other apps. Connect sends one test email to your own address, and the mailbox is verified when your mail server accepts it. If you change the password or the address, connect again. To stop using a mailbox, press Disconnect at the top of the campaign: running campaigns of that offering are paused and the saved password is deleted.",
    guideSlug: "discovery",
    sectionId: "working-an-offering",
  },
  {
    category: "Day to day",
    question: "A message is written for my prospect. How do I send it?",
    answer:
      "It depends on how the prospect can be reached, and the offering's Prospects tab groups them that way. Send ready emails: open one and press Send. Message on Instagram (or Facebook, LinkedIn): WonderArk never sends on these platforms, so press Copy and open Instagram, paste the message there and send it yourself, then press Mark as sent. To change the message first, press Edit on its card: change the text and press Save, or press Rewrite with AI. With the WonderArk Instagram helper (a Chrome extension) installed, press WonderArk on instagram.com and then Open and fill: it opens the chat and fills the message in, you press Send yourself, and it is marked sent here. Add an email address: the email is written but there is no address yet, so open it, type the address in the To box beside Send and press Send; the address is saved as a contact.",
    guideSlug: "discovery",
    sectionId: "working-an-offering",
  },
  {
    category: "Day to day",
    question: "Can WonderArk send the first email for me?",
    answer:
      "Yes, if you turn it on: an offering's Setup → Sending → Send automatically (owners and admins only; off unless turned on). Then the first email to each prospect you approve is sent as soon as it is written, up to your mailbox's daily limit (30 unless you changed it, counting campaign emails), through the same checks as pressing Send. A failed send is never retried on its own. Replies, follow-ups and LinkedIn or WhatsApp messages still wait for you on Prospects.",
    guideSlug: "discovery",
    sectionId: "working-an-offering",
  },
  {
    category: "Day to day",
    question: "Do I have to research, score and write to each prospect myself?",
    answer:
      "No. Once your ideal customer is approved, prospects you pick wait under Prepare prospects, a closed line at the top of Prospects. Open it, tick the ones you want and press Prepare: WonderArk researches, scores, plans and writes a first message draft (AI-generated) for each. Nothing starts until you press Prepare, so AI credits (about three AI calls each) are spent only on the ones you chose. A progress bar shows how far it has got; Pause and Resume stop and restart it. Nothing is sent unless Send automatically is on. If your AI credits run out or your AI key is refused, it stops once and says why.",
    guideSlug: "discovery",
    sectionId: "working-an-offering",
  },
  {
    category: "Day to day",
    question: "Can a prospect search run again on its own?",
    answer:
      "Yes. When you approve an offering's ideal customer, its first search runs by itself and, on a free WorksLake source, is saved to run weekly. If that source has no matching companies, Web search (AI) looks for them once, using your AI provider. You can also, on an offering's Search tab, run a search on a free WorksLake source and click Run this weekly in its result. The search then runs every 7 days using free sources only, never paid lookups, and adds only companies that are new to the list waiting for review on Search, where you still approve each one. An offering has one weekly search. The line under the search form shows its last run and next run, and Pause stops it until you press Resume.",
    guideSlug: "discovery",
    sectionId: "working-an-offering",
  },
  {
    category: "Day to day",
    question: "Does WonderArk post to communities or channels for me?",
    answer:
      "No. For an offering sold to consumers, a channel's page can write a Community post with AI, marked AI-generated, but WonderArk never posts it anywhere. Copy it, publish it yourself, then use Mark as posted with the link to your post so it is recorded. The partnership pitch and sponsorship enquiry are saved as draft emails under Messages; nothing is sent until you send it.",
    guideSlug: "discovery",
    sectionId: "working-an-offering",
  },
  {
    category: "Day to day",
    question: "How do I find channels for an offering sold to consumers?",
    answer:
      "Answer Who buys this? on the offering's Overview with Consumers (or Both). The ideal customer page then has an Ideal user, and Find looks for Channels or Places they gather, filled in from your approved Ideal user. What it finds waits under To review; approving a channel adds it to the Channels list on Prospects.",
    guideSlug: "discovery",
    sectionId: "working-an-offering",
  },
  {
    category: "Day to day",
    question: "How do people join my offering's list, and can I email them?",
    answer:
      "For an offering sold to consumers, open Prospects, People and create the Sign-up page, then share its link. People who join agree to the consent line you set and get a confirmation email with an unsubscribe link and their own referral link. You can also import a list under Find, Import if you confirm these people agreed to hear from you. From a person's page you can log a conversation, send questions or send an email, but only to someone who agreed and hasn't unsubscribed.",
    guideSlug: "discovery",
    sectionId: "working-an-offering",
  },
  {
    category: "Day to day",
    question: "Why can't I send an email to one of my contacts?",
    answer:
      "If Find contacts added the contact and its address is marked Invalid, WonderArk won't send to it: choose another contact or correct the address. An address marked Risky or Not verified can be sent to after you confirm once. A contact you typed yourself has no mark and sends as usual. Separately, an address that unsubscribed from your business's emails is never sent to.",
    guideSlug: "discovery",
    sectionId: "working-an-offering",
  },
  {
    category: "Day to day",
    question: "Does Find contacts or Fill missing details cost anything?",
    answer:
      "Both can use your business's paid lookups. Each shows how many you have left this month before it runs, and runs only when you confirm; pressing twice by accident doesn't spend twice. The lookup that runs when you approve a company uses free sources only. All of them fill only what is blank and never change a value you typed.",
    guideSlug: "discovery",
    sectionId: "working-an-offering",
  },
  {
    category: "Day to day",
    question: "How do I keep an eye on one particular account?",
    answer:
      "Open the account from Prospects and use Watch this account, with a reason and, if you like, a next review date. Watchlist, under the offering's Prospects tab, then lists it with its watch reason, current score, latest signal and next review date. This is separate from the Watch action on an opportunity, which only changes that opportunity's status. This appears once WonderArk switches it on for your business.",
    guideSlug: "discovery",
    sectionId: "watchlist",
  },
  {
    category: "Day to day",
    question: "How do I change an invoice I've already sent?",
    answer:
      "You can't edit a Service invoice once it's issued. Choose More, then Void, then go back to the job and click Invoice: you get a new draft with the same charges to correct and issue. If a payment was recorded on the old invoice, void the payment first and record it again on the new one. The void adds a credit note and, if you use Finance, reverses the sale in the ledger.",
    guideSlug: "service-fsm",
    sectionId: "correcting-an-issued-invoice",
  },
  {
    category: "Day to day",
    question: "How do I print a GST invoice or save it as a PDF?",
    answer:
      "On a Service invoice choose More, then View and print. On an Inventory sales invoice choose Print or email. Print or save as PDF opens your browser's print window. Details you haven't recorded yet, such as your GSTIN, an address or an HSN/SAC code, are listed above the invoice for you to add; your customer never sees that list.",
    guideSlug: "service-fsm",
    sectionId: "giving-a-customer-a-proper-gst-invoice",
  },
  {
    category: "Day to day",
    question: "How can customers request service or approve an estimate without an account?",
    answer:
      "Through links. Estimates and invoices are sent as links to a page where the customer can approve or decline (estimates) or see what they owe (invoices). If you switch on the customer center in Service Settings, a customer you send access to (an emailed link that works for 30 days) can see their upcoming work, estimates and invoices in one place. Switch on the contact form and your business gets a public request form; each submission arrives as a new Service opportunity.",
    guideSlug: "service-fsm",
    sectionId: "customer-facing-pages",
  },
  {
    category: "Day to day",
    question: "How do I enter a budget?",
    answer:
      "Finance → Budget → Set budget. Pick the fiscal year, type a monthly amount for each income, cost of sales and expense account you want to track, and click Save. A blank month means no budget. You need permission to edit the chart of accounts (Owner, Admin, Accountant and Finance Manager have it). This appears once WonderArk switches it on for your business.",
    guideSlug: "finance",
    sectionId: "budget-and-recurring-entries",
  },
  {
    category: "Day to day",
    question: "Can WonderArk reply to customers automatically?",
    answer:
      "Only if you turn it on. For one fixed acknowledgement, set Instant reply to \"Instant acknowledgment, then human\" (CRM → WhatsApp for WhatsApp, CRM → Channels for Instagram and Messenger). The first message from a contact in 24 hours gets your acknowledgement text; a person still answers. On WhatsApp, AI can also answer simple questions by itself, but only if you turn on CRM → WhatsApp → AI replies → Send automatically.",
    guideSlug: "crm",
    sectionId: "instant-acknowledgement",
  },
  {
    category: "Day to day",
    question: "How do I see how quickly we respond to customers?",
    answer:
      "CRM → Analytics shows the last 30 days: median first response, SLA compliance, unresolved interactions by age, and response time per channel and per team member. CRM → Potential Lost Business lists the unanswered commercial messages that might be lost if nobody replies. This appears once WonderArk switches it on for your business.",
    guideSlug: "crm",
    sectionId: "daily-workflows",
  },
  {
    category: "Day to day",
    question: "A page shows a table on my laptop but cards on my phone. Is that a bug?",
    answer:
      "No, that's the intended behaviour platform-wide. Below the tablet breakpoint every table becomes one card per row with labelled fields, rather than a table you'd have to scroll sideways through or squint at.",
    guideSlug: "getting-started",
    sectionId: "switching-between-businesses-and-modules",
  },
  {
    category: "Day to day",
    question: "How do I export a list to Excel?",
    answer:
      "Use the Export button in the page header and choose CSV or Excel. A list gives you exactly what you're looking at, with your filters applied (long lists also let you export all matching records); a report gives the main table as CSV or the full workbook as Excel. Large exports run in the background: you'll see \"Export queued\", and the bell shows \"Export ready\" with a download link when the file is done.",
    guideSlug: "getting-started",
    sectionId: "exporting-your-data",
  },
  {
    category: "Day to day",
    question: "Why can't I publish the content I wrote?",
    answer:
      "Publishing and approving need the marketing.approve permission, and only approved content can be published. Editing approved content sends it back to Draft, so what goes out is always what was approved. This appears once WonderArk switches it on for your business.",
    guideSlug: "discovery",
    sectionId: "marketing",
  },
  {
    category: "Day to day",
    question: "How do I share our data room with an investor?",
    answer:
      "In Funding → Data Room, upload the documents and mark them Ready (new uploads start as drafts), then share with the investor. The link lasts 1–90 days (14 by default), is shown once, and can be revoked at any time. Sharing needs the funding.approve and funding.data_room.share permissions. This appears once WonderArk switches it on for your business.",
    guideSlug: "discovery",
    sectionId: "funding",
  },
  {
    category: "Day to day",
    question: "How do I see the transactions behind a figure on a report?",
    answer:
      "Click the line. Every figure on the Profit & Loss, Balance Sheet, Cash Flow and Trial Balance opens that account for the same period, and the entries listed add up to the number you clicked.",
    guideSlug: "finance",
    sectionId: "financial-reports",
  },
  {
    category: "Day to day",
    question: "Can Finance remember how I categorise recurring bank lines?",
    answer:
      "Yes — add a bank rule under Banking → Rules (for example, \"description contains AWS → Software\"). Matching lines then show the rule, and Post and match posts and matches in one click. Rules only suggest; nothing posts until you confirm.",
    guideSlug: "finance",
    sectionId: "banking",
  },
  {
    category: "Day to day",
    question: "The guide describes a page I can't find. Where is it?",
    answer:
      "It may not be switched on for your business yet. WonderArk starts with the essentials and adds features step by step; each guide lists what is held back at the top. If you open such a page from an old link, it says it isn't available yet. Anything you saved in it is kept.",
    guideSlug: "getting-started",
    sectionId: "switching-between-businesses-and-modules",
  },
  {
    category: "For administrators",
    question: "How do I switch on a feature that is hidden for the launch?",
    answer:
      "As a platform superadmin, open Platform → Feature Flags. Launch features lists everything held back, with the reason. Press its status, choose only the businesses you name or everyone, give a reason and save. Choosing Nobody hides it again; nothing is deleted.",
    guideSlug: "getting-started",
    sectionId: "the-superadmin-platform-portal",
  },
  {
    category: "For administrators",
    question: "Can I release a feature to a few businesses first, and undo it?",
    answer:
      "Yes, if you're a platform superadmin. On Platform → Feature Flags, open a flag's Rollout and pick a stage: Internal, Pilot, Selected Plans or All Customers. Roll back returns it to the previous rollout, or turns it off when there is none. Each change needs a reason and is recorded.",
    guideSlug: "getting-started",
    sectionId: "the-superadmin-platform-portal",
  },
  {
    category: "For administrators",
    question: "What's the difference between Admin and the Platform portal?",
    answer:
      "Admin (in the avatar menu) is your own account's business and module configuration. The Platform portal is the superadmin control plane for the whole deployment — branding, plans, feature flags, AI providers — and only platform superadmins can reach it.",
    guideSlug: "getting-started",
    sectionId: "the-superadmin-platform-portal",
  },
  {
    category: "For administrators",
    question: "How do I connect the Careers page to WonderWorks?",
    answer:
      "Register this deployment's /careers address in WonderWorks as a career site \"On our own website\", then paste the wjcs_ key it shows on Platform → Careers and press Test connection. Until a key is set, the Careers page tells visitors it isn't set up yet.",
    guideSlug: "getting-started",
    sectionId: "the-superadmin-platform-portal",
  },
  {
    category: "For administrators",
    question: "Where do I set the AI key for the whole deployment?",
    answer:
      "The Platform portal's AI Providers page. A key set there is used by every account that hasn't connected its own, and you can change it without a redeploy.",
    guideSlug: "getting-started",
    sectionId: "the-superadmin-platform-portal",
  },
  {
    category: "Day to day",
    question: "Can WhatsApp AI replies be sent without a person?",
    answer:
      "Only if you turn it on: CRM → WhatsApp → AI replies → Send automatically (needs the channel-connections permission). The default, Draft for review, never sends on its own. Automatic replies answer only from your business details and products and prices, only when the AI is confident and the topic isn't a complaint, refund, payment, cancellation, order change or opt-out, inside WhatsApp's 24-hour window, at most 100 a day per business and 3 a day per conversation, never to a customer who sent STOP, and at most once per message. Anything not sent automatically stays for a person, as in Draft for review.",
    guideSlug: "crm",
    sectionId: "ai-drafted-whatsapp-replies",
  },
  {
    category: "For administrators",
    question: "How do I connect WhatsApp or Instagram to the shared inbox?",
    answer:
      "You use your own Meta app. WhatsApp connects on CRM → WhatsApp (phone number ID, access token and App Secret); Instagram and Facebook Messenger connect on CRM → Channels (Page access token and App Secret). Connecting checks the token with Meta straight away. Then open Values for your Meta app's webhook on the same page and paste the Callback URL and Verify token into your Meta app, so customer messages arrive. You can reply from CRM → Conversations for 24 hours after a customer's last message. The WhatsApp screen also holds your message templates and click-to-chat links, which count the conversations each link brings in.",
    guideSlug: "crm",
    sectionId: "connecting-a-channel-whatsapp-instagram-facebook",
  },
  {
    category: "For administrators",
    question: "Can I call WonderArk from my own systems?",
    answer:
      "Yes — create an API key from a business's Admin → API Keys screen. A key belongs to one business and can do what its creator's role could do when it was created. The same key connects an AI agent through WonderArk's MCP server (/api/mcp). This appears once WonderArk switches it on for your business.",
    guideSlug: "getting-started",
    sectionId: "api-keys",
  },
  {
    category: "Day to day",
    question: "How do I send feedback or a complaint about WonderArk?",
    answer:
      "Press Feedback / complaints in the bar at the top of the page (on a phone it is also at the bottom of the menu), choose Feedback or Complaint, write your message and press Send. It goes to the WonderArk team with your name, your email, the business and the page you were on. If you don't see the button, it is turned off at the moment.",
    guideSlug: "getting-started",
    sectionId: "your-profile-your-data-and-appearance",
  },
];

/** The FAQ with the published platform name in it (BRAND-14). */
export function listFaq(): FaqEntry[] {
  return FAQ.map((entry) => ({ ...entry, question: withBrandName(entry.question), answer: withBrandName(entry.answer) }));
}

export const FAQ_CATEGORIES: FaqCategory[] = [
  "Account & access",
  "Businesses & modules",
  "Billing & AI",
  "Day to day",
  "For administrators",
];
