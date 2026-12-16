export type MediaType = "application/pdf" | "image/png" | "image/jpeg";
export const MEDIA_TYPES: readonly MediaType[] = ["application/pdf", "image/png", "image/jpeg"];

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff]);

/** What a file really is, from its first bytes. Its name and declared type are not evidence. */
export function detectMediaType(bytes: Buffer): MediaType | null {
  if (bytes.subarray(0, PNG.length).equals(PNG)) return "image/png";
  if (bytes.subarray(0, JPEG.length).equals(JPEG)) return "image/jpeg";
  // Real scanners and mail systems sometimes put a few bytes before the PDF header.
  if (bytes.subarray(0, 1024).includes("%PDF-")) return "application/pdf";
  return null;
}
