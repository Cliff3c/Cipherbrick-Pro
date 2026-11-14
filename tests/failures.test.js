// Things that must fail, and fail the right way.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './helpers/browser-env.js';
import { activateHardwareKey, makeWizard, generateWizardKeys, createShareString, openShareString } from './helpers/harness.js';
import { CryptoModule } from '../js/modules/crypto.js';
import { KeyExchangeModule } from '../js/modules/keyexchange.js';
import { HardwareKeyModule } from '../js/modules/hardwarekey.js';
import { WizardModule } from '../js/modules/wizard.js';

const modules = { KeyExchangeModule, HardwareKeyModule, WizardModule };
const KEY = 'Failure-test key', SALT = 'failure-test-salt', MESSAGE = 'Attack at dawn.';

// Changes one base64 character so the decoded bytes are guaranteed to differ.
// It flips the top bit of the character's 6-bit value: the last character before
// padding carries only its top 2 or 4 bits, and atob ignores the rest, so changing
// a low bit there would decode to the same bytes and prove nothing.
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function tamper(text, index) {
    const value = B64.indexOf(text[index]);
    assert.notEqual(value, -1, `tamper: not a base64 character at ${index}`);
    return text.slice(0, index) + B64[value ^ 32] + text.slice(index + 1);
}

const isUnsupportedVersion = err => err.code === CryptoModule.UNSUPPORTED_VERSION;
const isNotVersionError = err => err.code !== CryptoModule.UNSUPPORTED_VERSION;

for (const simpleMode of [false, true]) {
    const mode = simpleMode ? 'Simple' : 'Standard';

    test(`${mode}: tampered ciphertext is rejected at every position`, async () => {
        const ciphertext = await CryptoModule.encrypt(KEY, SALT, MESSAGE, simpleMode);
        for (let i = 'CB2:'.length; i < ciphertext.length; i++) {
            if (ciphertext[i] === '=') continue; // padding carries no data
            await assert.rejects(CryptoModule.decrypt(KEY, SALT, tamper(ciphertext, i), simpleMode), isNotVersionError, `position ${i}`);
        }
    });

    test(`${mode}: wrong key is rejected`, async () => {
        const ciphertext = await CryptoModule.encrypt(KEY, SALT, MESSAGE, simpleMode);
        await assert.rejects(CryptoModule.decrypt(KEY + '!', SALT, ciphertext, simpleMode), isNotVersionError);
    });

    test(`${mode}: truncated ciphertext is rejected`, async () => {
        const ciphertext = await CryptoModule.encrypt(KEY, SALT, MESSAGE, simpleMode);
        await assert.rejects(CryptoModule.decrypt(KEY, SALT, ciphertext.slice(0, -8), simpleMode), isNotVersionError);
    });

    test(`${mode}: CB3: gives the "newer version" error`, async () => {
        const ciphertext = await CryptoModule.encrypt(KEY, SALT, MESSAGE, simpleMode);
        await assert.rejects(CryptoModule.decrypt(KEY, SALT, 'CB3:' + ciphertext.slice(4), simpleMode), isUnsupportedVersion);
    });

    test(`${mode}: CB1: is rejected`, async () => {
        const ciphertext = await CryptoModule.encrypt(KEY, SALT, MESSAGE, simpleMode);
        await assert.rejects(CryptoModule.decrypt(KEY, SALT, 'CB1:' + ciphertext.slice(4), simpleMode), isUnsupportedVersion);
    });

    test(`${mode}: lowercase cb2: works`, async () => {
        const ciphertext = await CryptoModule.encrypt(KEY, SALT, MESSAGE, simpleMode);
        assert.equal(await CryptoModule.decrypt(KEY, SALT, 'cb2:' + ciphertext.slice(4), simpleMode), MESSAGE);
    });

    test(`${mode}: relabelling between versions fails`, async () => {
        const ciphertext = await CryptoModule.encrypt(KEY, SALT, MESSAGE, simpleMode);
        // A CB2 body presented as legacy would be derived at 100k and must not authenticate.
        await assert.rejects(CryptoModule.decrypt(KEY, SALT, ciphertext.slice(4), simpleMode), isNotVersionError);
    });
}

test('Standard: wrong salt is rejected', async () => {
    const ciphertext = await CryptoModule.encrypt(KEY, SALT, MESSAGE, false);
    await assert.rejects(CryptoModule.decrypt(KEY, SALT + 'x', ciphertext, false), isNotVersionError);
});

test('a Standard message does not decrypt in Simple mode, or the reverse', async () => {
    const standard = await CryptoModule.encrypt(KEY, SALT, MESSAGE, false);
    const simple = await CryptoModule.encrypt(KEY, SALT, MESSAGE, true);
    await assert.rejects(CryptoModule.decrypt(KEY, SALT, standard, true));
    await assert.rejects(CryptoModule.decrypt(KEY, SALT, simple, false));
});

test('unknown version numbers of any size are "newer version", not a crash', async () => {
    for (const prefix of ['CB0:', 'CB3:', 'CB10:', 'CB99999999999999999999:']) {
        await assert.rejects(CryptoModule.decrypt(KEY, SALT, prefix + 'AAAA', false), isUnsupportedVersion, prefix);
    }
});

