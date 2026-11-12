// p256PublicPoint is the only curve arithmetic the app implements itself, so it is
// checked against the browser-grade implementation (Web Crypto) and published vectors.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { p256PublicPoint } from '../js/modules/p256.js';

const hex = bytes => Buffer.from(bytes).toString('hex');
const fromHex = h => Uint8Array.from(Buffer.from(h.padStart(64, '0'), 'hex'));
const N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const P = 0xffffffff00000001000000000000000000000000ffffffffffffffffffffffffn;
const GX = '6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296';
const GY = '4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5';

test('matches Web Crypto for 100 random P-256 keys', async () => {
    for (let i = 0; i < 100; i++) {
        const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
        const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
        const d = Uint8Array.from(Buffer.from(jwk.d, 'base64url'));
        const { x, y } = p256PublicPoint(d);
        assert.equal(Buffer.from(x).toString('base64url'), jwk.x, `key ${i}: x`);
        assert.equal(Buffer.from(y).toString('base64url'), jwk.y, `key ${i}: y`);
    }
});

test('matches published multiples of the base point', () => {
    const cases = [
        ['1', GX, GY],
        ['2', '7cf27b188d034f7e8a52380304b51ac3c08969e277f21b35a60b48fc47669978', '07775510db8ed040293d9ac69f7430dbba7dade63ce982299e04b79d227873d1'],
        ['3', '5ecbe4d1a6330a44c8f7ef951d4bf165e6c6b721efada985fb41661bc6e7fd6c', '8734640c4998ff7e374b06ce1a64a2ecd82ab036384fb83d9a79b127a27d5032'],
    ];
    for (const [k, x, y] of cases) {
        const point = p256PublicPoint(fromHex(k));
        assert.equal(hex(point.x), x, `k=${k}: x`);
        assert.equal(hex(point.y), y, `k=${k}: y`);
    }
});

test('largest valid scalar n-1 gives the negated base point', () => {
    const point = p256PublicPoint(fromHex((N - 1n).toString(16)));
    assert.equal(hex(point.x), GX);
    assert.equal(hex(point.y), (P - BigInt('0x' + GY)).toString(16).padStart(64, '0'));
});

test('small and sparse scalars agree with Web Crypto', async () => {
    // Web Crypto recomputes nothing on export, so import d with our x,y and let it
    // validate the pair: an inconsistent public point is rejected on import.
    for (const k of ['4', 'ff', '10000', '8000000000000000000000000000000000000000000000000000000000000000']) {
        const d = fromHex(k);
        const { x, y } = p256PublicPoint(d);
        const b64u = b => Buffer.from(b).toString('base64url');
        const key = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', d: b64u(d), x: b64u(x), y: b64u(y) },
            { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
        const exported = await crypto.subtle.exportKey('jwk', key);
        assert.equal(exported.x, b64u(x), `k=${k}`);
        assert.equal(exported.y, b64u(y), `k=${k}`);
    }
});

test('a wrong public point is rejected by Web Crypto (the check above is meaningful)', async () => {
    const d = fromHex('4');
    const { x, y } = p256PublicPoint(fromHex('5'));
    const b64u = b => Buffer.from(b).toString('base64url');
    await assert.rejects(crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', d: b64u(d), x: b64u(x), y: b64u(y) },
        { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']));
});

test('scalars outside [1, n-1] are refused', () => {
    for (const bad of [0n, N, N + 1n, (1n << 256n) - 1n]) {
        assert.throws(() => p256PublicPoint(fromHex(bad.toString(16))), { message: 'hk_key_derivation_error' });
    }
});

test('output is always two 32-byte arrays', () => {
    for (const k of ['1', '2', 'deadbeef']) {
        const { x, y } = p256PublicPoint(fromHex(k));
        assert.equal(x.length, 32);
        assert.equal(y.length, 32);
    }
});
