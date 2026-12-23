import { COMPANY_CITY, COMPANY_NAME } from "@/lib/company";
import { LogoMark } from "@/components/admin/CompanyLogo";

const INK = "#1e3a8a";

/**
 * Letters set one by one around the centre (100, 100), not with <textPath>, so the ring text
 * shows in every browser, PDF printer and image viewer. `top` reads left to right over the top,
 * the bottom text left to right along the bottom, letters upright.
 */
function Ring({ text, radius, size, top }: { text: string; radius: number; size: number; top: boolean }) {
  // Width of each letter as a share of the font size (narrow ones take less of the ring).
  const width = (c: string) => (c === " " || c === "·" || c === "I" || c === ".") ? 0.36 : c === "M" || c === "W" ? 0.9 : 0.74;
  const deg = (c: string) => ((size * width(c)) / radius) * (180 / Math.PI);
  const chars = [...text];
  // Centre of each letter along the ring, measured from the start of the text.
  const centres: number[] = [];
  let run = 0;
  for (const c of chars) {
    centres.push(run + deg(c) / 2);
    run += deg(c);
  }
  const start = run / 2;
  return (
    <>
      {chars.map((c, i) => {
        const angle = top ? -start + centres[i] : start - centres[i];
        return (
          <text
            key={i}
            x={100}
            y={top ? 100 - radius : 100 + radius}
            transform={`rotate(${angle.toFixed(2)} 100 100)`}
            fill={INK}
            fontFamily="Georgia, 'Times New Roman', serif"
            fontWeight={700}
            fontSize={size}
            textAnchor="middle"
            dominantBaseline={top ? "auto" : "hanging"}
          >
            {c}
          </text>
        );
      })}
    </>
  );
}

/**
 * Round company stamp drawn as SVG (sharp when printed): company name along the top of the ring,
 * city along the bottom, stars in the middle. Blue ink, slightly turned like a real stamp.
 */
export default function CompanyStamp({ size = 112, className = "" }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 200 200" width={size} height={size} className={className} role="img" aria-label={`Stempel ${COMPANY_NAME}`}>
      <g transform="rotate(-10 100 100)" opacity={0.85}>
        <circle cx={100} cy={100} r={94} fill="none" stroke={INK} strokeWidth={5} />
        <circle cx={100} cy={100} r={87} fill="none" stroke={INK} strokeWidth={1.5} />
        <circle cx={100} cy={100} r={56} fill="none" stroke={INK} strokeWidth={1.5} />
        <Ring text={COMPANY_NAME.toUpperCase()} radius={69} size={12.5} top />
        <Ring text={COMPANY_CITY} radius={66} size={10.5} top={false} />
        {/* the company mark in the middle, in the same ink */}
        <g transform="translate(52 50) scale(0.48)">
          <LogoMark ink={INK} />
        </g>
      </g>
    </svg>
  );
}
