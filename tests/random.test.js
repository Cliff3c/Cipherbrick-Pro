// Shared random helpers (v1.2 item 2.2): every choice must be unbiased.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './helpers/browser-env.js';
import { read } from './helpers/repo.js';
import { randomIndex, randomPick, shuffled, generateRandomString, generateStrongKey } from '../js/modules/random.js';
import { WizardModule } from '../js/modules/wizard.js';

// Runs fn with crypto.getRandomValues replaced by a fixed list of 32-bit values.
function withRandomValues(values, fn) {
    const queue = [...values];
    const real = crypto.getRandomValues;
    crypto.getRandomValues = array => {
        assert.ok(array instanceof Uint32Array && array.length === 1, 'one 32-bit value per draw');
        assert.ok(queue.length > 0, 'ran out of prepared random values');
        array[0] = queue.shift();
        return array;
    };
    try { return fn(); } finally { crypto.getRandomValues = real; }
}

test('randomIndex rejects the values that would favour the first options', () => {
    // For 62 options, 2^32 = 62 * 69273666 + 4: the top 4 values must be thrown away.
    const limit = 2 ** 32 - 4;
    assert.equal(withRandomValues([limit, 7], () => randomIndex(62)), 7, 'the first value over the limit is drawn again');
    assert.equal(withRandomValues([2 ** 32 - 1, limit + 1, limit, 61], () => randomIndex(62)), 61);
    assert.equal(withRandomValues([limit - 1], () => randomIndex(62)), 61, 'the last value under the limit is used');
    assert.equal(withRandomValues([0], () => randomIndex(62)), 0);
    // A power of two divides 2^32 exactly: nothing is rejected.
    assert.equal(withRandomValues([2 ** 32 - 1], () => randomIndex(64)), 63);
    assert.equal(withRandomValues([123456], () => randomIndex(1)), 0);
});

test('randomIndex refuses a count it cannot serve', () => {
    for (const count of [0, -1, 1.5, NaN, 2 ** 32 + 1, '62']) {
        assert.throws(() => randomIndex(count), RangeError, String(count));
    }
});

test('randomIndex covers the whole range about evenly', () => {
    for (const count of [2, 11, 62, 73, 7776]) {
        const draws = count * 400;
        const seen = new Array(count).fill(0);
        for (let i = 0; i < draws; i++) {
            const index = randomIndex(count);
            assert.ok(Number.isInteger(index) && index >= 0 && index < count);
            seen[index]++;
        }
        // Expected 400 per option; the standard deviation is about 20, so 250 to 550 is over 7 deviations wide.
        assert.ok(Math.min(...seen) > 250 && Math.max(...seen) < 550, `count ${count}: ${Math.min(...seen)} to ${Math.max(...seen)}`);
    }
});

test('randomPick and shuffled', () => {
    assert.ok('abc'.includes(randomPick('abc')));
    assert.ok([1, 2, 3].includes(randomPick([1, 2, 3])));
    const items = Array.from({ length: 50 }, (_, i) => i);
    const result = shuffled(items);
    assert.deepEqual([...result].sort((a, b) => a - b), items, 'same items');
    assert.deepEqual(items, Array.from({ length: 50 }, (_, i) => i), 'the input is not changed');
    // Each of 3 items lands in each position about a third of the time.
    const first = { a: 0, b: 0, c: 0 };
    for (let i = 0; i < 6000; i++) first[shuffled(['a', 'b', 'c'])[0]]++;
    for (const count of Object.values(first)) assert.ok(count > 1700 && count < 2300, JSON.stringify(first));
});

test('generateRandomString: letters and digits only, all of them reachable', () => {
    const seen = new Set();
    for (let i = 0; i < 200; i++) {
        const text = generateRandomString(16);
        assert.match(text, /^[A-Za-z0-9]{16}$/);
        for (const character of text) seen.add(character);
    }
    assert.equal(seen.size, 62);
    assert.equal(generateRandomString(0), '');
});

test('generateStrongKey: the requested length with every kind of character', () => {
    const seen = new Set();
    for (let i = 0; i < 300; i++) {
        const key = generateStrongKey(32);
        assert.match(key, /^[A-Za-z0-9!@#$%^&*\-_+]{32}$/);
        assert.match(key, /[a-z]/);
        assert.match(key, /[A-Z]/);
        assert.match(key, /[0-9]/);
        assert.match(key, /[!@#$%^&*\-_+]/);
        for (const character of key) seen.add(character);
    }
    assert.equal(seen.size, 73, 'every character of the alphabet appears');
    assert.equal(generateStrongKey(4).length, 4);
    assert.throws(() => generateStrongKey(3), RangeError);
});

test('the Key Exchange wizard uses the shared helpers and produces the same kind of key and salt as before', () => {
    const wizard = new WizardModule({ i18nStrings: {} });
    assert.match(wizard.generateStrongKey(32), /^[A-Za-z0-9!@#$%^&*\-_+]{32}$/);
    assert.match(wizard.generateRandomString(16), /^[A-Za-z0-9]{16}$/);
});

test('no module reduces random bytes with "%" outside random.js', () => {
    // The biased helpers removed in 2.2 looked like: cs[rnd[i] % cs.length]
    for (const file of ['app.js', 'wizard.js', 'hardwarekey.js', 'keyexchange.js', 'crypto.js']) {
        const source = read(`js/modules/${file}`);
        assert.doesNotMatch(source, /_randSalt|_randBytesB64/, `${file} still has a removed helper`);
        assert.doesNotMatch(source, /\]\s*%\s*\w+\.length/, `${file} picks with "%"`);
    }
});
