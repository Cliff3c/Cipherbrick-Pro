# Releasing v1.2

For the person releasing v1.2. `main` is the live site at app.cipherbrick.com and the Android app wraps it, so a merge to `main` reaches every user at once. GitHub Pages builds only from `main` (root folder; confirmed in the repository's Pages settings on 2026-11-14), so pushing other branches changes nothing on the live site.

## 1. Release steps, in order

Done: the English wording is approved and translated into all nine languages, the working files are removed, and the branch `release/v1.2` is pushed.

1. **Check the GitHub Actions run** for `release/v1.2` passed, including the browser test.
2. **Turn on private vulnerability reporting**, so the form that `SECURITY.md` points to works: repository Settings → Code security → Private vulnerability reporting → Enable.
3. **Set up staging and run the device checklist there** (sections 2 and 3). Everything not marked **(live)** can be tested on staging.
4. **Open a pull request** from `release/v1.2` to `main`, and merge it. The site updates within minutes.
5. **Right after merging, run the tests marked (live)**, with the rollback steps (section 6) at hand.
6. **Tag and publish**: tag `v1.2` on the merge commit and publish the GitHub release (text in section 5).
7. **Google Play**: the app wraps the website, so users get v1.2 without an app update. The "What's new" text (section 5) is only needed if a new app bundle is uploaded.

## 2. Staging: testing on real phones before merging

Phones need HTTPS for the service worker, the clipboard and WebAuthn (only `localhost` is exempt), and the app must be served from the root of a domain: it uses absolute paths (`/js/script.js`, a service worker scoped to `/`, `start_url: "/"`), so a GitHub project page at `cliff3c.github.io/<repo>/` would not work.

**Proposed: a second GitHub Pages site at `staging.cipherbrick.com`.** Same host, same headers and caching as production, a stable address, and nothing to install.

One-time setup:

1. DNS for cipherbrick.com: add `CNAME staging → cliff3c.github.io` (as `app` already is).
2. Create a new public repository, for example `Cliff3c/cipherbrick-staging`, empty.
3. Publish to it (commands below), then in its Settings → Pages: deploy from branch `main`, folder `/`; custom domain `staging.cipherbrick.com`; tick "Enforce HTTPS" once the certificate is issued (minutes to a few hours).

Publishing a version to staging. The only difference from the release branch is the `CNAME` file, which must name the staging domain (with `app.cipherbrick.com` in it, GitHub would refuse the domain, which belongs to the production repository):

```sh
git remote add staging git@github.com:Cliff3c/cipherbrick-staging.git   # once
git switch -c staging-publish release/v1.2       # or: git switch -c staging-publish v1.1
echo staging.cipherbrick.com > CNAME
git commit -am "Staging domain"
git push --force staging staging-publish:main
git switch release/v1.2 && git branch -D staging-publish
```

Suggested order, which also tests the update from v1.1:

1. Publish **tag `v1.1`** to staging. On each phone, open staging.cipherbrick.com once, choose a mode in Settings, and encrypt a message in each mode; keep the strings.
2. Publish **`release/v1.2`**. Reload: v1.2 starts (Settings shows "Version 1.2"), the chosen mode is kept, and the v1.1 strings decrypt.
3. Run section 3, except the items marked **(live)**.
4. For the new-version bar: with v1.2 open, publish again with only `VERSION` in `service-worker.js` changed (for example `v51-staging`). The bar appears and nothing reloads by itself.

Things to know:

- Staging is a separate origin: its service worker, saved settings and clipboard records do not touch app.cipherbrick.com on the same phone.
- Hardware-key credentials belong to the domain. On staging every key and passkey registers afresh, with fingerprints that differ from app.cipherbrick.com. Compare fingerprints within one domain only.
- The Android app from Google Play always opens app.cipherbrick.com; it cannot be pointed at staging. Use Chrome on the phone for staging.
- The staging site is public, like the production site. It contains nothing that is not already in the public repository.

## 3. Manual test checklist

The automated tests run in Chrome only. Everything below needs real devices. Items marked **(live)** need app.cipherbrick.com itself, so they come right after the merge, with the rollback steps (section 6) ready; everything else can be done on staging first.

### (live) Right after merging

Before merging, on a phone and a computer where you already use HKPM on app.cipherbrick.com, activate your key in v1.1 and copy your full public key (the copy button beside it). Keep it for the first check.

- [ ] **(live) Same hardware-key identity.** Activate the same hardware key and the same passkey on v1.2: the public key is identical to the one copied from v1.1, character for character, and no "Your public key has changed" warning appears. Then check that the fingerprint shown is the same on every device. If a key gives a different public key, stop and roll back.
- [ ] **(live) The Android app from Google Play**: it opens v1.2 (Settings shows "Version 1.2"), Standard and Simple work, and HKPM works with a YubiKey over USB and over NFC (runs A6 and A7 of the HKPM script).
- [ ] **(live) Update from a real v1.1 copy**: a phone or browser that had v1.1 cached shows v1.2 after a reload, keeps its mode setting, and still decrypts messages it received before.
- [ ] **(live) Offline after the update**: on that phone, go offline and reload: the app and Help still open.

### Things only a device can show

- [ ] **iPhone, Math Results on**: copy each of these out of the app and paste it into Messages, WhatsApp, Signal and Notes, then back into the app. Nothing must be added, and each must still decrypt or import: a Standard-mode message, a hardware-key message (`CBHK1:`), a Key Exchange share string (`CBKS1:`), a **public key** (ends in `=` or `==`) and a **Simple-mode message**. (If the public key or the Simple-mode message is altered, unpadded public-key output goes back on the roadmap.)
- [ ] **Keyboards** on iPhone and Android: no autocorrect, capitals or spelling marks in the Payload box, the recipient-key fields, the wizard's key fields, or the message box in Decrypt mode. The message box in Encrypt mode still offers them.
- [ ] **HKPM across devices**: a YubiKey on Android and a passkey on an iPhone send messages to each other, both ways.
- [ ] **HKPM fingerprint**: the same hardware key shows the same fingerprint on every device and browser. Run the HKPM device test script below on staging; repeat the parts that matter to you on the live domain after merging (fingerprints differ between the two domains).
- [ ] **v1.1 and v1.2 together**, both directions, in Standard, Simple and HKPM mode and with the Key Exchange wizard. On staging, use the v1.1-then-v1.2 order in section 2 (one phone kept on v1.1 by not reloading, or a second staging repository serving v1.1).
- [ ] **QR codes from a screen**: scan version 19, 25 and 33 codes (500 characters of English, of Russian and of Japanese, in Standard mode) from a phone screen and from a laptop screen, with at least one iPhone and one Android phone. This decides whether the level-M threshold (409 bytes) stays.
- [ ] **QR dialog**: Copy, Save and View work on iPhone and Android.
- [ ] **Idle timeout** in HKPM and with the wizard open: after the timeout, everything is cleared (form, Payload box, hardware-key session, wizard keys). Also lock the phone past the timeout and come back: the screen is cleared at once.
- [ ] **Clipboard on idle**: copy a key from the app and let the session time out: the clipboard is emptied. Copy something from another app afterwards and let it time out again: on a browser that may read the clipboard it is left alone. If the browser refuses (page not in front), the notice appears and the next tap clears it.
- [ ] **Offline**: open the app once, go offline (airplane mode), reload: it works, the Passphrase button works, and Help opens.
- [ ] **New-version bar**: with v1.2 open on staging, publish a version with only the service worker `VERSION` changed: the bar appears and nothing reloads by itself until Reload is pressed. (A page still running v1.1 has no bar; it simply gets v1.2 on its next reload.)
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

Runs A6 and A7 use the installed Android app, which always opens app.cipherbrick.com: they are **(live)** tests. Everything else can run on staging first.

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


## 4. Screenshots that no longer match

Updated on 2026-12-08 (service worker `v53`): `app-main.png`, `encrypt-filled.png`, `encrypt-done.png`, `qr-output.png` and `wizard-done.png` were captured again from the app in headless Chrome, at the same width and scale, with throwaway keys. The table below is the list as it stood at the v1.2 release.

In `img/help/`; the first three are also used in the README.

| Screenshot | Used in | Matches v1.2? |
|---|---|---|
| `app-main.png` | README, Help | No: the key field now has 🎲 (with a Random key / Passphrase menu) and 📋 buttons beside the 👁, and the salt field 🎲 and 📋 (Encrypt mode). |
| `encrypt-filled.png` | Help | No: same buttons missing (checked). |
| `encrypt-done.png` | README, Help | Probably not: if it shows the output text, it lacks the `CB2:` prefix (already out of date since v1.1). |
| `qr-output.png` | Help | No: the code now fills the dialog's width with sharp squares, and the output behind it lacks `CB2:` (checked). |
| `wizard-done.png` | Help | No: the final step now shows the fingerprint and key-file reminders. |
| `hkpm-ui.png` | Help | Yes: it shows HKPM before activation; the new fingerprint appears only after activation (checked). An "after activation" screenshot would be a good addition. |
| `settings-mode.png` | Help | Yes as far as it goes: the new "Version 1.2" line sits below the area shown (checked). |
| `decrypt-receive.png` | Help | Probably yes: the new buttons are hidden in Decrypt mode. |
| `wizard-step1.png`, `wizard-exchange.png`, `wizard-manage-keys.png` | README (step 1), Help | Probably yes: those steps did not change. |

"Checked" means I looked at the image; the others are judged from their captions.

## 5. Release notes (drafts)

### GitHub release `v1.2`

> **CipherBrick Pro v1.2**
>
> v1.2 changes no message format: v1.1 reads everything v1.2 writes, and v1.2 reads everything earlier versions wrote.
>
> - **Copy and paste that survives phones.** Messages and share strings no longer end in `=`, which iOS Math Results could treat as a sum. Pasted messages and keys are read even with extra spaces, line breaks, a lowercased label or text added at the end.
> - **Generate a key with one tap.** A 🎲 beside the key offers Random key or Passphrase (six words from the EFF Large Wordlist), a 🎲 beside the salt makes a random salt, and 📋 copies either.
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

## 6. Rolling back

v1.1 reads everything v1.2 writes, so going back loses no messages. Nothing v1.2 stores needs migrating back: the mode uses the same storage keys as v1.1, and the extra records v1.2 keeps (the hardware-key fingerprints) are ignored by v1.1.

1. On `main`, revert the merge: `git revert -m 1 <merge commit>`.
2. In the same commit, set `VERSION` in `service-worker.js` to a value never used before, such as `v54`. The service worker only replaces its cache when that value changes; without the bump, phones keep serving v1.2 from the cache.
3. Push to `main`. Open copies show v1.2's "new version is ready" bar and switch to v1.1 when reloaded; others switch on their next visit.
4. On GitHub, edit the `v1.2` release: mark it as a pre-release (or delete it) so that `v1.1` shows as the latest. Keep the tag.
5. Nothing is needed on Google Play: the app shows the website.
6. To release again later, raise `VERSION` once more (for example `v55`).
7. If the problem is a changed hardware-key public key, tell affected users not to hand out the new key: after the rollback their key gives the old one again. v1.2's record of their key stays in their browser and is harmless to v1.1; if they later return to v1.2 and see the "changed" warning, they should press Cancel.
