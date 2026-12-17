// Decoding, turning, cropping and encoding pictures of pages. Originals are never changed: everything here
// works on copies in memory.
import "server-only";
import { createCanvas, loadImage, type Canvas } from "@napi-rs/canvas";
import { ProcessingError, type Box } from "./contract";
import { toBox } from "./layout";

export type Turn = 0 | 90 | 180 | 270;
export type Picture = Canvas;

/** About an A4 page at 600 dpi. Decoding anything larger could exhaust the function's memory. */
export const MAX_PIXELS = 40_000_000;
/** Long edge of a picture sent to a model: enough for 8-point print, small enough to send quickly. */
const MODEL_EDGE = 2200;

/** Reads the size from the file's header, so an enormous picture is refused before it is decoded. */
export function pictureSize(bytes: Uint8Array): { width: number; height: number } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.byteLength > 24 && view.getUint32(0) === 0x89504e47) return { width: view.getUint32(16), height: view.getUint32(20) };
  for (const { marker, at } of jpegSegments(view)) {
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrame && at + 7 <= view.byteLength) return { width: view.getUint16(at + 5), height: view.getUint16(at + 3) };
  }
  return null;
}

function* jpegSegments(view: DataView) {
  let at = 2;
  while (at + 4 <= view.byteLength && view.getUint8(at) === 0xff) {
    const marker = view.getUint8(at + 1);
    if (marker === 0xff) { at += 1; continue; }
    if (marker === 0xda || marker === 0xd9) return;
    yield { marker, at: at + 2 };
    at += 2 + view.getUint16(at + 2);
  }
}

/** The turn a camera recorded in the file, if any. Mirrored pictures do not come from cameras or scanners. */
export function recordedTurn(bytes: Uint8Array): Turn {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return 0;
  for (const { marker, at } of jpegSegments(view)) {
    if (marker !== 0xe1 || at + 18 > view.byteLength || view.getUint32(at + 2) !== 0x45786966) continue; // "Exif"
    const start = at + 8;
    const little = view.getUint16(start) === 0x4949;
    const directory = start + view.getUint32(start + 4, little);
    if (directory + 2 > view.byteLength) return 0;
    for (let entry = directory + 2; entry < directory + 2 + view.getUint16(directory, little) * 12 && entry + 12 <= view.byteLength; entry += 12) {
      if (view.getUint16(entry, little) === 0x0112) return ({ 3: 180, 6: 90, 8: 270 } as Record<number, Turn>)[view.getUint16(entry + 8, little)] ?? 0;
    }
  }
  return 0;
}

/** The picture as the file stores it, before any turn. */
export async function decode(bytes: Uint8Array): Promise<Picture> {
  const size = pictureSize(bytes);
  if (!size || size.width < 1 || size.height < 1) throw new ProcessingError("permanent", "image_damaged");
  if (size.width * size.height > MAX_PIXELS) throw new ProcessingError("permanent", "image_too_large");
  let image;
  try {
    image = await loadImage(Buffer.from(bytes));
  } catch {
    throw new ProcessingError("permanent", "image_damaged");
  }
  // The decoder may already have followed the camera's note. Undo that, so there is one place that turns pages.
  const turned = recordedTurn(bytes) % 180 !== 0 && image.width === size.height && image.width !== image.height;
  const canvas = createCanvas(image.width, image.height);
  const context = canvas.getContext("2d");
  context.fillStyle = "#fff"; // transparent parts of a page are paper
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0);
  return turned ? turn(canvas, ((360 - recordedTurn(bytes)) % 360) as Turn) : canvas;
}

export function turn(picture: Picture, degrees: Turn): Picture {
  if (degrees === 0) return picture;
  const canvas = degrees === 180 ? createCanvas(picture.width, picture.height) : createCanvas(picture.height, picture.width);
  const context = canvas.getContext("2d");
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate((degrees * Math.PI) / 180);
  context.drawImage(picture, -picture.width / 2, -picture.height / 2);
  return canvas;
}

export function shrink(picture: Picture, edge: number): Picture {
  const scale = edge / Math.max(picture.width, picture.height);
  if (scale >= 1) return picture;
  const canvas = createCanvas(Math.max(1, Math.round(picture.width * scale)), Math.max(1, Math.round(picture.height * scale)));
  const context = canvas.getContext("2d");
  context.imageSmoothingQuality = "high";
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export function crop(picture: Picture, [x, y, width, height]: Box): Picture {
  const canvas = createCanvas(Math.max(1, Math.round(width * picture.width)), Math.max(1, Math.round(height * picture.height)));
  canvas.getContext("2d").drawImage(picture, -Math.round(x * picture.width), -Math.round(y * picture.height));
  return canvas;
}

export const forModel = (picture: Picture) => shrink(picture, MODEL_EDGE).encode("jpeg", 88);

/** Which pixels are marks on the page: 1 for writing, 2 for long straight rules, 0 for paper. */
function inkMap(picture: Picture) {
  const small = shrink(picture, 1000);
  const { width, height } = small;
  const pixels = small.getContext("2d").getImageData(0, 0, width, height).data;
  const light = new Float32Array(width * height);
  for (let at = 0; at < light.length; at += 1) light[at] = 0.3 * pixels[at * 4]! + 0.59 * pixels[at * 4 + 1]! + 0.11 * pixels[at * 4 + 2]!;

  // A pixel is ink if it is darker than its surroundings, which copes with shadows and tinted paper.
  const sums = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y += 1) {
    let row = 0;
    for (let x = 0; x < width; x += 1) {
      row += light[y * width + x]!;
      sums[(y + 1) * (width + 1) + x + 1] = sums[y * (width + 1) + x + 1]! + row;
    }
  }
  const REACH = 12, DARKER = 25, RULE = 40;
  const ink = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const [top, bottom] = [Math.max(0, y - REACH), Math.min(height, y + REACH + 1)];
    for (let x = 0; x < width; x += 1) {
      const [left, right] = [Math.max(0, x - REACH), Math.min(width, x + REACH + 1)];
      const sum = sums[bottom * (width + 1) + right]! - sums[top * (width + 1) + right]! - sums[bottom * (width + 1) + left]! + sums[top * (width + 1) + left]!;
      if (light[y * width + x]! < sum / ((right - left) * (bottom - top)) - DARKER) ink[y * width + x] = 1;
    }
  }
  // Long straight runs are table rules, which say nothing about which way the text goes.
  const eraseRules = (lines: number, length: number, at: (line: number, step: number) => number) => {
    for (let line = 0; line < lines; line += 1) {
      let start = 0;
      for (let step = 0; step <= length; step += 1) {
        if (step < length && ink[at(line, step)]) continue;
        if (step - start > RULE) for (let back = start; back < step; back += 1) ink[at(line, back)] = 2;
        start = step + 1;
      }
    }
  };
  eraseRules(height, width, (y, x) => y * width + x);
  eraseRules(width, height, (x, y) => y * width + x);

  return { ink, width, height };
}

