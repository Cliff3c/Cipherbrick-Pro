// One-time generator for tests/fixtures/vectors.json. Kept for provenance.
//
// Every string is produced by code that actually shipped, read straight from git:
//   - unmarked legacy ciphertext: js/modules/crypto.js at tag v1.0 (100,000 iterations)
//   - CB2:, CBKS1:, CBHK1:       the modules at tag v1.1
// All keys and PRF outputs are random throwaways created here. Do not regenerate:
// the point of the file is that these exact strings must decrypt forever.
//
// Usage (needs the v1.0 and v1.1 tags):  node tests/tools/generate-vectors.js
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import '../helpers/browser-env.js';
import { activateHardwareKey, makeWizard, generateWizardKeys, createShareString, bytesToB64 } from '../helpers/harness.js';

const repo = fileURLToPath(new URL('../..', import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'cb-vectors-'));
writeFileSync(join(work, 'package.json'), '{"type":"module"}');

// Checks out one module file from a tag into a scratch directory and imports it.
async function shipped(tag, ...files) {
    const dir = join(work, tag);
    mkdirSync(dir, { recursive: true });
    for (const f of files) {
        writeFileSync(join(dir, f), execFileSync('git', ['show', `${tag}:js/modules/${f}`], { cwd: repo }));
    }
    return Promise.all(files.map(f => import(pathToFileURL(join(dir, f)).href)));
}

const [{ CryptoModule: Crypto10 }] = await shipped('v1.0', 'crypto.js');
const [{ CryptoModule: Crypto11 }, { KeyExchangeModule }, { HardwareKeyModule }, { WizardModule }] =
    await shipped('v1.1', 'crypto.js', 'keyexchange.js', 'hardwarekey.js', 'wizard.js', 'ui.js', 'clipboard.js');
const modules = { KeyExchangeModule, HardwareKeyModule, WizardModule };

const PLAINTEXTS = {
    ascii: 'Meet at the usual place at 0900.',
    unicode: 'Zażółć gęślą jaźń | Привет | 你好 | こんにちは | 🔐🧱',
    one: 'x',
    max: 'The quick brown fox jumps over the lazy dog. '.repeat(12).slice(0, 500),
};

// ── Password modes ────────────────────────────────────────────────────────────
// The shipped encrypt() reads the mode from sessionStorage, so set it there.
const password = [];
for (const [format, Crypto] of [['legacy', Crypto10], ['CB2', Crypto11]]) {
    for (const mode of ['standard', 'simple']) {
        sessionStorage.setItem('stealthMode', String(mode === 'simple'));
        for (const [label, plaintext] of Object.entries(PLAINTEXTS)) {
            const key = `vector-key-${format}-${mode}-${label}`;
            const salt = mode === 'standard' ? `vector-salt-${label}` : '';
            const ciphertext = await Crypto.encrypt(key, salt, plaintext);
            password.push({ name: `${format} ${mode} ${label}`, format, mode, key, salt, plaintext, ciphertext });
        }
    }
}
sessionStorage.removeItem('stealthMode');

// ── Key Exchange share string (CBKS1) ─────────────────────────────────────────
const senderKeys = await generateWizardKeys(modules);
const recipientKeys = await generateWizardKeys(modules);
const created = await createShareString(await makeWizard(modules, senderKeys), recipientKeys.publicKey);
const keyShare = {
    recipient: recipientKeys,
    senderPublicKey: senderKeys.publicKey,
    shareString: created.shareString,
    key: created.key,
    salt: created.salt,
};

// ── Hardware key envelope (CBHK1) ─────────────────────────────────────────────
// Software stand-in for the hardware key: a fixed random PRF output per user.
const senderPrf = crypto.getRandomValues(new Uint8Array(32));
const recipientPrf = crypto.getRandomValues(new Uint8Array(32));
const sender = await activateHardwareKey(modules, senderPrf);
const recipient = await activateHardwareKey(modules, recipientPrf);
const recipientPublicKey = await recipient.getPublicKey();

// One message per base64 padding length (0, 1 and 2 trailing '='), because the
// trailing characters are what iOS Math Results corrupts.
const messages = [];
const byPadding = new Map();
for (let length = 1; byPadding.size < 3; length++) {
    const plaintext = 'm'.repeat(length);
    const payload = await sender.encryptMessage(recipientPublicKey, plaintext);
    const padding = payload.length - payload.replace(/=+$/, '').length;
    if (!byPadding.has(padding)) byPadding.set(padding, { name: `padding ${padding}`, plaintext, payload });
}
messages.push(...[...byPadding.values()].sort((a, b) => a.name.localeCompare(b.name)));
messages.push({ name: 'unicode', plaintext: PLAINTEXTS.unicode, payload: await sender.encryptMessage(recipientPublicKey, PLAINTEXTS.unicode) });

const hardwareKey = {
    sender: { prfOutput: bytesToB64(senderPrf), publicKey: await sender.getPublicKey() },
    recipient: { prfOutput: bytesToB64(recipientPrf), publicKey: recipientPublicKey },
    messages,
};

const vectors = {
    about: 'Frozen test vectors produced by shipped code (legacy: v1.0, everything else: v1.1). '
        + 'All keys are throwaways generated for the tests. Never regenerate or edit: these exact strings must decrypt forever.',
    password,
    keyShare,
    hardwareKey,
};
const out = join(repo, 'tests', 'fixtures', 'vectors.json');
writeFileSync(out, JSON.stringify(vectors, null, 2) + '\n');
console.log(`wrote ${out}: ${password.length} password vectors, 1 share string, ${messages.length} hardware-key messages`);
