// Proves the real modules load and run under Node before the detailed suites rely on it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './helpers/browser-env.js';
import { activateHardwareKey, makeWizard, generateWizardKeys, createShareString, openShareString } from './helpers/harness.js';
import { CryptoModule } from '../js/modules/crypto.js';
import { KeyExchangeModule } from '../js/modules/keyexchange.js';
import { HardwareKeyModule } from '../js/modules/hardwarekey.js';
import { WizardModule } from '../js/modules/wizard.js';

const modules = { KeyExchangeModule, HardwareKeyModule, WizardModule };

test('password modes run in Node', async () => {
    for (const simpleMode of [false, true]) {
        const ciphertext = await CryptoModule.encrypt('a key', 'a salt', 'hello', simpleMode);
        assert.equal(await CryptoModule.decrypt('a key', 'a salt', ciphertext, simpleMode), 'hello');
    }
});

test('hardware key module runs in Node with a software authenticator', async () => {
    const alice = await activateHardwareKey(modules, new Uint8Array(32).fill(1));
    const bob = await activateHardwareKey(modules, new Uint8Array(32).fill(2));
    const payload = await alice.encryptMessage(await bob.getPublicKey(), 'hello');
    assert.match(payload, /^CBHK1:/);
    const { plaintext, senderPublicKey } = await bob.decryptMessage(payload);
    assert.equal(plaintext, 'hello');
    assert.equal(senderPublicKey, await alice.getPublicKey());
});

test('same PRF output always yields the same hardware-key public key', async () => {
    const first = await activateHardwareKey(modules, new Uint8Array(32).fill(9));
    const second = await activateHardwareKey(modules, new Uint8Array(32).fill(9));
    assert.equal(await first.getPublicKey(), await second.getPublicKey());
});

test('key exchange wizard runs in Node', async () => {
    const senderKeys = await generateWizardKeys(modules);
    const recipientKeys = await generateWizardKeys(modules);
    const sender = await makeWizard(modules, senderKeys);
    const recipient = await makeWizard(modules, recipientKeys);

    const created = await createShareString(sender, recipientKeys.publicKey);
    assert.match(created.shareString, /^CBKS1:/);
    const opened = await openShareString(recipient, created.shareString);
    assert.deepEqual(opened, { key: created.key, salt: created.salt });
});
