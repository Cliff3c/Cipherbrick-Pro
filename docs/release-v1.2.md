# Releasing v1.2

For the person releasing v1.2. `main` is the live site at app.cipherbrick.com and the Android app wraps it, so a merge to `main` reaches every user at once. Nothing in this list has been done yet.

## 1. Release steps, in order

1. **Approve the remaining English wording**, then have it translated: everything in `i18n.awaitingWordingReview` and `i18n.awaitingRetranslation` in `tests/fixtures/known-issues.json`. Both lists must be empty before release.
2. **Remove the working files** `V1.2-PROGRESS.md`, `V1.2-PHASE4.md` and `V1.2-PHASE5.md` (one commit).
3. **Push the branch** `release/v1.2` and open a pull request to `main`. The GitHub Actions run must pass, including the browser test (the first run on GitHub's machines).
4. **Turn on private vulnerability reporting**, so the form that `SECURITY.md` points to works: repository Settings → Code security → Private vulnerability reporting → Enable.
5. **Device testing** (section 2), against a copy of the branch served over HTTPS. Phones need HTTPS for the service worker, the clipboard and WebAuthn; `localhost` is the only exception. A temporary GitHub Pages site from a fork works. Hardware-key credentials belong to the domain, so on a test domain your keys register afresh and their fingerprints differ from app.cipherbrick.com. That is expected; compare fingerprints within one domain.
6. **Merge** the pull request into `main`. The site updates within minutes; open copies show the "new version is ready" bar.
7. **Check the live site** on one phone and one computer: it loads, Settings shows "Version 1.2", and a message from a v1.1 copy decrypts.
8. **Tag and publish**: tag `v1.2` on the merge commit and publish the GitHub release (text in section 4).
9. **Google Play**: the app wraps the website, so users get v1.2 without an app update. The "What's new" text (section 4) is only needed if a new app bundle is uploaded.

## 2. Manual test checklist

The automated tests run in Chrome only. Everything below needs real devices.

### Things only a device can show

- [ ] **iPhone, Math Results on**: copy each of these out of the app and paste it into Messages, WhatsApp, Signal and Notes, then back into the app. Nothing must be added, and each must still decrypt or import: a Standard-mode message, a hardware-key message (`CBHK1:`), a Key Exchange share string (`CBKS1:`), a **public key** (ends in `=` or `==`) and a **Simple-mode message**. (If the public key or the Simple-mode message is altered, unpadded public-key output goes back on the roadmap.)
- [ ] **Keyboards** on iPhone and Android: no autocorrect, capitals or spelling marks in the Payload box, the recipient-key fields, the wizard's key fields, or the message box in Decrypt mode. The message box in Encrypt mode still offers them.
- [ ] **HKPM across devices**: a YubiKey on Android and a passkey on an iPhone send messages to each other, both ways.
- [ ] **HKPM fingerprint**: the same hardware key shows the same fingerprint on every device and browser. Run the HKPM device test script below.
- [ ] **v1.1 and v1.2 together**, both directions, in Standard, Simple and HKPM mode and with the Key Exchange wizard. A v1.1 copy: a device that has not opened the app since the update, or tag `v1.1` served locally.
- [ ] **QR codes from a screen**: scan version 19, 25 and 33 codes (500 characters of English, of Russian and of Japanese, in Standard mode) from a phone screen and from a laptop screen, with at least one iPhone and one Android phone. This decides whether the level-M threshold (409 bytes) stays.
- [ ] **QR dialog**: Copy, Save and View work on iPhone and Android.
- [ ] **Idle timeout** in HKPM and with the wizard open: after the timeout, everything is cleared (form, Payload box, hardware-key session, wizard keys). Also lock the phone past the timeout and come back: the screen is cleared at once.
- [ ] **Clipboard on idle**: copy a key from the app and let the session time out: the clipboard is emptied. Copy something from another app afterwards and let it time out again: on a browser that may read the clipboard it is left alone. If the browser refuses (page not in front), the notice appears and the next tap clears it.
- [ ] **Offline**: open the app once, go offline (airplane mode), reload: it works, the Passphrase button works, and Help opens.
- [ ] **New-version bar**: with v1.1 open in a tab, deploy v1.2: the bar appears and nothing reloads by itself until Reload is pressed.
- [ ] **Two tabs**: change the mode in one tab; the other follows.
- [ ] **All nine languages**: switch to each and look at the main screen, Settings, the wizard, HKPM and Help for leftover English and for text that does not fit.

### Safari and iOS, for everything the browser test covers in Chrome

- [ ] Loads with no errors (Safari's console)
- [ ] Standard and Simple: encrypt and decrypt, including a pasted payload string
- [ ] HKPM with a passkey (Face ID or Touch ID); with a security key only on a Safari that has the fix for WebKit bug 311099
- [ ] Generate buttons, 30-second hide, Copy on a hidden key
- [ ] Strength meter
- [ ] QR codes, including a 500-character Japanese message in Standard mode
- [ ] Reset, idle timeout, returning after the timeout
- [ ] Offline reload and offline Help after a single visit
- [ ] New-version bar

### HKPM device test script

Purpose: find out whether one credential ever produces two different HKPM public keys.

After activation the app shows a **fingerprint** under your public key (four groups of four characters). Compare fingerprints between runs, and record each run in the table at the end.

If a run on a device that has used the same key before shows the warning "Your public key has changed", that is exactly what this script looks for: write down both fingerprints from the dialog, then press Cancel.

Before you start:

- Use a spare security key for the tests marked "reset": resetting a key deletes every credential on it.
- "Activate" means: Settings, choose HKPM, press "Activate Hardware Key", choose "Hardware Security Key" (or "This Device" for the passkey tests in part D).
- For each run note: whether a PIN, fingerprint or screen-lock prompt appeared; the fingerprint; any error text.
- To repeat a run as a new device would see it, clear the site's data first (or use a fresh browser profile), so the app has to find the credential on the key.

#### A. One key with a PIN, across browsers

1. Desktop Chrome (macOS or Linux), key with a PIN set. Activate and register. Record the key as **A1**.
2. Same browser: reload the page, activate again (stored credential). Record **A2**. Expected: same as A1.
3. Same browser, site data cleared: activate (discovery). Record **A3**. Expected: same as A1.
4. Android, Chrome, key over USB: activate. Record **A4**. Note whether the PIN was asked for.
5. Android, Chrome, key over NFC: activate. Record **A5**. Note whether the PIN was asked for.
6. Android, the installed app (TWA): repeat 4 and 5. Record **A6**, **A7**.
7. Windows, Edge: activate. Record **A8**.
8. Windows, Chrome: activate. Record **A9**.

All of A1 to A9 should be equal. Any that differs, especially one where no PIN was asked for, is a fork.

#### B. A key without a PIN

Use the spare key, reset so that it has no PIN.

1. Desktop Chrome: activate and register. Expected from the source: Chrome asks you to create a PIN. Record whether it did, and the key as **B1**.
2. Reset the key again. Android, Chrome, over USB: activate and register. Record whether a PIN was asked for or set, and the key as **B2**.
3. If step 2 registered without a PIN: on a desktop, set a PIN on the key (Chrome settings, Security, Manage security keys). Then on desktop Chrome, site data cleared, activate. Record **B3**.
4. Back on Android, activate again. Record **B4**.

If B2, B3 and B4 are not all equal, setting a PIN changed the user's public key. That is the case the migration plan has to handle.

#### C. Safari against Chrome

Needs a Safari that contains the fix for WebKit bug 311099 (Safari Technology Preview 241 or later, or the first release that includes it; note the version you used).

1. macOS Safari, the key from part A: activate. Record **C1**. Expected: equal to A1.
2. iPhone Safari, same key over NFC or USB-C: activate. Record **C2**.
3. On a Safari without the fix, if you have one: activate twice. Record **C3**, **C4**. Expected: different from A1, and possibly from each other.

#### D. Platform passkeys

1. Android, "This Device" (Google Password Manager): activate. Record **D1**. Note whether fingerprint or screen lock was asked for.
2. A second Android device or desktop Chrome signed in to the same Google account: activate with the synced passkey. Record **D2**. Expected: equal to D1.
3. iPhone, "This Device" (iCloud Keychain): activate. Record **D3**. Note whether Face ID or Touch ID was asked for.
4. A Mac or iPad on the same Apple account: activate. Record **D4**. Expected: equal to D3.

#### Results

| Run | Browser and version | Device, OS | Key and connection | Verification prompt? | Fingerprint | Error text |
|---|---|---|---|---|---|---|
| A1 | | | | | | |
| … | | | | | | |


## 3. Screenshots that no longer match

In `img/help/`; the first three are also used in the README.

| Screenshot | Used in | Matches v1.2? |
|---|---|---|
| `app-main.png` | README, Help | No: the key field now has Random key, Passphrase and Copy buttons under it, and the salt field Random salt and Copy (Encrypt mode). |
| `encrypt-filled.png` | Help | No: same buttons missing (checked). |
| `encrypt-done.png` | README, Help | Probably not: if it shows the output text, it lacks the `CB2:` prefix (already out of date since v1.1). |
| `qr-output.png` | Help | No: the code now fills the dialog's width with sharp squares, and the output behind it lacks `CB2:` (checked). |
| `wizard-done.png` | Help | No: the final step now shows the fingerprint and key-file reminders. |
| `hkpm-ui.png` | Help | Yes: it shows HKPM before activation; the new fingerprint appears only after activation (checked). An "after activation" screenshot would be a good addition. |
| `settings-mode.png` | Help | Yes as far as it goes: the new "Version 1.2" line sits below the area shown (checked). |
| `decrypt-receive.png` | Help | Probably yes: the new buttons are hidden in Decrypt mode. |
| `wizard-step1.png`, `wizard-exchange.png`, `wizard-manage-keys.png` | README (step 1), Help | Probably yes: those steps did not change. |

"Checked" means I looked at the image; the others are judged from their captions.

## 4. Release notes (drafts)

### GitHub release `v1.2`

> **CipherBrick Pro v1.2**
>
> v1.2 changes no message format: v1.1 reads everything v1.2 writes, and v1.2 reads everything earlier versions wrote.
>
> - **Copy and paste that survives phones.** Messages and share strings no longer end in `=`, which iOS Math Results could treat as a sum. Pasted messages and keys are read even with extra spaces, line breaks, a lowercased label or text added at the end.
> - **Generate a key with one tap.** Random key, Passphrase (six words from the EFF Large Wordlist) and Random salt buttons, each with Copy.
> - **A strength meter that goes by length** and does not count common words, keyboard runs, years or repetition.
> - **QR codes that fit longer messages** (500 characters of Russian or Japanese) and are drawn sharply. Fixed: QR codes for messages of about 100 characters, and the QR Copy button.
> - **Hardware Key mode** shows your public key's fingerprint and warns if the same key ever gives a different public key in that browser.
> - **Clearing**: the idle timeout clears as much as Reset, including hardware-key and wizard keys, and clears at once when you come back after it ran out. The clipboard is cleared only if it may still hold what the app copied.
> - **All nine languages** now cover the whole interface, Hardware Key mode included.
> - **Offline** fixes: the app starts offline after a single visit, and Help opens offline.
> - New: [SECURITY.md](SECURITY.md) with known limits, [ROADMAP.md](ROADMAP.md), and an automated test suite.
>
> Full list: [CHANGELOG.md](CHANGELOG.md).

### Google Play "What's new" (under 500 characters)

> Messages and keys now survive copy and paste on iPhone. Make a random key, passphrase or salt with one tap. Clearer key strength rating. QR codes fit longer messages and look sharper. Hardware Key mode shows your key's fingerprint and warns if it changes. Better clearing when a session times out. Every screen translated into all 9 languages.

## 5. Rolling back

v1.1 reads everything v1.2 writes, so going back loses no messages. Nothing v1.2 stores needs migrating back: the mode uses the same storage keys as v1.1, and the extra records v1.2 keeps (the hardware-key fingerprints) are ignored by v1.1.

1. On `main`, revert the merge: `git revert -m 1 <merge commit>`.
2. In the same commit, set `VERSION` in `service-worker.js` to a value never used before, such as `v51`. The service worker only replaces its cache when that value changes; without the bump, phones keep serving v1.2 from the cache.
3. Push to `main`. Open copies show v1.2's "new version is ready" bar and switch to v1.1 when reloaded; others switch on their next visit.
4. On GitHub, edit the `v1.2` release: mark it as a pre-release (or delete it) so that `v1.1` shows as the latest. Keep the tag.
5. Nothing is needed on Google Play: the app shows the website.
6. To release again later, raise `VERSION` once more (for example `v52`).
