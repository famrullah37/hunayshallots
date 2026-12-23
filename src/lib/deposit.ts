// Reseller / B2B orders (often from a quotation): a down payment (DP) of at least DP_PERCENT of
// the total before the order may be Diproses, and full payment before Dikirim / Selesai, unless
// admin or finance allow tempo for that order (rest due by the invoice due date).

export const DEPOSIT_CHANNELS = ["reseller"] as const;
export const isDepositChannel = (channel: string) => (DEPOSIT_CHANNELS as readonly string[]).includes(channel);

/** Site setting with the minimum DP in percent; 50 when not set. */
export const DP_PERCENT_KEY = "reseller_dp_percent";
export const DEFAULT_DP_PERCENT = 50;

export const dpRequired = (total: number, percent: number) => Math.ceil((Math.max(total, 0) * percent) / 100);
