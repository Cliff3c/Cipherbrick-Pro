# Changelog

## v1.2.1

### Fixed

- Pressing Run straight after switching between Encrypt and Decrypt could lose the result: the switch finished stopping the QR scanner and audio afterwards and then emptied the output box, leaving the success message over an empty box. The switch now sets up the screen first and stops the scanner and audio last, without touching the form. The window was a few milliseconds on most devices; the automated browser test hit it on slow CI machines.

## v1.2

v1.2 changes no message format. Copies of v1.1 read everything v1.2 writes, and v1.2 reads everything v1.0 and v1.1 wrote. (v1.0 has not been able to read Standard or Simple messages since v1.1 introduced `CB2:`; hardware-key messages and Key Exchange share strings still work with v1.0.)

### Messages that survive copying and pasting

- Hardware-key messages (`CBHK1:`), Key Exchange share strings (`CBKS1:`) and Standard-mode messages are written without the trailing `=` that iOS Math Results could mistake for a sum and add an answer to.
- The app reads messages and public keys leniently: a lowercased label, surrounding spaces, a missing `=`, text added at the end, and line breaks inside the message are all handled. A whole `CipherBrick|encrypt|…` payload string pasted into the message box now decrypts.
- Fields that receive messages and keys switch off autocorrect, capitalisation and spell checking.

### Keys

- The strength meter rates keys by length, discounting predictable parts (common words, keyboard runs, years, repeated characters and repeated sequences). `password123` and `Summer2024!` are Weak; a long passphrase is Strong.
- Generate and Copy buttons inside the key and salt fields: the 🎲 beside the key offers **Random key** (32 characters) or **Passphrase** (six random words from the EFF Large Wordlist), the 🎲 beside the salt makes a **Random salt**, and 📋 copies either. A generated key stays visible for 30 seconds. They sit in the fields, so the screen is no taller than before.

### QR codes

- Codes are made at error-correction level M for short messages and L for long ones, instead of H for everything. 500-character messages in Russian and Japanese now fit. A message too long for any QR code gets an explanation instead of an empty dialog.
- The picture is drawn with sharp, whole-pixel squares and fills the dialog's width.
- Fixed: messages of about 96 to 116 characters could not be turned into a QR code at all.
- Fixed: the QR dialog's **Copy** button always failed.

### Hardware Key mode (HKPM)

- Your public key's fingerprint is shown under it. The app remembers which public key each hardware key or passkey gave in this browser, and warns before using a different one.
- The key used for each message can no longer be read out of the browser.
- Documented limits: no forward secrecy; a message cannot prove who sent it or when; Safari with a USB or NFC security key can give a different public key than other browsers until WebKit bug 311099 is fixed. See [SECURITY.md](SECURITY.md).

### Privacy and housekeeping

- The idle timeout now clears everything the Reset button clears, including the hardware-key session and the Key Exchange wizard's keys, and it clears at once when you return to the app after the session ran out in the background.
- When the session ends, the clipboard is cleared only if it may still hold something the app copied. If the browser refuses to clear it, the app says so and tries again the next time you tap.
- The Key Exchange wizard reminds you to compare fingerprints with your contact and to delete a saved key file.
- When a new version is ready, a bar offers to reload. The app never reloads by itself.
- Settings shows the app's version.
- All nine languages now cover the whole interface, including Hardware Key mode, which was in English everywhere. Mode names, the Key Exchange wizard's file import and several warnings that were still in English are translated, and the Help pages name every button the way the app labels it in that language. The Payload button and the word payload are translated too (for example carga útil, charge utile, Nutzdaten, полезная нагрузка).
- Fixed: the app could not start offline after a single visit, and the Help page never opened offline.
- Fixed: a second tab could use a different mode from the one shown after the mode was changed in another tab.
- Removed code left over from the former native app and from features that no longer exist.
- New: `SECURITY.md` (how to report a vulnerability), `ROADMAP.md`, and an automated test suite (`npm test`) that includes a browser test.

## v1.1 (2026-11-10)

- Standard and Simple messages use PBKDF2 with 600,000 iterations and start with `CB2:`. Older messages (100,000 iterations, no marker) still decrypt.
- A message from a newer version gets a clear "update the app" message instead of a decryption error.

## v1.0 (2026-06-14)

First public release.
