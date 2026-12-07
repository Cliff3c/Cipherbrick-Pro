// /js/modules/mode.js
// The encryption mode: 'standard', 'simple' or 'hkpm'.
//
// This is the only place the mode is stored. It lives in localStorage under the two keys
// that releases before v1.2 already used, so an update keeps everyone's setting. (Up to
// v1.1 a second copy of the Simple-mode flag was kept in sessionStorage, which could
// disagree with this one, for example in a second tab.)
const HKPM_KEY = 'cb.hardwareKeyMode';
const SIMPLE_KEY = 'cb.simplifiedMode';

// The localStorage keys, so other code can tell a mode change from other storage events.
export const MODE_STORAGE_KEYS = [HKPM_KEY, SIMPLE_KEY];

export function getMode() {
    if (localStorage.getItem(HKPM_KEY) === 'true') return 'hkpm';
    if (localStorage.getItem(SIMPLE_KEY) === 'true') return 'simple';
    return 'standard';
}

export function saveMode(mode) {
    if (!['standard', 'simple', 'hkpm'].includes(mode)) throw new Error(`unknown mode: ${mode}`);
    localStorage.setItem(HKPM_KEY, mode === 'hkpm' ? 'true' : 'false');
    localStorage.setItem(SIMPLE_KEY, mode === 'simple' ? 'true' : 'false');
}

export const isSimpleMode = () => getMode() === 'simple';
export const isHkpmMode = () => getMode() === 'hkpm';
