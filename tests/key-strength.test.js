// Key strength rating (v1.2 item 2.1). Length decides; predictable parts do not count.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './helpers/browser-env.js';
import { ValidationModule } from '../js/modules/validation.js';
import { WizardModule } from '../js/modules/wizard.js';

const level = key => ValidationModule.calculateKeyStrength(key).level;
const LEVELS = ['none', 'weak', 'moderate', 'strong'];
const atLeast = (actual, minimum) => LEVELS.indexOf(actual) >= LEVELS.indexOf(minimum);

test('acceptance: common passwords are weak', () => {
    for (const key of ['password123', 'Summer2024!', 'qwerty12345']) {
        assert.equal(level(key), 'weak', key);
    }
});

test('acceptance: a four-word passphrase is at least moderate', () => {
    assert.ok(atLeast(level('correcthorsebatterystaple'), 'moderate'), level('correcthorsebatterystaple'));
});

test('acceptance: a short key with every kind of character is moderate at most', () => {
    assert.equal(level('Tr0ub4dor&3xx'), 'moderate');
});

test('acceptance: nothing shorter than 16 characters is strong', () => {
    const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*-_+ é日🙂';
    const characters = [...alphabet];
    for (let i = 0; i < 5000; i++) {
        const length = 1 + (i % 15);
        const key = Array.from({ length }, () => characters[Math.floor(Math.random() * characters.length)]).join('');
        assert.notEqual(level(key), 'strong', JSON.stringify(key));
    }
    assert.notEqual(level('x7#Kp2!qLm9$Zr4'), 'strong', '15 random characters');
    assert.equal(level('x7#Kp2!qLm9$Zr4w'), 'strong', '16 random characters');
});

test('acceptance: a 32-character key from the Key Exchange wizard is strong', () => {
    const wizard = new WizardModule({ i18nStrings: {} });
    for (let i = 0; i < 500; i++) {
        const key = wizard.generateStrongKey(32);
        assert.equal(key.length, 32);
        assert.equal(level(key), 'strong', key);
    }
});

test('the result carries a stable identifier, not a label', () => {
    assert.deepEqual(ValidationModule.calculateKeyStrength(''), { level: 'none', effectiveLength: 0, percent: 0 });
    assert.deepEqual(ValidationModule.calculateKeyStrength(undefined), { level: 'none', effectiveLength: 0, percent: 0 });
    assert.deepEqual(ValidationModule.calculateKeyStrength('abc'), { level: 'weak', effectiveLength: 3, percent: 25 });
    assert.deepEqual(ValidationModule.calculateKeyStrength('Tr0ub4dor&3xx'), { level: 'moderate', effectiveLength: 13, percent: 60 });
    assert.deepEqual(ValidationModule.calculateKeyStrength('correcthorsebatterystaple'), { level: 'strong', effectiveLength: 25, percent: 100 });
    for (const key of ['', 'a', 'password123', 'Tr0ub4dor&3xx', 'x'.repeat(40), 'x7#Kp2!qLm9$Zr4w']) {
        assert.ok(LEVELS.includes(level(key)), key);
    }
});

test('length decides: the same kind of key gets stronger as it gets longer', () => {
    const letters = 'kzqvhwtbyplmdfgxcrnsjeaoiu';
    assert.equal(level(letters.slice(0, 8)), 'weak');
    assert.equal(level(letters.slice(0, 11)), 'weak');
    assert.equal(level(letters.slice(0, 12)), 'moderate');
    assert.equal(level(letters.slice(0, 19)), 'moderate');
    assert.equal(level(letters.slice(0, 20)), 'strong');
    // Three kinds of character lower each bar a little, and no more.
    assert.equal(level('kZ7qvhwtb'), 'weak');
    assert.equal(level('kZ7qvhwtby'), 'moderate');
    assert.equal(level('kZ7qvhwtbyplmdf'), 'moderate', '15 characters');
    assert.equal(level('kZ7qvhwtbyplmdfg'), 'strong', '16 characters');
});

