/** Compares company names written by different sources: legal forms, abbreviations, accents. */

const LEGAL_WORDS = new Set(
  (
    "THE INC INCORPORATED CORP CORPORATION CO COMPANY COS LTD LT LIMITED PLC SA AG NV SE ASA AB " +
    "AS SPA OYJ KGAA LLC LP SAB CV PCL TBK BHD HOLDING HOLDINGS HLDG HLDGS GROUP GRP CL CLASS COM " +
    "NEW ADR ADS SPONS SPONSORED ORD SHS SHARES REG PUBL AND DE CIA COMPANIA"
  ).split(" ")
);
/** Letters that Unicode normalization does not split into a base letter and an accent. */
const SPECIAL_LETTERS = { Ø: "O", Æ: "AE", Œ: "OE", ß: "SS", Ł: "L", Đ: "D", Þ: "TH" };
const MIN_ABBREVIATION = 3;

/** Upper case, plain letters, single spaces. `A.P. Møller` → `AP MOLLER`. */
export function plainName(name) {
  return String(name || "")
    .replace(/&amp;/gi, "&")
    .replace(/ß/g, "SS")
    .toUpperCase()
    .replace(/[ØÆŒŁĐÞ]/g, (letter) => SPECIAL_LETTERS[letter])
    .normalize("NFKD")
    .replace(/[\u0300-\u036f'’]/g, "")
    .replace(/(?<=\b[A-Z])\.(?=[A-Z0-9]\b)/g, "")
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
}

function nameWords(name) {
  const words = plainName(name).split(" ").filter(Boolean);
  // A one-letter tail is a share class; the ticker already tells those apart.
  const kept = words.filter((word, i) => !LEGAL_WORDS.has(word) && (word.length > 1 || i === 0));
  return kept.length ? kept : words;
}

const consonants = (word) => word[0] + word.slice(1).replace(/[AEIOUY]/g, "");

function lettersInOrder(short, long) {
  let at = 0;
  for (const letter of long) if (letter === short[at]) at += 1;
  return at === short.length;
}

/** `FINL` for `FINANCIAL`, `RES` for `RESOURCES`: same start, letters in the same order. */
function shortens(short, long) {
  if (short === long) return true;
  if (short.length < MIN_ABBREVIATION || short.slice(0, 2) !== long.slice(0, 2)) return false;
  return lettersInOrder(short, long);
}

/** Written without vowels: `DVD YLD` for `DIVIDEND YIELD`, `TRM` for `TERM`. */
function dropsVowels(short, long) {
  return (
    short.length >= MIN_ABBREVIATION &&
    short === consonants(short) &&
    consonants(long).startsWith(short)
  );
}

/** Pairs off the words both lists share under `same(short, long)`; returns how many. */
function pairOff(left, right, same) {
  let pairs = 0;
  for (const word of [...left]) {
    const at = right.findIndex((other) =>
      word.length <= other.length ? same(word, other) : same(other, word)
    );
    if (at < 0) continue;
    right.splice(at, 1);
    left.splice(left.indexOf(word), 1);
    pairs += 1;
  }
  return pairs;
}

/** Share of words two company names have in common, 0 to 1. Legal forms do not count. */
export function nameSimilarity(a, b) {
  const left = nameWords(a);
  const right = nameWords(b);
  const total = left.length + right.length;
  if (!left.length || !right.length) return 0;
  let shared = pairOff(left, right, shortens);
  // Vowel-free words only support a match: on its own, `RTL` (Group) would read as `RETAIL`.
  if (shared > 0) shared += pairOff(left, right, dropsVowels);
  return (2 * shared) / total;
}
