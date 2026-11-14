// HKPM remembers the public key each credential gave, and never swaps it for another
// one without the user seeing it (v1.2, from the Phase 4 investigation).
//
// Why a credential can give two keys: a security key holds two PRF secrets per
// credential, one used when it verified the user and one when it did not, and browsers
// have had bugs in this area (WebKit bug 311099). See V1.2-PHASE4.md.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { env } from './helpers/browser-env.js';
import { activateHardwareKey, tryActivateHardwareKey, bytesToB64 } from './helpers/harness.js';
import * as current from './helpers/current-modules.js';

const CREDENTIAL = bytesToB64(new Uint8Array(16).fill(1));
const OTHER_CREDENTIAL = bytesToB64(new Uint8Array(16).fill(2));
const PRF_A = new Uint8Array(32).fill(0xa1);
const PRF_B = new Uint8Array(32).fill(0xb2);
const FINGERPRINT = /^[0-9A-F]{4}( [0-9A-F]{4}){3}$/;

const records = () => JSON.parse(localStorage.getItem('hk.publicKeyHashes') || '{}');

// SHA-256 of the raw public point, worked out independently of the app's helper.
async function hashOf(hk) {
    const spki = Uint8Array.from(atob(await hk.getPublicKey()), c => c.charCodeAt(0));
    const key = await crypto.subtle.importKey('spki', spki, { name: 'ECDH', namedCurve: 'P-256' }, true, []);
    const digest = await crypto.subtle.digest('SHA-256', await crypto.subtle.exportKey('raw', key));
    return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}
const shortForm = hash => hash.slice(0, 16).toUpperCase().match(/.{4}/g).join(' ');

beforeEach(() => {
    env.reset();
    env.el('hkMyKeyText');
    env.el('hkPublicKeyContainer');
    env.el('hkGetKeyContainer');
    env.el('hkMyKeyFingerprint');
    env.el('hkMyKeyFingerprintValue');
    env.el('hkStatusBar');
});

test('the first activation records the full hash of the public key for that credential', async () => {
    const hk = await activateHardwareKey(current, PRF_A, { credentialId: CREDENTIAL });
    const hash = await hashOf(hk);
    assert.match(hash, /^[0-9a-f]{64}$/);
    assert.deepEqual(records(), { [CREDENTIAL]: hash }, 'the whole SHA-256, keyed by credential id');
});

test('the panel shows the fingerprint in the wizard\'s format', async () => {
    const hk = await activateHardwareKey(current, PRF_A, { credentialId: CREDENTIAL });
    const shown = env.el('hkMyKeyFingerprintValue').textContent;
    assert.match(shown, FINGERPRINT);
    assert.equal(shown, shortForm(await hashOf(hk)));
    assert.equal(env.el('hkMyKeyFingerprint').classList.contains('d-none'), false, 'the fingerprint row is visible');

    // The wizard shows the same fingerprint for the same key.
    const wizard = new current.WizardModule({ i18nStrings: {}, keyx: new current.KeyExchangeModule({}) });
    env.el('generatedPublicKeyFingerprint');
    const wizardShown = env.el('generatedPublicKeyFingerprintValue');
    wizard.state.publicKeyB64 = await hk.getPublicKey();
    wizard.showExportSection();
    for (let i = 0; i < 200 && !wizardShown.textContent; i++) await new Promise(resolve => setImmediate(resolve));
    assert.equal(wizardShown.textContent, shown);

    hk.clearSession();
    assert.equal(env.el('hkMyKeyFingerprintValue').textContent, '', 'cleared with the session');
    assert.equal(env.el('hkMyKeyFingerprint').classList.contains('d-none'), true);
});

test('the same credential giving the same key again asks nothing', async () => {
    await activateHardwareKey(current, PRF_A, { credentialId: CREDENTIAL });
    const before = records();
    const again = await tryActivateHardwareKey(current, PRF_A, { credentialId: CREDENTIAL, onChangedKey: () => false });
    assert.equal(again.ok, true);
    assert.deepEqual(again.asked, [], 'no question');
    assert.deepEqual(records(), before);
});

test('a different key from the same credential: the user is asked, and Cancel changes nothing', async () => {
    const first = await activateHardwareKey(current, PRF_A, { credentialId: CREDENTIAL });
    const firstHash = await hashOf(first);

    const second = await tryActivateHardwareKey(current, PRF_B, { credentialId: CREDENTIAL, onChangedKey: () => false });
    assert.equal(second.asked.length, 1, 'asked once');
    assert.equal(second.asked[0].previous, shortForm(firstHash), 'shown the fingerprint recorded before');
    assert.match(second.asked[0].next, FINGERPRINT);
    assert.notEqual(second.asked[0].next, second.asked[0].previous);

    assert.equal(second.ok, false, 'activation did not go through');
    assert.equal(await second.hk.getPublicKey(), null, 'the new key is not in use');
    await assert.rejects(second.hk.encryptMessage(await first.getPublicKey(), 'x'), /hk_no_private_key/);
    assert.deepEqual(records(), { [CREDENTIAL]: firstHash }, 'the record still holds the previous key');
    assert.equal(env.el('hkStatusBar').textContent, 'Activation cancelled. The new public key was not used.');
    assert.equal(env.el('hkMyKeyFingerprintValue').textContent, '');

    // Asked again next time; nothing was accepted on the quiet.
    const third = await tryActivateHardwareKey(current, PRF_B, { credentialId: CREDENTIAL, onChangedKey: () => false });
    assert.equal(third.asked.length, 1);
    assert.equal(third.ok, false);
});

