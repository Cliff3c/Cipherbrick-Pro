// Phase 1 of v1.2: strings that people copy and paste must survive what phones do to
// them. iOS "Math Results" treats text ending in "=" as arithmetic and can append an
// answer, so v1.2 stops writing "=" padding where it can and reads damaged text leniently.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { env } from './helpers/browser-env.js';
import { activateHardwareKey, makeWizard, generateWizardKeys, createShareString, openShareString, b64ToBytes, waitUntil } from './helpers/harness.js';
import { vectors } from './helpers/vectors.js';
import * as current from './helpers/current-modules.js';
import { stripPadding, base64Candidates, base64ToBytes } from '../js/modules/base64.js';
import { QRModule } from '../js/modules/qr.js';

const { hardwareKey: hkVectors, keyShare } = vectors;
// Message lengths 1..12 make the outer base64 end in every possible way (0, 1 or 2 "=" before v1.2).
const MESSAGES = Array.from({ length: 12 }, (_, i) => 'm'.repeat(i + 1));

const padded = text => text + '='.repeat((4 - text.length % 4) % 4);

test('stripPadding removes only trailing "="', () => {
    assert.equal(stripPadding('QQ=='), 'QQ');
    assert.equal(stripPadding('QUI='), 'QUI');
    assert.equal(stripPadding('QUJD'), 'QUJD');
    assert.equal(stripPadding(''), '');
});

test('review fact: atob accepts base64 without padding', () => {
    assert.equal(atob('QQ'), 'A');
    assert.equal(atob('QUI'), 'AB');
    assert.equal(atob('QUJD'), 'ABC');
});

// The envelope is JSON made only of ASCII letters, digits, base64 text and {}":,
// "+" and "/" are base64 digits 62 and 63. In base64 of ASCII text only the last digit of
// each group of four can reach 62 or 63, and only for the bytes ">", "?", "~" and DEL.
test('review fact: the outer base64 of CBHK1 and CBKS1 never contains "+" or "/"', async () => {
    const envelopeCharacters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/={}":,';
    for (const character of envelopeCharacters) {
        const code = character.charCodeAt(0);
        assert.ok(code < 128 && (code & 63) < 62, `"${character}" could produce "+" or "/"`);
    }

    const alice = await activateHardwareKey(current, crypto.getRandomValues(new Uint8Array(32)));
    const bob = await activateHardwareKey(current, crypto.getRandomValues(new Uint8Array(32)));
    const bobPublic = await bob.getPublicKey();
    for (let i = 0; i < 40; i++) {
        const payload = await alice.encryptMessage(bobPublic, 'x'.repeat(i * 7 + 1));
        assert.match(payload, /^CBHK1:[A-Za-z0-9]+$/);
    }
    const sender = await makeWizard(current, await generateWizardKeys(current));
    for (let i = 0; i < 20; i++) {
        const { shareString } = await createShareString(sender, keyShare.recipient.publicKey);
        assert.match(shareString, /^CBKS1:[A-Za-z0-9]+$/);
    }
});

test('1.1 CBHK1 output has no "=" padding, whatever the message length', async () => {
    const alice = await activateHardwareKey(current, b64ToBytes(hkVectors.sender.prfOutput));
    const bob = await activateHardwareKey(current, b64ToBytes(hkVectors.recipient.prfOutput));
    const lengthsSeen = new Set();
    for (const message of MESSAGES) {
        const payload = await alice.encryptMessage(hkVectors.recipient.publicKey, message);
        assert.ok(!payload.includes('='), 'no padding');
        lengthsSeen.add(payload.slice(6).length % 4);
        assert.equal((await bob.decryptMessage(payload)).plaintext, message, 'unpadded');
        assert.equal((await bob.decryptMessage('CBHK1:' + padded(payload.slice(6)))).plaintext, message, 'padded, as v1.1 wrote it');
    }
    assert.deepEqual([...lengthsSeen].sort(), [0, 2, 3], 'covered payloads that v1.1 would have padded with 0, 2 and 1 "="');
});

test('1.1 the envelope inside CBHK1 is unchanged (label, version, padded inner fields)', async () => {
    const alice = await activateHardwareKey(current, b64ToBytes(hkVectors.sender.prfOutput));
    const payload = await alice.encryptMessage(hkVectors.recipient.publicKey, 'hello');
    const envelope = JSON.parse(atob(payload.slice(6)));
    assert.deepEqual(Object.keys(envelope), ['version', 'senderPublicKey', 'encrypted']);
    assert.equal(envelope.version, 'CBHK1');
    assert.equal(envelope.senderPublicKey, hkVectors.sender.publicKey);
    assert.equal(envelope.encrypted.length % 4, 0, 'inner ciphertext keeps its padding');
});

