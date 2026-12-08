// Browser smoke test: loads the real app in headless Chrome and uses it the way a
// person would. It catches what the Node tests cannot: a module that fails to load,
// a Content Security Policy violation, a file missing from the offline cache.
//
// Chrome only. Safari and iOS must be checked by hand for everything this covers.
// Skips (does not fail) when no Chrome is installed; set CHROME_PATH to point at one.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { findChrome, serveFiles, launchChrome } from './browser/chrome.js';
import { ROOT } from './helpers/repo.js';

const chromePath = findChrome();
const skip = chromePath ? false : 'no Chrome, Chromium or Edge found (set CHROME_PATH to run the browser smoke test)';

const KEY = 'gT7#qLp2!xVz9@Rm4&Wd8$Ks';   // long and mixed, so the weak-key prompt stays out of the way
const SALT = 'smoke-test-salt';
const MESSAGE = 'Browser smoke test ✓ Привет 日本語 🙂';

let server, page;

before(async () => {
    if (skip) return;
    server = await serveFiles(ROOT);
    page = await launchChrome(chromePath);
});

after(async () => {
    await page?.close();
    await server?.stop();   // harmless if the offline tests already stopped it
});

// Fails the test if the page reported any error since the last call.
function assertNoPageErrors(when) {
    const errors = page.errors.splice(0);
    assert.deepEqual(errors, [], `the page reported errors ${when}`);
}

const appReady = () => page.waitFor(
    `document.readyState === 'complete' && document.getElementById('modeDesc')?.textContent.length > 0`,
    'the app to finish starting');

// Chooses a mode through the Settings dialog, as a user does.
async function chooseMode(mode) {
    await page.evaluate(`document.querySelector('[data-bs-target="#settingsModal"]').click()`);
    // Bootstrap ignores a close request while the dialog is still animating open, so wait for the animation.
    await page.waitFor(
        `document.getElementById('settingsModal').classList.contains('show') && bootstrap.Modal.getInstance(document.getElementById('settingsModal'))?._isTransitioning === false`,
        'Settings to open');
    await page.evaluate(`(() => {
        const select = document.getElementById('modeSelect');
        select.value = ${JSON.stringify(mode)};
        select.dispatchEvent(new Event('change', { bubbles: true }));
        document.getElementById('saveSettingsBtn').click();
    })()`);
    await page.waitFor(
        `!document.getElementById('settingsModal').classList.contains('show') && !document.querySelector('.modal-backdrop') && bootstrap.Modal.getInstance(document.getElementById('settingsModal'))?._isTransitioning === false`,
        'Settings to close');
}

// Fills the form, presses Run, and returns what the output box shows.
// Without `input`, the message box is left as it is (something else filled it).
async function run(action, input) {
    if (input !== undefined) {
        await page.evaluate(`document.getElementById(${JSON.stringify(action + 'Btn')}).click()`);
        await page.waitFor(`document.getElementById(${JSON.stringify(action + 'Btn')}).classList.contains('mode-button-active')`, `${action} mode`);
        await page.evaluate(`document.getElementById('inputText').value = ${JSON.stringify(input)}; 1`);
    }
    await page.evaluate(`(() => {
        document.getElementById('key').value = ${JSON.stringify(KEY)};
        document.getElementById('salt').value = ${JSON.stringify(SALT)};
        document.getElementById('outputText').value = '';
        document.getElementById('processButton').click();
    })()`);
    await page.waitFor(
        `!document.getElementById('processButton').hasAttribute('disabled') && (document.getElementById('outputText').value || !document.getElementById('messageBox').classList.contains('d-none'))`,
        `${action} to finish`);
    return page.evaluate(`document.getElementById('outputText').value`);
}

async function encryptThenDecrypt(mode) {
    await chooseMode(mode);
    const ciphertext = await run('encrypt', MESSAGE);
    assert.match(ciphertext, /^CB2:/, `${mode} mode output`);
    assert.equal(await run('decrypt', ciphertext), MESSAGE, `${mode} mode round trip`);
    return ciphertext;
}

// What phones do to pasted text, through each place the page accepts a message.
async function decryptDamagedCopies(mode, ciphertext) {
    const payloadString = `CipherBrick|encrypt|${mode === 'simple' ? 'stealth|' : ''}${ciphertext}`;
    // Standard-mode text has no padding, so put back the "=" a v1.1 sender would have written.
    const mathResults = mode === 'simple' ? `${ciphertext} 0 in` : `${ciphertext}= 0 in`;

    assert.equal(await run('decrypt', ` ${mathResults}\n`), MESSAGE, 'text added by iOS Math Results');
    assert.equal(await run('decrypt', `cb2:${ciphertext.slice(4)}\n`), MESSAGE, 'lowercased marker');
    assert.equal(await run('decrypt', `${payloadString}\n`), MESSAGE, 'a whole payload string in the message box');

    await run('decrypt', '');   // empties the message box; the Payload box must fill it
    await page.evaluate(`(() => {
        document.getElementById('pastedPayload').value = ${JSON.stringify(` cipherbrick${payloadString.slice(11)} \n`)};
        document.getElementById('usePayloadBtn').click();
    })()`);
    await page.waitFor(`document.getElementById('inputText').value`, 'the Payload box to fill the message box');
    assert.equal(await run('decrypt'), MESSAGE, 'the Payload box');

    // Unwrapping payload strings is for decrypting only. A message that happens to
    // start with "CipherBrick|" is encrypted as written.
    const lookalike = `CipherBrick|encrypt|${mode === 'simple' ? 'stealth|' : ''}not a payload, just my message`;
    assert.equal(await run('decrypt', await run('encrypt', lookalike)), lookalike, 'a message that looks like a payload string');

    if (mode === 'simple') {
        // Damage that cannot be repaired must end in the "Decryption failed" message and an
        // empty output box. (The page logs the error to the console; that entry is expected.)
        const broken = `${ciphertext.slice(0, 30)}\n${ciphertext.slice(30)}`;
        assert.equal(await run('decrypt', broken), '', 'no text is shown for a message that cannot be read');
        assert.match(await page.evaluate(`document.getElementById('messageBox').textContent`), /Decryption failed/);
        assert.equal(page.errors.splice(0).length, 1, 'one console entry for the failed decryption');
    }
}

test('the driver notices a Content Security Policy violation', { skip }, async () => {
    await page.goto(`${server.origin}/`);
    await appReady();
    page.errors.length = 0;
    // An inline script is exactly what the CSP forbids.
    await page.evaluate(`document.head.appendChild(Object.assign(document.createElement('script'), { textContent: 'window.inlineRan = true' })); 1`);
    await page.waitFor(`true`);
    assert.equal(await page.evaluate(`window.inlineRan === true`), false, 'the CSP blocked the inline script');
    const errors = page.errors.splice(0);
    assert.ok(errors.some(error => /Content Security Policy/i.test(error)), `violation was reported: ${JSON.stringify(errors)}`);
});

test('the app loads with no console or CSP errors', { skip }, async () => {
    await page.goto(`${server.origin}/`);
    await appReady();
    await page.waitFor(`navigator.serviceWorker.ready.then(() => true)`, 'the service worker');
    assertNoPageErrors('while loading');
});

test('Settings shows the app version, and the wizard\'s final steps carry the two reminders', { skip }, async () => {
    const { APP_VERSION } = await import('../js/modules/version.js');
    assert.equal(await page.evaluate(`document.getElementById('appVersionText').textContent`), `Version ${APP_VERSION}`);

    const reminders = await page.evaluate(`['sendResult', 'receiveResult'].map(id => [...document.querySelectorAll('#' + id + ' [data-i18n="wizard_compare_fingerprints"], #' + id + ' [data-i18n="wizard_delete_key_file"]')].map(el => el.textContent.trim()))`);
    for (const panel of reminders) {
        assert.equal(panel.length, 2);
        assert.match(panel[0], /compare fingerprints with your contact/);
        assert.match(panel[1], /cipherbrick-keys\.json/);
    }
    assertNoPageErrors('reading Settings and the wizard');
});

test('the message box switches off keyboard corrections in decrypt mode only', { skip }, async () => {
    const attributes = `['autocorrect', 'autocapitalize', 'spellcheck'].map(name => document.getElementById('inputText').getAttribute(name))`;
    const choose = async action => {
        await page.evaluate(`document.getElementById(${JSON.stringify(action + 'Btn')}).click()`);
        await page.waitFor(`document.getElementById(${JSON.stringify(action + 'Btn')}).classList.contains('mode-button-active')`, `${action} mode`);
    };
    assert.deepEqual(await page.evaluate(attributes), [null, null, null], 'encrypt mode at start');
    await choose('decrypt');
    assert.deepEqual(await page.evaluate(attributes), ['off', 'none', 'false'], 'decrypt mode');
    await choose('encrypt');
    assert.deepEqual(await page.evaluate(attributes), [null, null, null], 'back in encrypt mode');
    assertNoPageErrors('while switching modes');
});

test('the strength meter rates keys as they are typed', { skip }, async () => {
    const rate = key => page.evaluate(`(() => {
        const field = document.getElementById('key');
        field.value = ${JSON.stringify(key)};
        field.dispatchEvent(new Event('input', { bubbles: true }));
        const bar = document.getElementById('keyStrengthBar');
        return [document.getElementById('keyStrengthText').textContent, ['weak', 'moderate', 'strong'].filter(name => bar.classList.contains(name)).join(' '), bar.style.width];
    })()`);
    assert.deepEqual(await rate('password123'), ['Weak', 'weak', '25%']);
    assert.deepEqual(await rate('Tr0ub4dor&3xx'), ['Moderate', 'moderate', '60%']);
    assert.deepEqual(await rate(KEY), ['Strong', 'strong', '100%']);
    assert.deepEqual(await rate(''), ['–', 'weak', '0%']);
    assertNoPageErrors('while typing keys');
});

