// /js/modules/random.js
// Random choices for generated keys, salts and passphrases.
//
// Everything comes from crypto.getRandomValues, and every choice is unbiased: a random
// number is never reduced with "%" on its own, because that makes the first few
// options slightly more likely than the rest.

const LOWER = 'abcdefghijklmnopqrstuvwxyz';
const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const DIGITS = '0123456789';
const SYMBOLS = '!@#$%^&*-_+';

// Returns a whole number from 0 to count - 1, each equally likely.
// Rejection sampling: 32-bit values at or above the largest multiple of count are
// thrown away and drawn again, so every remainder is produced by the same number of values.
export function randomIndex(count) {
    if (!Number.isInteger(count) || count < 1 || count > 2 ** 32) {
        throw new RangeError('randomIndex: count must be a whole number from 1 to 2^32');
    }
    const limit = 2 ** 32 - (2 ** 32 % count);
    const draw = new Uint32Array(1);
    do {
        crypto.getRandomValues(draw);
    } while (draw[0] >= limit);
    return draw[0] % count;
}

// Returns one item of an array, or one character of a string.
export function randomPick(options) {
    return options[randomIndex(options.length)];
}

// Returns a new array with the same items in random order (Fisher-Yates).
export function shuffled(items) {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i--) {
        const j = randomIndex(i + 1);
        [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
}

// Letters and digits only. Used for salts.
export function generateRandomString(length) {
    const characters = UPPER + LOWER + DIGITS;
    return Array.from({ length }, () => randomPick(characters)).join('');
}

// Letters, digits and symbols, with at least one of each kind. Used for keys.
export function generateStrongKey(length) {
    if (length < 4) throw new RangeError('generateStrongKey: length must be at least 4');
    const required = [LOWER, UPPER, DIGITS, SYMBOLS].map(randomPick);
    const everything = LOWER + UPPER + DIGITS + SYMBOLS;
    const rest = Array.from({ length: length - required.length }, () => randomPick(everything));
    return shuffled([...required, ...rest]).join('');
}

// Number of words in a generated passphrase. Six words from a list of 7,776 give
// 6 x log2(7776) = 77.5 bits, the usual recommendation for an offline-attack setting.
export const PASSPHRASE_WORDS = 6;

// Returns a passphrase of random words joined by hyphens, for example
// "word-word-word-word-word-word". Words may repeat; each is an independent choice.
// The word list (wordlist.js, about 60 KB) is loaded the first time this is called.
export async function generatePassphrase(wordCount = PASSPHRASE_WORDS) {
    const { WORDS } = await import('./wordlist.js');
    return Array.from({ length: wordCount }, () => randomPick(WORDS)).join('-');
}