test('1.1 CBKS1 output has no "=" padding and opens padded or unpadded', async () => {
    const recipient = await makeWizard(current, keyShare.recipient);
    const lengthsSeen = new Set();
    // The envelope length depends on the sender's public key format: raw (88 characters) or SPKI (124).
    for (const format of ['raw', 'spki']) {
        const keys = await generateWizardKeys(current);
        if (format === 'spki') {
            const keyx = new current.KeyExchangeModule({});
            keys.publicKey = await keyx.exportPublicKeySpki(await keyx.importPublicKeyAuto(keys.publicKey));
        }
        const sender = await makeWizard(current, keys);
        const { shareString, key, salt } = await createShareString(sender, keyShare.recipient.publicKey);
        assert.ok(!shareString.includes('='), 'no padding');
        lengthsSeen.add(shareString.slice(6).length % 4);
        assert.deepEqual(await openShareString(recipient, shareString), { key, salt }, 'unpadded');
        assert.deepEqual(await openShareString(recipient, 'CBKS1:' + padded(shareString.slice(6))), { key, salt }, 'padded');

        const envelope = JSON.parse(atob(shareString.slice(6)));
        assert.deepEqual(Object.keys(envelope), ['version', 'senderPublicKey', 'encrypted']);
        assert.equal(envelope.version, 'CBKS1');
    }
    assert.ok(lengthsSeen.size >= 1);
});

test('1.1 frozen v1.1 strings (padded) still open', async () => {
    const bob = await activateHardwareKey(current, b64ToBytes(hkVectors.recipient.prfOutput));
    for (const vector of hkVectors.messages) {
        assert.equal((await bob.decryptMessage(vector.payload)).plaintext, vector.plaintext);
    }
    const recipient = await makeWizard(current, keyShare.recipient);
    assert.deepEqual(await openShareString(recipient, keyShare.shareString), { key: keyShare.key, salt: keyShare.salt });
});

// ── 1.2 Lenient reading of CBHK1 and CBKS1 ──────────────────────────────────

test('1.2 base64Candidates: the readings of a pasted string', () => {
    assert.deepEqual(base64Candidates('QUJD'), ['QUJD']);
    assert.deepEqual(base64Candidates('  QUI=\n'), ['QUI']);
    assert.deepEqual(base64Candidates('QUI= 0 in'), ['QUI']);
    assert.deepEqual(base64Candidates('QUI=0 in'), ['QUI']);
    assert.deepEqual(base64Candidates('QQ==garbage=='), ['QQ']);
    assert.deepEqual(base64Candidates('QUJD 0 in'), ['QUJD', 'QUJD0in'], 'added text or a wrapped line: both readings');
    assert.deepEqual(base64Candidates('QUJD\nREVG\n'), ['QUJD', 'QUJDREVG']);
    assert.deepEqual(base64Candidates('QUJD\r\n  REVG=='), ['QUJD', 'QUJDREVG']);
    assert.deepEqual(base64Candidates(''), ['']);
    assert.deepEqual(base64Candidates('=='), ['']);
    assert.deepEqual(base64Candidates('?!'), ['']);
});

test('1.2 base64ToBytes reads padded and unpadded text and rejects impossible lengths', () => {
    assert.deepEqual([...base64ToBytes('QUI=')], [65, 66]);
    assert.deepEqual([...base64ToBytes('QUI')], [65, 66]);
    assert.deepEqual([...base64ToBytes('QQ')], [65]);
    assert.deepEqual([...base64ToBytes('')], []);
    assert.throws(() => base64ToBytes('QUJDR'), 'a single leftover character cannot be base64');
    assert.throws(() => base64ToBytes('QU JD'), 'whitespace is the caller\'s job');
});

// Everything a phone or a messaging app is known or likely to do to a pasted string.
// `text` is a complete string; each entry returns a damaged copy that must still be read.
const DAMAGE = {
    'iOS Math Results after "=" ("= 0 in")': text => `${padded(text.slice(6)).replace(/=*$/, '=')} 0 in`,
    'iOS Math Results with no space ("=0 in")': text => `${padded(text.slice(6)).replace(/=*$/, '=')}0 in`,
    'trailing newline': text => `${text.slice(6)}\n`,
    'trailing CRLF': text => `${text.slice(6)}\r\n`,
    'trailing spaces': text => `${text.slice(6)}   `,
    'leading and trailing whitespace': text => `${text.slice(6)} \t\n`,
    'text added after a space': text => `${stripPadding(text.slice(6))} 0 in`,
    'padding then a sentence': text => `${padded(text.slice(6))} sent from my phone`,
    'wrapped at 76 characters': text => text.slice(6).match(/.{1,76}/g).join('\n'),
    'wrapped with CRLF and indentation': text => text.slice(6).match(/.{1,64}/g).join('\r\n  '),
};
// The damage functions work on the part after the 6-character label; put a label back.
const damaged = (text, damage, label = text.slice(0, 6)) => label + damage(text);

