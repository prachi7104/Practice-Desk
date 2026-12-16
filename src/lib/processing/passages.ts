import type { Indexer, Passage } from "./contract";

const TARGET = 900; // characters: about a paragraph or a dozen table rows
const MAX_LINE = 4000;

/**
 * Splits each page into passages of whole lines. A passage never crosses a page, so it can always be
 * cited by one page number and a range of lines.
 */
export const lineIndexer: Indexer = {
  build(pages) {
    const passages: Passage[] = [];
    for (const { page, content } of pages) {
      let open: Passage | null = null;
      content.lines.forEach((line, index) => {
        const number = index + 1;
        for (let from = 0; from < line.text.length; from += MAX_LINE) {
          const text = line.text.slice(from, from + MAX_LINE).toWellFormed();
          if (open && open.text.length + text.length < TARGET) {
            open.text += `\n${text}`;
            open.line_end = number;
          } else {
            open = { seq: passages.length + 1, page, line_start: number, line_end: number, text };
            passages.push(open);
          }
        }
      });
    }
    return passages;
  },
};
