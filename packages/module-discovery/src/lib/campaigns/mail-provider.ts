import { resolveMx as dnsResolveMx } from "node:dns/promises";
import { MAIL_PROVIDERS, ZOHO_SERVERS, type MailProviderId, type MailServers } from "./mail-providers";

/**
 * DISC-CAMP-P0-02.4: working out a mailbox's servers from its address, so connecting
 * one needs only the address and the password.
 *
 * The address's domain says where its mail is hosted (its MX records). When that is one
 * of the providers in the fixed table (`mail-providers.ts`), the table's own SMTP and
 * IMAP hosts are used. The lookup is only ever a suggestion:
 *  - what DNS returns is used to pick a row and for nothing else. No name from DNS is
 *    stored, shown or connected to; only a host written in the table is;
 *  - the suggested host still goes through `resolveSafeHost` before any connection, like
 *    one a person typed;
 *  - with no match, or a lookup that fails, nothing is suggested and the person picks
 *    their provider or enters the servers themselves.
 */

export type DetectedProvider = {
  provider: MailProviderId;
  servers: MailServers[];
  /** Set when this kind of mailbox can't be connected with a password at all. */
  unsupported?: string;
};

const endsWith = (exchange: string, ...suffixes: string[]) => suffixes.some((suffix) => exchange === suffix || exchange.endsWith(`.${suffix}`));

const PERSONAL_MICROSOFT =
  "Microsoft no longer lets other apps sign in to Outlook.com, Hotmail and Live mailboxes with a password, so this one can't be connected. Use another mailbox, such as Gmail or your business email.";

/** The fixed table. Pure: picks a row from MX host names, or none. */
export function settingsForMx(exchanges: readonly string[]): DetectedProvider | null {
  const row = (provider: MailProviderId, servers = MAIL_PROVIDERS[provider].servers): DetectedProvider => ({ provider, servers });
  const hosts = exchanges.map((exchange) => exchange.trim().toLowerCase().replace(/\.$/, "")).filter(Boolean);
  for (const host of hosts) {
    if (endsWith(host, "secureserver.net")) return row("godaddy");
    if (endsWith(host, "google.com", "googlemail.com")) return row("google");
    // Microsoft's own consumer mail, as opposed to a company's Microsoft 365.
    if (endsWith(host, "olc.protection.outlook.com")) return { ...row("microsoft"), unsupported: PERSONAL_MICROSOFT };
    if (endsWith(host, "outlook.com")) return row("microsoft");
    if (endsWith(host, "zoho.in")) return row("zoho", ZOHO_SERVERS.in);
    if (endsWith(host, "zoho.com")) return row("zoho", ZOHO_SERVERS.com);
    if (endsWith(host, "zoho.eu")) return row("zoho", ZOHO_SERVERS.eu);
    // AOL shares Yahoo's domain here but has servers of its own.
    if (endsWith(host, "yahoodns.net") && !host.startsWith("mx-aol.")) return row("yahoo");
    if (endsWith(host, "mail.icloud.com")) return row("icloud");
    if (endsWith(host, "hostinger.com", "hostinger.in")) return row("hostinger");
    if (endsWith(host, "titan.email")) return row("titan");
  }
  return null;
}

export type MxResolver = (domain: string) => Promise<{ exchange: string; priority: number }[]>;

const DOMAIN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/**
 * The provider of an address, from its domain's MX records, or null when it is not in
 * the table or the lookup fails. Never throws.
 */
export async function suggestMailSettings(email: string, resolveMx: MxResolver = dnsResolveMx): Promise<DetectedProvider | null> {
  const domain = email.trim().toLowerCase().split("@")[1] ?? "";
  if (!DOMAIN.test(domain)) return null;
  try {
    const records = await resolveMx(domain);
    return settingsForMx([...records].sort((a, b) => a.priority - b.priority).map((record) => record.exchange));
  } catch {
    return null;
  }
}
