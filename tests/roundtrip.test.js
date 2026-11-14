// Round trips through every mode with the message shapes users actually send.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './helpers/browser-env.js';
import { activateHardwareKey, makeWizard, generateWizardKeys, createShareString, openShareString } from './helpers/harness.js';
import { CryptoModule } from '../js/modules/crypto.js';
import { KeyExchangeModule } from '../js/modules/keyexchange.js';
import { HardwareKeyModule } from '../js/modules/hardwarekey.js';
import { WizardModule } from '../js/modules/wizard.js';

const modules = { KeyExchangeModule, HardwareKeyModule, WizardModule };

// The app limits messages to 500 UTF-16 units (String.length), so build to that.
const fill = unit => unit.repeat(Math.ceil(500 / unit.length)).slice(0, 500);
const MESSAGES = {
    '1 character': 'a',
    '500 characters': fill('The quick brown fox jumps over the lazy dog. '),
    'emoji': '🔐🧱 secure 👍🏽 family: 👨‍👩‍👧‍👦 flag: 🇺🇸',
    '500 units of emoji': fill('🔐🧱'),
    'Cyrillic': 'Съешь же ещё этих мягких французских булок, да выпей чаю.',
    '500 Cyrillic characters': fill('Съешь же ещё этих мягких французских булок. '),
    'CJK': '敏捷的棕色狐狸跳过懒狗。素早い茶色の狐が怠け者の犬を飛び越える。',
    '500 CJK characters': fill('敏捷的棕色狐狸跳过懒狗。素早い茶色の狐。'),
};

for (const [label, message] of Object.entries(MESSAGES)) {
    test(`Standard mode round trip: ${label}`, async () => {
        const ciphertext = await CryptoModule.encrypt('Round-trip key 1', 'round-trip-salt', message, false);
        assert.equal(await CryptoModule.decrypt('Round-trip key 1', 'round-trip-salt', ciphertext, false), message);
    });

    test(`Simple mode round trip: ${label}`, async () => {
        const ciphertext = await CryptoModule.encrypt('Round-trip key 2', '', message, true);
        assert.equal(await CryptoModule.decrypt('Round-trip key 2', '', ciphertext, true), message);
    });
}

test('HKPM round trips, both directions', async t => {
    const alice = await activateHardwareKey(modules, crypto.getRandomValues(new Uint8Array(32)));
    const bob = await activateHardwareKey(modules, crypto.getRandomValues(new Uint8Array(32)));
    const alicePublic = await alice.getPublicKey();
    const bobPublic = await bob.getPublicKey();

    for (const [label, message] of Object.entries(MESSAGES)) {
        await t.test(label, async () => {
            const toBob = await alice.encryptMessage(bobPublic, message);
            assert.deepEqual(await bob.decryptMessage(toBob), { plaintext: message, senderPublicKey: alicePublic });

            const toAlice = await bob.encryptMessage(alicePublic, message);
            assert.deepEqual(await alice.decryptMessage(toAlice), { plaintext: message, senderPublicKey: bobPublic });
        });
    }
});

test('Key Exchange round trip: shared credentials then every message', async t => {
    const senderKeys = await generateWizardKeys(modules);
    const recipientKeys = await generateWizardKeys(modules);
    const sender = await makeWizard(modules, senderKeys);
    const recipient = await makeWizard(modules, recipientKeys);

    const created = await createShareString(sender, recipientKeys.publicKey);
    const opened = await openShareString(recipient, created.shareString);
    assert.deepEqual(opened, { key: created.key, salt: created.salt });

    // The exchanged key and salt are then used in Standard mode by both sides.
    for (const [label, message] of Object.entries(MESSAGES)) {
        await t.test(label, async () => {
            const ciphertext = await CryptoModule.encrypt(created.key, created.salt, message, false);
            assert.equal(await CryptoModule.decrypt(opened.key, opened.salt, ciphertext, false), message);
        });
    }
});

test('Simple mode output differs every time for the same input', async () => {
    const a = await CryptoModule.encrypt('same key', '', 'same message', true);
    const b = await CryptoModule.encrypt('same key', '', 'same message', true);
    assert.notEqual(a, b);
});

// v1.2 item 5.2: the per-message AES key of HKPM cannot be read out of the browser.
test('the AES key derived for an HKPM message is not extractable, and still encrypts and decrypts', async () => {
    const keyx = new KeyExchangeModule({});
    const alice = await keyx.generateKeyPair();
    const bob = await keyx.generateKeyPair();
    const sending = await keyx.deriveAESKey(alice.privateKey, bob.publicKey);
    const receiving = await keyx.deriveAESKey(bob.privateKey, alice.publicKey);
    for (const key of [sending, receiving]) {
        assert.equal(key.extractable, false);
        assert.deepEqual([...key.usages].sort(), ['decrypt', 'encrypt']);
        await assert.rejects(crypto.subtle.exportKey('raw', key), 'exporting the key is refused');
    }
    const sealed = await keyx.encryptMessageWithAESKey(sending, 'still works');
    assert.equal(await keyx.decryptMessageWithAESKey(receiving, sealed), 'still works');
});

// v1.2 item 5.7: the wizard's part of CipherBrickApp.clearSensitiveState().
test('WizardModule.clearSecrets forgets the key pair, the generated credentials and the share string', async () => {
    const { env } = await import('./helpers/browser-env.js');
    const keys = await generateWizardKeys({ KeyExchangeModule });
    const wizard = await makeWizard({ WizardModule, KeyExchangeModule }, keys);
    const made = await createShareString(wizard, keys.publicKey);
    assert.ok(made.shareString && wizard.state.keyPair && wizard.state.aesKey && wizard.state.salt);

    const fields = ['generatedPrivateKey', 'generatedPublicKey', 'currentPublicKey', 'exchangePublicKey', 'dialogPublicKey', 'senderAESKey', 'senderSalt',
                    'finalShareString', 'recipientPublicKey', 'receivedShareString', 'finalDecryptedKey', 'finalDecryptedSalt', 'importPrivateKey', 'importPublicKey'];
    for (const id of fields) env.el(id).value = 'secret';
    sessionStorage.setItem('cbwizard_keys', '{"left":"over"}');

    wizard.clearSecrets();

    assert.deepEqual(
        { ...wizard.state, currentStep: undefined },
        { keyPair: null, publicKeyB64: '', privateKeyB64: '', aesKey: '', salt: '', shareString: '', currentFlow: null, currentStep: undefined });
    assert.deepEqual(fields.map(id => env.el(id).value), fields.map(() => ''));
    assert.equal(sessionStorage.getItem('cbwizard_keys'), null);
});