// Reads the key and salt fields and what the page shows about them.
const keyAndSalt = () => page.evaluate(`({
    key: document.getElementById('key').value,
    keyShown: document.getElementById('key').type === 'text',
    strength: document.getElementById('keyStrengthText').textContent,
    salt: document.getElementById('salt').value,
    message: document.getElementById('messageBox').textContent,
})`);
const click = id => page.evaluate(`document.getElementById(${JSON.stringify(id)}).click()`);
// Runs `action` (page JavaScript) and returns the delays of the timers it started, in
// milliseconds. The timers still run normally; window.__timers keeps their callbacks so a
// test can run one at once instead of waiting 30 seconds.
const timersStartedBy = action => page.evaluate(`(() => {
    const realSetTimeout = window.setTimeout;
    window.__timers = [];
    window.setTimeout = (callback, delay, ...rest) => { window.__timers.push({ callback, delay }); return realSetTimeout(callback, delay, ...rest); };
    try { ${action}; } finally { window.setTimeout = realSetTimeout; }
    return window.__timers.map(timer => timer.delay);
})()`);
const runTimerNow = delay => page.evaluate(`window.__timers.find(timer => timer.delay === ${delay}).callback(); 1`);

// True when the element takes up no space, whether it or something around it is hidden.
const hidden = id => page.evaluate(`document.getElementById(${JSON.stringify(id)}).getClientRects().length === 0`);

// Presses Run with the key and salt already in the form, after putting `input` in the message box.
async function runWithCurrentKey(input) {
    await page.evaluate(`document.getElementById('inputText').value = ${JSON.stringify(input)}; document.getElementById('outputText').value = ''; document.getElementById('processButton').click(); 1`);
    return page.waitFor(`!document.getElementById('processButton').hasAttribute('disabled') && document.getElementById('outputText').value`, 'Run to finish');
}

// Switching between encrypt and decrypt empties the form, key and salt included.
async function switchTo(action) {
    await click(`${action}Btn`);
    await page.waitFor(`document.getElementById(${JSON.stringify(action + 'Btn')}).classList.contains('mode-button-active')`, `${action} mode`);
}

// Presses the Passphrase button and checks what lands in the key field.
// The word list is loaded on first use, so this also proves the page can fetch it.
async function generatePassphraseAndCheck() {
    await page.evaluate(`document.getElementById('key').value = ''; 1`);
    await click('generatePassphraseBtn');
    await page.waitFor(`document.getElementById('key').value`, 'the passphrase');
    const result = await keyAndSalt();
    assert.match(result.key, /^[a-z]+(-[a-z]+){5}$/, 'six lowercase words joined by five single hyphens');
    assert.equal(result.keyShown, true, 'the passphrase is shown');
    assert.equal(result.strength, 'Strong');
    assert.match(result.message, /Key generated/);
}

// On a phone the whole Encrypt screen should fit, as it did in v1.1, so the Generate and
// Copy controls sit inside the key and salt fields instead of on lines of their own.
test('on a phone, the Generate and Copy controls add no lines, and have names', { skip }, async () => {
    await page.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 668, deviceScaleFactor: 2, mobile: true });
    try {
        await chooseMode('standard');
        await switchTo('encrypt');
        const layout = await page.evaluate(`(() => {
            const top = id => Math.round(document.getElementById(id).getBoundingClientRect().top);
            return { key: top('key'), keyMenu: top('generateKeyMenu'), keyCopy: top('copyKeyBtn'), salt: top('salt'), saltNew: top('generateSaltBtn'), saltCopy: top('copySaltBtn') };
        })()`);
        assert.deepEqual([layout.keyMenu, layout.keyCopy], [layout.key, layout.key], 'key controls on the key field\'s line');
        assert.deepEqual([layout.saltNew, layout.saltCopy], [layout.salt, layout.salt], 'salt controls on the salt field\'s line');
        const names = await page.evaluate(`['generateKeyMenu', 'generateSaltBtn', 'copyKeyBtn', 'copySaltBtn'].map(id => document.getElementById(id).getAttribute('aria-label'))`);
        assert.deepEqual(names, ['Random key / Passphrase', 'Random salt', 'Copy', 'Copy']);
        assertNoPageErrors('at phone width');
    } finally {
        await page.send('Emulation.clearDeviceMetricsOverride');
    }
});

