// /js/modules/crypto.js
import { stripPadding, base64Candidates, base64ToBytes } from './base64.js';

// Password-mode ciphertext format versions.
//
//   v1: <body>         PBKDF2-SHA256, 100,000 iterations (no marker; every message before v2)
//   v2: CB2:<body>     PBKDF2-SHA256, 600,000 iterations
//
// <body> is unchanged between versions: base64(iv[12] || AES-256-GCM ciphertext+tag),
// with the base64 salt interleaved in Simple (stealth) mode.
//
// Standard-mode bodies are written without "=" padding (since v1.2) and read with or
// without it; see base64.js for why. Simple-mode bodies keep their "=" characters:
// they belong to the interleaved salt as well as the ciphertext, and the positions matter.
//
// The marker is not authenticated separately and does not need to be: the iteration
// count feeds the key, so a ciphertext relabelled to another version fails the GCM tag.
//
// To add a version: add its iteration count here and bump ENCRYPT_VERSION. Never
// remove or change an existing entry, or old messages stop decrypting.
const KDF_ITERATIONS = { 1: 100000, 2: 600000 };
const ENCRYPT_VERSION = 2;
const VERSION_PREFIX = /^CB(\d+):/i; // ':' is not a base64 character, so v1 bodies never match

export class CryptoModule {
    static get UNSUPPORTED_VERSION() { return 'CB_UNSUPPORTED_VERSION'; }

    // Splits a ciphertext string into its format version and body.
    // Throws an error with code UNSUPPORTED_VERSION for a version this build does not know.
    static parseVersion(data) {
        const text = data.trim();
        const match = text.match(VERSION_PREFIX);
        if (!match) return { version: 1, body: text };

        const version = Number(match[1]);
        if (version === 1 || KDF_ITERATIONS[version] === undefined) {
            const err = new Error(`Unsupported ciphertext version: CB${match[1]}`);
            err.code = this.UNSUPPORTED_VERSION;
            throw err;
        }
        return { version, body: text.slice(match[0].length) };
    }

    static async getKeyMaterial(password) {
        const enc = new TextEncoder();
        return crypto.subtle.importKey("raw", enc.encode(password), { name: "PBKDF2" }, false, ["deriveKey"]);
    }

    static async deriveKey(keyMaterial, saltBytes, version) {
        return crypto.subtle.deriveKey(
            { name: "PBKDF2", salt: saltBytes, iterations: KDF_ITERATIONS[version], hash: "SHA-256" },
            keyMaterial,
            { name: "AES-GCM", length: 256 },
            false,
            ["encrypt", "decrypt"]
        );
    }

    // simpleMode: true = Simple mode (random salt interleaved into the output, saltStr ignored);
    //             false = Standard mode (saltStr supplied by the user).
    static async encrypt(keyStr, saltStr, message, simpleMode) {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        let saltBytes;

        if (simpleMode) {
            saltBytes = crypto.getRandomValues(new Uint8Array(16));
        } else {
            saltBytes = new TextEncoder().encode(saltStr);
        }

        const keyMaterial = await this.getKeyMaterial(keyStr);
        const key = await this.deriveKey(keyMaterial, saltBytes, ENCRYPT_VERSION);
        const enc = new TextEncoder();
        const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(message));
        const combined = new Uint8Array(iv.length + ciphertext.byteLength);
        combined.set(iv);
        combined.set(new Uint8Array(ciphertext), iv.length);

        const base64Cipher = btoa(String.fromCharCode(...combined));
        const body = simpleMode ? this.sprinkleSaltIntoCipher(base64Cipher, saltBytes) : stripPadding(base64Cipher);
        return `CB${ENCRYPT_VERSION}:${body}`;
    }

    static async decrypt(keyStr, saltStr, data, simpleMode) {
        const { version, body } = this.parseVersion(data);
        const keyMaterial = await this.getKeyMaterial(keyStr);

        if (simpleMode) {
            // The salt comes out of the body, so each reading needs its own key derivation.
            // There is a second reading only when text was added straight after a final "=".
            let failure;
            for (const candidate of this.simpleBodyCandidates(body)) {
                try {
                    const { salt, cleanCipher } = this.extractSaltAndCipher(candidate);
                    const key = await this.deriveKey(keyMaterial, salt, version);
                    return await this.decryptBody(key, cleanCipher);
                } catch (err) {
                    failure = err;
                }
            }
            throw failure;
        }

        // Standard mode. The key does not depend on the body, so it is derived once and
        // each reading of the pasted text (see base64Candidates) costs only an AES-GCM
        // attempt. A wrong reading cannot decrypt: the GCM tag would not verify.
        const key = await this.deriveKey(keyMaterial, new TextEncoder().encode(saltStr), version);
        let failure;
        for (const candidate of base64Candidates(body)) {
            try {
                return await this.decryptBody(key, candidate);
            } catch (err) {
                failure = err;
            }
        }
        throw failure;
    }

    // Decrypts base64(iv[12] || ciphertext+tag), padded or not, with an already derived key.
    static async decryptBody(key, base64Body) {
        const raw = base64ToBytes(base64Body);
        const iv = raw.slice(0, 12);
        const ciphertext = raw.slice(12);
        const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
        return new TextDecoder().decode(decrypted);
    }

    // Returns the possible readings of a pasted Simple-mode body, most likely first.
    //
    // A Simple-mode body is base64 characters and "=" only, and its length is always a
    // multiple of 4 (padded ciphertext plus a 24-character salt). Salt positions depend on
    // the length, so whitespace inside the body cannot be repaired, but text added at the
    // end can be removed:
    //   - everything from the first character that is neither base64 nor "=" is dropped
    //     ("…Q== 0 in", a trailing newline);
    //   - if text was added straight after a final "=" ("…Q==0"), the body is also tried
    //     cut back to its last "=", but only when that gives a length that is a multiple of 4.
    static simpleBodyCandidates(body) {
        const run = body.trim().match(/^[A-Za-z0-9+\/=]*/)[0];
        const cut = run.slice(0, run.lastIndexOf('=') + 1);
        if (cut === run || cut.length === 0 || cut.length % 4 !== 0) return [run];
        return run.length % 4 === 0 ? [run, cut] : [cut, run];
    }

    static sprinkleSaltIntoCipher(cipher, saltBytes) {
        const saltB64 = btoa(String.fromCharCode(...saltBytes));
        let result = "";
        let cipherIdx = 0, saltIdx = 0, i = 0;

        while (cipherIdx < cipher.length || saltIdx < saltB64.length) {
            if (i % 5 === 2 && saltIdx < saltB64.length) {
                result += saltB64[saltIdx++];
            } else if (cipherIdx < cipher.length) {
                result += cipher[cipherIdx++];
            } else {
                result += saltB64[saltIdx++];
            }
            i++;
        }
        return result;
    }

    static extractSaltAndCipher(obfuscated) {
        const totalSalt = 24; // Base64-encoded 16-byte salt
        const totalCipher = obfuscated.length - totalSalt;
        const saltChars = [], cipherChars = [];
        let saltCount = 0, cipherCount = 0;

        for (let i = 0; i < obfuscated.length; i++) {
            if ((i % 5 === 2 && saltCount < totalSalt) || cipherCount >= totalCipher) {
                saltChars.push(obfuscated[i]);
                saltCount++;
            } else {
                cipherChars.push(obfuscated[i]);
                cipherCount++;
            }
        }

        const salt = Uint8Array.from(atob(saltChars.join("")), c => c.charCodeAt(0));
        return { salt, cleanCipher: cipherChars.join("") };
    }
}