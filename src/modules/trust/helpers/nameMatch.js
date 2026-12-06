/**
 * Feature 10.2 - check that the text read from a document contains the
 * user's registered name.
 *
 * Rules (kept simple so they are easy to explain in the demo):
 *  - Case, dots, commas and accents are ignored ("Md. Amirul" = "MD AMIRUL").
 *  - Word order does not matter ("HALDER PRIOM" matches "Priom Halder").
 *  - Common title words (Md, Mohammad, Mst, Dr, Mr ...) are not required, because
 *    documents often spell them differently (Md / Mohammad / Muhammad).
 *  - Every other part of the name (2+ letters) must appear in the document.
 *  - Small OCR mistakes are forgiven: 0/1/5 read instead of O/I/S, and one wrong
 *    letter in a name part of 5+ letters.
 */

const TITLE_WORDS = new Set([
  'MD', 'MOHD', 'MOHAMMAD', 'MOHAMMED', 'MOHAMMOD', 'MUHAMMAD', 'MUHAMMED',
  'MST', 'MOST', 'MOSAMMAT', 'MOSAMMOT', 'MOSSAMMAT',
  'SK', 'SHEIKH', 'SHAIKH', 'SYED', 'SAYED',
  'DR', 'MR', 'MRS', 'MS', 'MISS',
]);

const normalize = (text) =>
  String(text || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();

// OCR often reads O as 0, I as 1 and S as 5 inside words.
const fixOcrDigits = (token) => token.replace(/0/g, 'O').replace(/1/g, 'I').replace(/5/g, 'S');

const levenshtein = (a, b) => {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const temp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = temp;
    }
  }
  return prev[b.length];
};

// The parts of the registered name that must be found in the document.
const requiredNameParts = (registeredName) => {
  const parts = normalize(registeredName)
    .split(' ')
    .filter((p) => p.length >= 2);
  const withoutTitles = parts.filter((p) => !TITLE_WORDS.has(p));
  return [...new Set(withoutTitles.length ? withoutTitles : parts)];
};

// Is one name part present in this piece of document text?
const partFinder = (text) => {
  const tokens = normalize(text).split(' ').filter(Boolean).map(fixOcrDigits);
  const tokenSet = new Set(tokens);
  const compact = tokens.join('');
  return (part) => {
    if (tokenSet.has(part)) return true;
    // OCR sometimes splits a word ("AMI RUL"), so look in the text without spaces too.
    if (part.length >= 4 && compact.includes(part)) return true;
    if (part.length >= 5) {
      return tokens.some((t) => Math.abs(t.length - part.length) <= 1 && levenshtein(t, part) <= 1);
    }
    return false;
  };
};

/**
 * The whole name must appear together: inside one line, or across two lines
 * next to each other (OCR sometimes breaks a long name). This stops a match
 * built from different people's names on the same document.
 *
 * @param {string} registeredName - the name on the user's account
 * @param {string} documentText - text read from the document by OCR
 * @returns {{ matched: boolean, required: string[], missing: string[] }}
 */
const matchNameInText = (registeredName, documentText) => {
  const required = requiredNameParts(registeredName);
  if (!required.length) {
    return { matched: false, required, missing: [normalize(registeredName) || '(empty name)'] };
  }

  const lines = String(documentText || '')
    .split(/\r?\n/)
    .filter((l) => l.trim());
  const windows = lines.length ? lines.map((line, i) => `${line} ${lines[i + 1] || ''}`) : [''];

  let bestMissing = required;
  for (const windowText of windows) {
    const found = partFinder(windowText);
    const missing = required.filter((part) => !found(part));
    if (missing.length < bestMissing.length) bestMissing = missing;
    if (!missing.length) break;
  }

  return { matched: bestMissing.length === 0, required, missing: bestMissing };
};

module.exports = {
  normalize,
  requiredNameParts,
  matchNameInText,
};