test('Generate buttons fill in a strong key and a salt that then encrypt and decrypt', { skip }, async () => {
    await chooseMode('standard');
    await switchTo('encrypt');
    assert.deepEqual([await hidden('generateKeyMenu'), await hidden('generateSaltBtn')], [false, false], 'shown in encrypt mode');

    await click('generateKeyBtn');
    const afterKey = await keyAndSalt();
    assert.match(afterKey.key, /^[A-Za-z0-9!@#$%^&*\-_+]{32}$/, 'a 32-character key');
    assert.equal(afterKey.keyShown, true, 'the generated key is shown');
    assert.equal(afterKey.strength, 'Strong');
    assert.match(afterKey.message, /Key generated/);

    await click('generateSaltBtn');
    const afterSalt = await keyAndSalt();
    assert.match(afterSalt.salt, /^[A-Za-z0-9]{16}$/, 'a 16-character salt');
    assert.equal(afterSalt.key, afterKey.key, 'generating a salt leaves the key alone');
    assert.match(afterSalt.message, /Salt generated/);

    await click('generateKeyBtn');
    assert.notEqual((await keyAndSalt()).key, afterKey.key, 'a second press gives a different key');

    await generatePassphraseAndCheck();

    // The generated pair works: encrypt with it, then decrypt as the recipient would, typing it in.
    const { key, salt } = await keyAndSalt();
    const ciphertext = await runWithCurrentKey(MESSAGE);
    await switchTo('decrypt');
    const afterSwitch = await keyAndSalt();
    assert.deepEqual([afterSwitch.key, afterSwitch.salt, afterSwitch.keyShown], ['', '', false], 'changing mode empties the form and hides the key field again');
    assert.deepEqual([await hidden('generateKeyMenu'), await hidden('generateSaltBtn')], [true, true], 'hidden in decrypt mode');
    await page.evaluate(`document.getElementById('key').value = ${JSON.stringify(key)}; document.getElementById('salt').value = ${JSON.stringify(salt)}; 1`);
    assert.equal(await runWithCurrentKey(ciphertext), MESSAGE);

    // Reset also empties the form and hides a key that was on show.
    await switchTo('encrypt');
    await click('generateKeyBtn');
    assert.equal((await keyAndSalt()).keyShown, true);
    await click('clearButton');
    const afterReset = await keyAndSalt();
    assert.deepEqual([afterReset.key, afterReset.salt, afterReset.keyShown], ['', '', false]);

    // Simple mode has no salt, so no salt buttons; the key buttons stay.
    await chooseMode('simple');
    await switchTo('encrypt');
    assert.deepEqual([await hidden('generateKeyMenu'), await hidden('generateSaltBtn')], [false, true], 'Simple mode');
    await chooseMode('standard');
    assertNoPageErrors('using the Generate buttons');
});

test('a generated key hides after 30 seconds, a typed one after 10, and Copy works on a hidden key', { skip }, async () => {
    await switchTo('encrypt');

    // Generated: one 30-second timer. Running it hides the field and leaves the key in place.
    const afterGenerating = await timersStartedBy(`document.getElementById('generateKeyBtn').click()`);
    assert.ok(afterGenerating.includes(30000), `timers started: ${afterGenerating}`);
    const generated = await keyAndSalt();
    assert.equal(generated.keyShown, true);
    await runTimerNow(30000);
    assert.deepEqual([(await keyAndSalt()).keyShown, (await keyAndSalt()).key], [false, generated.key], 'hidden, not emptied');

    // Copy on the hidden key: the key reaches the clipboard, with the same auto-clear as
    // the output box's Copy button (same routine, same countdown, same clearing).
    await page.evaluate(`window.__clipboard = []; navigator.clipboard.writeText = async text => { window.__clipboard.push(text); }; sessionStorage.setItem('skipClipboardModal', 'true'); 1`);
    const seconds = Number(await page.evaluate(`document.getElementById('clipboardTimeout').value`));
    await click('copyKeyBtn');
    await page.waitFor(`window.__clipboard.length === 1`, 'the key to be copied');
    assert.equal(await page.evaluate(`window.__clipboard[0]`), generated.key);
    assert.equal((await keyAndSalt()).message, `Copied! Clipboard will be cleared in ${seconds} seconds.`);
    const remaining = await page.evaluate(`window.clipboardExpiresAt - Date.now()`);
    assert.ok(remaining > (seconds - 2) * 1000 && remaining <= seconds * 1000, `clipboard countdown is ${remaining} ms`);
    await page.evaluate(`window.clipboardExpiresAt = Date.now(); 1`);   // let the countdown run out now
    await page.waitFor(`window.__clipboard.length === 2`, 'the clipboard to be cleared');
    assert.equal(await page.evaluate(`window.__clipboard[1]`), '', 'the clipboard is emptied when the countdown ends');
    assert.equal(await page.evaluate(`window.clipboardExpiresAt`), null);
    await page.waitFor(`document.getElementById('messageBox').textContent === 'Clipboard cleared.'`, 'the "Clipboard cleared." message');

    // A passphrase is a generated key too.
    await page.evaluate(`document.getElementById('key').value = ''; 1`);
    const afterPassphrase = await timersStartedBy(`document.getElementById('generatePassphraseBtn').click()`);
    await page.waitFor(`document.getElementById('key').value`, 'the passphrase');
    // The word list loads asynchronously, so the timer may start after the capture ends; check the outcome instead.
    assert.equal((await keyAndSalt()).keyShown, true, `timers captured: ${afterPassphrase}`);

    // Typed: showing the field and typing starts a 10-second timer, as before.
    await click('clearButton');
    await click('toggleKeyVisibility');
    const afterTyping = await timersStartedBy(`
        document.getElementById('key').value = 'typed by hand';
        document.getElementById('key').dispatchEvent(new Event('input', { bubbles: true }))`);
    assert.deepEqual(afterTyping, [10000]);
    await runTimerNow(10000);
    assert.deepEqual([(await keyAndSalt()).keyShown, (await keyAndSalt()).key], [false, 'typed by hand']);

    // Typing into a generated key that is still on show restarts the wait at 10 seconds.
    await click('generateKeyBtn');
    const afterEditing = await timersStartedBy(`document.getElementById('key').dispatchEvent(new Event('input', { bubbles: true }))`);
    assert.deepEqual(afterEditing, [10000]);

    await click('clearButton');
    await page.evaluate(`sessionStorage.removeItem('skipClipboardModal'); 1`);
    assertNoPageErrors('with the key hide timers and Copy');
});

test('Standard mode encrypts and decrypts through the page', { skip }, async () => {
    const ciphertext = await encryptThenDecrypt('standard');
    assert.doesNotMatch(ciphertext, /=/, 'no "=" padding in Standard-mode output');
    await decryptDamagedCopies('standard', ciphertext);
    assertNoPageErrors('in Standard mode');
});

test('Simple mode encrypts and decrypts through the page', { skip }, async () => {
    const ciphertext = await encryptThenDecrypt('simple');
    await decryptDamagedCopies('simple', ciphertext);
    assertNoPageErrors('in Simple mode');
});

// Switching between Encrypt and Decrypt stops the QR scanner and the audio module, which
// takes a moment. Run can be pressed before that finishes, and the result must survive
// the end of the switch. Here the audio reset is held open until the result is in.
test('a result that arrives while the mode switch is still finishing stays on screen', { skip }, async () => {
    await chooseMode('standard');
    await page.evaluate(`(() => {
        const reset = app.audioTx.forceAudioModuleReset.bind(app.audioTx);
        window.restoreAudioReset = () => { app.audioTx.forceAudioModuleReset = reset; };
        app.audioTx.forceAudioModuleReset = async () => { await new Promise(go => { window.finishAudioReset = go; }); return reset(); };
        window.switchDone = false;
        app.setMode('encrypt').then(() => { window.switchDone = true; });
        document.getElementById('key').value = ${JSON.stringify(KEY)};
        document.getElementById('salt').value = ${JSON.stringify(SALT)};
        document.getElementById('inputText').value = ${JSON.stringify(MESSAGE)};
        document.getElementById('processButton').click();
        return 1;
    })()`);
    const output = await page.waitFor(`document.getElementById('outputText').value`, 'the encryption to finish during the switch');
    assert.match(output, /^CB2:/);
    await page.evaluate(`window.finishAudioReset(); 1`);
    await page.waitFor(`window.switchDone`, 'the mode switch to finish');
    try {
        assert.deepEqual(await page.evaluate(`({
            output: document.getElementById('outputText').value,
            outputShown: document.getElementById('outputTextContainer').style.display !== 'none',
        })`), { output, outputShown: true });
    } finally {
        await page.evaluate(`window.finishAudioReset?.(); window.restoreAudioReset(); 1`);
        await click('clearButton');
    }
    assertNoPageErrors('when Run is pressed during a mode switch');
});

// Adds a simulated USB security key that supports PRF. Chrome answers WebAuthn requests
// from it instead of asking for a real one.
let securityKeyId;
async function plugInSecurityKey() {
    ({ authenticatorId: securityKeyId } = await page.send('WebAuthn.addVirtualAuthenticator', { options: {
        protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'usb',
        hasResidentKey: true, hasUserVerification: true, isUserVerified: true, hasPrf: true,
        automaticPresenceSimulation: true,   // "touches" the key whenever the page asks
    } }));
}

// Switches to HKPM and activates the simulated security key. Returns the public key.
// The first activation asks which kind of authenticator to use; later ones find the
// stored credential and do not ask.
async function activateHkpm() {
    await chooseMode('hkpm');
    await page.evaluate(`delete document.getElementById('hkMyKeyText').dataset.fullKey; document.getElementById('hkGetMyKeyBtn').click()`);
    const asked = await page.waitFor(
        `document.getElementById('hkMyKeyText').dataset.fullKey ? 'ready' : (bootstrap.Modal.getInstance(document.getElementById('hkAuthChoiceModal'))?._isTransitioning === false && document.getElementById('hkAuthChoiceModal').classList.contains('show') ? 'choose' : '')`,
        'the hardware key or the authenticator choice');
    if (asked === 'choose') await page.evaluate(`document.getElementById('hkChoiceHardware').click()`);
    return page.waitFor(`document.getElementById('hkMyKeyText').dataset.fullKey`, 'the hardware key to activate');
}

// Logs each step of Run with a timestamp (console.debug, collected in page.log), so that a
// stalled step can be told apart from one that never started. Test code only: it wraps the
// app's public methods in the page; the app itself is unchanged.
async function traceHkpmSteps() {
    await page.evaluate(`(() => {
        const t0 = performance.now();
        const say = text => console.debug('[trace ' + ((performance.now() - t0) / 1000).toFixed(2) + 's] ' + text);
        const wrap = (obj, name, label) => {
            const original = obj[name].bind(obj);
            obj[name] = async (...args) => {
                say(label + ' start');
                try { const result = await original(...args); say(label + ' done'); return result; }
                catch (err) { say(label + ' threw ' + (err && (err.name + ': ' + err.message))); throw err; }
            };
        };
        wrap(app, 'process', 'app.process');
        wrap(app, 'setMode', 'app.setMode');
        wrap(app.hardwareKey, 'process', 'hk.process');
        wrap(app.hardwareKey, 'encryptMessage', 'hk.encryptMessage');
        wrap(app.hardwareKey, 'decryptMessage', 'hk.decryptMessage');
        wrap(navigator.credentials, 'get', 'credentials.get');
        const clearSession = app.hardwareKey.clearSession.bind(app.hardwareKey);
        app.hardwareKey.clearSession = (...args) => { say('hk.clearSession'); return clearSession(...args); };
        const ui = app.uiModule, showMessage = ui.showMessage.bind(ui);
        ui.showMessage = (message, type, ...rest) => { if (message) say('message (' + type + '): ' + message); return showMessage(message, type, ...rest); };
        return 1;
    })()`);
}

// What the page shows, for the error message when an HKPM step does not finish.
async function stallReport() {
    const state = await page.evaluate(`(() => {
        const $ = id => document.getElementById(id);
        return {
            busy: app._busy, currentMode: app.currentMode, shownMode: app.shownMode,
            encryptActive: $('encryptBtn').classList.contains('mode-button-active'),
            decryptActive: $('decryptBtn').classList.contains('mode-button-active'),
            runDisabled: $('processButton').disabled, runVisible: $('processButton').offsetParent !== null,
            message: $('messageBox').textContent.trim(), messageClass: $('messageBox').className,
            input: $('inputText').value.slice(0, 60), output: $('outputText').value.slice(0, 60),
            recipient: $('hkRecipientKeyInput').value.slice(0, 30), activated: Boolean($('hkMyKeyText').dataset.fullKey),
            hkStatus: $('hkStatusBar')?.textContent.trim(),
            openModals: [...document.querySelectorAll('.modal.show')].map(modal => modal.id),
            visibility: document.visibilityState, focused: document.hasFocus(),
        };
    })()`).catch(err => ({ couldNotRead: err.message }));
    const credentials = await page.send('WebAuthn.getCredentials', { authenticatorId: securityKeyId })
        .then(({ credentials }) => credentials.map(c => ({ signCount: c.signCount, resident: c.isResidentCredential })))
        .catch(err => err.message);
    return { state, credentials, log: page.log.slice(-40) };
}

// HKPM needs an authenticator. Chrome can simulate a security key that supports the PRF
// extension, which exercises the real WebAuthn calls and the real key derivation.
// The message is encrypted to the key's own public key so one simulated key is enough.
test('HKPM activates with a simulated security key, then encrypts and decrypts', { skip }, async () => {
    await page.send('WebAuthn.enable');
    await plugInSecurityKey();
    const publicKey = await activateHkpm();
    await traceHkpmSteps();

    // If a step does not finish in time, keep watching for 30 more seconds (slow, or stuck?),
    // then fail with what the page shows and the trace of the steps.
    const press = async (action, fill) => {
        await page.evaluate(`console.debug('[test] press ${action}'); document.getElementById(${JSON.stringify(action + 'Btn')}).click()`);
        await page.waitFor(`document.getElementById(${JSON.stringify(action + 'Btn')}).classList.contains('mode-button-active')`, `${action} mode`);
        await page.evaluate(`(() => { ${fill}; document.getElementById('outputText').value = ''; console.debug('[test] click Run'); document.getElementById('processButton').click(); })()`);
        const output = `document.getElementById('outputText').value`;
        try {
            return await page.waitFor(output, `HKPM ${action} to finish`);
        } catch (err) {
            const timedOutAt = Date.now();
            const late = await page.waitFor(output, 'a late result', 30000).catch(() => null);
            const report = await stallReport();
            report.afterTimeout = late ? `finished ${((Date.now() - timedOutAt) / 1000).toFixed(1)} s after the timeout` : 'still not finished 30 s after the timeout';
            throw new Error(`${err.message}\n${JSON.stringify(report, null, 2)}`);
        }
    };
    const payload = await press('encrypt', `
        document.getElementById('hkRecipientKeyInput').value = ${JSON.stringify(publicKey)};
        document.getElementById('hkRecipientKeyInput').dispatchEvent(new Event('input', { bubbles: true }));
        document.getElementById('inputText').value = ${JSON.stringify(MESSAGE)}`);
    assert.match(payload, /^CBHK1:[A-Za-z0-9]+$/, 'no "=" padding');
    const pasted = {
        'as copied': payload,
        'text added by iOS Math Results': `${payload}= 0 in`,
        'lowercased label and a trailing newline': `cbhk1:${payload.slice(6)}\n`,
        'a whole payload string in the message box': `CipherBrick|encrypt|${payload}`,
        'a damaged copy of the recipient key was used to encrypt': await press('encrypt', `
            document.getElementById('hkRecipientKeyInput').value = ${JSON.stringify(`${publicKey} 0 in`)};
            document.getElementById('inputText').value = ${JSON.stringify(MESSAGE)}`),
    };
    for (const [what, text] of Object.entries(pasted)) {
        assert.equal(await press('decrypt', `document.getElementById('inputText').value = ${JSON.stringify(text)}`), MESSAGE, what);
    }
    // The first step of v1.1's CBHK1 reader, word for word, on the unpadded payload.
    assert.equal(await page.evaluate(`JSON.parse(atob(${JSON.stringify(payload)}.slice(6))).version`), 'CBHK1', 'v1.1 can unpack the envelope in this browser');

    await chooseMode('standard');
    assertNoPageErrors('in HKPM mode');
});

// The app remembers the public key each credential gave. If the same credential gives a
// different one, it must say so and let the user decide; here the record is changed by
// hand to stand for "last time this key gave something else".
test('HKPM shows the key fingerprint, and warns before using a key that has changed', { skip }, async () => {
    await activateHkpm();
    const fingerprint = await page.evaluate(`document.getElementById('hkMyKeyFingerprintValue').textContent`);
    assert.match(fingerprint, /^[0-9A-F]{4}( [0-9A-F]{4}){3}$/, 'fingerprint shown under the public key');
    assert.equal(await hidden('hkMyKeyFingerprint'), false);
    const stored = JSON.parse(await page.evaluate(`localStorage.getItem('hk.publicKeyHashes')`));
    const [credentialId, hash] = Object.entries(stored)[0];
    assert.equal(Object.keys(stored).length, 1);
    assert.equal(credentialId, await page.evaluate(`localStorage.getItem('hk.credentialId')`));
    assert.match(hash, /^[0-9a-f]{64}$/);
    assert.equal(hash.slice(0, 16).toUpperCase().match(/.{4}/g).join(' '), fingerprint, 'the fingerprint is the start of the stored hash');

    const earlier = 'ab'.repeat(32);   // what the key "gave last time"
    const reopenAndActivate = async () => {
        await page.send('Page.reload');
        await page.waitFor(`document.readyState === 'complete' && performance.getEntriesByType('navigation')[0].type === 'reload'`, 'the reload');
        await appReady();
        await page.evaluate(`document.getElementById('hkGetMyKeyBtn').click()`);
    };
    const dialogOpen = `document.getElementById('hkKeyChangedModal').classList.contains('show') && bootstrap.Modal.getInstance(document.getElementById('hkKeyChangedModal'))?._isTransitioning === false`;
    const dialogClosed = `!document.getElementById('hkKeyChangedModal').classList.contains('show') && bootstrap.Modal.getInstance(document.getElementById('hkKeyChangedModal'))?._isTransitioning === false`;

    // Cancel: the key is not used and the record is left as it was.
    await page.evaluate(`localStorage.setItem('hk.publicKeyHashes', ${JSON.stringify(JSON.stringify({ [credentialId]: earlier }))}); 1`);
    await reopenAndActivate();
    await page.waitFor(dialogOpen, 'the changed-key warning');
    const warning = await page.evaluate(`({
        title: document.getElementById('hkKeyChangedLabel').textContent,
        body: document.querySelector('#hkKeyChangedModal .modal-body p').textContent,
        previous: document.getElementById('hkKeyChangedPrevious').textContent,
        next: document.getElementById('hkKeyChangedNew').textContent })`);
    assert.equal(warning.title, 'Your public key has changed');
    assert.match(warning.body, /different public key than the last time it was used on this device/);
    assert.match(warning.body, /cannot reach the new one/);
    assert.match(warning.body, /older messages may not decrypt/);
    assert.deepEqual([warning.previous, warning.next], ['ABAB ABAB ABAB ABAB', fingerprint]);
    await page.evaluate(`document.querySelector('#hkKeyChangedModal [data-bs-dismiss="modal"]').click()`);
    await page.waitFor(dialogClosed, 'the warning to close');
    await page.waitFor(`document.getElementById('hkStatusBar').textContent.includes('Activation cancelled')`, 'the cancelled status');
    assert.equal(await hidden('hkPublicKeyContainer'), true, 'no public key is shown');
    assert.deepEqual(JSON.parse(await page.evaluate(`localStorage.getItem('hk.publicKeyHashes')`)), { [credentialId]: earlier }, 'record untouched');

    // Accept: the key is used and becomes the recorded one.
    await reopenAndActivate();
    await page.waitFor(dialogOpen, 'the changed-key warning again');
    await page.evaluate(`document.getElementById('hkKeyChangedAccept').click()`);
    await page.waitFor(`document.getElementById('hkMyKeyText').dataset.fullKey`, 'the hardware key to activate');
    assert.equal(await page.evaluate(`document.getElementById('hkMyKeyFingerprintValue').textContent`), fingerprint);
    assert.deepEqual(JSON.parse(await page.evaluate(`localStorage.getItem('hk.publicKeyHashes')`)), { [credentialId]: hash });

    // And with the record matching again, no question is asked.
    await reopenAndActivate();
    await page.waitFor(`document.getElementById('hkMyKeyText').dataset.fullKey`, 'the hardware key to activate');
    assert.equal(await page.evaluate(`document.getElementById('hkKeyChangedModal').classList.contains('show')`), false);

    await chooseMode('standard');
    assertNoPageErrors('checking the recorded public key');
});

// "This Device": a passkey held by the device itself. A second simulated authenticator
// stands in for it (transport "internal"). The first activation looks for an existing
// passkey, finds none, and registers one; the next finds it again and gives the same key.
test('HKPM works with a passkey on this device, and finds it again', { skip }, async () => {
    // The lookup for an existing passkey goes to every authenticator present, and the
    // simulated security key answers at once (with its own credential, or with "none here",
    // which ends the request). So it is unplugged for this test and plugged back in after.
    await page.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId: securityKeyId });
    const { authenticatorId } = await page.send('WebAuthn.addVirtualAuthenticator', { options: {
        protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal',
        hasResidentKey: true, hasUserVerification: true, isUserVerified: true, hasPrf: true,
        automaticPresenceSimulation: true,
    } });
    const activateOnThisDevice = async () => {
        // Forget what this browser knows, as on a new device, so the app asks which authenticator to use.
        await page.evaluate(`['hk.credentialId', 'hk.attachment', 'hk.prfFailed', 'hk.publicKeyHashes'].forEach(key => localStorage.removeItem(key)); 1`);
        await chooseMode('standard');
        await chooseMode('hkpm');
        await page.evaluate(`delete document.getElementById('hkMyKeyText').dataset.fullKey; document.getElementById('hkGetMyKeyBtn').click()`);
        await page.waitFor(`document.getElementById('hkAuthChoiceModal').classList.contains('show') && bootstrap.Modal.getInstance(document.getElementById('hkAuthChoiceModal'))?._isTransitioning === false`, 'the authenticator choice');
        await page.evaluate(`document.getElementById('hkChoiceDevice').click()`);
        return page.waitFor(`document.getElementById('hkMyKeyText').dataset.fullKey`, 'the passkey to activate');
    };

    const first = await activateOnThisDevice();
    assert.equal(await page.evaluate(`localStorage.getItem('hk.attachment')`), 'platform');
    const { credentials } = await page.send('WebAuthn.getCredentials', { authenticatorId });
    assert.equal(credentials.length, 1, 'one passkey was registered on the device authenticator');

    const second = await activateOnThisDevice();
    assert.equal(second, first, 'the existing passkey was found and gives the same public key');
    assert.equal((await page.send('WebAuthn.getCredentials', { authenticatorId })).credentials.length, 1, 'no second passkey was created');

    await page.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId });
    await plugInSecurityKey();
    await page.evaluate(`['hk.credentialId', 'hk.attachment', 'hk.prfFailed', 'hk.publicKeyHashes'].forEach(key => localStorage.removeItem(key)); 1`);
    await chooseMode('standard');
    assertNoPageErrors('using a passkey on this device');
});