test('1.2 CBHK1 strings survive paste damage', async () => {
    const alice = await activateHardwareKey(current, b64ToBytes(hkVectors.sender.prfOutput));
    const bob = await activateHardwareKey(current, b64ToBytes(hkVectors.recipient.prfOutput));
    // Frozen v1.1 payloads (0, 1 and 2 "=") and fresh unpadded ones.
    const cases = hkVectors.messages.map(vector => ({ payload: vector.payload, plaintext: vector.plaintext }));
    for (const plaintext of ['a', 'Meet at 0900.', 'Привет 你好 🔐', 'x'.repeat(500)]) {
        cases.push({ payload: await alice.encryptMessage(hkVectors.recipient.publicKey, plaintext), plaintext });
    }
    for (const { payload, plaintext } of cases) {
        for (const [name, damage] of Object.entries(DAMAGE)) {
            const result = await bob.decryptMessage(damaged(payload, damage));
            assert.equal(result.plaintext, plaintext, name);
            assert.equal(result.senderPublicKey, hkVectors.sender.publicKey, name);
        }
        assert.equal((await bob.decryptMessage(`  ${payload}  `)).plaintext, plaintext, 'whitespace before the label');
        assert.equal((await bob.decryptMessage(damaged(payload, DAMAGE['trailing newline'], 'cbhk1:'))).plaintext, plaintext, 'lowercase label');
        assert.equal((await bob.decryptMessage(damaged(payload, DAMAGE['trailing newline'], 'Cbhk1:'))).plaintext, plaintext, 'capitalised label');
    }
});

test('1.2 the exact string from the bug report is read', async () => {
    const bob = await activateHardwareKey(current, b64ToBytes(hkVectors.recipient.prfOutput));
    const vector = hkVectors.messages.find(message => message.payload.endsWith('In0='));
    assert.ok(vector, 'a frozen payload ends in "In0="');
    assert.equal((await bob.decryptMessage(`${vector.payload} 0 in`)).plaintext, vector.plaintext);
    assert.equal((await bob.decryptMessage(`${vector.payload}0 in`)).plaintext, vector.plaintext);
});

test('1.2 CBKS1 share strings survive paste damage', async () => {
    const recipient = await makeWizard(current, keyShare.recipient);
    const sender = await makeWizard(current, await generateWizardKeys(current));
    const fresh = await createShareString(sender, keyShare.recipient.publicKey);
    const cases = [
        { shareString: keyShare.shareString, expected: { key: keyShare.key, salt: keyShare.salt } },   // frozen v1.1
        { shareString: fresh.shareString, expected: { key: fresh.key, salt: fresh.salt } },
    ];
    for (const { shareString, expected } of cases) {
        for (const [name, damage] of Object.entries(DAMAGE)) {
            assert.deepEqual(await openShareString(recipient, damaged(shareString, damage)), expected, name);
        }
        assert.deepEqual(await openShareString(recipient, `\n ${shareString}\n`), expected, 'whitespace before the label');
        assert.deepEqual(await openShareString(recipient, damaged(shareString, DAMAGE['trailing spaces'], 'cbks1:')), expected, 'lowercase label');
    }
});

test('1.2 leniency does not accept damaged or foreign data', async () => {
    const bob = await activateHardwareKey(current, b64ToBytes(hkVectors.recipient.prfOutput));
    const payload = hkVectors.messages[0].payload;
    const invalid = [
        '', 'CBHK1:', 'CBHK1: ', 'CBHK1:=', 'CBHK1:====', 'CBHK1:not base64 at all', 'CBHK2:' + payload.slice(6),
        payload.slice(0, 80),                       // truncated
        payload.slice(0, 6) + payload.slice(7),     // one character lost
        'CBHK1:' + btoa('null'), 'CBHK1:' + btoa('{}'), 'CBHK1:' + btoa('{"version":"CBHK1"}'),
        keyShare.shareString,                       // a CBKS1 string is not a CBHK1 payload
        'CBHK1:' + keyShare.shareString.slice(6),   // nor is its body under the other label
    ];
    for (const text of invalid) {
        await assert.rejects(bob.decryptMessage(text), /hk_invalid_payload/, JSON.stringify(text.slice(0, 40)));
    }

    const recipient = await makeWizard(current, keyShare.recipient);
    for (const text of ['CBKS1:', 'CBKS1:====', 'CBKS1:' + btoa('null'), 'CBKS1:' + btoa('{}'), keyShare.shareString.slice(0, 60), payload]) {
        await assert.rejects(openShareString(recipient, text), /Invalid share string format/, JSON.stringify(text.slice(0, 40)));
    }
});

// ── 1.3 Standard-mode password messages ─────────────────────────────────────

// Applies one kind of damage to a password-mode ciphertext, with or without its CB2: marker.
function damagedCiphertext(ciphertext, damage) {
    const marker = ciphertext.match(/^CB\d+:/i)?.[0] ?? '';
    return marker + damage('.'.repeat(6) + ciphertext.slice(marker.length));   // the damage functions skip a 6-character label
}

