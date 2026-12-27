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
 * Upper-case text without any white space, or null when `value` is not a
 * string: an array or an object must not be read through its string form.
 * @param {unknown} value
 * @returns {string | null}
 */
export function compactCode(value) {
  return typeof value === "string" ? upperAscii(value).replace(/\s+/g, "") : null;
}
