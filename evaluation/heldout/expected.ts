// Printed values from documents.ts, as a careful person reads them. Never taken from the application's output.
import type { Expected } from "../expected";
import { H1, H2, H3, H3_TOTALS, H4 } from "./documents";

export const HELDOUT: Record<string, Expected & { what: string }> = {
  "h1-registration-certificate.pdf": {
    what: "Registration certificate, labels at the left margin and values in a column far to the right",
    folder: "heldout", outcome: "ready", type: "gst_registration",
    fields: { "registration.legalName": H1.legal, "registration.tradeName": H1.trade, "registration.gstin": H1.gstin, "registration.status": H1.status },
    warnings: [],
  },
  "h2-registration-right-aligned.pdf": {
    what: "Registration certificate, values right-aligned at the page edge",
    folder: "heldout", outcome: "ready", type: "gst_registration",
    fields: { "registration.legalName": H2.legal, "registration.gstin": H2.gstin, "registration.status": H2.status },
    warnings: [],
  },
  "h3-invoice-header-columns.pdf": {
    what: "Invoice whose number and date sit in a label column with right-aligned values beside the title",
    folder: "heldout", outcome: "ready", type: "invoice",
    fields: { "invoice.number": H3.number, "invoice.date": H3.date, "seller.name": H3.seller, "seller.gstin": H3.sellerGstin,
      "buyer.name": H3.buyer, "buyer.gstin": H3.buyerGstin, "total.net": H3_TOTALS.net, "total.tax": H3_TOTALS.tax, "invoice.total": H3_TOTALS.total },
    rows: { count: H3.rows.length, sumOf: "amount", sum: H3_TOTALS.net },
    warnings: [],
  },
  "h4-invoice-party-panels.pdf": {
    what: "Invoice with supplier and recipient panels side by side; a label must not take the other panel's value",
    folder: "heldout", outcome: "ready", type: "invoice",
    fields: { "invoice.number": H4.number, "invoice.date": H4.date, "seller.name": H4.seller, "seller.gstin": H4.sellerGstin,
      "buyer.name": H4.buyer, "buyer.gstin": H4.buyerGstin, "total.net": "12500.00", "total.tax": "1500.00", "invoice.total": "14000.00" },
    rows: { count: 1, sumOf: "amount", sum: H4.amount },
    warnings: [],
  },
};
