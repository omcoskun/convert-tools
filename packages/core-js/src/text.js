// Text rules shared by every parser. The Java core has the same rules in
// TextInput.java, so a text is accepted or refused alike in both languages:
// white space is what \s and trim() mean in JavaScript (including the
// no-break space that comes with text pasted from documents), and only the
// ASCII letters a-z change case. A full toUpperCase() would turn "ſ" (U+017F)
// into the south letter S.

/** @param {string} text */
export function upperAscii(text) {
  return text.replace(/[a-z]+/g, (letters) => letters.toUpperCase());
}

/**
 * True when white space splits the digits of a grid code so that joining them
 * could name another square: "36S VK 880 22000" lost a digit (only two equal
 * halves are clear), and "3 6SVK88" is also a 3 in front of zone 6.
 * @param {string} text
 */
export function hasSplitDigits(text) {
  if (!/\s/.test(text)) return false;
  if (/^\s*\d+\s+\d/.test(text)) return true;
  const groups = text.replace(/^[^]*[A-Za-z]/, "").trim().split(/\s+/);
  return groups.length > 1 && (groups.length !== 2 || groups[0].length !== groups[1].length);
}

/**
 * Upper-case text without any white space, or null when `value` is not a
 * string: an array or an object must not be read through its string form.
 * @param {unknown} value
 * @returns {string | null}
 */
export function compactCode(value) {
  return typeof value === "string" ? upperAscii(value).replace(/\s+/g, "") : null;
}
