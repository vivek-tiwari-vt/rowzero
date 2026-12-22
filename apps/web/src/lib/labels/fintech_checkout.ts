import { industry } from "./text.ts";

export const fintech_checkout = industry({
  business: "Online shop checkout",
  noun: { one: "order", many: "orders", id: "Order" },
  idPrefix: "CHK",
  goesWell: "the order is genuine",
  problems: {
    legitimate: ["Real order", "Real order", "A real customer is buying as usual.", true],
    gift_card_triangulation: ["Stolen card buying gift cards", "Stolen card", "A new account uses someone else's card to buy gift cards that are easy to sell on."],
    credential_stuffing_ato: ["Account break-in by a stranger", "Account break-in", "A stranger has got into a customer's account and is trying many cards from far away."],
    promo_abuse_ring: ["Fake accounts taking offers", "Fake accounts", "Many throwaway accounts on one device are collecting sign-up offers with small orders."],
    enterprise_bulk_valid: ["Bulk order from a real company", "Bulk order", "A checked company account is buying many rewards for its staff, which only looks risky.", true],
  },
  columns: {
    cart_total_usd: ["Order total", "an order of {}"],
    ip_billing_distance_km: ["Distance from home", "{} from the card's home address"],
    cards_attempted_24h: ["Cards tried today", ["{} card tried in 24 hours", "{} cards tried in 24 hours"]],
    account_age_mins: ["Account age", "account opened {} before ordering"],
    device_velocity_1h: ["Orders from this device", ["{} order from this device in an hour", "{} orders from this device in an hour"]],
    sku_category: ["What is in the cart", { digital_gift_card: "buying a gift card", crypto_voucher: "buying a crypto voucher", physical_goods: "buying goods to be delivered", saas_seat_pack: "buying software seats" }],
    account_tier: ["Customer plan", { free: "on the free plan", pro: "on the pro plan", enterprise: "on a company plan" }],
    auth_challenge: ["Identity check", { none: "no extra identity check", sms_otp: "checked with a text message code", biometric_3ds: "checked by fingerprint or face" }],
    fulfillment_hold_mins: ["Hold before sending", { "0": "sent without a wait", "+": "held {} before sending" }],
    analyst_context_note: ["Note", "note: {}"],
    customer_email: ["Customer email", "email {}"],
    event_id: ["Order number", "order number {}"],
    ground_truth_label: ["What it turned out to be", "turned out to be: {}"],
  },
  values: {
    sku_category: { digital_gift_card: "Gift card", crypto_voucher: "Crypto voucher", physical_goods: "Delivered goods", saas_seat_pack: "Software seats" },
    account_tier: { free: "Free", pro: "Pro", enterprise: "Company" },
    auth_challenge: { none: "None", sms_otp: "Text message code", biometric_3ds: "Fingerprint or face check" },
    fulfillment_hold_mins: { "0": "None" },
  },
  fixes: {
    auth_challenge: {
      none: ["Let through without a check", "Letting through without a check", "Let through without a check"],
      sms_otp: ["Send a text message code", "Sending a text message code", "Sent a text message code"],
      biometric_3ds: ["Ask for a face check", "Asking for a face check", "Asked for a face check"],
    },
    fulfillment_hold_mins: {
      "0": ["Send without a hold", "Sending without a hold", "Sent without a hold"],
      "15": ["Hold for 15 minutes", "Holding for 15 minutes", "Held for 15 minutes"],
      "60": ["Hold for an hour", "Holding for an hour", "Held for an hour"],
    },
  },
});
