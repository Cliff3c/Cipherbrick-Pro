// Passphrase generator and its word list (v1.2 item 2.4).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import './helpers/browser-env.js';
import { read } from './helpers/repo.js';
import { WORDS } from '../js/modules/wordlist.js';
import { generatePassphrase, PASSPHRASE_WORDS } from '../js/modules/random.js';
import { ValidationModule } from '../js/modules/validation.js';

const level = key => ValidationModule.calculateKeyStrength(key).level;

test('the word list is the EFF large list, unmodified', () => {
    assert.equal(WORDS.length, 7776);
    assert.equal(new Set(WORDS).size, 7776, 'no duplicates');
    // The original file numbers each word with five dice (11111 to 66666), a tab, the word.
    // Rebuilding it from the bundled words must give the published file exactly.
    const dice = index => index.toString(6).padStart(5, '0').replace(/./g, digit => Number(digit) + 1);
    const original = WORDS.map((word, index) => `${dice(index)}\t${word}\n`).join('');
    assert.equal(createHash('sha256').update(original).digest('hex'),
        'addd35536511597a02fa0a9ff1e5284677b8883b83e986e43f15a3db996b903e',
        'SHA-256 of https://www.eff.org/files/2016/07/18/eff_large_wordlist.txt');
});

test('the word list is credited as the owner specified, in the file and in the README', () => {
    const LIST = 'https://www.eff.org/files/2016/07/18/eff_large_wordlist.txt';
    const LICENCE = 'https://creativecommons.org/licenses/by/3.0/us/';
    const source = read('js/modules/wordlist.js');
    assert.ok(source.includes('EFF Large Wordlist, by Joseph Bonneau and EFF, CC BY 3.0 US'));
    assert.ok(source.includes(LIST) && source.includes(LICENCE));

    const readme = read('README.md');
    assert.ok(readme.includes(`[EFF Large Wordlist](${LIST}), by Joseph Bonneau and EFF, [CC BY 3.0 US](${LICENCE})`));
});

// The owner's requirement: lowercase words joined by single hyphens, with no spaces,
// because iOS rewrites double spaces and double hyphens.
test('passphrase format: six lowercase words, five single hyphens, nothing else', async () => {
    for (let i = 0; i < 3000; i++) {
        const passphrase = await generatePassphrase();
        assert.match(passphrase, /^[a-z]+(-[a-z]+){5}$/, passphrase);
        const words = passphrase.split('-');
        assert.equal(words.length, 6, passphrase);
        for (const word of words) assert.ok(WORDS.includes(word), `"${word}" in "${passphrase}"`);
    }
    assert.match(await generatePassphrase(3), /^[a-z]+(-[a-z]+){2}$/);
});

// The list is bundled unmodified, and four of its words contain a hyphen. The generator
// draws again when it picks one, so a hyphen in a passphrase is always a separator.
test('words that contain a hyphen are never used', async () => {
    const hyphenated = WORDS.filter(word => word.includes('-'));
    assert.deepEqual(hyphenated, ['drop-down', 'felt-tip', 't-shirt', 'yo-yo']);
    assert.ok(WORDS.every(word => /^[a-z]+(-[a-z]+)?$/.test(word)), 'every list word is lowercase letters, with at most one hyphen inside');

    // Force the unlucky draws: the picker is made to land on each hyphenated word first.
    const indexes = hyphenated.map(word => WORDS.indexOf(word));
    const real = crypto.getRandomValues;
    const queue = [...indexes, WORDS.indexOf('abacus'), indexes[0], WORDS.indexOf('zoom')];
    crypto.getRandomValues = array => { array[0] = queue.shift(); return array; };   // an index below 7,776 is used as it is
    try {
        assert.equal(await generatePassphrase(2), 'abacus-zoom');
        assert.equal(queue.length, 0, 'every hyphenated word was drawn and thrown away');
    } finally {
        crypto.getRandomValues = real;
    }

    // Stated strength: 7,772 usable words, six independent choices.
    const usable = WORDS.length - hyphenated.length;
    assert.equal(usable, 7772);
    assert.ok(Math.abs(6 * Math.log2(usable) - 77.54) < 0.01, `${(6 * Math.log2(usable)).toFixed(3)} bits`);
    const source = read('js/modules/random.js');
    assert.match(source, /7,772 equally likely words/);
    assert.match(source, /6 x log2\(7772\) = 77\.5 bits/);
});

test('every word can come out, and passphrases differ', async () => {
    const seen = new Set();
    const passphrases = new Set();
    for (let i = 0; i < 400; i++) {
        const passphrase = await generatePassphrase();
        passphrases.add(passphrase);
        for (const word of passphrase.split('-')) seen.add(word);
    }
    assert.equal(passphrases.size, 400);
    assert.ok(seen.size > 1500, `2,400 draws from 7,772 words should give about 2,070 different words, saw ${seen.size}`);
    assert.ok(![...seen].some(word => ['drop', 'down', 'felt', 'tip', 'shirt', 'yo'].includes(word) && !WORDS.includes(word)), 'no pieces of hyphenated words');
});

test('acceptance: a generated six-word passphrase is strong', async () => {
    for (let i = 0; i < 500; i++) {
        const passphrase = await generatePassphrase();
        assert.equal(level(passphrase), 'strong', passphrase);
    }
});

// The sample above cannot show the unlucky cases, so these are checked directly.
test('acceptance: the least favourable passphrases are still strong', () => {
    const byLength = [...WORDS].sort((a, b) => a.length - b.length);
    assert.equal(byLength[0].length, 3, 'the shortest words have 3 letters');
    const shortest = byLength.slice(0, 6);
    assert.equal(level(shortest.join('-')), 'strong', `six of the shortest words: ${shortest.join('-')}`);

    // 13 list words are marked down by the strength meter on their own: 12 contain a word it
    // treats as common (and then count as one character), and "alfalfa" repeats itself.
    const discounted = WORDS.filter(word => ValidationModule.effectiveKeyLength(word) < Math.min(word.length, new Set(word).size * 3));
    assert.equal(discounted.length, 13, discounted.join(' '));
    for (const word of discounted) {
        const passphrase = [word, ...shortest.slice(0, 5)].join('-');
        assert.equal(level(passphrase), 'strong', `one discounted word with five of the shortest: ${passphrase}`);
    }

    // The same word drawn twice is a repeat, and is marked down like any other. With the
    // list's shortest words that is the one way to fall below Strong; the chance of any
    // six-word draw doing so was 0 in 300,000 when this test was written.
    assert.equal(level('aim-aim-aim-aim-aim-aim'), 'weak');
});
