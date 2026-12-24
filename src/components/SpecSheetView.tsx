import Image from "next/image";
import { parseSpecBody, type SpecSheet } from "@/lib/spec-sheet";

/** The spec sheet as an A4 page (public page and the admin preview). */
export default function SpecSheetView({ sheet }: { sheet: SpecSheet }) {
  const blocks = parseSpecBody(sheet.body);
  return (
    <article className="spec-sheet mx-auto max-w-[210mm] bg-white px-10 py-10 text-[13px] leading-snug text-gray-900 print:px-0 print:py-0">
      <Image src="/hunay_logo.png" alt="Hunay" width={110} height={55} className="mb-4 h-auto w-[110px]" priority />
      <h1 className="text-[26px] font-bold text-[#2d5a1f]">{sheet.title}</h1>
      {sheet.subtitle && <p className="mt-1 text-[12px] text-gray-700">{sheet.subtitle}</p>}
      {blocks.map((b, i) =>
        b.type === "heading" ? (
          <h2 key={i} className="mt-5 mb-2 text-[16px] font-bold text-[#2d5a1f] break-after-avoid">
            {b.text}
          </h2>
        ) : b.type === "rows" ? (
          <table key={i} className="w-full border-collapse break-inside-avoid">
            <tbody>
              {b.rows.map((r, j) => (
                <tr key={j} className="border-b border-gray-200">
                  <th className="w-[38%] bg-[#f6f3ea] px-2 py-1.5 text-left align-top font-semibold">{r.label}</th>
                  <td className="px-2 py-1.5 align-top">{r.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p key={i} className="my-1">
            {b.text}
          </p>
        ),
      )}
      {sheet.footer && <p className="mt-6 text-[10.5px] text-gray-500">{sheet.footer}</p>}
    </article>
  );
}
