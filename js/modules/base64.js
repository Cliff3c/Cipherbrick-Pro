// /js/modules/base64.js
// Helpers for base64 text that people copy, paste and send through messaging apps.
//
// Why padding is removed: iOS "Math Results" treats text ending in "=" as arithmetic
// and can append an answer to it (a CBHK1 payload ending "…In0=" arrived as "…In0= 0 in").
// Padding carries no information, and atob() accepts base64 without it, so strings
// meant for copying are written without "=". Older releases read them unchanged.

// Removes trailing "=" padding from a base64 string.
export function stripPadding(base64) {
    return base64.replace(/=+$/, '');
}

const BASE64_RUN = /^[A-Za-z0-9+\/]*/;

// Returns the base64 text at the start of a pasted string, without padding, as one or
// two possible readings. Callers try each in turn and keep the first that works.
//
//   1. The leading run of base64 characters. Everything from the first other character
//      on is ignored: padding, a trailing newline, or text a phone added
//      ("…In0= 0 in", "…In0=0 in").
//   2. The same after removing whitespace, for text that was wrapped across lines
//      (older releases accepted that, because atob() skips whitespace).
//
// Anything after the first "=" is never part of the data, in either reading.
export function base64Candidates(text) {
    const trimmed = String(text).trim();
    const run = trimmed.match(BASE64_RUN)[0];
    const unwrapped = trimmed.split('=')[0].replace(/\s+/g, '').match(BASE64_RUN)[0];
    return run === unwrapped ? [run] : [run, unwrapped];
}

// Decodes base64 with or without padding. Throws if the text is not valid base64.
export function base64ToBinaryString(base64) {
    const text = stripPadding(base64);
    return atob(text + '='.repeat((4 - text.length % 4) % 4));
}

export function base64ToBytes(base64) {
    return Uint8Array.from(base64ToBinaryString(base64), c => c.charCodeAt(0));
}
