/** DISC-LAUNCH-P0-02.1/02.2: what is made for children is offered to the adults who choose it. */
import { expect, it } from "vitest";
import { generateConsumerIcpPrompt } from "./icp/generate_consumer_icp_v2";
import { launchPostsPrompt } from "./marketing/launch_posts_v2";

it("asks for the adult who chooses, and for posts written to them", () => {
  expect(generateConsumerIcpPrompt({ productName: "Stories", profile: {}, targetMarket: null })).toMatch(/describe the adult who chooses it/);
  expect(launchPostsPrompt({ businessName: "A", offeringName: "Stories", offeringProfile: {}, idealUser: {}, signupLine: null })).toMatch(/never invite a child to sign up/);
});
