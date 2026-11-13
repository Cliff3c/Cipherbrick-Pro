// Phase 1 of v1.2: strings that people copy and paste must survive what phones do to
// them. iOS "Math Results" treats text ending in "=" as arithmetic and can append an
// answer, so v1.2 stops writing "=" padding where it can and reads damaged text leniently.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './helpers/browser-env.js';
import { activateHardwareKey, makeWizard, generateWizardKeys, createShareString, openShareString, b64ToBytes } from './helpers/harness.js';
import { vectors } from './helpers/vectors.js';
import * as current from './helpers/current-modules.js';
import { stripPadding } from '../js/modules/base64.js';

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
