# Security policy

## Reporting a vulnerability

Please report security problems privately, not in a public issue.

Use GitHub's private reporting form for this repository: open the **Security** tab and choose **Report a vulnerability** (<https://github.com/Cliff3c/Cipherbrick-Pro/security/advisories/new>).

A useful report says:

- what an attacker can do, and what they need in order to do it (for example: a copied ciphertext, a few minutes with an unlocked device, control of the network);
- which mode is affected (Standard, Simple, HKPM, Key Exchange) and which browser and operating system you used;
- the steps, strings or code that show the problem.

You can expect an acknowledgement within a week. Please allow time for a fix to reach the live site before publishing details.

## Supported versions

Only the current release is supported. The app is a static site served from the `main` branch at `app.cipherbrick.com`, and the Android app wraps that same site, so a fix reaches every user as soon as it is merged. Self-hosted copies should be updated from `main`.

## What is in scope

- The code in this repository: the encryption and key-handling modules in `js/modules/`, the service worker, and the page's Content Security Policy.
- Anything that lets someone read a message, recover a key, or make the app accept a forged or altered message, without the key.
- Anything that sends data off the device. The app is meant to make no network requests once it is cached.

## Known limits of the design

These are documented properties, not vulnerabilities. Reports that explain a practical attack going beyond them are welcome.

- **The key is the security.** In Standard and Simple mode a message is as strong as its key. PBKDF2 (600,000 iterations) slows guessing; it cannot rescue a guessable key.
- **HKPM has no forward secrecy.** Every message to a person is encrypted to the same long-term public key. Someone who later obtains the authenticator (and its PIN, if it has one) together with stored messages can read all of them.
- **The Key Exchange wizard does not authenticate public keys.** It protects against someone listening, not against someone who replaces a public key in transit. Comparing the fingerprints shown by the app over a separate channel is what detects that.
- **HKPM depends on the browser.** The key pair is derived from the WebAuthn PRF extension, and browsers differ. In Safari, a USB or NFC security key can give a different public key than in other browsers until WebKit bug 311099 is fixed in a release. The app shows a fingerprint of the public key and warns when the same authenticator gives a different key in that browser.
- **The device is trusted.** Malware, a malicious browser extension, or someone with access to the unlocked device while a session is open can read what the user can read. The idle timeout and the Reset button limit how long that window stays open.
- **One piece of curve arithmetic is the app's own.** Web Crypto cannot compute a public key from a derived private number, so `js/modules/p256.js` does that single calculation. It is not constant-time. Everything else is Web Crypto.
