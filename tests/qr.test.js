// QR code sizing (v1.2 Phase 3): the level and the length check follow the payload's
// size in bytes. The limits themselves are checked against the bundled QR library in
// the browser smoke test; this file covers the arithmetic and the real payload sizes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './helpers/browser-env.js';
import { activateHardwareKey } from './helpers/harness.js';
import * as current from './helpers/current-modules.js';
import { QRModule } from '../js/modules/qr.js';
import { read } from './helpers/repo.js';

test('level M up to 409 bytes, level L up to 2,950, nothing beyond', () => {
    assert.equal(QRModule.LEVEL_M_MAX_BYTES, 409);
    assert.equal(QRModule.MAX_BYTES, 2950);
    assert.equal(QRModule.errorCorrectionLevel(1), 'M');
    assert.equal(QRModule.errorCorrectionLevel(409), 'M');
    assert.equal(QRModule.errorCorrectionLevel(410), 'L');
    assert.equal(QRModule.errorCorrectionLevel(2950), 'L');
    assert.equal(QRModule.errorCorrectionLevel(2951), null);
    // The gap where level H used to fail (192 to 217 bytes) is ordinary level M territory now.
    for (let bytes = 192; bytes <= 217; bytes++) assert.equal(QRModule.errorCorrectionLevel(bytes), 'M');
});

test('payload size is counted in bytes, as the QR library stores it', () => {
    assert.equal(QRModule.payloadByteLength('CipherBrick|encrypt|CB2:abc'), 27);
    assert.equal(QRModule.payloadByteLength(''), 0);
    // Not ASCII: UTF-8 bytes plus the library's 3-byte marker.
    assert.equal(QRModule.payloadByteLength('é'), 2 + 3);
    assert.equal(QRModule.payloadByteLength('日本'), 6 + 3);
    assert.equal(QRModule.fitsInQRCode('a'.repeat(2950)), true);
    assert.equal(QRModule.fitsInQRCode('a'.repeat(2951)), false);
    assert.equal(QRModule.fitsInQRCode('日'.repeat(983)), false, '2,949 bytes of text plus the 3-byte marker');
});

test('no QR code is generated at level H any more', () => {
    for (const file of ['qr.js', 'qrmodal.js', 'ui.js', 'app.js']) {
        assert.doesNotMatch(read(`js/modules/${file}`), /CorrectLevel\.[HQ]\b/, `${file} still asks for level H or Q`);
    }
    // Every place that builds a QR code takes its level as a variable, chosen by errorCorrectionLevel.
    assert.doesNotMatch(read('js/modules/qr.js'), /CorrectLevel\.[A-Z]\b/);
    assert.ok((read('js/modules/qr.js').match(/CorrectLevel\[/g) || []).length >= 1);
});

// 3.3: what a 500-character message becomes in each mode, and whether a QR code can hold it.
// (500 is the app's limit on message length, counted in UTF-16 units like String.length.)
const MESSAGES = {
    'English': 'The quick brown fox jumps over the lazy dog. '.repeat(12).slice(0, 500),
    'Russian': 'Съешь же ещё этих мягких французских булок, да выпей чаю. '.repeat(10).slice(0, 500),
    'Japanese': 'いろはにほへと、ちりぬるを。わかよたれそ、つねならむ。日本語の文章です。'.repeat(16).slice(0, 500),   // 3 bytes per character
    'Emoji': '🙂'.repeat(250),
};

test('500-character messages: payload size and QR level in every mode', async () => {
    const alice = await activateHardwareKey(current, crypto.getRandomValues(new Uint8Array(32)));
    const bobPublic = await (await activateHardwareKey(current, crypto.getRandomValues(new Uint8Array(32)))).getPublicKey();
    const sizes = {};
    for (const [script, message] of Object.entries(MESSAGES)) {
        assert.equal(message.length, 500, script);
        const standard = QRModule.createQRPayload('encrypt', await current.CryptoModule.encrypt('key', 'salt', message, false), false);
        const simple = QRModule.createQRPayload('encrypt', await current.CryptoModule.encrypt('key', '', message, true), true);
        const hkpm = QRModule.createQRPayload('encrypt', await alice.encryptMessage(bobPublic, message), false);
        sizes[script] = Object.fromEntries(Object.entries({ standard, simple, hkpm }).map(([mode, payload]) => {
            assert.match(payload, /^[\x20-\x7e]+$/, 'payloads are plain ASCII');
            const bytes = QRModule.payloadByteLength(payload);
            return [mode, `${bytes} ${QRModule.errorCorrectionLevel(bytes) ?? 'too long'}`];
        }));
    }
    assert.deepEqual(sizes, {
        'English':  { standard: '728 L',  simple: '760 L',  hkpm: '1204 L' },
        'Russian':  { standard: '1260 L', simple: '1292 L', hkpm: '1913 L' },
        'Japanese': { standard: '2062 L', simple: '2096 L', hkpm: '2985 too long' },
        'Emoji':    { standard: '1395 L', simple: '1428 L', hkpm: '2094 L' },
    });
    // v1.1 used level H (1,270 bytes at most): of these twelve, only English in all three
    // modes and Russian in Standard mode fitted, and that one with 10 bytes to spare.
});

test('short messages get level M, and the old level-H gap is gone', async () => {
    // A 100-character Standard-mode message makes a 195-byte payload: inside 192 to 217.
    const payload = QRModule.createQRPayload('encrypt', await current.CryptoModule.encrypt('key', 'salt', 'x'.repeat(100), false), false);
    assert.equal(QRModule.payloadByteLength(payload), 195);
    assert.equal(QRModule.errorCorrectionLevel(195), 'M');
    // Standard mode stays at level M up to 260 characters of English.
    const sizeOf = async length => QRModule.payloadByteLength(QRModule.createQRPayload('encrypt', await current.CryptoModule.encrypt('key', 'salt', 'x'.repeat(length), false), false));
    assert.equal(await sizeOf(260), 408);
    assert.equal(await sizeOf(261), 410);
});