// ── Clipboard on idle (item 5.8) ─────────────────────────────────────────────

// Replaces the page's clipboard and permission APIs with stand-ins the test controls.
// readable: whether "clipboard-read" is already granted (no prompt); holds: what the
// clipboard holds; refuse: whether writing fails, as when the page has no focus.
async function fakeClipboard({ readable, holds = '', refuse = false }) {
    await page.evaluate(`(() => {
        window.__clip = { holds: ${JSON.stringify(holds)}, refuse: ${refuse}, writes: [], reads: 0, queries: 0 };
        navigator.permissions.query = async ({ name }) => {
            window.__clip.queries++;
            if (${readable === 'unknown'}) throw new TypeError('unknown permission ' + name);
            return { state: ${readable === true} ? 'granted' : 'prompt' };
        };
        navigator.clipboard.readText = async () => { window.__clip.reads++; return window.__clip.holds; };
        navigator.clipboard.writeText = async text => {
            if (window.__clip.refuse) throw new DOMException('Document is not focused.', 'NotAllowedError');
            window.__clip.writes.push(text); window.__clip.holds = text;
        };
    })()`);
}
const clip = () => page.evaluate(`({ ...window.__clip })`);
const idleNow = () => page.evaluate(`import('/js/modules/session.js').then(({ SessionModule }) => { SessionModule.expireNow(); })`);

