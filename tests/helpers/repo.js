// Reads repository files for the consistency tests.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export const ROOT = fileURLToPath(new URL('../..', import.meta.url));
export const read = path => readFileSync(join(ROOT, path), 'utf8');
export const exists = path => existsSync(join(ROOT, path));
export const list = dir => readdirSync(join(ROOT, dir)).sort();
export const readJson = path => JSON.parse(read(path));

export const LANGUAGES = ['en', 'es', 'fr', 'de', 'it', 'pt', 'ru', 'ja', 'zh-CN'];

// The service worker's precache list and version, parsed from its source.
export function serviceWorker() {
    const source = read('service-worker.js');
    const shell = source.match(/const APP_SHELL = \[([\s\S]*?)\];/);
    const version = source.match(/const VERSION = '([^']+)'/);
    if (!shell || !version) throw new Error('could not parse service-worker.js');
    const paths = [...shell[1].replace(/\/\/.*$/gm, '').matchAll(/'([^']+)'/g)].map(m => m[1]);
    return { version: version[1], paths };
}
