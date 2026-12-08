// No imports on purpose: this file is used by modules that client components also import
// (lib/materials), so it must never pull in the database client.

/** Not enough stock for a process; the message names what is short. Caught by the actions. */
export class StockShortage extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StockShortage";
  }
}

export const isStockShortage = (e: unknown): e is StockShortage => e instanceof Error && e.name === "StockShortage";
