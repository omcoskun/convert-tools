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
 * True when white space splits the digits at the end of a grid code other than
 * into two equal halves: "36S VK 880 22000" lost a digit, and joining the
 * groups would name another square.
 * @param {string} text
 */
export function hasUnevenDigitGroups(text) {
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
