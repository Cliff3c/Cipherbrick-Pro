// Minimal stand-ins for the browser globals the app modules touch, so the real
// modules in js/modules/ run unmodified under `node --test`. Not a DOM: only the
// calls the modules actually make are covered. Import this before any app module.

class MemoryStorage {
    #map = new Map();
    getItem(k) { return this.#map.has(k) ? this.#map.get(k) : null; }
    setItem(k, v) { this.#map.set(k, String(v)); }
    removeItem(k) { this.#map.delete(k); }
    clear() { this.#map.clear(); }
    keys() { return [...this.#map.keys()]; }
}

class FakeElement {
    constructor(id) {
        this.id = id;
        this.value = '';
        this.textContent = '';
        this.innerHTML = '';
        this.className = '';
        this.disabled = false;
        this.style = {};
        this.dataset = {};
        this.attributes = {};
        const classes = new Set();
        this.classList = {
            add: (...c) => c.forEach(x => classes.add(x)),
            remove: (...c) => c.forEach(x => classes.delete(x)),
            toggle: (c, on) => { (on ?? !classes.has(c)) ? classes.add(c) : classes.delete(c); },
            contains: c => classes.has(c),
        };
    }
    setAttribute(k, v) { this.attributes[k] = String(v); }
    getAttribute(k) { return this.attributes[k] ?? null; }
    hasAttribute(k) { return k in this.attributes; }
    removeAttribute(k) { delete this.attributes[k]; }
    addEventListener() {}
    removeEventListener() {}
    dispatchEvent() { return true; }
    scrollIntoView() {}
    focus() {}
    querySelector() { return null; }
    querySelectorAll() { return []; }
}

const elements = new Map();
const define = (name, value) =>
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });

define('localStorage', new MemoryStorage());
define('sessionStorage', new MemoryStorage());
define('window', globalThis);
define('PublicKeyCredential', class PublicKeyCredential {});
define('navigator', { credentials: {}, clipboard: { writeText: async () => {} }, userAgent: 'node-test' });
define('document', {
    // Unknown ids return null, exactly like a page that lacks the element.
    // Tests register the elements they need with env.el(id).
    getElementById: id => elements.get(id) ?? null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    createElement: tag => new FakeElement(tag),
});

// The modules schedule cosmetic timers (message auto-dismiss, scrolling). Let them
// run, but never let one keep the test process alive.
const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...args) => {
    const t = realSetTimeout(fn, ms, ...args);
    t.unref?.();
    return t;
};

export const env = {
    // Returns the fake element with this id, creating it on first use.
    el(id) {
        if (!elements.has(id)) elements.set(id, new FakeElement(id));
        return elements.get(id);
    },
    // Forget every element and all stored values.
    reset() {
        elements.clear();
        localStorage.clear();
        sessionStorage.clear();
        navigator.credentials = {};
        env.el('messageBox'); // UIModule.showMessage assumes this exists
    },
};

env.reset();
