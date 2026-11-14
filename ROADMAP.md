# Roadmap

Changes that are planned but deliberately kept out of v1.2, which changes no message format.

## Next release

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