test('on idle, the clipboard is cleared only if it may hold what the app copied, and never with a prompt', { skip }, async () => {
    await chooseMode('standard');
    await switchTo('encrypt');
    await click('generateKeyBtn');
    const key = (await keyAndSalt()).key;

    // The app copies the key, then the user copies something from another app.
    await fakeClipboard({ readable: true });
    await click('copyKeyBtn');
    await page.waitFor(`window.__clip.writes.length === 1`, 'the copy');
    await page.evaluate(`window.__clip.holds = 'a phone number from another app'; window.__clip.writes = []; 1`);
    await idleNow();
    await page.waitFor(`window.__clip.queries > 0`, 'the permission check');
    let state = await clip();
    assert.deepEqual(state.writes, [], 'readable and not ours: left alone');
    assert.equal(state.holds, 'a phone number from another app');

    // Still the app's copy: cleared.
    await click('generateKeyBtn');
    await click('copyKeyBtn');
    await page.waitFor(`window.__clip.writes.length === 1`, 'the copy');
    await idleNow();
    await page.waitFor(`window.__clip.writes.length === 2`, 'the clear');
    state = await clip();
    assert.deepEqual(state.writes.slice(1), [''], 'readable and ours: cleared');

    // Cannot be read without a prompt (permission not granted, or not supported): cleared anyway, and never read.
    for (const readable of [false, 'unknown']) {
        await fakeClipboard({ readable, holds: 'anything' });
        await idleNow();
        await page.waitFor(`window.__clip.writes.length === 1`, 'the clear');
        state = await clip();
        assert.deepEqual(state.writes, [''], `readable: ${readable}`);
        assert.equal(state.reads, 0, 'never read without permission, so no prompt');
    }
    assertNoPageErrors('clearing the clipboard on idle');
    assert.ok(key);
});

