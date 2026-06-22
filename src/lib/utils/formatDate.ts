/**
 * formatDate.ts
 *
 * Normalizes a date-of-birth value into a numeric MM/DD/YYYY string for the
 * intake summary. The persona's post-call tool fills intake fields from the
 * transcript, so a DOB can arrive spelled out ("november fifteenth nineteen
 * ninety"), in a standard format ("November 15, 1990"), or already numeric.
 * Anything we can't confidently parse is returned unchanged.
 *
 * Consumed by: hooks/useIntakeReport.ts
 */

const MONTHS: Record<string, number> = {
  january: 1, jan: 1,
  february: 2, feb: 2,
  march: 3, mar: 3,
  april: 4, apr: 4,
  may: 5,
  june: 6, jun: 6,
  july: 7, jul: 7,
  august: 8, aug: 8,
  september: 9, sep: 9, sept: 9,
  october: 10, oct: 10,
  november: 11, nov: 11,
  december: 12, dec: 12,
};

/** Spelled-out cardinals/ordinals 0–31 used for the day-of-month. */
const DAY_WORDS: Record<string, number> = {
  zero: 0,
  one: 1, first: 1,
  two: 2, second: 2,
  three: 3, third: 3,
  four: 4, fourth: 4,
  five: 5, fifth: 5,
  six: 6, sixth: 6,
  seven: 7, seventh: 7,
  eight: 8, eighth: 8,
  nine: 9, ninth: 9,
  ten: 10, tenth: 10,
  eleven: 11, eleventh: 11,
  twelve: 12, twelfth: 12,
  thirteen: 13, thirteenth: 13,
  fourteen: 14, fourteenth: 14,
  fifteen: 15, fifteenth: 15,
  sixteen: 16, sixteenth: 16,
  seventeen: 17, seventeenth: 17,
  eighteen: 18, eighteenth: 18,
  nineteen: 19, nineteenth: 19,
  twenty: 20, twentieth: 20,
  thirty: 30, thirtieth: 30,
};

/** Number-words used when reading a year (e.g. "nineteen ninety"). */
const NUMBER_WORDS: Record<string, number> = {
  oh: 0, o: 0, zero: 0, hundred: 100, thousand: 1000,
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70,
  eighty: 80, ninety: 90,
};

const pad = (n: number) => String(n).padStart(2, "0");
const fmt = (m: number, d: number, y: number) => `${pad(m)}/${pad(d)}/${y}`;

const isValid = (m: number, d: number, y: number) =>
  m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 1900 && y <= 2100;

/** A leading 1–2 word day token ("fifteenth", "twenty first"). */
function readDayWords(tokens: string[]): number | null {
  const first = DAY_WORDS[tokens[0]];
  if (first === undefined) return null;
  // "twenty"/"thirty" may be followed by a ones word ("twenty first" = 21).
  if ((first === 20 || first === 30) && tokens[1] !== undefined) {
    const ones = DAY_WORDS[tokens[1]];
    if (ones !== undefined && ones < 10) return first + ones;
  }
  return first;
}

/** Read a year from spelled-out words: "nineteen ninety", "two thousand five". */
function readYearWords(tokens: string[]): number | null {
  const nums = tokens.map((t) => NUMBER_WORDS[t]).filter((n) => n !== undefined);
  if (nums.length === 0) return null;

  if (tokens.includes("thousand")) {
    // Cardinal style: "two thousand [and] five" -> 2005.
    let total = 0;
    let current = 0;
    for (const t of tokens) {
      const n = NUMBER_WORDS[t];
      if (n === undefined) continue;
      if (n === 1000) {
        current = (current || 1) * 1000;
        total += current;
        current = 0;
      } else if (n === 100) {
        current = (current || 1) * 100;
      } else {
        current += n;
      }
    }
    return total + current;
  }

  // Pair style: first word is the century (e.g. "nineteen" = 19), the rest are
  // the trailing two digits ("eighty seven" = 87, "oh five" = 5).
  const century = nums[0];
  const trailing = nums.slice(1).reduce((sum, n) => sum + n, 0);
  return century * 100 + trailing;
}

/** Parse "november fifteenth nineteen ninety" (and standard month-name forms). */
function parseSpelledDate(value: string): string | null {
  const tokens = value
    .toLowerCase()
    .replace(/[.,]/g, " ")
    .split(/[\s-]+/)
    .filter(Boolean);
  if (tokens.length < 3) return null;

  const monthIdx = tokens.findIndex((t) => MONTHS[t] !== undefined);
  if (monthIdx === -1) return null;
  const month = MONTHS[tokens[monthIdx]];

  const after = tokens.slice(monthIdx + 1);
  if (after.length === 0) return null;

  // Day: numeric ("15", "15th") or spelled ("fifteenth").
  let day: number | null = null;
  let yearStart = 1;
  const dayDigits = after[0].match(/^(\d{1,2})(?:st|nd|rd|th)?$/);
  if (dayDigits) {
    day = Number(dayDigits[1]);
  } else {
    day = readDayWords(after);
    // A "twenty first"-style day consumes a second token.
    if (day !== null && day > 20 && after[1] !== undefined && DAY_WORDS[after[1]] !== undefined) {
      yearStart = 2;
    }
  }
  if (day === null) return null;

  const yearTokens = after.slice(yearStart);
  let year: number | null = null;
  const yearDigits = yearTokens.find((t) => /^\d{4}$/.test(t));
  year = yearDigits ? Number(yearDigits) : readYearWords(yearTokens);
  if (year === null) return null;

  return isValid(month, day, year) ? fmt(month, day, year) : null;
}

/** Parse already-numeric forms: "1990-11-15", "11/15/1990", "11-15-1990". */
function parseNumericDate(value: string): string | null {
  let m: RegExpMatchArray | null;

  // ISO: YYYY-MM-DD
  if ((m = value.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/))) {
    const [, y, mo, d] = m.map(Number);
    return isValid(mo, d, y) ? fmt(mo, d, y) : null;
  }
  // US: MM/DD/YYYY (also accepts - or .)
  if ((m = value.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/))) {
    const [, mo, d, y] = m.map(Number);
    return isValid(mo, d, y) ? fmt(mo, d, y) : null;
  }
  return null;
}

/**
 * Normalize a date-of-birth value to MM/DD/YYYY. Returns the original string
 * unchanged when it can't be parsed confidently.
 */
export function formatDateOfBirth(raw: string): string {
  const value = raw.trim();
  if (!value) return raw;
  return parseNumericDate(value) ?? parseSpelledDate(value) ?? raw;
}

/** True when a field label denotes a date of birth. */
export function isDateOfBirthLabel(label: string): boolean {
  return /\b(date of birth|dob|d\.o\.b\.?|birth ?date)\b/i.test(label);
}