test('1.3 Standard-mode output has no "=" padding, whatever the message length', async () => {
    const lengthsSeen = new Set();
    for (const message of MESSAGES.slice(0, 6)) {
        const ciphertext = await current.CryptoModule.encrypt('key', 'salt', message, false);
        assert.match(ciphertext, /^CB2:[A-Za-z0-9+/]+$/, 'marker, then base64 with no padding');
        lengthsSeen.add(ciphertext.slice(4).length % 4);
        assert.equal(await current.CryptoModule.decrypt('key', 'salt', ciphertext, false), message, 'unpadded');
        assert.equal(await current.CryptoModule.decrypt('key', 'salt', 'CB2:' + padded(ciphertext.slice(4)), false), message, 'padded, as v1.1 wrote it');
    }
    assert.deepEqual([...lengthsSeen].sort(), [0, 2, 3], 'covered bodies that v1.1 would have padded with 0, 2 and 1 "="');
});

test('1.3 Standard-mode messages survive paste damage (frozen legacy and CB2: vectors, and new output)', async () => {
    const cases = vectors.password.filter(v => v.mode === 'standard' && v.name.match(/ascii|unicode|one/));
    assert.equal(cases.length, 6);
    assert.ok(cases.some(v => v.ciphertext.endsWith('=')) && cases.some(v => !v.ciphertext.endsWith('=')), 'padded and unpadded vectors');
    cases.push({ key: 'k', salt: 's', plaintext: 'new output', ciphertext: await current.CryptoModule.encrypt('k', 's', 'new output', false) });

    for (const { key, salt, plaintext, ciphertext } of cases) {
        for (const [name, damage] of Object.entries(DAMAGE)) {
            assert.equal(await current.CryptoModule.decrypt(key, salt, damagedCiphertext(ciphertext, damage), false), plaintext, `${name}: ${ciphertext.slice(0, 12)}…`);
        }
        assert.equal(await current.CryptoModule.decrypt(key, salt, ` \n${ciphertext}\n `, false), plaintext, 'surrounding whitespace');
    }
});

test('1.3 a marker in lowercase or followed by a space is still read', async () => {
    const v = vectors.password.find(v => v.name === 'CB2 standard unicode');
    assert.equal(await current.CryptoModule.decrypt(v.key, v.salt, 'cb2:' + v.ciphertext.slice(4), false), v.plaintext);
    assert.equal(await current.CryptoModule.decrypt(v.key, v.salt, 'CB2: ' + v.ciphertext.slice(4) + ' 0 in', false), v.plaintext);
});

test('1.3 leniency does not weaken authentication', async () => {
    const v = vectors.password.find(v => v.name === 'CB2 standard ascii');
    const body = v.ciphertext.slice(4);
    const flipped = body.slice(0, 20) + (body[20] === 'A' ? 'B' : 'A') + body.slice(21);
    for (const text of ['CB2:' + flipped, 'CB2:' + body.slice(0, -4), 'CB2:' + body.slice(1), 'CB2:', 'CB2:====', 'CB2:' + body + body]) {
        await assert.rejects(current.CryptoModule.decrypt(v.key, v.salt, text, false), undefined, text.slice(0, 30));
    }
    await assert.rejects(current.CryptoModule.decrypt('wrong key', v.salt, v.ciphertext, false));
    await assert.rejects(current.CryptoModule.decrypt(v.key, v.salt, 'CB3:' + body, false), { code: current.CryptoModule.UNSUPPORTED_VERSION });
});

test('1.3 a long Standard-mode message wrapped across lines is still read (as in v1.1)', async () => {
    for (const v of vectors.password.filter(v => v.mode === 'standard' && v.name.endsWith('max'))) {
        for (const name of ['wrapped at 76 characters', 'wrapped with CRLF and indentation']) {
            const wrapped = damagedCiphertext(v.ciphertext, DAMAGE[name]);
            assert.ok(wrapped.split('\n').length > 5, 'the text really is wrapped');
            assert.equal(await current.CryptoModule.decrypt(v.key, v.salt, wrapped, false), v.plaintext, `${v.name}, ${name}`);
        }
    }
});

// ── 1.4 Simple mode: output unchanged, reading more forgiving ───────────────

test('1.4 Simple-mode output is unchanged: padded ciphertext with a padded 24-character salt interleaved', async () => {
    const endings = new Set();
    for (const message of [...MESSAGES.slice(0, 6), 'x'.repeat(200)]) {
        const ciphertext = await current.CryptoModule.encrypt('key', '', message, true);
        const body = ciphertext.slice(4);
        assert.match(ciphertext, /^CB2:[A-Za-z0-9+/=]+$/);
        assert.equal(body.length % 4, 0, 'body length is a multiple of 4');

        const { salt, cleanCipher } = current.CryptoModule.extractSaltAndCipher(body);
        assert.equal(salt.length, 16);
        const messageBytes = new TextEncoder().encode(message).length;
        assert.equal(cleanCipher, padded(stripPadding(cleanCipher)), 'ciphertext keeps its padding');
        assert.equal(cleanCipher.length, Math.ceil((12 + messageBytes + 16) / 3) * 4, 'padded base64 length');
        // The salt (which always ends "==") is interleaved exactly as v1.1 does it.
        const saltBase64 = btoa(String.fromCharCode(...salt));
        assert.equal(body, current.CryptoModule.sprinkleSaltIntoCipher(cleanCipher, salt));
        assert.ok(saltBase64.endsWith('=='));
        endings.add(body.endsWith('='));
        assert.equal(await current.CryptoModule.decrypt('key', '', ciphertext, true), message);
    }
    assert.deepEqual([...endings].sort(), [false, true], 'saw bodies that end in "=" and bodies that do not');
});

