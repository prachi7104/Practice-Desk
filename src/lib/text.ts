// Characters that are invisible or change reading direction, so text can look like something it is not.
// Zero-width joiners (U+200C, U+200D) are allowed: Indian scripts need them. The database applies the
// same rule in private.is_plain_text.
const HIDDEN = /[\u0000-\u001F\u007F-\u009F\u00AD\u061C\u180E\u200B\u200E\u200F\u2028-\u202E\u2060-\u206F\uFEFF\uFFF9-\uFFFB\u{E0000}-\u{E007F}]/u;
const BLANK = /[\s\u034F\u115F\u1160\u200C\u200D\u2800\u3164\uFFA0]/gu;

/** True for ordinary text a person can see and read as written. */
export const isPlainText = (value: string) => value.isWellFormed() && !HIDDEN.test(value) && value.replace(BLANK, "") !== "";

/** Makes text read from a document safe to store, without changing what it says. */
export const storableText = (value: string) => value.toWellFormed().replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
