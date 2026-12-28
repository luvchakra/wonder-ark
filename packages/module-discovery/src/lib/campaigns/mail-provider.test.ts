/**
 * DISC-CAMP-P0-02.4: working out a mailbox's servers from its address. The DNS lookup is
 * injected. Pinned here: each row of the fixed table, no match, a failed lookup, and
 * that only a host written in the table is ever returned.
 */
import { describe, expect, it, vi } from "vitest";
import { settingsForMx, suggestMailSettings } from "./mail-provider";
import { MAIL_PROVIDERS, MAIL_PROVIDER_IDS, providerOfHost } from "./mail-providers";

const mx = (...exchanges: string[]) => async () => exchanges.map((exchange, index) => ({ exchange, priority: (index + 1) * 10 }));

describe("the fixed table", () => {
  it.each([
    [["smtp.secureserver.net", "mailstore1.secureserver.net"], "godaddy", "smtpout.secureserver.net", 465, "imap.secureserver.net"],
    [["ASPMX.L.GOOGLE.COM."], "google", "smtp.gmail.com", 465, "imap.gmail.com"],
    [["alt1.aspmx.l.googlemail.com"], "google", "smtp.gmail.com", 465, "imap.gmail.com"],
    // Microsoft takes no password for reading mail, so no incoming server is set.
    [["acme-example.mail.protection.outlook.com"], "microsoft", "smtp.office365.com", 587, null],
    [["mx.zoho.com", "mx2.zoho.com"], "zoho", "smtp.zoho.com", 465, "imap.zoho.com"],
    [["mx.zoho.in"], "zoho", "smtp.zoho.in", 465, "imap.zoho.in"],
    [["mx.zoho.eu"], "zoho", "smtp.zoho.eu", 465, "imap.zoho.eu"],
    [["mta5.am0.yahoodns.net"], "yahoo", "smtp.mail.yahoo.com", 465, "imap.mail.yahoo.com"],
    [["mx01.mail.icloud.com"], "icloud", "smtp.mail.me.com", 587, "imap.mail.me.com"],
    [["mx1.hostinger.com"], "hostinger", "smtp.hostinger.com", 465, "imap.hostinger.com"],
    [["mx1.titan.email"], "titan", "smtp.titan.email", 465, "imap.titan.email"],
  ])("%j", (exchanges, provider, smtpHost, smtpPort, imapHost) => {
    const found = settingsForMx(exchanges)!;
    expect(found.provider).toBe(provider);
    expect(found.servers[0]).toEqual({ smtpHost, smtpPort, imapHost });
    expect(found.unsupported).toBeUndefined();
    expect(providerOfHost(smtpHost)).toBe(provider);
  });

  it("DISC-CAMP-P0-02.6: says a personal Microsoft mailbox can't be connected with a password", () => {
    expect(settingsForMx(["hotmail-com.olc.protection.outlook.com"])?.unsupported).toContain("can't be connected");
  });

  it("offers Zoho's servers for paid domains as well, in the same region only", () => {
    expect(settingsForMx(["mx.zoho.in"])!.servers.map((server) => server.smtpHost)).toEqual(["smtp.zoho.in", "smtppro.zoho.in"]);
  });

  it.each([
    [["mx1.unknownhost.example"]],
    [[]],
    // A look-alike is not the provider: the name must be the suffix itself or end with ".suffix".
    [["evilgoogle.com"]],
    [["mx-aol.mail.gm0.yahoodns.net"]],
    [["google.com.attacker.example"]],
    [["secureserver.net.attacker.example"]],
  ])("has no row for %j", (exchanges) => {
    expect(settingsForMx(exchanges)).toBeNull();
  });

  it("links only to the provider's own https pages, and has servers and a hint for everyone", () => {
    for (const id of MAIL_PROVIDER_IDS) {
      const provider = MAIL_PROVIDERS[id];
      expect(provider.servers.length).toBeGreaterThan(0);
      expect(provider.signInHint).not.toBe("");
      if (provider.link) expect(new URL(provider.link.href).hostname).toMatch(/^(myaccount\.google\.com|login\.yahoo\.com|account\.apple\.com)$/);
    }
    expect(MAIL_PROVIDERS.google.link?.href).toBe("https://myaccount.google.com/apppasswords");
    expect(providerOfHost("smtp.acme.example")).toBe("other");
  });
});

describe("suggestMailSettings", () => {
  it("looks up the address's own domain and returns the row's hosts, never a name DNS gave", async () => {
    const resolveMx = vi.fn(mx("smtp.secureserver.net", "mailstore1.secureserver.net"));
    const settings = await suggestMailSettings(" Owner@WonderArk.example ", resolveMx);
    expect(resolveMx).toHaveBeenCalledWith("wonderark.example");
    expect(settings).toMatchObject({ provider: "godaddy", servers: [{ smtpHost: "smtpout.secureserver.net", imapHost: "imap.secureserver.net" }] });
    expect(JSON.stringify(settings)).not.toMatch(/mailstore1|smtp\.secureserver/);
  });

  it("suggests nothing when the provider is unknown, there are no records, or the lookup fails", async () => {
    expect(await suggestMailSettings("a@unknown.example", mx("mx.unknownhost.example"))).toBeNull();
    expect(await suggestMailSettings("a@unknown.example", mx())).toBeNull();
    expect(
      await suggestMailSettings("a@unknown.example", async () => {
        throw new Error("ESERVFAIL");
      }),
    ).toBeNull();
  });

  it("does not look anything up for something that is not an address", async () => {
    const resolveMx = vi.fn(mx("aspmx.l.google.com"));
    for (const value of ["", "no-at-sign", "a@", "a@localhost", "a@10.0.0.1", "a@bad domain.example"]) {
      expect(await suggestMailSettings(value, resolveMx)).toBeNull();
    }
    expect(resolveMx).not.toHaveBeenCalled();
  });
});
