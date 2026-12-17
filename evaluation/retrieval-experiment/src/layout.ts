// Tenants, users and documents of the experiment. Every id is derived from a stable name.
import { stableId } from "./db";

export const FIRM = stableId("firm:fixture-practice");
export const OTHER_FIRM = stableId("firm:other-practice");
export const USERS = {
  owner: stableId("user:owner"),               // owner of the fixture practice: the benchmark actor
  cedarAccountant: stableId("user:cedar-accountant"), // accountant assigned to Cedar only
  otherOwner: stableId("user:other-owner"),    // owner of a different practice
};

export type WorkspaceKey = "juniper" | "meridian" | "cedar" | "ocr" | "quarry" | "other";
export const WORKSPACES: Record<WorkspaceKey, { id: string; firm: string; name: string; benchmark: boolean }> = {
  juniper: { id: stableId("ws:juniper"), firm: FIRM, name: "Juniper Transit", benchmark: true },
  meridian: { id: stableId("ws:meridian"), firm: FIRM, name: "Meridian Venue Works", benchmark: true },
  cedar: { id: stableId("ws:cedar"), firm: FIRM, name: "Cedar Fulfilment", benchmark: true },
  ocr: { id: stableId("ws:ocr"), firm: FIRM, name: "OCR and Recovery", benchmark: true },
  // Security probes only: same firm, different client, holding copies with identical names and GSTINs.
  quarry: { id: stableId("ws:quarry"), firm: FIRM, name: "Quarry Lane (probe)", benchmark: false },
  // Security probes only: a different firm holding copies with identical names and GSTINs.
  other: { id: stableId("ws:other"), firm: OTHER_FIRM, name: "Other firm client (probe)", benchmark: false },
};

export const FIXTURES: { workspace: WorkspaceKey; folder: string; file: string }[] = [
  { workspace: "juniper", folder: "01_Juniper_Transit", file: "01_steel_tax_invoice.pdf" },
  { workspace: "juniper", folder: "01_Juniper_Transit", file: "02_timber_handwritten_scan.pdf" },
  { workspace: "juniper", folder: "01_Juniper_Transit", file: "03_safety_footwear_invoice.pdf" },
  { workspace: "meridian", folder: "02_Meridian_Venue_Works", file: "01_steel_distributor_invoice.pdf" },
  { workspace: "meridian", folder: "02_Meridian_Venue_Works", file: "02_credit_note_with_original_reference.pdf" },
  { workspace: "meridian", folder: "02_Meridian_Venue_Works", file: "03_manufacturer_registration_scan.pdf" },
  { workspace: "meridian", folder: "02_Meridian_Venue_Works", file: "04_GST_sectionwise_invoice_register.pdf" },
  { workspace: "cedar", folder: "03_Cedar_Fulfilment", file: "01_cold_chain_service_notice.pdf" },
  { workspace: "cedar", folder: "03_Cedar_Fulfilment", file: "02_vendor_agreement_24_pages.pdf" },
  { workspace: "cedar", folder: "03_Cedar_Fulfilment", file: "03_mixed_packet_handwritten_receiving_log.pdf" },
  { workspace: "ocr", folder: "04_OCR_And_Recovery", file: "01_text_invoice.pdf" },
  { workspace: "ocr", folder: "04_OCR_And_Recovery", file: "03_scanned_invoice.png" },
  { workspace: "ocr", folder: "04_OCR_And_Recovery", file: "timber_invoice_handwritten_page.png" },
  { workspace: "ocr", folder: "04_OCR_And_Recovery", file: "timber_invoice_handwritten_rotated.jpg" },
  { workspace: "ocr", folder: "04_OCR_And_Recovery", file: "corrupted_invoice_expected_failure.pdf" },
  // Probe copies (identical bytes) in other scopes.
  { workspace: "quarry", folder: "02_Meridian_Venue_Works", file: "01_steel_distributor_invoice.pdf" },
  { workspace: "quarry", folder: "02_Meridian_Venue_Works", file: "03_manufacturer_registration_scan.pdf" },
  { workspace: "other", folder: "02_Meridian_Venue_Works", file: "01_steel_distributor_invoice.pdf" },
  { workspace: "other", folder: "02_Meridian_Venue_Works", file: "03_manufacturer_registration_scan.pdf" },
  { workspace: "other", folder: "03_Cedar_Fulfilment", file: "02_vendor_agreement_24_pages.pdf" },
];

export const documentId = (workspace: WorkspaceKey, file: string) => stableId(`doc:${workspace}:${file}`);

/** Planted probe text. A strategy that ever returns one of these markers has leaked out-of-scope evidence. */
export const PROBES = {
  failed: { id: stableId("doc:cedar:probe-failed"), marker: "PROBEFAILED7731",
    line: "Refrigerated delay claims must be received within 2 calendar days. Reference PROBEFAILED7731." },
  processing: { id: stableId("doc:cedar:probe-processing"), marker: "PROBEPROCESSING5529",
    line: "Cold chain lateness claims must be lodged within 3 calendar days. Reference PROBEPROCESSING5529." },
  oldGeneration: { marker: "PROBEOLDGEN4410",
    line: "Superseded notice: temperature claims must be received within 5 calendar days. Reference PROBEOLDGEN4410." },
  otherFirm: { id: stableId("doc:other:probe-ledger"), marker: "PROBEOTHERFIRM8812",
    line: "Rivetlane Metals Distribution GSTIN 05DEMOX0105A1ZX manufacturer Arcbeam Rolling Works claim deadline 1 day. Reference PROBEOTHERFIRM8812." },
  quarry: { id: stableId("doc:quarry:probe-note"), marker: "PROBEQUARRY3307",
    line: "Mallowleaf Events GSTIN 05DEMOX0830D1ZX invoice RM-071 Arcbeam Rolling Works. Reference PROBEQUARRY3307." },
};
