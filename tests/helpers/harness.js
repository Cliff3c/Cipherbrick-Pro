// Drives the real app modules the way the page does, with software stand-ins for
// the hardware key and the wizard's form fields. Module classes are passed in so
// the same code can drive the current modules and the frozen v1.1 copies.
import { env } from './browser-env.js';

export const bytesToB64 = bytes => btoa(String.fromCharCode(...bytes));
export const b64ToBytes = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));

function makeApp(KeyExchangeModule) {
    const app = { i18nStrings: {}, currentMode: 'encrypt', _busy: false };
    app.keyx = new KeyExchangeModule(app);
    return app;
}

// Returns a HardwareKeyModule activated through its normal stored-credential path.
// The "authenticator" is a stub that answers the PRF request with prfOutput (32 bytes),
// so the module derives its key pair exactly as it would from a real hardware key.
//
// Each PRF output stands for a different credential (a different key, or a different
// credential on it), so the stored credential id is taken from the PRF output. Pass
// credentialId to model one credential that answers differently from last time.
export async function activateHardwareKey({ HardwareKeyModule, KeyExchangeModule }, prfOutput, { credentialId } = {}) {
    localStorage.setItem('hk.credentialId', credentialId ?? bytesToB64(Uint8Array.from(prfOutput).slice(0, 16)));
    localStorage.removeItem('hk.prfFailed');
    navigator.credentials.get = async () => ({
        getClientExtensionResults: () => ({ prf: { results: { first: Uint8Array.from(prfOutput).buffer } } }),
    });

    const hk = new HardwareKeyModule(makeApp(KeyExchangeModule));
    const ok = await hk.detectAndRegister();
    navigator.credentials.get = undefined;
    if (!ok) throw new Error('harness: hardware key activation failed');
    return hk;
}

// The same, for tests of what happens when activation does not go through: returns
// { hk, ok } instead of throwing, and lets the test answer the changed-key question.
export async function tryActivateHardwareKey({ HardwareKeyModule, KeyExchangeModule }, prfOutput, { credentialId, onChangedKey } = {}) {
    if (credentialId) localStorage.setItem('hk.credentialId', credentialId);
    navigator.credentials.get = async () => ({
        getClientExtensionResults: () => ({ prf: { results: { first: Uint8Array.from(prfOutput).buffer } } }),
    });
    const hk = new HardwareKeyModule(makeApp(KeyExchangeModule));
    const asked = [];
    if (onChangedKey) hk.confirmChangedKey = async (previous, next) => { asked.push({ previous, next }); return onChangedKey(previous, next); };
    const ok = await hk.detectAndRegister();
    navigator.credentials.get = undefined;
    return { hk, ok, asked };
}

// Returns a WizardModule holding the given key pair, as if the user had imported it.
export async function makeWizard({ WizardModule, KeyExchangeModule }, { privateKeyPkcs8, publicKey }) {
    const wizard = new WizardModule(makeApp(KeyExchangeModule));
    wizard.state.keyPair = {
        privateKey: await wizard.app.keyx.importPrivateKeyPkcs8(privateKeyPkcs8),
        publicKey: await wizard.app.keyx.importPublicKeyAuto(publicKey),
    };
    wizard.state.publicKeyB64 = publicKey;
    wizard.state.privateKeyB64 = privateKeyPkcs8;
    return wizard;
}

// Generates a throwaway wizard key pair in the formats the wizard itself exports.
export async function generateWizardKeys({ KeyExchangeModule }) {
    const keyx = new KeyExchangeModule({});
    const pair = await keyx.generateKeyPair();
    return {
        privateKeyPkcs8: await keyx.exportPrivateKeyPkcs8(pair.privateKey),
        publicKey: await keyx.exportPublicKey(pair.publicKey),
    };
}

// Runs a wizard handler and turns the wizard's on-screen error into an exception.
async function runWizard(wizard, handler) {
    const errors = [];
    const originalShowError = wizard.showError;
    const originalConsoleError = console.error;
    wizard.showError = message => errors.push(message);
    console.error = () => {};
    try {
        await handler();
    } finally {
        wizard.showError = originalShowError;
        console.error = originalConsoleError;
    }
    if (errors.length) throw new Error(errors.join('; '));
}

// Sender side of the Key Exchange wizard: returns { shareString, key, salt }.
export async function createShareString(wizard, recipientPublicKey) {
    env.el('recipientPublicKey').value = recipientPublicKey;
    Object.assign(wizard.state, { aesKey: '', salt: '', shareString: '' });
    await runWizard(wizard, () => wizard.handleCreateShareString());
    const { shareString, aesKey: key, salt } = wizard.state;
    return { shareString, key, salt };
}

// Recipient side of the Key Exchange wizard: returns { key, salt }.
export async function openShareString(wizard, shareString) {
    env.el('receivedShareString').value = shareString;
    Object.assign(wizard.state, { aesKey: '', salt: '' });
    await runWizard(wizard, () => wizard.handleDecryptShareString());
    const { aesKey: key, salt } = wizard.state;
    if (!key || !salt) throw new Error('harness: share string produced no credentials');
    return { key, salt };
}

// Waits until check() returns something truthy and returns it. For values the modules
// fill in without being awaited (the wizard's fingerprints). Gives up after `ms`.
export async function waitUntil(check, ms = 5000) {
    const deadline = Date.now() + ms;
    for (;;) {
        const value = check();
        if (value) return value;
        if (Date.now() > deadline) return value;
        // setImmediate, not setTimeout: browser-env.js lets timers end the process, and this must not.
        await new Promise(resolve => setImmediate(resolve));
    }
}
