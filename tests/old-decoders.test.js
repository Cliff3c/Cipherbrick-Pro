// Old copies of the app must keep reading what the current code produces.
// tests/fixtures/v1.1/ holds the v1.1 modules byte for byte; they are driven here
// exactly like the current ones. keyexchange/hardwarekey/wizard are unchanged since
// v1.0, so the CBHK1 and CBKS1 results hold for v1.0 too. (v1.0 cannot read CB2:
// password messages at all; that has been true since v1.1 and is not tested here.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import './helpers/browser-env.js';
import { activateHardwareKey, makeWizard, generateWizardKeys, createShareString, openShareString } from './helpers/harness.js';
import * as current from './helpers/current-modules.js';
import * as v11 from './helpers/v1.1-modules.js';

const MESSAGES = ['a', 'Meet at 0900.', 'Привет 你好 🔐', 'x'.repeat(500)];

test('v1.1 fixture files are unmodified', () => {
    const manifest = JSON.parse(readFileSync(new URL('./fixtures/v1.1/MANIFEST.json', import.meta.url), 'utf8'));
    for (const [file, expected] of Object.entries(manifest.sha256)) {
        const actual = createHash('sha256').update(readFileSync(new URL(`./fixtures/v1.1/${file}`, import.meta.url))).digest('hex');
        assert.equal(actual, expected, `tests/fixtures/v1.1/${file} has been edited`);
    }
});

// v1.1's CryptoModule reads the mode from sessionStorage instead of taking a parameter.
async function v11Decrypt(key, salt, ciphertext, simpleMode) {
    sessionStorage.setItem('stealthMode', String(simpleMode));
    try { return await v11.CryptoModule.decrypt(key, salt, ciphertext); }
    finally { sessionStorage.removeItem('stealthMode'); }
}
async function v11Encrypt(key, salt, message, simpleMode) {
    sessionStorage.setItem('stealthMode', String(simpleMode));
    try { return await v11.CryptoModule.encrypt(key, salt, message); }
    finally { sessionStorage.removeItem('stealthMode'); }
}

for (const simpleMode of [false, true]) {
    const mode = simpleMode ? 'Simple' : 'Standard';

    test(`${mode}: v1.1 reads current output`, async () => {
        // Message lengths 1..12 exercise every base64 padding length.
        const messages = [...MESSAGES, ...Array.from({ length: 12 }, (_, i) => 'm'.repeat(i + 1))];
        const lengthsSeen = new Set();
        for (const message of messages) {
            const ciphertext = await current.CryptoModule.encrypt('compat key', 'compat-salt', message, simpleMode);
            assert.equal(await v11Decrypt('compat key', 'compat-salt', ciphertext, simpleMode), message);
            lengthsSeen.add(ciphertext.slice(4).length % 4);
            // v1.2 writes Standard-mode bodies without "=" padding (1.3); Simple-mode bodies are unchanged (1.4).
            assert.equal(ciphertext.includes('='), simpleMode, `${mode} output ${simpleMode ? 'keeps' : 'has no'} "="`);
        }
        assert.deepEqual([...lengthsSeen].sort(), simpleMode ? [0] : [0, 2, 3], 'every body length v1.1 would have padded differently');
    });

    test(`${mode}: current reads v1.1 output`, async () => {
        for (const message of MESSAGES) {
            const ciphertext = await v11Encrypt('compat key', 'compat-salt', message, simpleMode);
            assert.equal(await current.CryptoModule.decrypt('compat key', 'compat-salt', ciphertext, simpleMode), message);
        }
    });
}

test('HKPM: same PRF output gives the same public key in v1.1 and current', async () => {
    const prf = crypto.getRandomValues(new Uint8Array(32));
    const oldKey = await (await activateHardwareKey(v11, prf)).getPublicKey();
    const newKey = await (await activateHardwareKey(current, prf)).getPublicKey();
    assert.equal(newKey, oldKey);
});

