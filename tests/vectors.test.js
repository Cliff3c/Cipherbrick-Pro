// Frozen vectors: strings produced by shipped releases must decrypt forever.
// If one of these fails, a change broke compatibility with messages people already hold.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './helpers/browser-env.js';
import { activateHardwareKey, makeWizard, openShareString, b64ToBytes } from './helpers/harness.js';
import { vectors } from './helpers/vectors.js';
import { CryptoModule } from '../js/modules/crypto.js';
import { KeyExchangeModule } from '../js/modules/keyexchange.js';
import { HardwareKeyModule } from '../js/modules/hardwarekey.js';
import { WizardModule } from '../js/modules/wizard.js';

const modules = { KeyExchangeModule, HardwareKeyModule, WizardModule };

test('fixture covers every password format and mode', () => {
    const combos = new Set(vectors.password.map(v => `${v.format}/${v.mode}`));
    assert.deepEqual([...combos].sort(), ['CB2/simple', 'CB2/standard', 'legacy/simple', 'legacy/standard']);
});

for (const v of vectors.password) {
    test(`password vector decrypts: ${v.name}`, async () => {
        assert.equal(v.ciphertext.startsWith('CB2:'), v.format === 'CB2');
        assert.equal(await CryptoModule.decrypt(v.key, v.salt, v.ciphertext, v.mode === 'simple'), v.plaintext);
    });
}

test('CBKS1 share string vector opens with its key pair', async () => {
    const { recipient, shareString, key, salt } = vectors.keyShare;
    const wizard = await makeWizard(modules, recipient);
    assert.deepEqual(await openShareString(wizard, shareString), { key, salt });
});

test('hardware-key public keys derived from a PRF output never change', async () => {
    for (const user of [vectors.hardwareKey.sender, vectors.hardwareKey.recipient]) {
        const hk = await activateHardwareKey(modules, b64ToBytes(user.prfOutput));
        assert.equal(await hk.getPublicKey(), user.publicKey);
    }
});

for (const m of vectors.hardwareKey.messages) {
    test(`CBHK1 vector decrypts: ${m.name}`, async () => {
        const recipient = await activateHardwareKey(modules, b64ToBytes(vectors.hardwareKey.recipient.prfOutput));
        const { plaintext, senderPublicKey } = await recipient.decryptMessage(m.payload);
        assert.equal(plaintext, m.plaintext);
        assert.equal(senderPublicKey, vectors.hardwareKey.sender.publicKey);
    });
}

test('CBHK1 fixture covers all three base64 padding lengths', () => {
    const paddings = vectors.hardwareKey.messages.map(m => m.payload.length - m.payload.replace(/=+$/, '').length);
    assert.deepEqual([...new Set(paddings)].sort(), [0, 1, 2]);
});
