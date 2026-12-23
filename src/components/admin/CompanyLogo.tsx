import { FOUNDED_YEAR } from "@/lib/company";

/**
 * Wordmark of CV. Dua Putri Sholehah in a 200×200 box: "DPS" in a fine serif between hairlines,
 * the full name in spaced capitals and the founding year. Text only, minimal. `ink` draws it in
 * one colour (for the stamp); otherwise a gold gradient. Placeholder until a real logo is uploaded.
 */
export function LogoMark({ ink, idPrefix = "dps" }: { ink?: string; idPrefix?: string }) {
  const gold = ink ?? `url(#${idPrefix}-gold)`;
  const serif = "'Didot', 'Bodoni MT', 'Playfair Display', Georgia, 'Times New Roman', serif";
  return (
    <g>
      {!ink && (
        <defs>
          <linearGradient id={`${idPrefix}-gold`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#fff1b8" />
            <stop offset="45%" stopColor="#e2bd62" />
            <stop offset="100%" stopColor="#9a7322" />
          </linearGradient>
        </defs>
      )}
      <text x={100} y={74} fill={gold} fontFamily={serif} fontSize={9} textAnchor="middle" letterSpacing={4}>
        EST. {FOUNDED_YEAR}
      </text>
      <line x1={86} y1={83} x2={114} y2={83} stroke={gold} strokeWidth={0.8} />
      <text x={100} y={127} fill={gold} fontFamily={serif} fontSize={50} fontWeight={400} textAnchor="middle" letterSpacing={7}>
        DPS
      </text>
      <line x1={64} y1={140} x2={136} y2={140} stroke={gold} strokeWidth={0.8} />
      <text x={100} y={156} fill={gold} fontFamily={serif} fontSize={8.2} textAnchor="middle" letterSpacing={2.4}>
        DUA PUTRI SHOLEHAH
      </text>
    </g>
  );
}

/** Letterhead logo: the gold mark on a deep emerald medallion with a thin gold double rim. */
export default function CompanyLogo({ size = 64 }: { size?: number }) {
  return (
    <svg viewBox="0 0 200 200" width={size} height={size} role="img" aria-label="Logo CV. Dua Putri Sholehah">
      <defs>
        <radialGradient id="dps-logo-bg" cx="50%" cy="35%" r="70%">
          <stop offset="0%" stopColor="#1d4d36" />
          <stop offset="100%" stopColor="#08231a" />
        </radialGradient>
        <linearGradient id="dps-logo-rim" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#fff1b8" />
          <stop offset="50%" stopColor="#c89b3c" />
          <stop offset="100%" stopColor="#8a6418" />
        </linearGradient>
      </defs>
      <circle cx={100} cy={100} r={98} fill="url(#dps-logo-rim)" />
      <circle cx={100} cy={100} r={95} fill="url(#dps-logo-bg)" />
      <circle cx={100} cy={100} r={89} fill="none" stroke="url(#dps-logo-rim)" strokeWidth={0.8} />
      <LogoMark idPrefix="dps-logo" />
    </svg>
  );
}