test('HKPM: v1.1 reads current output, and current reads v1.1 output', async () => {
    const alicePrf = crypto.getRandomValues(new Uint8Array(32));
    const bobPrf = crypto.getRandomValues(new Uint8Array(32));
    const newAlice = await activateHardwareKey(current, alicePrf);
    const oldAlice = await activateHardwareKey(v11, alicePrf);
    const newBob = await activateHardwareKey(current, bobPrf);
    const oldBob = await activateHardwareKey(v11, bobPrf);
    const alicePublic = await newAlice.getPublicKey();
    const bobPublic = await newBob.getPublicKey();

    const seenPaddings = new Set();
    const lengthsSeen = new Set();
    const messages = [...MESSAGES, ...Array.from({ length: 12 }, (_, i) => 'm'.repeat(i + 1))];
    for (const message of messages) {
        const fromNew = await newAlice.encryptMessage(bobPublic, message);
        assert.deepEqual(await oldBob.decryptMessage(fromNew), { plaintext: message, senderPublicKey: alicePublic }, 'v1.1 reads current');
        assert.ok(!fromNew.includes('='), 'current output has no "=" padding (1.1)');
        lengthsSeen.add(fromNew.slice(6).length % 4);

        const fromOld = await oldAlice.encryptMessage(bobPublic, message);
        assert.deepEqual(await newBob.decryptMessage(fromOld), { plaintext: message, senderPublicKey: alicePublic }, 'current reads v1.1');
        seenPaddings.add(fromOld.length - fromOld.replace(/=+$/, '').length);
    }
    assert.deepEqual([...seenPaddings].sort(), [0, 1, 2], 'v1.1 output covered every padding length');
    assert.deepEqual([...lengthsSeen].sort(), [0, 2, 3], 'v1.1 read unpadded output of every length it would have padded differently');
});

test('Key Exchange: v1.1 opens current share strings, and current opens v1.1 share strings', async () => {
    const senderKeys = await generateWizardKeys(current);
    const recipientKeys = await generateWizardKeys(current);

    for (let i = 0; i < 5; i++) {
        const fromNew = await createShareString(await makeWizard(current, senderKeys), recipientKeys.publicKey);
        assert.ok(!fromNew.shareString.includes('='), 'current share string has no "=" padding (1.1)');
        assert.deepEqual(await openShareString(await makeWizard(v11, recipientKeys), fromNew.shareString),
            { key: fromNew.key, salt: fromNew.salt }, 'v1.1 opens current');

        const fromOld = await createShareString(await makeWizard(v11, senderKeys), recipientKeys.publicKey);
        assert.deepEqual(await openShareString(await makeWizard(current, recipientKeys), fromOld.shareString),
            { key: fromOld.key, salt: fromOld.salt }, 'current opens v1.1');
    }
});

// A share string's length, and so the padding v1.1 would have written, depends on whether
// the sender's public key is in raw form (as generated) or SPKI form (as some users import).
test('Key Exchange: v1.1 opens unpadded share strings whichever form the sender key has', async () => {
    const recipientKeys = await generateWizardKeys(current);
    const keyx = new current.KeyExchangeModule({});
    const lengthsSeen = new Set();
    for (const form of ['raw', 'spki']) {
        const senderKeys = await generateWizardKeys(current);
        if (form === 'spki') senderKeys.publicKey = await keyx.exportPublicKeySpki(await keyx.importPublicKeyAuto(senderKeys.publicKey));
        const { shareString, key, salt } = await createShareString(await makeWizard(current, senderKeys), recipientKeys.publicKey);
        assert.ok(!shareString.includes('='));
        lengthsSeen.add(shareString.slice(6).length % 4);
        assert.deepEqual(await openShareString(await makeWizard(v11, recipientKeys), shareString), { key, salt }, form);
    }
    assert.ok([...lengthsSeen].some(length => length !== 0), 'at least one share string that v1.1 would have padded');
});
