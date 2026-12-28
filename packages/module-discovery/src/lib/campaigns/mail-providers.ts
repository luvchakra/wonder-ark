/**
 * DISC-CAMP-P0-02.6: the mail providers a person can pick when connecting a mailbox, with
 * everything they would otherwise have to look up: the servers, which password works, and
 * where to get it. Fixed data with no imports, so the form (in the browser) and the server
 * read the same table.
 *
 * Checked against each provider's own help pages on 28 December 2026:
 *  - Google: support.google.com/accounts/answer/185833 (app password, 2-Step Verification)
 *  - Microsoft: support.microsoft.com "POP, IMAP, and SMTP settings for Outlook.com" (sign-in
 *    with a password is no longer accepted) and learn.microsoft.com "Deprecation of Basic
 *    authentication in Exchange Online" (reading by password is off for everyone; sending by
 *    password goes off by default from late January 2027)
 *  - Yahoo: help.yahoo.com SLN4075 and SLN15241. iCloud: support.apple.com 102525 and 102654
 *  - Zoho: zoho.com/mail/help zoho-smtp and imap-access ("pro" servers for paid domains)
 *  - GoDaddy: godaddy.com/help 32204. Hostinger and Titan: hostinger.com/support 1575756, 5966022
 */
export type MailServers = { smtpHost: string; smtpPort: 465 | 587; imapHost: string | null };
export type MailProviderId = "google" | "microsoft" | "godaddy" | "zoho" | "yahoo" | "icloud" | "hostinger" | "titan";

export type MailProvider = {
  label: string;
  /** Tried in order; the next one only when the one before refused the connection. */
  servers: MailServers[];
  passwordLabel: string;
  /** What to do before pressing Connect, in the order to do it. */
  steps?: string[];
  /** Where the password is made. Always the provider's own page. */
  link?: { label: string; href: string };
  /** Added when the connection fails: the most likely reasons at this provider. */
  signInHint: string;
};

const zohoServers = (region: string): MailServers[] => [
  { smtpHost: `smtp.zoho.${region}`, smtpPort: 465, imapHost: `imap.zoho.${region}` },
  { smtpHost: `smtppro.zoho.${region}`, smtpPort: 465, imapHost: `imappro.zoho.${region}` },
];
export const ZOHO_SERVERS = { in: zohoServers("in"), com: zohoServers("com"), eu: zohoServers("eu") };

export const MAIL_PROVIDERS: Record<MailProviderId, MailProvider> = {
  google: {
    label: "Gmail or Google Workspace",
    servers: [{ smtpHost: "smtp.gmail.com", smtpPort: 465, imapHost: "imap.gmail.com" }],
    passwordLabel: "App password (16 letters)",
    steps: [
      "Google doesn't accept your normal password here. It gives you a separate 16-letter one, called an app password.",
      "Open Google's app passwords page, sign in, type any name and press Create.",
      "Copy the 16 letters and paste them below.",
    ],
    link: { label: "Open Google's app passwords page", href: "https://myaccount.google.com/apppasswords" },
    signInHint:
      "Use the 16-letter app password from Google, not your normal password. If Google says app passwords aren't available, turn on 2-Step Verification in your Google account first; on a work account, your administrator may have to allow it.",
  },
  microsoft: {
    label: "Microsoft 365 (work email)",
    // Microsoft accepts no password for reading mail, so replies can't be read here.
    servers: [{ smtpHost: "smtp.office365.com", smtpPort: 587, imapHost: null }],
    passwordLabel: "Password",
    steps: [
      "Microsoft is ending password sign-in for other apps from late January 2027, so this may be refused or stop working. Use another mailbox if you have one.",
      "Replies can't be read from a Microsoft mailbox. You log them yourself, and follow-ups to that company then stop.",
    ],
    signInHint: "Microsoft blocks password sign-in for many mailboxes. The person who manages your Microsoft 365 can allow \"Authenticated SMTP\" for this mailbox, or use another mailbox.",
  },
  godaddy: {
    label: "GoDaddy",
    servers: [{ smtpHost: "smtpout.secureserver.net", smtpPort: 465, imapHost: "imap.secureserver.net" }],
    passwordLabel: "Email password",
    signInHint: "Use the password of this mailbox, not the one for your GoDaddy account.",
  },
  zoho: {
    label: "Zoho Mail",
    servers: [...ZOHO_SERVERS.in, ...ZOHO_SERVERS.com],
    passwordLabel: "Password",
    steps: ["In Zoho Mail, open Settings, then Mail Accounts, choose your address, tick IMAP Access and save.", "If you sign in to Zoho with a second step, use an application-specific password from your Zoho account."],
    signInHint: "Check that IMAP Access is ticked in Zoho Mail under Settings, Mail Accounts. If you sign in with a second step, use an application-specific password.",
  },
  yahoo: {
    label: "Yahoo Mail",
    servers: [{ smtpHost: "smtp.mail.yahoo.com", smtpPort: 465, imapHost: "imap.mail.yahoo.com" }],
    passwordLabel: "App password",
    steps: ["Yahoo doesn't accept your normal password here. Open its security page, choose Create app password, and paste the password it gives you below."],
    link: { label: "Open Yahoo's security page", href: "https://login.yahoo.com/account/security" },
    signInHint: "Use the app password from Yahoo, not your normal password.",
  },
  icloud: {
    label: "iCloud Mail",
    servers: [{ smtpHost: "smtp.mail.me.com", smtpPort: 587, imapHost: "imap.mail.me.com" }],
    passwordLabel: "App-specific password",
    steps: ["Apple doesn't accept your normal password here. Open your Apple account, choose App-Specific Passwords, make one, and paste it below."],
    link: { label: "Open your Apple account", href: "https://account.apple.com" },
    signInHint: "Use an app-specific password from your Apple account, not your normal password.",
  },
  hostinger: {
    label: "Hostinger",
    servers: [{ smtpHost: "smtp.hostinger.com", smtpPort: 465, imapHost: "imap.hostinger.com" }],
    passwordLabel: "Email password",
    signInHint: "Use the password of this mailbox, not the one for your Hostinger account.",
  },
  titan: {
    label: "Titan",
    servers: [{ smtpHost: "smtp.titan.email", smtpPort: 465, imapHost: "imap.titan.email" }],
    passwordLabel: "Email password",
    steps: ["In Titan's settings, allow third-party apps first. If you sign in with a second step, use an application password."],
    signInHint: "Check that third-party apps are allowed in Titan's settings. If you sign in with a second step, use an application password.",
  },
};

export const MAIL_PROVIDER_IDS = Object.keys(MAIL_PROVIDERS) as MailProviderId[];

/** What the form posts: a provider, "auto" (work it out from the address) or "other"
 * (the person enters the servers). */
export type MailProviderChoice = MailProviderId | "auto" | "other";

/** The provider a saved mailbox belongs to, by its outgoing server. */
export function providerOfHost(smtpHost: string): MailProviderId | "other" {
  return MAIL_PROVIDER_IDS.find((id) => [...MAIL_PROVIDERS[id].servers, ...(id === "zoho" ? ZOHO_SERVERS.eu : [])].some((server) => server.smtpHost === smtpHost)) ?? "other";
}
