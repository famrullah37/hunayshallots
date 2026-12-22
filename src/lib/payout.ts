// Marketplace payouts: TikTok Shop and Shopee hold the money and pay it into the seller balance
// 3-7 days after the buyer receives the goods (order status Selesai). Such orders are not marked
// Lunas when they are done; finance records the payout (date, seller-balance account, amount
// actually paid) in Keuangan -> Pencairan. Instagram stays a direct sale until its payment flow
// is known: add it here when it pays out through a platform too.

export const PAYOUT_CHANNELS = ["tiktok", "shopee"] as const;
export const PAYOUT_MIN_DAYS = 3;
export const PAYOUT_MAX_DAYS = 7;

export const isPayoutChannel = (channel: string) => (PAYOUT_CHANNELS as readonly string[]).includes(channel);

export type PayoutState = "menunggu" | "cek" | "lewat";

/** Days since the buyer received the order (WIB dates), and what finance should do now. */
export function payoutState(daysSinceReceived: number): PayoutState {
  if (daysSinceReceived < PAYOUT_MIN_DAYS) return "menunggu";
  if (daysSinceReceived <= PAYOUT_MAX_DAYS) return "cek";
  return "lewat";
}
