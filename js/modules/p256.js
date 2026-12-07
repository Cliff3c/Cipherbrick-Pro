// js/modules/p256.js
// The one piece of elliptic-curve arithmetic CipherBrick Pro carries itself:
// computing the P-256 public point (x, y) = d*G for a private scalar d.
//
// Hardware Key Mode derives d from the authenticator's PRF output and must import it
// as a key. Web Crypto can import a private scalar but does not expose the matching
// public point, and WebKit rejects PKCS8 without an embedded public key and JWK
// without x and y. So the point is computed here, once per activation, and everything
// else (ECDH, AES-GCM, HKDF) stays in the browser's Web Crypto implementation.
//
// Public-key computation only. Not constant time; it is never used for ECDH itself.

const P256_P  = 0xffffffff00000001000000000000000000000000ffffffffffffffffffffffffn;
const P256_N  = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const P256_GX = 0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296n;
const P256_GY = 0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5n;

// Returns { x, y } (32-byte Uint8Arrays) for the private scalar dBytes (32 bytes, big-endian).
// Throws 'hk_key_derivation_error' if the scalar is outside [1, n-1].
export function p256PublicPoint(dBytes) {
    const p = P256_P;
    const n = P256_N;

    // Reduce a to [0, p-1]
    const mod = a => ((a % p) + p) % p;

    // Modular inverse via Extended Euclidean Algorithm — O(log p), much faster than Fermat
    const inv = a => {
        let [r0, r1] = [p, mod(a)];
        let [s0, s1] = [0n, 1n];
        while (r1) {
            const q = r0 / r1;
            [r0, r1] = [r1, r0 - q * r1];
            [s0, s1] = [s1, s0 - q * s1];
        }
        return mod(s0);
    };

    // Point doubling (a = −3 for P-256 built into the numerator)
    const dbl = ([x, y]) => {
        const lam = mod((3n * x * x - 3n) * inv(2n * y));
        const nx  = mod(lam * lam - 2n * x);
        return [nx, mod(lam * (x - nx) - y)];
    };

    // Point addition
    const add = ([x1, y1], [x2, y2]) => {
        if (x1 === x2) return (y1 === y2) ? dbl([x1, y1]) : null;
        const lam = mod((y2 - y1) * inv(x2 - x1));
        const nx  = mod(lam * lam - x1 - x2);
        return [nx, mod(lam * (x1 - nx) - y1)];
    };

    // Scalar as BigInt
    const d = BigInt('0x' + Array.from(dBytes).map(b => b.toString(16).padStart(2, '0')).join(''));
    if (d < 1n || d >= n) throw new Error('hk_key_derivation_error'); // astronomically rare

    // Double-and-add scalar multiplication
    let R = null;
    let pt = [P256_GX, P256_GY];
    let k = d;
    while (k > 0n) {
        if (k & 1n) R = R ? add(R, pt) : pt;
        pt = dbl(pt);
        k >>= 1n;
    }

    // Convert coordinates to 32-byte Uint8Array
    const toBytes32 = v => {
        const hex = v.toString(16).padStart(64, '0');
        return Uint8Array.from({ length: 32 }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16));
    };
    return { x: toBytes32(R[0]), y: toBytes32(R[1]) };
}
