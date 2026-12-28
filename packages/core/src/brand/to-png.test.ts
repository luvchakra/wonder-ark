import { expect, it } from "vitest";
import { mainColor } from "./to-png";

it("DISC-CAMP-P0-03.5: finds a logo's strongest colour, and none in black, white, grey or clear", () => {
  const blue = [29, 78, 216, 255];
  expect(mainColor([255, 255, 255, 255, ...blue, ...blue, 20, 20, 20, 255, 255, 0, 0, 10])).toBe("#1d4ed8");
  expect(mainColor([255, 255, 255, 255, 0, 0, 0, 255, 120, 125, 122, 255, 255, 0, 0, 0])).toBeNull();
});