test('changing the clipboard timeout in Settings writes nothing to the clipboard', { skip }, async () => {
    await fakeClipboard({ readable: false, holds: 'something the user copied' });
    await page.evaluate(`(() => {
        const field = document.getElementById('clipboardTimeout');
        field.value = '45';
        field.dispatchEvent(new Event('input', { bubbles: true }));
        field.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await new Promise(resolve => setTimeout(resolve, 300));
    assert.deepEqual((await clip()).writes, [], 'v1.1 wrote a space here');
    assert.equal((await clip()).holds, 'something the user copied');
    await page.evaluate(`document.getElementById('clipboardTimeout').value = '30'; 1`);
});

test('a refused clear is reported, and retried on the next tap', { skip }, async () => {
    await fakeClipboard({ readable: false, holds: 'the key', refuse: true });
    await idleNow();
    await page.waitFor(`!document.getElementById('clipboardNotice').classList.contains('d-none')`, 'the notice');
    assert.match(await page.evaluate(`document.getElementById('clipboardNoticeText').textContent`), /could not be cleared automatically/);
    assert.match(await page.evaluate(`document.getElementById('messageBox').textContent`), /Session expired/);

    // Tapping while writes are still refused keeps the notice.
    await page.evaluate(`document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); 1`);
    assert.equal(await page.evaluate(`document.getElementById('clipboardNotice').classList.contains('d-none')`), false);

    // The next tap that is allowed to write clears it.
    await page.evaluate(`window.__clip.refuse = false; document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); 1`);
    await page.waitFor(`document.getElementById('clipboardNotice').classList.contains('d-none')`, 'the notice to go');
    assert.deepEqual((await clip()).writes, ['']);
    assert.equal(await page.evaluate(`document.getElementById('messageBox').textContent`), 'Clipboard cleared.');

    // The countdown after a Copy: it does not end while a refused clear is pending, and the
    // notice's close button ends it without clearing.
    await page.evaluate(`sessionStorage.setItem('skipClipboardModal', 'true'); 1`);
    await fakeClipboard({ readable: false, refuse: false });
    await click('generateKeyBtn');
    await click('copyKeyBtn');
    await page.waitFor(`window.__clip.writes.length === 1`, 'the copy');
    await page.evaluate(`window.__clip.refuse = true; window.clipboardExpiresAt = Date.now(); 1`);
    await page.waitFor(`!document.getElementById('clipboardNotice').classList.contains('d-none')`, 'the notice');
    assert.notEqual(await page.evaluate(`window.clipboardExpiresAt`), null, 'countdown still running while the clear is pending');
    await click('clipboardNoticeDismiss');
    await page.waitFor(`document.getElementById('clipboardNotice').classList.contains('d-none')`, 'the notice to go');
    assert.equal(await page.evaluate(`window.clipboardExpiresAt`), null, 'dismissing ends the countdown');
    assert.deepEqual((await clip()).writes.slice(1), [], 'and nothing was written');

    await page.evaluate(`sessionStorage.removeItem('skipClipboardModal'); 1`);
    await click('clearButton');
    assertNoPageErrors('reporting a refused clear');
});

// ── Mode (item 5.1) ──────────────────────────────────────────────────────────

const shownMode = () => page.evaluate(`({
    select: document.getElementById('modeSelect').value,
    hardwareKeyPanel: document.getElementById('hkUiGroup').getClientRects().length > 0,
    saltField: document.getElementById('salt').getClientRects().length > 0,
    statusBar: document.getElementById('statusBar').textContent.includes('Simple') ? 'simple' : document.getElementById('statusBar').textContent.includes('HKPM') ? 'hkpm' : 'standard',
})`);

test('a mode change made in another tab is shown here, and ends this tab\'s hardware-key session', { skip }, async () => {
    await activateHkpm();
    assert.ok(await page.evaluate(`app.hardwareKey.getPublicKey()`), 'hardware key session active');
    // Another tab chose Simple mode: localStorage changes and this tab receives a 'storage' event.
    await page.evaluate(`
        localStorage.setItem('cb.hardwareKeyMode', 'false');
        localStorage.setItem('cb.simplifiedMode', 'true');
        window.dispatchEvent(new StorageEvent('storage', { key: 'cb.simplifiedMode', newValue: 'true' }));
        app.updateStatusBar(); 1`);
    assert.deepEqual(await shownMode(), { select: 'simple', hardwareKeyPanel: false, saltField: false, statusBar: 'simple' });
    assert.equal(await page.evaluate(`app.hardwareKey.getPublicKey()`), null, 'the hardware-key session ended');

    // A storage event about something else changes nothing.
    await page.evaluate(`window.dispatchEvent(new StorageEvent('storage', { key: 'cipherbrickSettings' })); 1`);
    assert.equal((await shownMode()).select, 'simple');

    await chooseMode('standard');
    assertNoPageErrors('following another tab');
});

test('a received payload switches to the mode it needs, hardware-key panel included', { skip }, async () => {
    const usePayload = async text => {
        await switchTo('decrypt');
        await page.evaluate(`document.getElementById('pastedPayload').value = ${JSON.stringify(text)}; document.getElementById('usePayloadBtn').click(); app.updateStatusBar(); 1`);
    };
    await activateHkpm();
    await usePayload('CipherBrick|encrypt|stealth|CB2:AAAA');
    assert.deepEqual(await shownMode(), { select: 'simple', hardwareKeyPanel: false, saltField: false, statusBar: 'simple' });
    assert.equal(await page.evaluate(`localStorage.getItem('cb.simplifiedMode') + localStorage.getItem('cb.hardwareKeyMode')`), 'truefalse');
    assert.equal(await page.evaluate(`app.hardwareKey.getPublicKey()`), null, 'leaving HKPM ended the hardware-key session');

    await usePayload('CipherBrick|encrypt|CB2:AAAA');
    assert.deepEqual(await shownMode(), { select: 'standard', hardwareKeyPanel: false, saltField: true, statusBar: 'standard' });

    await usePayload('CipherBrick|encrypt|CBHK1:AAAA');
    assert.deepEqual(await shownMode(), { select: 'hkpm', hardwareKeyPanel: true, saltField: false, statusBar: 'hkpm' });

    await chooseMode('standard');
    assertNoPageErrors('switching mode for a payload');
});

test('validation messages come from the language file', { skip }, async () => {
    await chooseMode('standard');
    await switchTo('encrypt');
    const runEmpty = async (key, salt, input) => {
        await page.evaluate(`(() => {
            document.getElementById('key').value = ${JSON.stringify(key)};
            document.getElementById('salt').value = ${JSON.stringify(salt)};
            document.getElementById('inputText').value = ${JSON.stringify(input)};
            document.getElementById('processButton').click(); })()`);
        return page.waitFor(`document.getElementById('messageBox').textContent`, 'a message');
    };
    assert.equal(await runEmpty('', 'salt', 'hi'), 'Key is required.');
    assert.equal(await runEmpty(KEY, '', 'hi'), 'Salt is required in Standard mode.');
    assert.equal(await runEmpty(KEY, SALT, ''), 'Message is required.');
    assert.equal(await runEmpty(KEY, SALT, 'x'.repeat(501)), 'Message exceeds the 500-character limit.');
    await page.evaluate(`app.i18nStrings.validation_key_required = 'TRANSLATED'; 1`);
    assert.equal(await runEmpty('', 'salt', 'hi'), 'TRANSLATED');
    await page.evaluate(`app.i18nStrings.validation_key_required = 'Key is required.'; 1`);
    await click('clearButton');
    assertNoPageErrors('showing validation messages');
});

test('Reset keeps the message label right for the mode and the language', { skip }, async () => {
    const label = () => page.evaluate(`document.getElementById('inputLabel').textContent`);
    const french = JSON.parse((await import('node:fs')).readFileSync(new URL('../lang/fr.json', import.meta.url), 'utf8'));
    const setLanguage = async lang => {
        await page.evaluate(`(() => { const select = document.getElementById('languageSelect'); select.value = ${JSON.stringify(lang)}; select.dispatchEvent(new Event('change')); })()`);
        await page.waitFor(`app.currentLang === ${JSON.stringify(lang)} && document.documentElement.lang !== ''`, `the ${lang} strings`);
        await page.waitFor(`app.i18nStrings.input_label_decrypt === ${JSON.stringify(lang === 'fr' ? french.input_label_decrypt : 'Encrypted Message:')}`, 'the language file');
    };
    await chooseMode('standard');
    await setLanguage('fr');
    await switchTo('decrypt');
    await click('clearButton');
    assert.equal(await label(), french.input_label_decrypt, 'decrypt mode, in French, after Reset');
    await switchTo('encrypt');
    await click('clearButton');
    assert.equal(await label(), french.input_label_encrypt, 'encrypt mode, in French, after Reset');
    await setLanguage('en');
    assert.equal(await label(), 'Message to Encrypt:', 'and back in English');
    await switchTo('decrypt');
    await click('clearButton');
    assert.equal(await label(), 'Encrypted Message:');
    await switchTo('encrypt');
    assertNoPageErrors('changing language and resetting');
});

// ── Clearing (item 5.7) ──────────────────────────────────────────────────────

// Puts something secret in every place the app can hold one: the main form, the Payload
// box, an active hardware-key session, and the Key Exchange wizard after a share string.
async function fillEverySecretPlace() {
    await activateHkpm();
    await page.evaluate(`(async () => {
        document.getElementById('key').value = 'a key';
        document.getElementById('salt').value = 'a salt';
        document.getElementById('inputText').value = 'a message';
        document.getElementById('outputText').value = 'an output';
        document.getElementById('pastedPayload').value = 'CipherBrick|encrypt|CB2:pasted';
        document.getElementById('hkRecipientKeyInput').value = 'a recipient key';
        document.getElementById('qrModalPreview').innerHTML = '<img alt="a code">';
        await app.wizard.handleGenerateKeys();
        document.getElementById('recipientPublicKey').value = app.wizard.state.publicKeyB64;
        await app.wizard.handleCreateShareString();
        document.getElementById('receivedShareString').value = app.wizard.state.shareString;
    })()`);
}

// Everything fillEverySecretPlace filled, as it stands now.
const secretPlaces = () => page.evaluate(`(async () => ({
    form: ['key', 'salt', 'inputText', 'outputText', 'pastedPayload', 'hkRecipientKeyInput'].map(id => document.getElementById(id).value),
    qrPictures: document.getElementById('qrModalPreview').children.length,
    hardwareKeyPublicKey: await app.hardwareKey.getPublicKey(),
    hardwareKeyPanelShown: document.getElementById('hkPublicKeyContainer').getClientRects().length > 0,
    hardwareKeyFingerprint: document.getElementById('hkMyKeyFingerprintValue').textContent,
    wizardState: [!!app.wizard.state.keyPair, app.wizard.state.publicKeyB64, app.wizard.state.privateKeyB64, app.wizard.state.aesKey, app.wizard.state.salt, app.wizard.state.shareString],
    wizardFields: ['generatedPrivateKey', 'generatedPublicKey', 'currentPublicKey', 'exchangePublicKey', 'dialogPublicKey', 'senderAESKey', 'senderSalt',
                   'finalShareString', 'recipientPublicKey', 'receivedShareString', 'finalDecryptedKey', 'finalDecryptedSalt', 'importPrivateKey', 'importPublicKey']
                   .map(id => document.getElementById(id)?.value ?? ''),
    sessionStorage: ['cipherKey', 'cipherSalt', 'hk.myPublicKey', 'hk.recipientPublicKey', 'hk.lastSenderPublicKey', 'cbwizard_keys', 'cipherBrickAppState'].map(key => sessionStorage.getItem(key)),
}))()`);

const NOTHING_LEFT = {
    form: ['', '', '', '', '', ''],
    qrPictures: 0,
    hardwareKeyPublicKey: null,
    hardwareKeyPanelShown: false,
    hardwareKeyFingerprint: '',
    wizardState: [false, '', '', '', '', ''],
    wizardFields: Array(14).fill(''),
    sessionStorage: Array(7).fill(null),
};

test('Reset, the idle timeout and returning to the page after the session expired all clear the same things', { skip }, async () => {
    // The places really are filled, so an empty result below means something.
    await fillEverySecretPlace();
    const filled = await secretPlaces();
    assert.deepEqual(filled.form, ['a key', 'a salt', 'a message', 'an output', 'CipherBrick|encrypt|CB2:pasted', 'a recipient key']);
    assert.ok(filled.hardwareKeyPublicKey && filled.hardwareKeyPanelShown && filled.hardwareKeyFingerprint, 'hardware key session active');
    assert.deepEqual(filled.wizardState.map(Boolean), [true, true, true, true, true, true], 'wizard holds a key pair, a key, a salt and a share string');
    assert.ok(filled.sessionStorage.includes(null) && filled.sessionStorage.some(value => value !== null));
    assert.equal(filled.qrPictures, 1);

    // 1. The Reset button.
    await click('clearButton');
    assert.deepEqual(await secretPlaces(), NOTHING_LEFT, 'after Reset');
    assert.equal(await page.evaluate(`document.getElementById('messageBox').textContent`), 'All form fields cleared.');

    // 2. The idle timeout. Any activity restarts the timer; run the one it starts instead of waiting.
    await fillEverySecretPlace();
    const minutes = Number(await page.evaluate(`document.getElementById('idleTimeout').value`));
    const timers = await timersStartedBy(`document.dispatchEvent(new Event('keypress'))`);
    assert.ok(timers.includes(minutes * 60000), `an idle timer of ${minutes} minutes was started: ${timers}`);
    await page.evaluate(`window.__clipboardWrites = []; navigator.clipboard.writeText = async text => { window.__clipboardWrites.push(text); }; 1`);
    await runTimerNow(minutes * 60000);
    assert.deepEqual(await secretPlaces(), NOTHING_LEFT, 'after the idle timeout');
    assert.match(await page.evaluate(`document.getElementById('messageBox').textContent`), /Session expired due to inactivity/);
    assert.deepEqual(await page.evaluate(`window.__clipboardWrites`), [''], 'the idle timeout still empties the clipboard, as before');

    // 3. Coming back to the page after the session ran out while it was hidden. The timer
    // has not fired (browsers delay timers in hidden pages); the visibility check clears at once.
    await fillEverySecretPlace();
    const sessionModule = `import('/js/modules/session.js').then(m => m.SessionModule)`;
    await page.evaluate(`document.dispatchEvent(new Event('keypress')); 1`);   // a fresh, unexpired session
    await page.evaluate(`document.dispatchEvent(new Event('visibilitychange')); 1`);
    assert.equal((await secretPlaces()).form[0], 'a key', 'nothing is cleared while the session is still running');
    await page.evaluate(`${sessionModule}.then(SessionModule => { SessionModule.expiresAt = Date.now() - 1000; })`);   // ran out while hidden
    assert.equal(await page.evaluate(`document.visibilityState`), 'visible');
    await page.evaluate(`document.dispatchEvent(new Event('visibilitychange')); 1`);
    assert.deepEqual(await secretPlaces(), NOTHING_LEFT, 'after returning to the page with the session expired');
    assert.match(await page.evaluate(`document.getElementById('messageBox').textContent`), /Session expired due to inactivity/);
    assert.equal(await page.evaluate(`${sessionModule}.then(SessionModule => SessionModule.isOverdue())`), false, 'handled once');

    await chooseMode('standard');
    assertNoPageErrors('clearing');
});

// ── QR codes (Phase 3) ───────────────────────────────────────────────────────

// Builds the QR code for `text` at `level` with the bundled library, without drawing it.
// Returns its version (1 to 40), or the error message if the library refuses.
const qrVersion = (text, level) => page.evaluate(`(() => {
    const code = new QRCode(document.createElement('div'), { width: 64, height: 64, correctLevel: QRCode.CorrectLevel[${JSON.stringify(level)}] });
    code._oDrawing = { draw() {}, clear() {} };
    code.makeImage = () => {};
    try { code.makeCode(${JSON.stringify(text)}); return code._oQRCode.typeNumber; } catch (error) { return String(error.message); }
})()`);

test('QR codes: the limits written in qr.js are the bundled library\'s real limits', { skip }, async () => {
    const bytes = count => 'a'.repeat(count);
    // Level M: version 15 holds 409 bytes; the library takes up to 2,328 and no more.
    assert.equal(await qrVersion(bytes(409), 'M'), 15);
    assert.equal(await qrVersion(bytes(410), 'M'), 16);
    assert.equal(await qrVersion(bytes(2328), 'M'), 40);
    assert.equal(typeof await qrVersion(bytes(2329), 'M'), 'string', 'level M refuses 2,329 bytes');
    // Level L: fewer squares for the same data, and up to 2,950 bytes.
    assert.equal(await qrVersion(bytes(410), 'L'), 13);
    assert.equal(await qrVersion(bytes(2950), 'L'), 40);
    assert.equal(typeof await qrVersion(bytes(2951), 'L'), 'string', 'level L refuses 2,951 bytes');
    // Level H, used up to v1.1: 1,270 bytes at most, and a gap from 192 to 217 bytes.
    assert.equal(await qrVersion(bytes(1270), 'H'), 40);
    assert.equal(typeof await qrVersion(bytes(1271), 'H'), 'string');
    assert.equal(await qrVersion(bytes(191), 'H'), 14);
    for (const count of [192, 200, 217]) assert.match(await qrVersion(bytes(count), 'H'), /code length overflow/, `level H at ${count} bytes`);
    assert.equal(await qrVersion(bytes(218), 'H'), 16);
    // The app's own choice, for every size that used to fall in the gap.
    const levels = await page.evaluate(`import('/js/modules/qr.js').then(({ QRModule }) => [192, 217, 409, 410, 2950, 2951].map(count => QRModule.errorCorrectionLevel(count)))`);
    assert.deepEqual(levels, ['M', 'M', 'M', 'L', 'L', null]);
    assertNoPageErrors('probing the QR library');
});

// The picture is drawn from the library's grid of squares, which the library does not
// offer publicly. If a future copy of js/qrcode.min.js drops the two internal fields this
// relies on, the app silently falls back to the library's own blurred image; this test is
// what makes that visible.
test('QR codes: the bundled library still exposes the grid the sharp picture is drawn from', { skip }, async () => {
    const internals = await page.evaluate(`(() => {
        const code = new QRCode(document.createElement('div'), { text: 'abc', width: 64, height: 64, correctLevel: QRCode.CorrectLevel.M });
        return { drawing: typeof code._oDrawing?.draw, grid: typeof code._oQRCode?.isDark, moduleCount: code._oQRCode?.moduleCount, makeImage: typeof code.makeImage, makeCode: typeof code.makeCode };
    })()`);
    assert.deepEqual(internals, { drawing: 'function', grid: 'function', moduleCount: 21, makeImage: 'function', makeCode: 'function' });
    const grid = await page.evaluate(`import('/js/modules/qr.js').then(({ QRModule }) => { const grid = QRModule.moduleMatrix('abc', 'M'); return grid && { moduleCount: grid.moduleCount, corner: grid.isDark(0, 0) }; })`);
    assert.deepEqual(grid, { moduleCount: 21, corner: true }, 'QRModule.moduleMatrix returns the grid (null would mean the fallback is in use)');
});

// Makes the picture for a payload of `bytes` bytes and checks every pixel of it against the grid.
const qrPicture = bytes => page.evaluate(`import('/js/modules/qr.js').then(async ({ QRModule }) => {
    const text = 'CipherBrick|encrypt|CB2:' + 'Ab3+'.repeat(1000).slice(0, ${bytes} - 24);
    const level = QRModule.errorCorrectionLevel(QRModule.payloadByteLength(text));
    const grid = QRModule.moduleMatrix(text, level);
    let dataUrl; const started = QRModule.generateQRCodePNG(text, url => { dataUrl = url; });
    const image = new Image(); image.src = dataUrl; await image.decode();
    const canvas = document.createElement('canvas'); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d'); context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const px = canvas.width / (grid.moduleCount + 8);
    let wrong = 0, grey = 0;
    for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) {
        const value = pixels[(y * canvas.width + x) * 4];
        if (value !== 0 && value !== 255) grey++;
        const row = Math.floor(y / px) - 4, column = Math.floor(x / px) - 4;
        const inside = row >= 0 && column >= 0 && row < grid.moduleCount && column < grid.moduleCount;
        if ((value === 0) !== (inside && grid.isDark(row, column))) wrong++;
    }
    return { started, level, version: (grid.moduleCount - 17) / 4, squares: grid.moduleCount, width: image.naturalWidth, height: image.naturalHeight, pixelsPerSquare: px, wrong, grey };
})`);

test('QR codes: the picture has whole pixels per square (4 or more) and a white border of 4 squares', { skip }, async () => {
    // [payload bytes, version, squares a side, pixels per square, picture width]
    const cases = [[100, 6, 41, 10, 490], [409, 15, 77, 6, 510], [728, 19, 93, 5, 505], [1260, 25, 117, 4, 500], [2062, 33, 149, 4, 628], [2950, 40, 177, 4, 740]];
    for (const [bytes, version, squares, pixelsPerSquare, width] of cases) {
        const picture = await qrPicture(bytes);
        assert.deepEqual(
            { started: picture.started, version: picture.version, squares: picture.squares, pixelsPerSquare: picture.pixelsPerSquare, width: picture.width, height: picture.height },
            { started: true, version, squares, pixelsPerSquare, width, height: width }, `${bytes} bytes`);
        assert.equal(picture.grey, 0, `${bytes} bytes: every pixel is pure black or pure white`);
        assert.equal(picture.wrong, 0, `${bytes} bytes: every pixel matches the grid, and the border is white`);
    }
    assertNoPageErrors('drawing QR pictures');
});

test('QR codes: the picture decodes, and the dialog shows it at full width without smoothing', { skip }, async () => {
    // The app's own scanner library reads the picture back (fixed payloads, so the result does not vary).
    const decoded = await page.evaluate(`import('/js/modules/qr.js').then(async ({ QRModule }) => {
        const host = Object.assign(document.createElement('div'), { id: 'smokeScanHost' });
        host.style.cssText = 'position:fixed;left:0;top:0;opacity:0.01';
        document.body.appendChild(host);
        const results = [];
        for (const bytes of [100, 728]) {
            const text = 'CipherBrick|encrypt|CB2:' + 'Ab3+'.repeat(1000).slice(0, bytes - 24);
            let dataUrl; QRModule.generateQRCodePNG(text, url => { dataUrl = url; });
            const blob = QRModule.dataUrlToBlob(dataUrl);
            const size = QRModule.imageGeometry(QRModule.moduleMatrix(text, QRModule.errorCorrectionLevel(bytes)).moduleCount).size;
            host.style.width = host.style.height = size + 'px';
            const reader = new Html5Qrcode('smokeScanHost', { verbose: false });
            results.push(await reader.scanFile(new File([blob], 'qr.png', { type: 'image/png' }), false).then(read => read === text, () => false));
            try { reader.clear(); } catch {}
        }
        host.remove();
        return results;
    })`);
    assert.deepEqual(decoded, [true, true], 'pictures of 100 and 728 bytes read back as the same text');

    await chooseMode('standard');
    const result = await encryptAndPressQR('x'.repeat(100), '', { keepOpen: true });
    assert.equal(result.outcome, 'code');
    const shown = await page.evaluate(`(() => {
        const image = document.querySelector('#qrModalPreview img');
        const style = getComputedStyle(image);
        return { rendering: style.imageRendering, fixedWidth: image.getAttribute('width'), natural: image.naturalWidth,
                 fillsDialog: Math.abs(image.getBoundingClientRect().width - Math.min(document.getElementById('qrModalPreview').clientWidth, window.innerHeight * 0.7)) < 1,
                 square: Math.abs(image.getBoundingClientRect().width - image.getBoundingClientRect().height) < 1 };
    })()`);
    assert.deepEqual(shown, { rendering: 'pixelated', fixedWidth: null, natural: 455, fillsDialog: true, square: true });

    // The dialog's Copy button puts the picture on the clipboard. (v1.1 fetched the picture's
    // data: URL, which the app's own Content Security Policy forbids, so Copy always failed.)
    await page.evaluate(`window.__copiedImages = []; navigator.clipboard.write = async items => { for (const item of items) for (const type of item.types) window.__copiedImages.push([type, (await item.getType(type)).size]); }; document.getElementById('qrModalCopy').click(); 1`);
    await page.waitFor(`document.getElementById('messageBox').textContent === 'QR copied to clipboard!'`, 'the "QR copied" message');
    const copied = await page.evaluate(`window.__copiedImages`);
    assert.equal(copied.length, 1);
    assert.equal(copied[0][0], 'image/png');
    assert.ok(copied[0][1] > 500, `a PNG of ${copied[0][1]} bytes`);
    await closeQRDialog();
    assertNoPageErrors('showing the QR dialog');
});

test('QR codes: if the library hides its grid, the app falls back to the library\'s own picture', { skip }, async () => {
    // Stand in for a different copy of the library: same behaviour, internal drawing field gone.
    const fallback = await page.evaluate(`import('/js/modules/qr.js').then(async ({ QRModule }) => {
        const Real = window.QRCode;
        window.QRCode = function (element, options) { const code = new Real(element, options); delete code._oDrawing; return code; };
        window.QRCode.CorrectLevel = Real.CorrectLevel;
        try {
            const text = 'CipherBrick|encrypt|CB2:' + 'Ab3+'.repeat(40);
            const grid = QRModule.moduleMatrix(text, 'M');
            const dataUrl = await new Promise(resolve => { if (!QRModule.generateQRCodePNG(text, resolve)) resolve(null); });
            const image = new Image(); image.src = dataUrl; await image.decode();
            const tooLong = QRModule.generateQRCodePNG('a'.repeat(2951), () => {});
            return { grid, width: image.naturalWidth, tooLong };
        } finally { window.QRCode = Real; }
    })`);
    assert.deepEqual(fallback, { grid: null, width: 488, tooLong: false }, 'the 488-pixel library picture, and too-long payloads still refused');
    assertNoPageErrors('using the fallback picture');
});

// Encrypts `message` in the current mode and presses QR. Returns what happened.
async function encryptAndPressQR(message, fill = '', { keepOpen = false } = {}) {
    await switchTo('encrypt');
    await page.evaluate(`(() => {
        document.getElementById('key').value = ${JSON.stringify(KEY)};
        document.getElementById('salt').value = ${JSON.stringify(SALT)};
        ${fill};
        document.getElementById('inputText').value = ${JSON.stringify(message)};
        document.getElementById('outputText').value = '';
        document.getElementById('qrModalPreview').innerHTML = '';
        document.getElementById('processButton').click();
    })()`);
    const output = await page.waitFor(`!document.getElementById('processButton').hasAttribute('disabled') && document.getElementById('outputText').value`, 'encryption');
    await page.evaluate(`document.getElementById('messageBox').textContent = ''; document.getElementById('generateQRBtn').click(); 1`);
    // Either the dialog opens with a picture in it, or a message explains why not.
    const outcome = await page.waitFor(
        `document.querySelector('#qrModalPreview img')?.naturalWidth > 0 && bootstrap.Modal.getInstance(document.getElementById('qrModal'))?._isTransitioning === false ? 'code' : (document.getElementById('messageBox').textContent ? 'message' : '')`,
        'a QR code or a message');
    const result = {
        outcome,
        payload: await page.evaluate(`Promise.all([import('/js/modules/qr.js'), import('/js/modules/mode.js')]).then(([{ QRModule }, { isSimpleMode }]) => QRModule.createQRPayload('encrypt', ${JSON.stringify(output)}, isSimpleMode()))`),
        message: await page.evaluate(`document.getElementById('messageBox').textContent`),
        dialogOpen: await page.evaluate(`document.getElementById('qrModal').classList.contains('show')`),
    };
    if (result.dialogOpen && !keepOpen) await closeQRDialog();
    return result;
}

async function closeQRDialog() {
    await page.evaluate(`bootstrap.Modal.getInstance(document.getElementById('qrModal')).hide()`);
    await page.waitFor(`!document.getElementById('qrModal').classList.contains('show') && bootstrap.Modal.getInstance(document.getElementById('qrModal'))._isTransitioning === false`, 'the QR dialog to close');
}

const RUSSIAN_500 = 'Съешь же ещё этих мягких французских булок, да выпей чаю. '.repeat(10).slice(0, 500);
const JAPANESE_500 = 'いろはにほへと、ちりぬるを。わかよたれそ、つねならむ。日本語の文章です。'.repeat(16).slice(0, 500);

test('QR codes: 500-character Russian and Japanese messages produce a code', { skip }, async () => {
    await chooseMode('standard');
    // [message, payload bytes, level, QR version]; v1.1 could not make any of the last three.
    const cases = [
        ['x'.repeat(40), 115, 'M', 7],
        ['x'.repeat(100), 195, 'M', 10],        // 192 to 217 bytes: level H used to throw here
        [RUSSIAN_500, 1260, 'L', 25],
        [JAPANESE_500, 2062, 'L', 33],
    ];
    for (const [message, bytes, level, version] of cases) {
        const result = await encryptAndPressQR(message);
        assert.equal(result.outcome, 'code', `${bytes} bytes: ${result.message}`);
        assert.equal(result.payload.length, bytes);
        assert.equal(await qrVersion(result.payload, level), version, `${bytes} bytes at level ${level}`);
    }
    assertNoPageErrors('making QR codes');
});

test('QR codes: a payload no code can hold gets an explanation, not an empty dialog', { skip }, async () => {
    // 500 Japanese characters in HKPM come to 2,985 bytes; the largest QR code holds 2,950.
    const publicKey = await activateHkpm();
    const fill = `document.getElementById('hkRecipientKeyInput').value = ${JSON.stringify(publicKey)}`;
    const tooLong = await encryptAndPressQR(JAPANESE_500, fill);
    assert.equal(tooLong.payload.length, 2985);
    assert.equal(tooLong.outcome, 'message');
    assert.equal(tooLong.message, 'This message is too long for a QR code. Use Payload or Copy to send it as text instead.');
    assert.equal(tooLong.dialogOpen, false, 'the QR dialog stays closed');

    // The same in Russian fits (1,913 bytes, version 32).
    const fits = await encryptAndPressQR(RUSSIAN_500, fill);
    assert.equal(fits.outcome, 'code', fits.message);
    assert.equal(await qrVersion(fits.payload, 'L'), 32);

    await chooseMode('standard');
    assertNoPageErrors('with a payload too long for a QR code');
});

// v1.1 decodes with the browser's own atob(), so whether an installed v1.1 copy can read
// v1.2's unpadded output depends on the browser. This runs the frozen v1.1 decoder in Chrome.
test('the v1.1 decoder, running in this browser, reads v1.2 output', { skip }, async () => {
    assert.deepEqual(await page.evaluate(`[atob('QQ'), atob('QUI'), atob('QUJD')]`), ['A', 'AB', 'ABC'], 'atob accepts missing padding');

    for (const mode of ['standard', 'simple']) {
        await chooseMode(mode);
        // Lengths 1 to 6 give every body length that v1.1 would have padded differently.
        for (let length = 1; length <= 6; length++) {
            const message = 'm'.repeat(length);
            const ciphertext = await run('encrypt', message);
            // The v1.1 module reads the mode from sessionStorage.stealthMode, which v1.1 pages wrote
            // and v1.2 pages no longer do; set it here for the old decoder.
            const readByV11 = await page.evaluate(`import('/tests/fixtures/v1.1/crypto.js').then(v11 => {
                sessionStorage.setItem('stealthMode', ${JSON.stringify(String(mode === 'simple'))});
                return v11.CryptoModule.decrypt(${JSON.stringify(KEY)}, ${JSON.stringify(SALT)}, ${JSON.stringify(ciphertext)});
            }).finally(() => sessionStorage.removeItem('stealthMode'))`);
            assert.equal(readByV11, message, `${mode}, ${length} characters: ${ciphertext}`);
        }
    }
    await chooseMode('standard');
    assertNoPageErrors('while running the v1.1 decoder');
});

// ── New version notice (item 5.9) ────────────────────────────────────────────

test('a new version is announced with a Reload button, and nothing reloads by itself', { skip }, async () => {
    await page.goto(`${server.origin}/`);
    await appReady();
    await page.waitFor(`navigator.serviceWorker.controller !== null`, 'the service worker');
    assert.equal(await hidden('updateNotice'), true, 'no notice while nothing new is published');

    // Something is typed, then a new version is published (a changed service worker).
    await page.evaluate(`window.__sameDocument = true; document.getElementById('inputText').value = 'half-written message'; 1`);
    const { readFileSync } = await import('node:fs');
    const original = readFileSync(new URL('../service-worker.js', import.meta.url), 'utf8');
    server.override('/service-worker.js', original.replace(/const VERSION = '[^']+'/, "const VERSION = 'smoke-test-update'"));
    await page.evaluate(`navigator.serviceWorker.getRegistration().then(registration => registration.update()).then(() => true)`);

    await page.waitFor(`!document.getElementById('updateNotice').classList.contains('d-none')`, 'the update notice');
    assert.equal(await page.evaluate(`document.querySelector('#updateNotice [data-i18n="update_ready"]').textContent`),
        'A new version of CipherBrick Pro is ready. Reloading clears the current screen.');
    assert.equal(await page.evaluate(`document.getElementById('updateNoticeReload').textContent`), 'Reload');
    await new Promise(resolve => setTimeout(resolve, 1500));
    assert.deepEqual(await page.evaluate(`[window.__sameDocument === true, document.getElementById('inputText').value]`),
        [true, 'half-written message'], 'the page did not reload by itself');

    await click('updateNoticeReload');
    await page.waitFor(`document.readyState === 'complete' && window.__sameDocument !== true && performance.getEntriesByType('navigation')[0].type === 'reload'`, 'the reload');
    await appReady();
    assert.equal(await hidden('updateNotice'), true, 'no notice after reloading into the new version');

    server.override('/service-worker.js', null);
    assertNoPageErrors('announcing a new version');
});

// Becomes a first-time visitor who opens the app once and then loses their connection:
// all site data is wiped (service worker, caches, settings), the app is loaded exactly
// once, and the server is stopped. Only what the service worker precached is left.
async function visitOnceThenGoOffline() {
    await page.send('Page.navigate', { url: 'about:blank' });
    await page.send('Storage.clearDataForOrigin', { origin: server.origin, storageTypes: 'all' });
    await page.goto(`${server.origin}/`);
    await appReady();
    assert.equal(await page.evaluate(`performance.getEntriesByType('navigation')[0].type`), 'navigate', 'a single, fresh visit');
    // The worker takes control only after it has finished precaching APP_SHELL.
    await page.waitFor(`navigator.serviceWorker.controller !== null`, 'the service worker to take control');
    assert.equal(await hidden('updateNotice'), true, 'the first install is not announced as an update');
    assert.deepEqual(await page.evaluate(`caches.keys().then(names => names.filter(name => name.includes('runtime')))`), [], 'nothing was cached beyond the precache');
    await server.stop();
}

test('offline after a single visit: the app reloads and works', { skip }, async () => {
    await visitOnceThenGoOffline();
    await page.send('Page.reload');
    await page.waitFor(`document.readyState === 'complete' && performance.getEntriesByType('navigation')[0].type === 'reload'`, 'the reload');
    await appReady();
    await encryptThenDecrypt('standard');
    await encryptThenDecrypt('simple');
    await switchTo('encrypt');
    await generatePassphraseAndCheck();   // the word list has not been loaded in this visit: it must come from the precache
    assertNoPageErrors('offline (a failed request here means a file is missing from APP_SHELL)');
});

test('offline: the start URL opens the app, with or without a query string', { skip }, async () => {
    // "/" is the manifest's start_url; launchers and links may add a query string to it.
    for (const path of ['/', '/?source=pwa', '/index.html', '/index.html?utm_source=homescreen']) {
        await page.goto(`${server.origin}${path}`);
        await appReady();
        assert.equal(await page.evaluate(`document.title`), 'CipherBrick Pro', path);
        assert.equal(await page.evaluate(`document.getElementById('processButton') !== null && document.getElementById('helpSearch') === null`), true, `${path} is the app`);
    }
    assertNoPageErrors('opening the start URL offline');
});

test('offline: the Help page opens', { skip }, async () => {
    await page.goto(`${server.origin}/help.html`);
    await page.waitFor(`document.getElementById('helpSearch') !== null`, 'the Help page (and not the app) to load');
    await page.waitFor(`document.querySelectorAll('img').length > 0 && [...document.querySelectorAll('img')].every(img => img.complete)`, 'the Help images');
    assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('img')].filter(img => img.naturalWidth === 0).map(img => img.getAttribute('src'))`), [], 'Help images missing offline');
    assertNoPageErrors('on the offline Help page');
});
