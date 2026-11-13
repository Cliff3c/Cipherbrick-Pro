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
test('passphrase format: lowercase words, single hyphens, nothing else', async () => {
    // Every list word is lowercase letters, and four of them have one hyphen inside
    // ("t-shirt"). None starts or ends with a hyphen, so joining can never make "--".
    for (const word of WORDS) {
        assert.match(word, /^[a-z]+(-[a-z]+)?$/, word);
    }
    for (let i = 0; i < 2000; i++) {
        const passphrase = await generatePassphrase();
        assert.match(passphrase, /^[a-z]+(-[a-z]+)+$/, passphrase);
        assert.ok(!passphrase.includes('--'), `double hyphen in ${passphrase}`);
        assert.ok(!/\s/.test(passphrase), `whitespace in ${passphrase}`);
        assert.equal(passphrase, passphrase.toLowerCase());
        assert.equal(passphrase, passphrase.trim());
        assert.ok(!passphrase.startsWith('-') && !passphrase.endsWith('-'));
    }
    // The unluckiest draw for hyphens: six of the words that contain one.
    const worst = ['t-shirt', 'yo-yo', 'drop-down', 'felt-tip', 't-shirt', 'yo-yo'].join('-');
    assert.match(worst, /^[a-z]+(-[a-z]+)+$/);
    assert.ok(!worst.includes('--'));
});

test('a generated passphrase is six words from the list, joined by hyphens', async () => {
    assert.equal(PASSPHRASE_WORDS, 6);
    const hyphenated = WORDS.filter(word => word.includes('-'));
    assert.deepEqual(hyphenated, ['drop-down', 'felt-tip', 't-shirt', 'yo-yo'], 'the only list words that contain a hyphen');
    for (let i = 0; i < 300; i++) {
        const passphrase = await generatePassphrase();
        assert.match(passphrase, /^[a-z]+(-[a-z]+){5,}$/);
        // Take the words back out, allowing for the four hyphenated ones.
        let rest = `${passphrase}-`;
        let count = 0;
        while (rest) {
            const word = [...hyphenated, rest.slice(0, rest.indexOf('-'))].find(candidate => rest.startsWith(`${candidate}-`));
            assert.ok(WORDS.includes(word), `"${word}" in "${passphrase}"`);
            rest = rest.slice(word.length + 1);
            count++;
        }
        assert.equal(count, 6, passphrase);
    }
    assert.equal((await generatePassphrase(3)).split('-').length >= 3, true);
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
    assert.ok(seen.size > 1500, `2,400 draws from 7,776 words should give about 2,070 different words, saw ${seen.size}`);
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
