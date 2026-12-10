// JSON for <script type="application/ld+json">. "<" is escaped so text from the database
// (a product name or blog title containing "</script>") can never end the script tag early.
export function jsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}