/**
 * Looks at the marks on the page without reading them. Lines of text make the number of dark pixels rise and
 * fall sharply from one row to the next, and hardly at all from one column to the next, or the reverse if the
 * page lies on its side.
 */
export function inspect(picture: Picture): { ink: number; sideways: boolean | null; topIsLeft: boolean } {
  const { ink, width, height } = inkMap(picture);
  const rows = new Float64Array(height);
  const columns = new Float64Array(width);
  let count = 0;
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) if (ink[y * width + x]) {
    count += 1;
    if (ink[y * width + x] === 1) { rows[y]! += 1; columns[x]! += 1; }
  }
  const sharpness = (counts: Float64Array) => {
    let changes = 0, total = 0;
    for (let at = 1; at < counts.length; at += 1) { changes += (counts[at]! - counts[at - 1]!) ** 2; total += counts[at]!; }
    return total ? (changes * counts.length) / total ** 2 : 0;
  };
  const ratio = sharpness(rows) / (sharpness(columns) || 1);
  const sideways = count < 200 || (ratio > 0.6 && ratio < 1.7) ? null : ratio < 1;
  // Print sits on a baseline, so the lower edge of a line is sharper than its upper edge. This is only a hint
  // about which of two directions to try first, and is wrong often enough to need checking.
  let rising = 0, falling = 0;
  for (let at = 1; at < columns.length; at += 1) {
    const change = columns[at]! - columns[at - 1]!;
    if (change > 0) rising += change ** 3; else falling -= change ** 3;
  }
  return { ink: count / (width * height), sideways, topIsLeft: falling >= rising };
}

/**
 * Places with writing that none of the given boxes cover, which a model may have left out without saying so.
 * Boxes from a model are approximate, so each is allowed some margin and only sizeable places are reported.
 */
export function uncovered(picture: Picture, boxes: Box[]): Box[] {
  const { ink, width, height } = inkMap(picture);
  const cell = Math.max(8, Math.round(Math.max(width, height) / 80));
  const [across, down] = [Math.ceil(width / cell), Math.ceil(height / cell)];
  const marks = new Float64Array(across * down);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) if (ink[y * width + x] === 1) marks[Math.floor(y / cell) * across + Math.floor(x / cell)]! += 1;
  const MARGIN = 0.015;
  const covered = (x: number, y: number) => boxes.some(([left, top, w, h]) => x >= left - MARGIN && x <= left + w + MARGIN && y >= top - MARGIN && y <= top + h + MARGIN);
  const open = new Set<number>();
  marks.forEach((count, at) => {
    const [x, y] = [at % across, Math.floor(at / across)];
    // A thin border crossing a cell marks about a twelfth of it. Writing marks far more.
    const edge = x < 2 || y < 2 || x >= across - 2 || y >= down - 2; // shadows and punched holes
    if (!edge && count >= cell * cell * 0.12 && !covered(((x + 0.5) * cell) / width, ((y + 0.5) * cell) / height)) open.add(at);
  });
  const found: Box[] = [];
  for (const start of open) {
    open.delete(start);
    const group = [start];
    for (let next = 0; next < group.length; next += 1) {
      for (const step of [-across - 1, -across, -across + 1, -2, -1, 1, 2, across - 1, across, across + 1]) if (open.delete(group[next]! + step)) group.push(group[next]! + step);
    }
    if (group.length < 3) continue;
    const xs = group.map((at) => at % across), ys = group.map((at) => Math.floor(at / across));
    const [left, top] = [Math.min(...xs), Math.min(...ys)];
    found.push(toBox((left * cell) / width, (top * cell) / height, Math.min(1, ((Math.max(...xs) + 1) * cell) / width), Math.min(1, ((Math.max(...ys) + 1) * cell) / height)));
  }
  return found;
}

/**
 * The turn to try first, and whether the direction of its lines is certain. An upside-down page looks almost
 * the same as an upright one here, so it is taken to be upright until the model says otherwise.
 */
export function guessTurn(picture: Picture): { turn: Turn; certain: boolean; ink: number } {
  const { ink, sideways, topIsLeft } = inspect(picture);
  return { ink, certain: sideways !== null, turn: sideways ? (topIsLeft ? 90 : 270) : 0 };
}