test('the four penalties are kept: predictable parts count as one character', () => {
    const length = key => ValidationModule.effectiveKeyLength(key);
    assert.equal(length('kzqvhwtbyplm'), 12, 'nothing predictable');
    assert.equal(length('passwordkzqv'), 5, 'common word');
    assert.equal(length('PASSWORDkzqv'), 5, 'common word in capitals');
    assert.equal(length('kzqvqwertybm'), 7, 'keyboard run');
    assert.equal(length('kzqvytrewqbm'), 7, 'keyboard run backwards');
    assert.equal(length('kzqv1987bmhw'), 9, 'year');
    assert.equal(length('kzqvaaaaaabm'), 7, 'repeated character');
    assert.equal(length('abababababababab'), 3, 'a repeated pair: the pair, then one character for all the repeats');
    assert.equal(length('kzqvkzqvkzqv'), 5, 'a repeated sequence: the sequence, then one character');
    assert.equal(length('kzqvhwtbkzqv'), 9, 'a sequence that comes back later counts as one character too');
    assert.equal(length('kzkzkzkzhwhwhwhw'), 6, 'two repeated pairs');
    assert.equal(length('Kz7!qvKz7!qvKz7!'), 7, 'a repeat that stops part-way');
    assert.equal(length('kzqvhw-kzq-hwt'), 14, 'repeats of fewer than 4 characters are left alone');
    assert.equal(length('abcdeacebdadbecaedcb'), 15, 'five distinct characters count for 15 at most, whatever the length');
    assert.equal(length('aaaaaaaaaaaaaaaaaaaaaaaa'), 1);
    assert.equal(length('passwordpasswordpassword'), 1);

    // The same penalties decide real cases.
    assert.equal(level('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'), 'weak', '32 times the same character');
    assert.equal(level('abcabcabcabcabcabcabcabc'), 'weak', 'three characters repeated');
    assert.equal(level('password-password-password'), 'weak');
    assert.equal(level('qwertyqwertyqwerty12345'), 'weak');
    assert.equal(level('Password1!'), 'weak');
    assert.equal(level('iloveyou2024'), 'weak');
    assert.equal(level('MyDogRex2019!'), 'moderate', 'the year counts once; the rest is long enough to be moderate');
});

// Added at the owner's request after the Phase 2 review.
test('acceptance: a repeated sequence is never strong, however long the key', () => {
    for (const key of ['iloveyouiloveyouiloveyou', 'abcabcabcabcabcabcabc', 'letmeinletmeinletmein']) {
        assert.notEqual(level(key), 'strong', key);
        assert.equal(level(key), 'weak', key);
    }
    // The same with nothing else wrong with the repeated part: no common word, every kind of character.
    assert.equal(level('Kz7!qv'), 'weak');
    for (const key of ['Kz7!qvKz7!qvKz7!qv', 'Kz7!qv'.repeat(6), 'xK7!'.repeat(8), 'kzqvhwtb'.repeat(4), 'ab'.repeat(20), 'Aa1!'.repeat(64)]) {
        assert.equal(level(key), 'weak', key);
    }
    assert.notEqual(level('kzqvhwtb-kzqvhwtb-kzqvhwtb'), 'strong', 'a repeated word with separators');
    // A very long key is still examined, and quickly.
    assert.equal(level('Kz7!qv'.repeat(200)), 'weak', '1,200 characters of one pattern');
    assert.equal(level('Kz7!qvhw'.repeat(40)), 'weak', '320 characters of one pattern');
    const pasted = Array.from({ length: 200000 }, (_, i) => 'abc'[(i * 7 + (i >> 3)) % 3]).join('');
    const started = performance.now();
    ValidationModule.calculateKeyStrength(pasted);
    assert.ok(performance.now() - started < 500, 'a 200,000-character paste is rated without freezing the page');
});

test('a key that merely contains a doubled letter or syllable is not marked down much', () => {
    assert.equal(ValidationModule.effectiveKeyLength('balloon-coffee-banana'), 21, 'doubled letters and the "an" of "banana" are too short to count as repeats');
    assert.equal(level('correcthorsebatterystaple'), 'strong');
    assert.equal(level('The cat sat on 9 mats!'), 'strong', 'the example from the Help page');
});

test('long keys are not sunk by one predictable part', () => {
    assert.equal(level('kzqv-summer-hwtb-yplm-dfgx'), 'strong', 'a common word inside a 26-character key');
    assert.equal(level('x7#Kp2!qLm9$Zr4w1987bN5&'), 'strong', 'a year inside a random key');
});
