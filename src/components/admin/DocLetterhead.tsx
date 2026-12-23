import { COMPANY_NAME } from "@/lib/company";
import type { CompanyProfile } from "@/lib/company-profile";
import { SENDER } from "@/lib/shipping";
import { CONTACT_EMAIL } from "@/lib/contact";
import CompanyLogo from "@/components/admin/CompanyLogo";

/** Left side of the invoice / quotation letterhead: the company, its brands and contacts. */
export default function DocLetterhead({ company, phone }: { company: CompanyProfile; phone: string }) {
  return (
    <div className="flex items-start gap-3">
      {company.logo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={company.logo} alt={`Logo ${COMPANY_NAME}`} className="h-16 w-16 object-contain" />
      ) : (
        <CompanyLogo size={64} />
      )}
      <div>
        <p className="text-xl font-extrabold tracking-wide">{COMPANY_NAME.toUpperCase()}</p>
        {company.brands && <p className="text-sm font-semibold">Produsen bawang goreng · Merek: {company.brands}</p>}
        <p className="text-xs text-gray-700 max-w-xs">{SENDER.address}</p>
        <p className="text-xs text-gray-700">
          WA {phone} · {CONTACT_EMAIL}
        </p>
      </div>
    </div>
  );
}
