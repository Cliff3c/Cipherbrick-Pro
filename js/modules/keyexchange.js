// /js/modules/keyexchange.js
import { base64Candidates, base64ToBytes } from './base64.js';

export class KeyExchangeModule {
    constructor(app) {
        this.app = app;
        this.crypto = window.crypto || window.msCrypto;
    }

    // Generate an ECDH key pair using P-256 curve
    async generateKeyPair() {
        return await this.crypto.subtle.generateKey({
            name: "ECDH",
            namedCurve: "P-256"
        }, true, ["deriveKey", "deriveBits"]);
    }

    // Export public key to base64 for sharing
    async exportPublicKey(publicKey) {
        const rawKey = await this.crypto.subtle.exportKey("raw", publicKey);
        return btoa(String.fromCharCode(...new Uint8Array(rawKey)));
    }

    // Import a public key from base64
    async importPublicKey(base64) {
        const rawKey = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
        return await this.crypto.subtle.importKey(
            "raw",
            rawKey,
            { name: "ECDH", namedCurve: "P-256" },
            true,
            []
        );
    }

    // Derive shared secret (raw bytes) from private key and peer public key
    async deriveSharedSecret(privateKey, peerPublicKey) {
        return await this.crypto.subtle.deriveBits(
            {
                name: "ECDH",
                public: peerPublicKey
            },
            privateKey,
            256  // 256 bits = 32 bytes
        );
    }

    // Derive AES key from private key and peer public key
    // The AES key for one HKPM message. Not extractable: it is only ever handed to
    // crypto.subtle.encrypt/decrypt, so nothing in the page can read its bytes.
    async deriveAESKey(privateKey, peerPublicKey) {
        return await this.crypto.subtle.deriveKey(
            {
                name: "ECDH",
                public: peerPublicKey
            },
            privateKey,
            { name: "AES-GCM", length: 256 },
            false,
            ["encrypt", "decrypt"]
        );
    }

    // Encrypt a plain text message with AES key
    async encryptMessageWithAESKey(aesKey, plainText) {
        const iv = this.crypto.getRandomValues(new Uint8Array(12));
        const encoded = new TextEncoder().encode(plainText);
        const cipher = await this.crypto.subtle.encrypt(
            { name: "AES-GCM", iv },
            aesKey,
            encoded
        );
        const result = new Uint8Array(iv.byteLength + cipher.byteLength);
        result.set(iv, 0);
        result.set(new Uint8Array(cipher), iv.byteLength);
        return btoa(String.fromCharCode(...result));
    }

    // Decrypt a base64-encoded AES-GCM message
    async decryptMessageWithAESKey(aesKey, encryptedBase64) {
        const data = Uint8Array.from(atob(encryptedBase64), c => c.charCodeAt(0));
        const iv = data.slice(0, 12);
        const cipherText = data.slice(12);
        const decrypted = await this.crypto.subtle.decrypt(
            { name: "AES-GCM", iv },
            aesKey,
            cipherText
        );
        return new TextDecoder().decode(decrypted);
    }
    
    // /js/modules/keyexchange.js (add to class KeyExchangeModule)
    async exportPublicKeySpki(publicKey) {
        const spki = await this.crypto.subtle.exportKey("spki", publicKey);
        return btoa(String.fromCharCode(...new Uint8Array(spki)));
    }

    // SHA-256 of a public key's raw point (65 bytes), as 64 lowercase hex characters.
    // Hashing the decoded key, not its text, gives the same result for raw and SPKI forms.
    async publicKeyHash(publicKey) {
        const raw = await this.crypto.subtle.exportKey("raw", publicKey);
        const digest = await this.crypto.subtle.digest("SHA-256", raw);
        return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
    }

    // The short fingerprint people compare: the first 8 bytes of publicKeyHash, in
    // capitals, in groups of four ("3FA9 0C12 77BE 5D40").
    static formatFingerprint(hashHex) {
        return hashHex.slice(0, 16).toUpperCase().match(/.{4}/g).join(" ");
    }

    // Reads a pasted public key (SPKI or raw point). Returns the key together with its
    // clean, padded base64, so callers that keep or embed the text never keep what a
    // paste added to it. Public keys are still written with "=" padding, so an iPhone
    // can append text to one ("…AQ== 0 in"); see base64Candidates for what is tolerated.
    async readPublicKey(text) {
        let failure = new Error('Invalid public key');
        for (const candidate of base64Candidates(text)) {
            try {
                const bytes = base64ToBytes(candidate);
                const key = await this.importPublicKeyBytes(bytes);
                return { key, base64: btoa(String.fromCharCode(...bytes)) };
            } catch (err) {
                failure = err;
            }
        }
        throw failure;
    }

    async importPublicKeyAuto(base64) {
        return (await this.readPublicKey(base64)).key;
    }

    async importPublicKeyBytes(bytes) {
        // Try SPKI first (most interoperable)
        try {
            return await this.crypto.subtle.importKey(
                "spki",
                bytes,
                { name: "ECDH", namedCurve: "P-256" },
                true,
                []
            );
        } catch (_) { /* fall through */ }

        // Fallback to raw uncompressed point
        return await this.crypto.subtle.importKey(
            "raw",
            bytes,
            { name: "ECDH", namedCurve: "P-256" },
            true,
            []
        );
    }

    // Reads a pasted PKCS8 private key with the same tolerance as readPublicKey.
    // Returns the key and its clean, padded base64.
    async readPrivateKeyPkcs8(text) {
        let failure = new Error('Invalid private key');
        for (const candidate of base64Candidates(text)) {
            try {
                const bytes = base64ToBytes(candidate);
                const key = await this.crypto.subtle.importKey(
                    "pkcs8",
                    bytes,
                    { name: "ECDH", namedCurve: "P-256" },
                    true,
                    ["deriveKey", "deriveBits"]
                );
                return { key, base64: btoa(String.fromCharCode(...bytes)) };
            } catch (err) {
                failure = err;
            }
        }
        throw failure;
    }

    async importPrivateKeyPkcs8(base64) {
        return (await this.readPrivateKeyPkcs8(base64)).key;
    }

    async exportPrivateKeyPkcs8(privateKey) {
        const pkcs8 = await this.crypto.subtle.exportKey("pkcs8", privateKey);
        return btoa(String.fromCharCode(...new Uint8Array(pkcs8)));
    }

}
