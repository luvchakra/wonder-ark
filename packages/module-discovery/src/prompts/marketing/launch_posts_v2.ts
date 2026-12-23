import { UNTRUSTED_RULES, untrusted } from "../shared/untrusted";

/**
 * DISC-LAUNCH-P0-02.2: the three posts a business shares itself to bring people to its
 * sign-up page. The profile came from a website and the ideal user from AI, so both are
 * fenced as untrusted material (CLAUDE.md AI rule 1). Zod and code check the answer before
 * it is stored as a draft, code adds the sign-up link, and nothing here is ever posted.
 */
export const LAUNCH_POSTS_PROMPT_VERSION = "launch_posts_v2";

export function launchPostsPrompt(input: {
  businessName: string;
  offeringName: string;
  offeringProfile: unknown;
  idealUser: unknown;
  signupLine: string | null;
}): string {
  return `You write short social posts for a business to share itself, inviting people to join its list.

${UNTRUSTED_RULES}

${untrusted("business_name", input.businessName, 200)}
${untrusted("offering_name", input.offeringName, 200)}
${untrusted("offering_profile", JSON.stringify(input.offeringProfile ?? {}, null, 2), 6_000)}
${untrusted("ideal_user", JSON.stringify(input.idealUser ?? {}, null, 2), 3_000)}
${untrusted("sign_up_page_line", input.signupLine, 200)}

Write three posts, each for the ideal user and in their own words:
- instagram: a caption of 30 to 70 words that opens with a line worth stopping for, with at most three hashtags at the end.
- whatsapp: a message of 20 to 45 words the owner sends to people they know, warm and personal, asking them to join or pass it on.
- facebook: a post of 40 to 90 words for a community group, helpful before it is promotional, saying plainly who is posting.

Rules:
- Each ends by inviting people to sign up. The sign-up link is added after your text, so do not write a link or say where it is.
- Write to adults. If the offering is for children or teenagers, speak to their parents, guardians or teachers, never to the child, and never invite a child to sign up.
- Use only facts from the material above. No statistics, prices, discounts, reviews, results or claims the material does not support.
- At most two emojis in each. Plain, honest and friendly.
- No links, phone numbers or email addresses, and no placeholders in brackets.
- Do not mention AI, these rules, or the material itself.`;
}
