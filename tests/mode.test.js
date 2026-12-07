// v1.2 item 5.1: the mode is stored in one place, under the keys earlier releases used.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { env } from './helpers/browser-env.js';
import { read } from './helpers/repo.js';
import { getMode, saveMode, isSimpleMode, isHkpmMode, MODE_STORAGE_KEYS } from '../js/modules/mode.js';

beforeEach(() => env.reset());

test('a setting saved by v1.1 is read unchanged', () => {
    assert.equal(getMode(), 'standard', 'nothing stored');
    localStorage.setItem('cb.simplifiedMode', 'true');
    assert.equal(getMode(), 'simple');
    localStorage.setItem('cb.hardwareKeyMode', 'true');
    assert.equal(getMode(), 'hkpm', 'HKPM wins, as in v1.1');
    localStorage.setItem('cb.hardwareKeyMode', 'false');
    localStorage.setItem('cb.simplifiedMode', 'false');
    assert.equal(getMode(), 'standard');
});

test('saveMode writes both keys, so v1.1 would read the same mode', () => {
    for (const mode of ['simple', 'hkpm', 'standard']) {
        saveMode(mode);
        assert.equal(getMode(), mode);
        assert.equal(localStorage.getItem('cb.hardwareKeyMode'), String(mode === 'hkpm'));
        assert.equal(localStorage.getItem('cb.simplifiedMode'), String(mode === 'simple'));
        assert.equal(isSimpleMode(), mode === 'simple');
        assert.equal(isHkpmMode(), mode === 'hkpm');
    }
    assert.throws(() => saveMode('stealth'));
    assert.deepEqual(MODE_STORAGE_KEYS, ['cb.hardwareKeyMode', 'cb.simplifiedMode']);
});

test('nothing outside mode.js reads or writes the mode keys, and nothing uses the old session copy', () => {
    for (const file of ['app.js', 'ui.js', 'payload.js', 'qrmodal.js', 'audio.js', 'audiotransmission.js', 'session.js', 'hardwarekey.js', 'crypto.js', 'validation.js']) {
        const source = read(`js/modules/${file}`);
        assert.doesNotMatch(source, /cb\.(hardwareKeyMode|simplifiedMode)/, `${file} touches the mode keys directly`);
        assert.doesNotMatch(source, /stealthMode|updateStealthUI/, `${file} still uses an old name`);
    }
});
