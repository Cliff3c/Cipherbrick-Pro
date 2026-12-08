# Roadmap

Changes being considered for releases after v1.2. These are plans, not commitments: what ships, and when, may change.

## Under consideration

### `CBHK2` and `CBKS2`

- **Key derivation.** Derive the AES key as ECDH → HKDF-SHA256, with an `info` string containing the format label, the sender's public key and the recipient's public key, in that order. This removes the direct use of the raw ECDH result as a key, and stops a message being reflected back to its sender as if it came from the recipient.
- **Compact envelope.** Today a `CBHK1` message is base64 inside JSON inside base64, so a 500-character English message is 1,204 bytes as an HKPM payload against 728 in Standard mode. A 500-character Japanese message (2,985 bytes) does not fit in a QR code at all. The new format should carry the public key and ciphertext without the double encoding.
- **Replay.** The HKDF change above stops reflection, not replay: an old message can still be sent again and will decrypt. Consider a creation time or a message counter inside the encrypted part, so the app can at least show when a message was written.
- **Roll-out in two steps.** Ship read support first; switch writing in the release after, so that copies still on the older release can read what newer copies send.

### HKPM: require user verification

A security key holds two PRF secrets for each credential, one used when it verified the user (PIN or fingerprint) and one when it did not. HKPM asks for `userVerification: 'preferred'`, which leaves the choice to the browser, so in principle one key can give two different public keys. v1.2 records the public key each credential gave and warns when it changes; it does not change what is asked of the browser. The steps below complete the move to `'required'`.

1. **New credentials only.** Create them with `'required'` and always use them with `'required'`; store that policy with the credential. Add a message for "this key has no PIN or fingerprint set up; set one and try again".
2. **Existing credentials, case by case.** Record whether the authenticator reported that it verified the user (the UV flag). If it always did, switching to `'required'` should give the same key: switch, and let the v1.2 check confirm it; on a mismatch go back to `'preferred'` for that credential and tell the user. If it did not, leave the credential on `'preferred'` and offer a deliberate re-registration, which gives a new public key the user must hand out again.
3. **Decide the rest from device tests.** If no client returns the unverified secret for a key that has a PIN, `'preferred'` can be retired for everything except keys that cannot verify.

The rule throughout: a user's public key is never replaced without the user seeing it happen and agreeing.

What `'required'` costs:

- A security key that cannot do verification stops working with HKPM.
- A key without a PIN stops working until the user sets one.
- On Android, a security key used over NFC may stop working if the platform cannot ask for its PIN there.
- Platform passkeys ask for fingerprint, face or screen lock every time.

Open questions, to be answered by the HKPM device test script written for v1.2:

- **Android.** Chrome hands security keys to Google Play Services. Does it ask for the PIN under `'preferred'`, over USB and over NFC, and which of the two secrets does it use when it does not?
- **Windows.** Chrome and Edge use the operating system's WebAuthn API for security keys. Same question.
- **iCloud Keychain.** Does it always verify the user under `'preferred'`?

Background: WebAuthn Level 3 says a browser must use the verified secret whatever the page asks, and Chromium's desktop code does. The working group is discussing making PRF upgrade verification to required (w3c/webauthn issue 2337).

### Post-quantum key agreement

Standard and Simple modes need no change: AES-256-GCM and PBKDF2 are not broken by known quantum attacks. Hardware Key mode, the hardware-key exchange and the Key Exchange Wizard agree on keys with P-256 ECDH, which a large enough quantum computer could break, so messages saved today could be read then.

**The rule stays: Web Crypto only.** No browser ships ML-KEM (FIPS 203) in Web Crypto by default yet. Chrome is trialling it (an origin trial from Chrome 151 to 154, with ML-KEM-768, ML-KEM-1024 and the X-Wing hybrid), the specification is the WICG draft "Modern Algorithms in the Web Cryptography API", and Firefox and Safari have not committed to it. That leaves two paths:

- **Wait** for browsers to ship ML-KEM in Web Crypto. The app keeps its promise of browser-native cryptography with no third-party code, at the price of a timeline set by browser vendors.
- **Make an exception** for a JavaScript or WebAssembly ML-KEM implementation. That is sooner, but it breaks the stated principle, adds code to audit and keep up to date, gives up native constant-time guarantees, and would have to be vendored without a build step. It is a much larger exception than [`p256.js`](js/modules/p256.js), which computes one public point and does no encryption.

The present choice is to wait, and to revisit if browser support stalls.

**Hybrid, not replacement.** Combine the ECDH and ML-KEM secrets in HKDF, so a message is safe as long as either holds. This fits the HKDF derivation planned for `CBHK2` above. X-Wing, a standard hybrid of ML-KEM-768 and X25519, is an alternative to building the combination, though it would add a second curve alongside P-256.

**Hardware Key mode: an ML-KEM key pair from the PRF output.** ML-KEM key generation is deterministic from a 64-byte seed, so the authenticator's PRF output could give a stable ML-KEM key pair, the same way it gives the P-256 key pair today (an HKDF step with its own `info` label). The same key would then appear on every device, as now. To evaluate:

- Whether Web Crypto will import an ML-KEM private key from a seed (the WICG draft proposes a seed format), so the private key stays non-extractable.
- Sender authenticity: a KEM proves nothing about the sender, so keep the static ECDH step in the hybrid for that.
- Size, with ML-KEM-768: a public key is 1,184 bytes and a ciphertext 1,088 bytes, so public keys become about 1,600 base64 characters to share and each payload grows by roughly 1,450 characters, which matters for QR codes and audio. A payload needs only the KEM ciphertext, not the sender's ML-KEM public key.
- Which parameter set: ML-KEM-768 is the common default; ML-KEM-1024 is what CNSA 2.0 specifies. The choice has a real size cost: with ML-KEM-1024 both the public key and the ciphertext are 1,568 bytes, roughly 2,100 base64 characters each, so public keys grow by about a third over ML-KEM-768 and each payload's addition by nearly half.

### Self-describing Simple mode

A marker such as `CB2S:` so the app can pick the mode from the string itself. Handle Simple-mode padding in the same change: Simple-mode output still contains `=`, because the interleaved salt and the ciphertext both carry it.

### File encryption

Encrypt in memory and hand back a downloadable encrypted file, chunked for large files.

### Argon2id

Only when it is available natively in Web Crypto in every browser the app supports. No third-party or WebAssembly implementation.

## Depends on device testing of v1.2

- **Public-key output without `=` padding.** v1.2 leaves public keys as they were (88 characters ending `=`, or 124 ending `==`). If iOS Math Results turns out to alter a public key or a Simple-mode message, this will be revisited.

## Considered and dropped

- Per-message ephemeral keys (longer payloads, partial benefit)
- Sender signatures
- Longer fingerprints
- Mandatory passphrase on key-pair export
- Changing how the Standard-mode salt works
- Changing the default mode
