import { describe, expect, it } from "vitest";
import { asLetter, oneName } from "./letter";

const BODY = "We built {{offering}} for {{company}}.\n\nWould a call help?\n\n{{sender_name}}\n{{business_name}}";

describe("asLetter (DISC-CAMP-P0-03.3)", () => {
  it("adds a greeting and a closing line above the signature", () => {
    expect(asLetter(BODY, { firstName: false })).toBe(
      "Hello,\n\nWe built {{offering}} for {{company}}.\n\nWould a call help?\n\nBest regards,\n{{sender_name}}\n{{business_name}}",
    );
  });

  it("greets a named contact by first name", () => {
    expect(asLetter(BODY, { firstName: true }).startsWith("Hi {{first_name}},\n\nWe built")).toBe(true);
  });

  it("changes nothing in a text that is already a letter, however often it runs", () => {
    const once = asLetter(BODY, { firstName: false });
    expect(asLetter(once, { firstName: true })).toBe(once);
    const own = "Dear team,\n\nWe help.\n\nMany thanks,\n{{sender_name}}, {{business_name}}";
    expect(asLetter(own, { firstName: false })).toBe(own);
  });

  it("sets a signature apart when it was run on to the text, with Windows line endings too", () => {
    expect(asLetter("We help.\r\n{{sender_name}}\r\n\r\n{{business_name}}\r\n", { firstName: false })).toBe("Hello,\n\nWe help.\n\nBest regards,\n{{sender_name}}\n{{business_name}}");
  });

  it("breaks one long block into short paragraphs without changing a word, with the closing question on its own", () => {
    const block =
      "At {{business_name}}, we built {{offering}} to help installation teams connect their everyday operations. For businesses in {{line_of_work}} across {{city}}, managing field crew dispatch on one tool while tracking parts stock and GST billing on separate spreadsheets often leads to inventory discrepancies and double data entry. {{offering}} unites scheduling, inventory, and finance on a single shared data model so records stay accurate without manual exports. Would you be open to a ten-minute conversation next week to see how this works for {{company}}?";
    const letter = asLetter(`${block}\n\n{{sender_name}}\n{{business_name}}`, { firstName: false });
    const paragraphs = letter.split("\n\n");
    expect(paragraphs.length).toBeGreaterThanOrEqual(5);
    expect(paragraphs.at(-2)).toBe("Would you be open to a ten-minute conversation next week to see how this works for {{company}}?");
    expect(paragraphs.slice(1, -1).join(" ")).toBe(block);
    expect(asLetter(letter, { firstName: false })).toBe(letter);
  });

  it("does not invent a signature, or take a sentence naming the sender for one", () => {
    const text = "Thank you for reading.\n\nI am {{sender_name}} with {{business_name}}.";
    expect(asLetter(text, { firstName: false })).toBe(`Hello,\n\n${text}`);
  });
});

describe("oneName", () => {
  it("signs once when the sender is the business, and keeps two different names", () => {
    expect(oneName("Best regards,\nWonderApps\nWonder Apps")).toBe("Best regards,\nWonder Apps");
    expect(oneName("Best regards,\nKunal\nWonder Apps")).toBe("Best regards,\nKunal\nWonder Apps");
  });
});
