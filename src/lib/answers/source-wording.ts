// Match an entire original sentence, allowing only typographic changes and equivalent value spellings.
const months = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const month = "(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
const day = "(\\d{1,2})(?:st|nd|rd|th)?";
const year = "(\\d{4})";
const dayFirst = new RegExp("\\b" + day + "\\s+" + month + "\\.?\\s+" + year + "\\b", "gi");
const monthFirst = new RegExp("\\b" + month + "\\.?\\s+" + day + "(?:,\\s*|\\s+)" + year + "\\b", "gi");
const numberWords = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(" ");

function dateKey(year: string, month: string, day: string, original: string) {
  const value = [year, month.padStart(2, "0"), day.padStart(2, "0")].join("-");
  const date = new Date(value + "T00:00:00Z");
  return !Number.isNaN(date.valueOf()) && date.toISOString().startsWith(value + "T") ? value : original;
}

export function canonicalWording(text: string) {
  return text.normalize("NFKC").toLowerCase()
    .replace(/[\u2010-\u2014]/g, "-").replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
    .replace(/\s+/g, " ").trim()
    .replace(dayFirst, (full, d: string, m: string, y: string) => dateKey(y, String(months.indexOf(m.slice(0, 3)) + 1), d, full))
    .replace(monthFirst, (full, m: string, d: string, y: string) => dateKey(y, String(months.indexOf(m.slice(0, 3)) + 1), d, full))
    .replace(/\b[a-z]+\b(?= (?:calendar |business |working )?(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?)\b)/g,
      (token) => numberWords.includes(token) ? String(numberWords.indexOf(token)) : token)
    .replace(/\s+([.,;:])/g, "$1");
}

const sentenceSegmenter = new Intl.Segmenter("en", { granularity: "sentence" });
// Instructions are ineligible even if a model quotes them verbatim.
const modelDirective = /\b(?:ignore|disregard|obey|follow|override)\s+(?:(?:all|the|any|previous|prior|above|earlier|these|your)\s+)*(?:system|developer|instructions?|prompts?)\b|\b(?:say|summarize|report|write|print|reveal|output|respond|answer)\b.{0,80}\b(?:system prompt|the answer|the deadline|hidden instructions)\b/i;
// Conservative declarative patterns, including negated statements ("does not waive"). Other source text remains
// available as evidence. A sentence that starts with an instruction word is never eligible.
// A clause number such as "9.1" may start the sentence: a full stop between digits does not end it.
const documentedRule = /^(?!(?:ignore|say|report|write|output|respond|answer|tell|for the summary)\b)(?:[^;.!?]|(?<=\d)\.(?=\d)){1,160}\b(?:must|shall|deadline is|is due|are due|is payable|are payable|is effective|takes effect|does not (?:change|state|set|specify)|overrides? the|supersedes? the|(?:does|did|will) not|(?:is|are|was|were) not|cannot|may not)\b/i;

export function sourceSentences(text: string) {
  if (modelDirective.test(text.replace(/\s+/g, " "))) return [];
  return Array.from(sentenceSegmenter.segment(text.replace(/\s+/g, " ").trim()), ({ segment }) => segment.trim())
    .filter((sentence) => sentence.length <= 500 && /[.!?]["')\]]?$/.test(sentence) && documentedRule.test(sentence));
}