test('a different key from the same credential: accepting it uses it and records it', async () => {
    const first = await activateHardwareKey(current, PRF_A, { credentialId: CREDENTIAL });
    const firstHash = await hashOf(first);

    const second = await tryActivateHardwareKey(current, PRF_B, { credentialId: CREDENTIAL, onChangedKey: () => true });
    assert.equal(second.ok, true);
    const secondHash = await hashOf(second.hk);
    assert.notEqual(secondHash, firstHash);
    assert.deepEqual(records(), { [CREDENTIAL]: secondHash }, 'the record now holds the accepted key');
    assert.equal(env.el('hkMyKeyFingerprintValue').textContent, shortForm(secondHash));

    // The accepted key is now the expected one: no question next time.
    const third = await tryActivateHardwareKey(current, PRF_B, { credentialId: CREDENTIAL, onChangedKey: () => false });
    assert.deepEqual(third.asked, []);
    assert.equal(third.ok, true);
});

test('without the dialog on the page, a changed key is never accepted', async () => {
    await activateHardwareKey(current, PRF_A, { credentialId: CREDENTIAL });
    const before = records();
    const second = await tryActivateHardwareKey(current, PRF_B, { credentialId: CREDENTIAL });   // real confirmChangedKey, no dialog element
    assert.equal(second.ok, false);
    assert.deepEqual(records(), before);
});

test('each credential has its own record', async () => {
    const one = await activateHardwareKey(current, PRF_A, { credentialId: CREDENTIAL });
    const two = await tryActivateHardwareKey(current, PRF_B, { credentialId: OTHER_CREDENTIAL, onChangedKey: () => false });
    assert.equal(two.ok, true);
    assert.deepEqual(two.asked, [], 'a different credential is not a changed key');
    assert.deepEqual(records(), { [CREDENTIAL]: await hashOf(one), [OTHER_CREDENTIAL]: await hashOf(two.hk) });
});

test('the record is removed when the stored credential is cleared', async () => {
    const one = await activateHardwareKey(current, PRF_A, { credentialId: CREDENTIAL });
    await tryActivateHardwareKey(current, PRF_B, { credentialId: OTHER_CREDENTIAL });
    assert.deepEqual(Object.keys(records()).sort(), [CREDENTIAL, OTHER_CREDENTIAL].sort());

    // The browser says the stored credential is gone: the app forgets it and tries to
    // register again (which the user then cancels).
    localStorage.setItem('hk.credentialId', OTHER_CREDENTIAL);
    navigator.credentials.get = async () => { throw Object.assign(new Error('gone'), { name: 'InvalidStateError' }); };
    navigator.credentials.create = async () => { throw Object.assign(new Error('cancelled'), { name: 'NotAllowedError' }); };
    const hk = new current.HardwareKeyModule({ i18nStrings: {}, keyx: new current.KeyExchangeModule({}) });
    assert.equal(await hk.detectAndRegister(), false);
    navigator.credentials.get = undefined;
    navigator.credentials.create = undefined;

    assert.equal(localStorage.getItem('hk.credentialId'), null, 'the credential id was cleared');
    assert.deepEqual(records(), { [CREDENTIAL]: await hashOf(one) }, 'and its record with it; the other credential keeps its own');

    // Clearing the last one removes the storage entry altogether.
    localStorage.setItem('hk.credentialId', CREDENTIAL);
    navigator.credentials.get = async () => { throw Object.assign(new Error('gone'), { name: 'InvalidStateError' }); };
    navigator.credentials.create = async () => { throw Object.assign(new Error('cancelled'), { name: 'NotAllowedError' }); };
    await new current.HardwareKeyModule({ i18nStrings: {}, keyx: new current.KeyExchangeModule({}) }).detectAndRegister();
    navigator.credentials.get = undefined;
    navigator.credentials.create = undefined;
    assert.equal(localStorage.getItem('hk.publicKeyHashes'), null);
});

test('a damaged record is ignored, not fatal', async () => {
    for (const damaged of ['not json', '[]', 'null', '"text"']) {
        localStorage.setItem('hk.publicKeyHashes', damaged);
        const { ok, hk, asked } = await tryActivateHardwareKey(current, PRF_A, { credentialId: CREDENTIAL, onChangedKey: () => false });
        assert.equal(ok, true, damaged);
        assert.deepEqual(asked, []);
        assert.deepEqual(records(), { [CREDENTIAL]: await hashOf(hk) });
    }
});

test('every place that clears the stored credential goes through the one routine', async () => {
    const { read } = await import('./helpers/repo.js');
    const source = read('js/modules/hardwarekey.js');
    assert.equal((source.match(/removeItem\('hk\.credentialId'\)/g) || []).length, 1, 'hk.credentialId is removed in #forgetStoredCredential only');
    assert.ok((source.match(/this\.#forgetStoredCredential\(\)/g) || []).length >= 6);
});
