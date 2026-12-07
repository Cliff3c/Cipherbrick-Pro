// Simple mode hides its 16-byte salt by interleaving the salt's base64 characters
// into the ciphertext's. sprinkleSaltIntoCipher and extractSaltAndCipher must be
// exact inverses at every length, or Simple-mode messages of that length are lost.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CryptoModule } from '../js/modules/crypto.js';

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const randomB64 = length => Array.from(crypto.getRandomValues(new Uint8Array(length)), b => B64[b % 64]).join('');

// Shortest real ciphertext: 12-byte IV + 1 byte of message + 16-byte tag = 29 bytes = 40 base64 characters.
const MIN_LENGTH = 40;
const MAX_LENGTH = 800;

test('salt interleaving round-trips at every ciphertext length', () => {
    for (let length = MIN_LENGTH; length <= MAX_LENGTH; length++) {
        const cipher = randomB64(length);
        const salt = crypto.getRandomValues(new Uint8Array(16));

        const mixed = CryptoModule.sprinkleSaltIntoCipher(cipher, salt);
        assert.equal(mixed.length, length + 24, `length ${length}: output length`);

        const extracted = CryptoModule.extractSaltAndCipher(mixed);
        assert.equal(extracted.cleanCipher, cipher, `length ${length}: ciphertext`);
        assert.deepEqual([...extracted.salt], [...salt], `length ${length}: salt`);
    }
});

test('salt interleaving round-trips real padded ciphertext of every message size', () => {
    // Real ciphertext is padded base64, so its length is a multiple of 4 and may end in '='.
    for (let messageBytes = 1; messageBytes <= 600; messageBytes++) {
        const raw = crypto.getRandomValues(new Uint8Array(12 + messageBytes + 16));
        const cipher = btoa(String.fromCharCode(...raw));
        const salt = crypto.getRandomValues(new Uint8Array(16));

        const extracted = CryptoModule.extractSaltAndCipher(CryptoModule.sprinkleSaltIntoCipher(cipher, salt));
        assert.equal(extracted.cleanCipher, cipher, `${messageBytes}-byte message: ciphertext`);
        assert.deepEqual([...extracted.salt], [...salt], `${messageBytes}-byte message: salt`);
    }
});

test('salt characters sit at every fifth position starting from the third', () => {
    const cipher = 'c'.repeat(400);
    const salt = new Uint8Array(16).fill(255); // base64 "/////////////////////w=="
    const mixed = CryptoModule.sprinkleSaltIntoCipher(cipher, salt);
    const saltPositions = [...mixed].map((ch, i) => (ch === 'c' ? -1 : i)).filter(i => i >= 0);
    assert.deepEqual(saltPositions, Array.from({ length: 24 }, (_, k) => 2 + 5 * k));
});
