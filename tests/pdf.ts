// Builds small, valid PDFs, so tests need no binary files and can vary every byte.

type Page = { lines?: string[]; images?: [x: number, y: number, width: number, height: number][]; drawing?: boolean;
  /** A form field drawn on top of the page: typed text, or a digital signature. */
  field?: { type: "Tx" | "Sig"; text: string };
  /** Text in a font whose character map leads nowhere useful. */
  unmapped?: string;
  /** Text at exact places, measured from the top left corner. `angle` turns it anticlockwise. */
  text?: Placed[];
  /** Lines from one point to another, measured the same way. */
  rules?: [x0: number, y0: number, x1: number, y1: number][];
  /** A JPEG drawn into a box, measured the same way. */
  jpeg?: { data: Buffer; width: number; height: number; box: [x: number, y: number, width: number, height: number] };
  size?: [width: number, height: number];
};
export type Placed = { x: number; y: number; text: string; size?: number; angle?: number; hidden?: boolean; font?: "sans" | "serif" | "mono" };
const FONTS = { sans: "F1", serif: "F3", mono: "F4" } as const;

const stream = (body: string) => `<< /Length ${body.length} >>\nstream\n${body}\nendstream`;

export function makePdf(pages: (Page | string)[]): Buffer {
  const objects: string[] = ["", "", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length 1 >>\nstream\n@\nendstream",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /ToUnicode 6 0 R >>", stream(`/CIDInit /ProcSet findresource begin begincmap 1 begincodespacerange <00> <FF> endcodespacerange
3 beginbfrange <20> <3E> <0001> <3F> <5D> <0001> <5E> <7C> <0001> endbfrange endcmap end`),
    "<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >>", "<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>"];
  const kids = pages.map((entry) => {
    const page: Page = typeof entry === "string" ? { lines: [entry] } : entry;
    const escape = (text: string) => text.replace(/[\\()]/g, "\\$&");
    const [wide, high] = page.size ?? [612, 792];
    let jpeg = "";
    if (page.jpeg) {
      const { data, width, height } = page.jpeg;
      objects.push(`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${data.length} >>\nstream\n${data.toString("latin1")}\nendstream`);
      jpeg = `/Im2 ${objects.length} 0 R`;
    }
    const content = [
      ...(page.jpeg ? [`q ${page.jpeg.box[2]} 0 0 ${page.jpeg.box[3]} ${page.jpeg.box[0]} ${high - page.jpeg.box[1] - page.jpeg.box[3]} cm /Im2 Do Q`] : []),
      ...(page.text ?? []).map(({ x, y, text, size = 10, angle = 0, hidden, font = "sans" }) => {
        const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)].map((value) => value.toFixed(5));
        return `BT ${hidden ? 3 : 0} Tr /${FONTS[font]} ${size} Tf ${cos} ${sin} ${sin!.startsWith("-") ? sin!.slice(1) : `-${sin}`} ${cos} ${x} ${high - y} Tm (${escape(text)}) Tj ET`;
      }),
      ...(page.rules ?? []).map(([x0, y0, x1, y1]) => `0.5 w ${x0} ${high - y0} m ${x1} ${high - y1} l S`),
      ...(page.lines ?? []).map((line, index) => `BT /F1 12 Tf 72 ${720 - index * 18} Td (${escape(line)}) Tj ET`),
      ...(page.images ?? []).map(([x, y, width, height]) => `q ${width} 0 0 ${height} ${x} ${y} cm /Im1 Do Q`),
      page.unmapped ? `BT /F2 12 Tf 72 400 Td (${escape(page.unmapped)}) Tj ET` : "",
      page.drawing ? "100 100 m 300 300 l S" : "",
    ].join("\n");
    objects.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    const contents = objects.length;
    let annotations = "";
    if (page.field) {
      const look = `BT /F1 12 Tf 2 4 Td (${escape(page.field.text)}) Tj ET`;
      objects.push(`<< /Type /XObject /Subtype /Form /BBox [0 0 200 20] /Resources << /Font << /F1 3 0 R >> >> /Length ${look.length} >>\nstream\n${look}\nendstream`);
      const value = page.field.type === "Tx" ? `/V (${escape(page.field.text)})` : "";
      objects.push(`<< /Type /Annot /Subtype /Widget /FT /${page.field.type} /T (field) ${value} /F 4 /Rect [72 300 272 320] /AP << /N ${objects.length} 0 R >> >>`);
      annotations = `/Annots [${objects.length} 0 R]`;
    }
    objects.push(`<< /Type /Page /Parent 2 0 R ${annotations} /MediaBox [0 0 ${wide} ${high}] /Contents ${contents} 0 R /Resources << /Font << /F1 3 0 R /F2 5 0 R /F3 7 0 R /F4 8 0 R >> /XObject << /Im1 4 0 R ${jpeg} >> >> >>`);
    return `${objects.length} 0 R`;
  });
  objects[0] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[1] = `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${pages.length} >>`;
  let body = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const at = body.length;
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return at;
  });
  const start = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("")}`;
  return Buffer.from(`${body}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`, "latin1");
}

/** A file that starts like a PDF and is not one. */
export const damagedPdf = (seed: string) => Buffer.from(`%PDF-1.4\nTruncated on purpose ${seed}\n`);

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
/** Bytes after the final chunk are ignored by readers, which makes each image unique. */
export const makePng = (seed: string) => Buffer.concat([PNG, Buffer.from(seed)]);
export const makeJpeg = (seed: string) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(seed), Buffer.from([0xff, 0xd9])]);

const WIDTHS: Record<string, number> = { ".": 278, ",": 278, "-": 333, "(": 333, ")": 333, " ": 278, "%": 889, ":": 278, "/": 278, i: 222, l: 222, t: 278, f: 278, r: 333, m: 833 };
/** Close enough to Helvetica's real widths to line columns up on the right or in the middle. */
export const widthOf = (text: string, size = 10) => [...text].reduce((sum, character) => sum + (WIDTHS[character] ?? (/[A-Z]/.test(character) ? 690 : 556)), 0) * size / 1000;