test('1.4 Simple-mode messages survive text added at the end', async () => {
    const END_DAMAGE = {
        'trailing newline': text => `${text}\n`,
        'trailing spaces': text => `${text}   `,
        'text added after a space': text => `${text} 0 in`,
        'sentence added after a space': text => `${text} sent from my phone`,
        'surrounding whitespace': text => ` \n${text}\r\n`,
    };
    const cases = vectors.password.filter(v => v.mode === 'simple' && v.name.match(/ascii|unicode|one/));
    assert.equal(cases.length, 6);
    for (const { key, salt, plaintext, ciphertext } of cases) {
        for (const [name, damage] of Object.entries(END_DAMAGE)) {
            assert.equal(await current.CryptoModule.decrypt(key, salt, damage(ciphertext), true), plaintext, `${name}: ${ciphertext.slice(0, 12)}…`);
        }
        if (ciphertext.endsWith('=')) {
            // iOS Math Results with nothing between the "=" and the added text.
            for (const added of ['0', '0 in', '42', '1234', '12345678']) {
                assert.equal(await current.CryptoModule.decrypt(key, salt, ciphertext + added, true), plaintext, `"${added}" added after "=": ${ciphertext.slice(0, 12)}…`);
            }
        }
    }
});

test('1.4 simpleBodyCandidates: one reading unless text follows a final "="', () => {
    const readings = text => current.CryptoModule.simpleBodyCandidates(text);
    const body = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==';   // 64 characters
    assert.deepEqual(readings(body), [body]);
    assert.deepEqual(readings(`${body} 0 in`), [body]);
    assert.deepEqual(readings(`${body}0 in`), [body, `${body}0`]);
    assert.deepEqual(readings(`${body}1234`), [`${body}1234`, body]);
    // A long message has the salt's "==" in the middle and may end without "=": nothing to cut.
    const long = 'A'.repeat(112) + '=' + 'AAAA' + '=' + 'A'.repeat(42);
    assert.equal(long.length % 4, 0);
    assert.deepEqual(readings(long), [long], 'a second reading would cost a second key derivation on every wrong key');
    assert.deepEqual(readings('AAAA\nAAAA'), ['AAAA'], 'no "=" at all: nothing to cut back to');
});

test('1.4 leniency does not weaken authentication in Simple mode', async () => {
    const v = vectors.password.find(v => v.name === 'CB2 simple ascii');
    const body = v.ciphertext.slice(4);
    for (const text of ['CB2:' + body.slice(0, -4), 'CB2:' + body.slice(4), 'CB2:', 'CB2:====', 'CB2:' + body.slice(0, 30) + ' ' + body.slice(30)]) {
        await assert.rejects(current.CryptoModule.decrypt(v.key, v.salt, text, true), undefined, text.slice(0, 30));
    }
    await assert.rejects(current.CryptoModule.decrypt('wrong key', v.salt, v.ciphertext, true));
});

// ── 1.5 Public keys ─────────────────────────────────────────────────────────
// Public keys are still written with "=" padding (their output is not changed in v1.2),
// so they are the strings most exposed to iOS Math Results.

const KEY_DAMAGE = {
    'iOS Math Results after "=" ("= 0 in")': key => `${key} 0 in`,
    'iOS Math Results with no space ("=0 in")': key => `${key}0 in`,
    'trailing newline': key => `${key}\n`,
    'surrounding whitespace': key => `  ${key} \r\n`,
    'padding lost': key => stripPadding(key),
    'padding lost and text added': key => `${stripPadding(key)} 0 in`,
    'wrapped at 64 characters': key => key.match(/.{1,64}/g).join('\n'),
};

async function bothKeyFormats() {
    const keyx = new current.KeyExchangeModule({});
    const pair = await keyx.generateKeyPair();
    const raw = await keyx.exportPublicKey(pair.publicKey);        // 88 characters, ends "="
    const spki = await keyx.exportPublicKeySpki(pair.publicKey);   // 124 characters, ends "=="
    assert.ok(raw.endsWith('=') && spki.endsWith('=='), 'both formats end in "="');
    return { keyx, pair, raw, spki };
}

test('1.5 a damaged public key is read as the same key', async () => {
    const { keyx, raw, spki } = await bothKeyFormats();
    for (const key of [raw, spki]) {
        for (const [name, damage] of Object.entries(KEY_DAMAGE)) {
            const read = await keyx.readPublicKey(damage(key));
            assert.equal(read.base64, key, `${name}: clean text returned`);
            assert.equal(await keyx.exportPublicKey(read.key), raw, `${name}: same key`);
            assert.equal(await keyx.exportPublicKey(await keyx.importPublicKeyAuto(damage(key))), raw, `${name}: importPublicKeyAuto`);
        }
    }
});

