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
