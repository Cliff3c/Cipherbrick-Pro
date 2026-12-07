// Catches the release mistakes that unit tests cannot: a file missing from the
// offline cache list, or a string missing from a language file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { read, exists, list, readJson, serviceWorker, LANGUAGES } from './helpers/repo.js';
import { I18nModule } from '../js/modules/i18n.js';

const known = readJson('tests/fixtures/known-issues.json');

test('every APP_SHELL path exists', () => {
    const { paths } = serviceWorker();
    assert.ok(paths.length > 20, 'APP_SHELL parsed');
    const missing = paths.filter(p => p !== './' && !exists(p));
    assert.deepEqual(missing, [], 'paths in APP_SHELL that do not exist (the service worker would fail to install)');
});

test('APP_SHELL has no duplicates', () => {
    const { paths } = serviceWorker();
    assert.deepEqual(paths.filter((p, i) => paths.indexOf(p) !== i), []);
});

test('every module in js/modules/ is in APP_SHELL', () => {
    const { paths } = serviceWorker();
    const unlisted = list('js/modules').filter(f => f.endsWith('.js')).map(f => `./js/modules/${f}`).filter(p => !paths.includes(p));
    assert.deepEqual(unlisted, [], 'modules that would be unavailable offline');
});

test('every import between modules points at a file that exists', () => {
    const broken = [];
    for (const file of list('js/modules').filter(f => f.endsWith('.js'))) {
        for (const [, target] of read(`js/modules/${file}`).matchAll(/^\s*import\s[^'"]*['"]([./][^'"]+)['"]/gm)) {
            const path = target.split('?')[0]; // drop cache-busting query strings
            const resolved = path.startsWith('/') ? path.slice(1) : join('js/modules', path);
            if (!exists(resolved)) broken.push(`js/modules/${file} -> ${target}`);
        }
    }
    assert.deepEqual(broken, known.brokenImports);
});

test('every language file is in APP_SHELL', () => {
    const { paths } = serviceWorker();
    assert.deepEqual(LANGUAGES.map(l => `./lang/${l}.json`).filter(p => !paths.includes(p)), []);
});

test('lang/ contains exactly the 9 supported languages', () => {
    assert.deepEqual(list('lang'), LANGUAGES.map(l => `${l}.json`).sort());
});

test('language files hold only non-empty strings', () => {
    for (const lang of LANGUAGES) {
        for (const [key, value] of Object.entries(readJson(`lang/${lang}.json`))) {
            assert.equal(typeof value, 'string', `${lang}.json "${key}" is not a string`);
            assert.notEqual(value.trim(), '', `${lang}.json "${key}" is empty`);
        }
    }
});

// The rule: all 9 language files carry the same keys as en.json.
// v1.1 shipped with gaps, recorded in tests/fixtures/known-issues.json. Until they
// are translated, each file must match en.json exactly apart from its recorded gaps:
// a new gap fails, and so does a recorded gap that has since been fixed (remove it
// from the fixture), so the list can only shrink.
//
// Separately, strings added during v1.2 wait in i18n.awaitingWordingReview: they are in
// en.json and the fallback table only until the owner has approved the English wording.
// That list must be empty before release.
const english = Object.keys(readJson('lang/en.json'));
const awaitingReview = known.i18n.awaitingWordingReview;

test('strings awaiting retranslation exist in every language, with changed English in en.json', () => {
    for (const key of known.i18n.awaitingRetranslation ?? []) {
        for (const lang of LANGUAGES) assert.ok(key in readJson(`lang/${lang}.json`), `${key} missing from ${lang}.json`);
        assert.ok(!awaitingReview.includes(key), `${key} is listed twice`);
    }
});

test('strings awaiting wording review are in en.json and the fallback table', () => {
    const fallback = I18nModule.getFallbackTranslations();
    for (const key of awaitingReview) {
        assert.ok(english.includes(key), `${key} is not in en.json`);
        // Help-page strings have their English in help.html, not in the fallback table.
        if (key.startsWith('help_')) assert.ok(read('help.html').includes(`data-i18n="${key}"`), `${key} is not used in help.html`);
        else assert.ok(key in fallback, `${key} is not in the i18n.js fallback table`);
        for (const lang of LANGUAGES.filter(l => l !== 'en')) {
            assert.ok(!(key in readJson(`lang/${lang}.json`)), `${key} is already translated in ${lang}.json: remove it from awaitingWordingReview`);
        }
    }
});
for (const lang of LANGUAGES.filter(l => l !== 'en')) {
    test(`${lang}.json has the same keys as en.json (apart from recorded gaps)`, () => {
        const keys = Object.keys(readJson(`lang/${lang}.json`));
        const missing = english.filter(k => !keys.includes(k)).sort();
        const extra = keys.filter(k => !english.includes(k)).sort();
        const expectedMissing = [...(known.i18n.missing[lang] ?? []), ...awaitingReview].sort();
        assert.deepEqual(missing, expectedMissing, `${lang}.json: keys in en.json but not here differ from the recorded gaps`);
        assert.deepEqual(extra, known.i18n.extra[lang] ?? [], `${lang}.json: keys here but not in en.json differ from the recorded gaps`);
    });
}

test('placeholders in translations match the English string', () => {
    const en = readJson('lang/en.json');
    const placeholders = s => [...s.matchAll(/\{[a-zA-Z_]+\}/g)].map(m => m[0]).sort();
    for (const lang of LANGUAGES.filter(l => l !== 'en')) {
        for (const [key, value] of Object.entries(readJson(`lang/${lang}.json`))) {
            if (!(key in en)) continue;
            assert.deepEqual(placeholders(value), placeholders(en[key]), `${lang}.json "${key}" has different {placeholders} from English`);
        }
    }
});

test('every key in the i18n.js fallback table exists in en.json', () => {
    const fallbackOnly = Object.keys(I18nModule.getFallbackTranslations()).filter(k => !english.includes(k)).sort();
    assert.deepEqual(fallbackOnly, known.i18n.fallbackOnly);
});

test('fallback strings match en.json where both define a key', () => {
    const en = readJson('lang/en.json');
    const different = Object.entries(I18nModule.getFallbackTranslations())
        .filter(([key, value]) => key in en && en[key] !== value)
        .map(([key]) => key);
    assert.deepEqual(different, [], 'en.json is the source of truth; copy its wording into the fallback table');
});

// Item 5.5: one version constant, shown in Settings.
test('the app version is a plain release number', async () => {
    const { APP_VERSION } = await import('../js/modules/version.js');
    assert.match(APP_VERSION, /^\d+\.\d+(\.\d+)?$/);
    assert.match(read('js/modules/app.js'), /showAppVersion\(\)/);
    assert.match(read('index.html'), /id="appVersionText"/);
});

// Help text must name buttons and fields the way the app labels them in that language
// (v1.2: the Help pages of 8 languages still said "Copy", "Run", "Audio"… in English).
test('translated Help text uses that language\'s own names for buttons and fields', () => {
    const MAP = { Copy: 'btn_copy', QR: 'btn_qr', Payload: 'btn_payload', Audio: 'btn_audio', Run: 'run', Decrypt: 'mode_decrypt', Encrypt: 'mode_encrypt',
        Key: 'key_label', Salt: 'salt_label', 'Import Existing Keys': 'wizard_import_keys', 'Activate Hardware Key': 'hk_activate_key',
        'Enable Key Exchange Tools': 'settings_keyexchange_toggle', 'Generate New Keys': 'wizard_generate_keys', 'Create Share String': 'wizard_create_share_string',
        'Decrypt Share String': 'wizard_decrypt_share_string', 'Download Keys': 'wizard_download_keys', 'Manage Keys': 'wizard_manage_keys',
        'HKPM (Hardware Key)': 'mode_hkpm_full', 'Random key': 'generate_key_btn', 'Random salt': 'generate_salt_btn', Passphrase: 'generate_passphrase_btn',
        Normal: 'help_tbl_proto_normal' };
    const clean = s => s.replace(/^[^\p{L}\p{N}(]+/u, '').replace(/[:：]\s*$/, '').trim();
    for (const lang of LANGUAGES.filter(l => l !== 'en')) {
        const strings = readJson(`lang/${lang}.json`);
        for (const [key, value] of Object.entries(strings)) {
            if (!key.startsWith('help_')) continue;
            for (const [, term] of value.matchAll(/<strong>([^<]+)<\/strong>/g)) {
                if (term in MAP && clean(strings[MAP[term]]) !== term) {
                    assert.fail(`${lang}.json "${key}" says <strong>${term}</strong>, but the app labels it "${clean(strings[MAP[term]])}"`);
                }
            }
        }
    }
});

// The English word "payload" (and bare button names in running text) must not appear in a
// translation: every language names the Payload button and the concept in its own words.
test('translations do not use the English words payload, Run or Reset', () => {
    for (const lang of LANGUAGES.filter(l => l !== 'en')) {
        for (const [key, value] of Object.entries(readJson(`lang/${lang}.json`))) {
            assert.doesNotMatch(value.replace(/<strong>[^<]*<\/strong>/g, ''), /\b(payload|Payload|Run|Reset)\b/, `${lang}.json "${key}"`);
        }
    }
});
