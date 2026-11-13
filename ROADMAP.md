# Roadmap

Changes that are planned but deliberately kept out of v1.2, which changes no message format.

## Next release

### `CBHK2` and `CBKS2`

- **Key derivation.** Derive the AES key as ECDH → HKDF-SHA256, with an `info` string containing the format label, the sender's public key and the recipient's public key, in that order. This removes the direct use of the raw ECDH result as a key, and stops a message being reflected back to its sender as if it came from the recipient.
- **Compact envelope.** Today a `CBHK1` message is base64 inside JSON inside base64, so a 500-character English message is 1,204 bytes as an HKPM payload against 728 in Standard mode. A 500-character Japanese message (2,985 bytes) does not fit in a QR code at all. The new format should carry the public key and ciphertext without the double encoding.
- **Roll-out in two steps.** Ship read support first; switch writing in the release after, so that copies still on the older release can read what newer copies send.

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