test('1.5 text that is not a P-256 public key is still rejected', async () => {
    const { keyx, raw, spki } = await bothKeyFormats();
    for (const text of ['', '   ', '====', 'hello', raw.slice(0, 40), spki.slice(0, 80), raw.slice(4), 'A' + raw, raw.replace(/^./, c => (c === 'B' ? 'C' : 'B'))]) {
        await assert.rejects(keyx.importPublicKeyAuto(text), undefined, JSON.stringify(text.slice(0, 30)));
    }
});

test('1.5 HKPM encrypts to a damaged recipient key', async () => {
    const alice = await activateHardwareKey(current, b64ToBytes(hkVectors.sender.prfOutput));
    const bob = await activateHardwareKey(current, b64ToBytes(hkVectors.recipient.prfOutput));
    for (const [name, damage] of Object.entries(KEY_DAMAGE)) {
        const payload = await alice.encryptMessage(damage(hkVectors.recipient.publicKey), 'to a pasted key');
        assert.equal((await bob.decryptMessage(payload)).plaintext, 'to a pasted key', name);
    }
});

test('1.5 the wizard makes a share string for a damaged recipient key', async () => {
    const sender = await makeWizard(current, await generateWizardKeys(current));
    const recipient = await makeWizard(current, keyShare.recipient);
    for (const [name, damage] of Object.entries(KEY_DAMAGE)) {
        const { shareString, key, salt } = await createShareString(sender, damage(keyShare.recipient.publicKey));
        assert.deepEqual(await openShareString(recipient, shareString), { key, salt }, name);
    }
});

test('1.5 keys imported into the wizard are stored clean, so share strings stay readable by v1.1', async () => {
    const { keyx, pair, raw, spki } = await bothKeyFormats();
    const privateKey = await keyx.exportPrivateKeyPkcs8(pair.privateKey);
    const v11 = await import('./helpers/v1.1-modules.js');
    const recipientKeys = await generateWizardKeys(current);

    for (const publicKey of [raw, spki]) {
        for (const [name, damage] of Object.entries(KEY_DAMAGE)) {
            const wizard = new current.WizardModule({ i18nStrings: {}, keyx });
            env.el('importPrivateKey').value = `${privateKey}\n`;
            env.el('importPublicKey').value = damage(publicKey);
            const errors = [];
            wizard.showError = message => errors.push(message);
            await wizard.handleImportKeys();
            assert.deepEqual(errors, [], name);
            assert.equal(wizard.state.publicKeyB64, publicKey, `${name}: public key stored without the damage`);
            assert.equal(wizard.state.privateKeyB64, privateKey, `${name}: private key stored without the damage`);

            const { shareString, key, salt } = await createShareString(wizard, recipientKeys.publicKey);
            assert.equal(JSON.parse(atob(shareString.slice(6))).senderPublicKey, publicKey, `${name}: clean key embedded`);
            assert.deepEqual(await openShareString(await makeWizard(v11, recipientKeys), shareString), { key, salt }, `${name}: v1.1 opens it`);
        }
    }
});

// ── 1.6 Fields that receive pasted ciphertext or keys ───────────────────────

test('1.6 paste fields switch off autocorrect, autocapitalize and spellcheck', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    for (const id of ['pastedPayload', 'hkRecipientKeyInput', 'recipientPublicKey', 'receivedShareString', 'importPrivateKey', 'importPublicKey']) {
        const tag = html.match(new RegExp(`<textarea[^>]*\\bid="${id}"[^>]*>`))?.[0];
        assert.ok(tag, `#${id} is a textarea in index.html`);
        assert.match(tag, /\bautocorrect="off"/, `#${id} autocorrect`);
        assert.match(tag, /\bautocapitalize="none"/, `#${id} autocapitalize`);
        assert.match(tag, /\bspellcheck="false"/, `#${id} spellcheck`);
    }
    // The message box is for prose in encrypt mode, so it must not carry them in the markup;
    // app.js adds them in decrypt mode (checked in the browser smoke test).
    const messageBox = html.match(/<textarea[^>]*\bid="inputText"[^>]*>/)[0];
    assert.doesNotMatch(messageBox, /autocorrect|autocapitalize|spellcheck/);
});

// ── 1.7 Payload strings (QR, audio, Payload box, message box) ───────────────

