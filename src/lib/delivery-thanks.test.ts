import { describe, expect, it } from "vitest";
import { withDeliveryThanks } from "./delivery-thanks";

describe("delivery receipt", () => {
  it("includes the Foxy AI Hub thank-you in the same delivery notes", () => {
    expect(withDeliveryThanks({ password: "temporary" })).toEqual({
      password: "temporary",
      notes: "Thank you for choosing Foxy AI Hub! Enjoy your purchase.",
    });
  });
  it("preserves owner notes and does not duplicate the receipt on retry", () => {
    const first = withDeliveryThanks({ notes: "Use your own recovery email." });
    expect(first.notes).toBe(
      "Use your own recovery email.\n\nThank you for choosing Foxy AI Hub! Enjoy your purchase.",
    );
    expect(withDeliveryThanks(first)).toEqual(first);
  });
  it("never truncates owner notes beyond the existing Store limit", () => {
    expect(() => withDeliveryThanks({ notes: "a".repeat(2000) })).toThrow("Shorten delivery notes");
  });
});
