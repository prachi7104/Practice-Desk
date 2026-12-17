// What a document says, in a shape that does not depend on how it was laid out. Stored in extractions.data.
import { z } from "zod";

export const EXTRACTION_VERSION = 1;

const fraction = z.number().min(0).max(1);
const short = z.string().max(500);

/** Where something was read. `line` counts from 1 within the page; `text` is that line, so a person can check it. */
export const sourceSchema = z.strictObject({
  page: z.number().int().positive(),
  line: z.number().int().positive().nullable(),
  box: z.tuple([fraction, fraction, fraction, fraction]).nullable(),
  approx: z.literal(true).optional(), // the box came from a model, not from the PDF
  text: z.string().max(300),
});
export type Source = z.infer<typeof sourceSchema>;

/** `value` is null when the document does not state it. Amounts are decimal strings: "0.00" is a stated zero. */
const fieldSchema = z.strictObject({
  value: short.nullable(),
  review: z.boolean(),
  source: sourceSchema.nullable(),
  by: z.literal("model").optional(), // proposed by a model, then checked against the source text
});
export type Field = z.infer<typeof fieldSchema>;

export const ROLES = ["seller", "buyer", "consignee", "manufacturer", "registrant"] as const;
export type Role = (typeof ROLES)[number];
export const DOCUMENT_TYPES = ["invoice", "credit_note", "gst_registration", "gst_register", "agreement", "notice", "other"] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

const partySchema = z.strictObject({ role: z.enum(ROLES), name: fieldSchema, gstin: fieldSchema });
export type Party = z.infer<typeof partySchema>;

const cell = short.nullable();
const itemSchema = z.strictObject({
  id: z.string(),
  source: sourceSchema,
  description: cell, sku: cell, hsn: cell,
  quantity: cell, unit: cell, unitPrice: cell, discount: cell, taxRate: cell, amount: cell,
  /** Quantity times price, when both are known. Kept beside the printed amount, never in place of it. */
  calculatedAmount: cell,
  review: z.boolean(),
});
export type Item = z.infer<typeof itemSchema>;

export const TOTAL_KINDS = ["net", "tax", "charge", "discount", "rounding", "total", "page_subtotal"] as const;
const totalSchema = z.strictObject({ kind: z.enum(TOTAL_KINDS), label: short, value: short, review: z.boolean(), source: sourceSchema });
export type Total = z.infer<typeof totalSchema>;

const warningSchema = z.strictObject({
  code: z.string(),
  severity: z.enum(["review", "info"]),
  message: z.string().max(500),
  reported: short.optional(),
  calculated: short.optional(),
  difference: short.optional(),
  sources: z.array(sourceSchema).max(10),
});
export type Warning = z.infer<typeof warningSchema>;

export const REGISTER_ROLES = ["index", "section", "period", "counterparty", "gstin", "document", "date", "rate", "taxable", "tax", "gross"] as const;
export type RegisterRole = (typeof REGISTER_ROLES)[number];

export const extractionSchema = z.strictObject({
  version: z.literal(EXTRACTION_VERSION),
  type: z.enum(DOCUMENT_TYPES),
  title: fieldSchema,
  parties: z.array(partySchema),
  references: z.array(z.strictObject({ label: short, field: fieldSchema })),
  invoice: z.strictObject({
    number: fieldSchema, date: fieldSchema, currency: fieldSchema,
    originalInvoice: fieldSchema, // what a credit note corrects
    items: z.array(itemSchema),
    totals: z.array(totalSchema),
    total: fieldSchema,
  }).nullable(),
  registration: z.strictObject({
    legalName: fieldSchema, tradeName: fieldSchema, gstin: fieldSchema, status: fieldSchema, effectiveFrom: fieldSchema, constitution: fieldSchema,
  }).nullable(),
  /** One row per printed line. Repeated document numbers are separate tax lines and stay separate. */
  register: z.strictObject({
    columns: z.array(z.strictObject({ name: short, role: z.enum(REGISTER_ROLES).nullable() })),
    rows: z.array(z.strictObject({ id: z.string(), source: sourceSchema, cells: z.array(cell) })),
    statedRows: z.number().int().nullable(), // how many rows the document says it has
  }).nullable(),
  sections: z.array(z.strictObject({ number: short.nullable(), title: short, source: sourceSchema })),
  annotations: z.array(z.strictObject({ text: z.string().max(2000).nullable(), source: sourceSchema })), // null text: there, but unreadable
  warnings: z.array(warningSchema),
});
export type Extraction = z.infer<typeof extractionSchema>;

export const nothing: Field = { value: null, review: false, source: null };