test('1.7 payload strings are parsed whatever the letter case or surrounding whitespace', () => {
    const parse = text => QRModule.parseCipherBrickQR(text);
    assert.deepEqual(parse('CipherBrick|encrypt|CB2:abc'), { mode: 'encrypt', payload: 'CB2:abc', simple: false });
    assert.deepEqual(parse('CipherBrick|encrypt|stealth|CB2:abc'), { mode: 'encrypt', payload: 'CB2:abc', simple: true });
    assert.deepEqual(parse('  CipherBrick|encrypt|CB2:abc\n'), { mode: 'encrypt', payload: 'CB2:abc', simple: false });
    assert.deepEqual(parse('cipherbrick|Encrypt|Stealth| CB2:abc= 0 in'), { mode: 'encrypt', payload: 'CB2:abc= 0 in', simple: true });
    assert.deepEqual(parse('Cipherbrick|encrypt|abc|def'), { mode: 'encrypt', payload: 'abc|def', simple: false }, 'a "|" in the message is kept');
    assert.deepEqual(parse('CipherBrick|decrypt|hello'), { mode: 'decrypt', payload: 'hello', simple: false });
    for (const text of ['', '   ', 'CB2:abc', 'CipherBrick', 'CipherBrick|encrypt', 'CipherBrick|sign|abc', 'xCipherBrick|encrypt|abc', null, undefined]) {
        assert.equal(parse(text), null, JSON.stringify(text));
    }
});

test('1.7 the payload string format itself is unchanged', () => {
    for (const simple of [false, true]) {
        const text = QRModule.createQRPayload('encrypt', 'CB2:abc+/=', simple);
        assert.equal(text, simple ? 'CipherBrick|encrypt|stealth|CB2:abc+/=' : 'CipherBrick|encrypt|CB2:abc+/=', 'wrapper format unchanged: Simple mode is still marked "stealth"');
        assert.deepEqual(QRModule.parseCipherBrickQR(text), { mode: 'encrypt', payload: 'CB2:abc+/=', simple });
    }
});

test('1.7 requiredMode: which mode a pasted string needs', () => {
    const mode = text => QRModule.requiredMode(text);
    assert.equal(mode('CBHK1:abc'), 'hkpm');
    assert.equal(mode('  cbhk1:abc'), 'hkpm', 'whitespace and lowercase');
    assert.equal(mode('CipherBrick|encrypt|CBHK1:abc'), 'hkpm', 'an HKPM payload string (v1.1 called this Standard)');
    assert.equal(mode('CipherBrick|encrypt|stealth|CB2:abc'), 'simple');
    assert.equal(mode('cipherbrick|ENCRYPT|STEALTH|CB2:abc'), 'simple');
    assert.equal(mode('CipherBrick|encrypt|CB2:abc'), 'standard');
    assert.equal(mode(' CipherBrick|encrypt|legacybody=='), 'standard');
    for (const text of ['CB2:abc', 'legacybody==', '', 'CipherBrick|decrypt|hello', 'CBKS1:abc', 'hello CBHK1:abc']) {
        assert.equal(mode(text), null, JSON.stringify(text));
    }
});

test('1.7 a message taken out of a damaged payload string still decrypts', async () => {
    const standard = vectors.password.find(v => v.name === 'CB2 standard unicode');
    const simple = vectors.password.find(v => v.name === 'CB2 simple unicode');
    assert.ok(standard.ciphertext.endsWith('=') && simple.ciphertext.endsWith('='));
    for (const v of [standard, simple]) {
        const isSimple = v.mode === 'simple';
        const pasted = ` ${QRModule.createQRPayload('encrypt', v.ciphertext, isSimple)} 0 in\n`.replace('CipherBrick', 'Cipherbrick');
        const parsed = QRModule.parseCipherBrickQR(pasted);
        assert.equal(parsed.simple, isSimple);
        assert.equal(await current.CryptoModule.decrypt(v.key, v.salt, parsed.payload, isSimple), v.plaintext, v.name);
    }
});

// ── Confirmations asked for in the Phase 1 review ───────────────────────────

// One reading of a Simple-mode body, decrypted exactly as CryptoModule.decrypt does it.
async function decryptSimpleReading(v, reading, version) {
    const { salt, cleanCipher } = current.CryptoModule.extractSaltAndCipher(reading);
    const key = await current.CryptoModule.deriveKey(await current.CryptoModule.getKeyMaterial(v.key), salt, version);
    return current.CryptoModule.decryptBody(key, cleanCipher);
}

