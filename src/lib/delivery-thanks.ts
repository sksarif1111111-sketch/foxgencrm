import type { DeliveryFields } from "./foxgen-orders";

export const DELIVERY_THANK_YOU = "Thank you for choosing Foxy AI Hub! Enjoy your purchase.";

/** Include the receipt in the existing delivery, not a second messaging action. */
export function withDeliveryThanks(fields: DeliveryFields): DeliveryFields {
  const notes = fields.notes?.trim() ?? "";
  const combined = notes.includes(DELIVERY_THANK_YOU)
    ? notes
    : [notes, DELIVERY_THANK_YOU].filter(Boolean).join("\n\n");
  if (combined.length > 2000) {
    throw new Error("Shorten delivery notes to leave room for the thank-you message.");
  }
  return { ...fields, notes: combined };
}