test('garbage input is an ordinary failure, not a version error', async () => {
    for (const input of ['not a ciphertext', '', 'CB2:', 'CB2:!!!!', '====']) {
        await assert.rejects(CryptoModule.decrypt(KEY, SALT, input, false), isNotVersionError, JSON.stringify(input));
        await assert.rejects(CryptoModule.decrypt(KEY, SALT, input, true), isNotVersionError, JSON.stringify(input));
    }
});

test('HKPM: tampered, misaddressed and malformed payloads are rejected', async () => {
    const alice = await activateHardwareKey(modules, crypto.getRandomValues(new Uint8Array(32)));
    const bob = await activateHardwareKey(modules, crypto.getRandomValues(new Uint8Array(32)));
    const eve = await activateHardwareKey(modules, crypto.getRandomValues(new Uint8Array(32)));
    const payload = await alice.encryptMessage(await bob.getPublicKey(), MESSAGE);

    // Tamper with the encrypted field inside the envelope, then re-wrap it.
    const envelope = JSON.parse(atob(payload.slice(6)));
    const tampered = 'CBHK1:' + btoa(JSON.stringify({ ...envelope, encrypted: tamper(envelope.encrypted, 20) }));
    await assert.rejects(bob.decryptMessage(tampered));

    // Someone other than the recipient cannot read it.
    await assert.rejects(eve.decryptMessage(payload));

    // Wrong label, wrong inner version, missing fields, not base64, not JSON.
    const invalid = { message: 'hk_invalid_payload' };
    await assert.rejects(bob.decryptMessage('CBHK2:' + payload.slice(6)), invalid);
    await assert.rejects(bob.decryptMessage('CBHK1:' + btoa(JSON.stringify({ ...envelope, version: 'CBHK2' }))), invalid);
    await assert.rejects(bob.decryptMessage('CBHK1:' + btoa(JSON.stringify({ version: 'CBHK1', encrypted: envelope.encrypted }))), invalid);
    await assert.rejects(bob.decryptMessage('CBHK1:' + btoa('not json')), invalid);
    await assert.rejects(bob.decryptMessage('CBHK1:!!!'), invalid);
    await assert.rejects(bob.decryptMessage(payload.slice(6)), invalid);
});

test('HKPM: decrypting before activation is refused', async () => {
    const alice = await activateHardwareKey(modules, crypto.getRandomValues(new Uint8Array(32)));
    const bob = await activateHardwareKey(modules, crypto.getRandomValues(new Uint8Array(32)));
    const payload = await alice.encryptMessage(await bob.getPublicKey(), MESSAGE);
    bob.clearSession();
    await assert.rejects(bob.decryptMessage(payload), { message: 'hk_no_private_key' });
    await assert.rejects(bob.encryptMessage(await alice.getPublicKey(), MESSAGE), { message: 'hk_no_private_key' });
});

test('Key Exchange: tampered, misaddressed and malformed share strings are rejected', async () => {
    const senderKeys = await generateWizardKeys(modules);
    const recipientKeys = await generateWizardKeys(modules);
    const strangerKeys = await generateWizardKeys(modules);
    const sender = await makeWizard(modules, senderKeys);
    const recipient = await makeWizard(modules, recipientKeys);
    const stranger = await makeWizard(modules, strangerKeys);
    const { shareString } = await createShareString(sender, recipientKeys.publicKey);

    const envelope = JSON.parse(atob(shareString.slice(6)));
    const tampered = 'CBKS1:' + btoa(JSON.stringify({ ...envelope, encrypted: tamper(envelope.encrypted, 20) }));
    await assert.rejects(openShareString(recipient, tampered));
    await assert.rejects(openShareString(stranger, shareString));
    await assert.rejects(openShareString(recipient, 'CBKS2:' + shareString.slice(6)));
    await assert.rejects(openShareString(recipient, 'CBKS1:' + btoa('not json')));
    await assert.rejects(openShareString(recipient, 'CBKS1:' + btoa(JSON.stringify({ version: 'CBKS1' }))));
    await assert.rejects(openShareString(recipient, ''));
});

// Documented limitation (SECURITY.md, Help): CBHK1 cannot prove who sent a message, or
// when. This test pins the behaviour the documentation describes. CBHK2 (ROADMAP.md) is
// meant to make the reflection case fail; when it does, this test changes with it.
test('HKPM known limit: a reflected message decrypts and names the wrong sender; a replayed one decrypts again', async () => {
    const alicePrf = new Uint8Array(32).fill(1), bobPrf = new Uint8Array(32).fill(2);
    const alice = await activateHardwareKey(modules, alicePrf);
    const bobPublic = await (await activateHardwareKey(modules, bobPrf)).getPublicKey();
    const sent = await alice.encryptMessage(bobPublic, 'Meet at the bridge at 9.');

    const envelope = JSON.parse(atob(sent.slice(6)));
    envelope.senderPublicKey = bobPublic;   // swapped by whoever intercepted it
    const reflected = 'CBHK1:' + btoa(JSON.stringify(envelope));
    const seenByAlice = await (await activateHardwareKey(modules, alicePrf)).decryptMessage(reflected);
    assert.deepEqual(seenByAlice, { plaintext: 'Meet at the bridge at 9.', senderPublicKey: bobPublic });

    const bob = await activateHardwareKey(modules, bobPrf);
    assert.equal((await bob.decryptMessage(sent)).plaintext, (await bob.decryptMessage(sent)).plaintext);
});