// Where a Simple-mode message ends is a guess when text has been added to it. A wrong
// guess moves the salt positions and the ciphertext, so the key or the GCM tag is wrong.
// It must end in an error (shown as "Decryption failed"), never in returned text.
test('Simple mode: a wrong guess about where the message ends fails cleanly', async () => {
    const v = vectors.password.find(v => v.name === 'legacy simple ascii');   // 100,000 iterations keeps this quick
    const body = v.ciphertext;
    assert.ok(body.endsWith('=='));
    assert.equal(await decryptSimpleReading(v, body, 1), v.plaintext, 'the right ending decrypts');

    // Every other ending that has a plausible length (a multiple of 4), shorter or longer.
    const wrongEndings = [];
    for (let length = 28; length < body.length; length += 4) wrongEndings.push(body.slice(0, length));
    for (const added of ['1234', '0000', 'AAAA', '====', 'AAAAAAAA', body]) wrongEndings.push(body + added);
    for (const reading of wrongEndings) {
        const outcome = await decryptSimpleReading(v, reading, 1).then(text => ({ text }), error => ({ error }));
        assert.ok(outcome.error instanceof Error, `ending at ${reading.length} of ${body.length} must fail, got ${JSON.stringify(outcome.text)}`);
        assert.match(outcome.error.name, /^(OperationError|InvalidCharacterError)$/, `ending at ${reading.length}`);
    }

    // Through decrypt(): the first reading of "…==1234" is the wrong one; it fails and the second is used.
    assert.deepEqual(current.CryptoModule.simpleBodyCandidates(`${body}1234`), [`${body}1234`, body]);
    assert.equal(await current.CryptoModule.decrypt(v.key, v.salt, `${body}1234`, true), v.plaintext);

    // When no reading is right, decrypt() rejects; it never resolves with text.
    // (Text added in front, text inserted in the middle, a line break in the middle, "=" then text.)
    for (const text of [`AAAA${body}`, `${body.slice(0, 40)}1234${body.slice(40)}`, `${body.slice(0, 40)}\n${body.slice(40)}`, `${body}=1234`]) {
        const outcome = await current.CryptoModule.decrypt(v.key, v.salt, text, true).then(text => ({ text }), error => ({ error }));
        assert.ok(outcome.error instanceof Error, `must fail, got ${JSON.stringify(outcome.text)}`);
    }
});

// Shows a public key's fingerprint the way the wizard's "your keys" panel does.
async function fingerprintShownBy(modules, publicKeyText) {
    const wizard = new modules.WizardModule({ i18nStrings: {}, keyx: new modules.KeyExchangeModule({}) });
    env.el('generatedPublicKeyFingerprint');
    const shown = env.el('generatedPublicKeyFingerprintValue');
    shown.textContent = '';
    wizard.state.publicKeyB64 = publicKeyText;
    wizard.showExportSection();   // starts the (unawaited) fingerprint calculation
    await waitUntil(() => shown.textContent, 1500);   // short: some calls expect no fingerprint at all
    return shown.textContent;
}

// The fingerprint is SHA-256 of the decoded key (raw point), not of the pasted text, in
// v1.1 and in this build. So however a key was pasted, both show the same fingerprint.
test('fingerprints: the same key shows the same fingerprint in v1.1 and now, however it was pasted', async () => {
    const v11 = await import('./helpers/v1.1-modules.js');
    const { pair, raw, spki } = await bothKeyFormats();
    const rawBytes = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', rawBytes));
    const expected = [...digest.slice(0, 8)].map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase().match(/.{4}/g).join(' ');

    const pastes = {
        'padded': key => key,
        'unpadded': key => stripPadding(key),
        'wrapped across lines': key => key.match(/.{1,40}/g).join('\n'),
        'wrapped, indented, unpadded': key => stripPadding(key).match(/.{1,40}/g).join('\r\n  '),
        'surrounded by whitespace': key => ` ${key}\n`,
    };
    for (const [form, key] of Object.entries({ raw, spki })) {
        for (const [name, paste] of Object.entries(pastes)) {
            assert.equal(await fingerprintShownBy(v11, paste(key)), expected, `v1.1, ${form} key, ${name}`);
            assert.equal(await fingerprintShownBy(current, paste(key)), expected, `v1.2, ${form} key, ${name}`);
        }
        // Text added after the key: v1.1 could not read these at all; v1.2 shows the same fingerprint.
        assert.equal(await fingerprintShownBy(current, `${key} 0 in`), expected, `v1.2, ${form} key, text added`);
        assert.equal(await fingerprintShownBy(v11, `${key} 0 in`), '', `v1.1 shows no fingerprint for a ${form} key with text added`);
    }
});

test('fingerprints: a key imported into the wizard keeps its fingerprint when stored clean', async () => {
    const v11 = await import('./helpers/v1.1-modules.js');
    const { keyx, pair, raw } = await bothKeyFormats();
    const privateKey = await keyx.exportPrivateKeyPkcs8(pair.privateKey);
    const pasted = stripPadding(raw).match(/.{1,40}/g).join('\n');   // unpadded and wrapped: both versions accept it

    const stored = {};
    for (const [version, modules] of Object.entries({ 'v1.1': v11, 'v1.2': current })) {
        const wizard = new modules.WizardModule({ i18nStrings: {}, keyx: new modules.KeyExchangeModule({}) });
        env.el('importPrivateKey').value = privateKey;
        env.el('importPublicKey').value = pasted;
        await wizard.handleImportKeys();
        assert.ok(wizard.state.keyPair, `${version} imported the keys`);
        stored[version] = wizard.state.publicKeyB64;
    }
    assert.equal(stored['v1.1'], pasted, 'v1.1 kept the pasted text');
    assert.equal(stored['v1.2'], raw, 'v1.2 keeps the clean key');
    assert.equal(await fingerprintShownBy(current, stored['v1.2']), await fingerprintShownBy(v11, stored['v1.1']), 'same fingerprint either way');
});
