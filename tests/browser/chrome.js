// A small driver for the browser smoke test: finds an installed Chrome, serves the
// repository over HTTP, and talks to the browser over the DevTools protocol using
// Node's built-in WebSocket. No dependencies, so the repo stays install-free.
//
// Protocol reference: https://chromedevtools.github.io/devtools-protocol/
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, normalize, delimiter } from 'node:path';

// Returns the path of a Chrome-family browser, or null when none is installed.
// Set CHROME_PATH to choose one explicitly.
export function findChrome() {
    if (process.env.CHROME_PATH) return existsSync(process.env.CHROME_PATH) ? process.env.CHROME_PATH : null;
    const names = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'];
    const onPath = (process.env.PATH || '').split(delimiter).flatMap(dir => names.map(name => join(dir, name)));
    const fixed = [
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/Applications/Chromium.app/Contents/MacOS/Chromium',
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    ];
    return [...onPath, ...fixed].find(path => existsSync(path)) ?? null;
}

const MIME = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json',
};

// Serves `root` the way GitHub Pages does (static files, index.html for "/").
// stop() also drops open connections, which is how the test goes "offline".
//
// override(path, text) serves `text` for that URL path instead of the file (null to stop),
// so a test can publish a "new version" of a file.
export async function serveFiles(root) {
    const overrides = new Map();
    const server = createServer(async (req, res) => {
        const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
        if (overrides.has(path)) {
            res.writeHead(200, { 'Content-Type': MIME[extname(path)] || 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(overrides.get(path));
            return;
        }
        const file = join(root, path.endsWith('/') ? `${path}index.html` : path);
        try {
            if (!file.startsWith(root)) throw new Error('outside root');
            const body = await readFile(file);
            res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
            res.end(body);
        } catch {
            res.writeHead(404).end('Not found');
        }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    let stopped = null;
    return {
        // "localhost" and not the IP address: WebAuthn needs a domain name as its RP ID.
        origin: `http://localhost:${server.address().port}`,
        stop: () => stopped ??= new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }),
        override: (path, text) => { if (text === null) overrides.delete(path); else overrides.set(path, text); },
    };
}

// Starts headless Chrome with a throwaway profile and opens one page.
export async function launchChrome(chromePath) {
    const profile = await mkdtemp(join(tmpdir(), 'cb-smoke-'));
    const args = [
        '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
        '--no-first-run', '--no-default-browser-check', '--disable-extensions',
        '--disable-background-networking', '--disable-component-update', '--disable-gpu',
        // "localhost" must reach the test server whichever address family the system prefers.
        '--host-resolver-rules=MAP localhost 127.0.0.1',
        // CI containers do not allow Chrome's sandbox. The browser only ever loads this repo.
        ...(process.env.CI ? ['--no-sandbox'] : []),
        'about:blank',
    ];
    const chrome = spawn(chromePath, args, { stdio: ['ignore', 'ignore', 'pipe'] });

    // Chrome prints the address of its DevTools endpoint on stderr once it is ready.
    const endpoint = await new Promise((resolve, reject) => {
        let log = '';
        const timer = setTimeout(() => reject(new Error(`Chrome did not start within 30 s:\n${log}`)), 30000);
        chrome.stderr.on('data', chunk => {
            log += chunk;
            const match = log.match(/DevTools listening on (ws:\/\/\S+)/);
            if (match) { clearTimeout(timer); resolve(match[1]); }
        });
        chrome.on('exit', code => { clearTimeout(timer); reject(new Error(`Chrome exited with code ${code}:\n${log}`)); });
    });

    const socket = new WebSocket(endpoint);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = () => reject(new Error('could not connect to Chrome')); });

    // Every command gets an id; Chrome answers with the same id. Messages without an id are events.
    let lastId = 0;
    const waiting = new Map();
    const listeners = [];
    socket.onmessage = event => {
        const message = JSON.parse(event.data);
        if (message.id) {
            const { resolve, reject, method } = waiting.get(message.id);
            waiting.delete(message.id);
            if (message.error) reject(new Error(`${method}: ${message.error.message}`));
            else resolve(message.result);
        } else {
            listeners.forEach(listener => listener(message));
        }
    };
    const command = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
        const id = ++lastId;
        waiting.set(id, { resolve, reject, method });
        socket.send(JSON.stringify({ id, method, params, sessionId }));
    });

    // Open a tab and attach to it. Later commands carry the tab's session id.
    const { targetId } = await command('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await command('Target.attachToTarget', { targetId, flatten: true });
    const send = (method, params) => command(method, params, sessionId);

    // Everything the page reports as an error: uncaught exceptions, console.error calls,
    // and browser-generated entries (CSP violations, failed requests).
    const errors = [];
    // Every console message and exception, with the time it arrived, for reports when a test stalls.
    const log = [];
    const started = Date.now();
    listeners.push(({ method, params }) => {
        const at = `${((Date.now() - started) / 1000).toFixed(2)}s`;
        if (method === 'Runtime.consoleAPICalled') {
            log.push(`${at} console.${params.type}: ${params.args.map(arg => arg.value ?? arg.description ?? arg.type).join(' ')}`);
        } else if (method === 'Runtime.exceptionThrown') {
            log.push(`${at} exception: ${params.exceptionDetails.exception?.description || params.exceptionDetails.text}`);
        }
        if (log.length > 500) log.splice(0, log.length - 500);
    });
    listeners.push(({ method, params }) => {
        if (method === 'Runtime.exceptionThrown') {
            errors.push(`exception: ${params.exceptionDetails.exception?.description || params.exceptionDetails.text}`);
        } else if (method === 'Runtime.consoleAPICalled' && params.type === 'error') {
            errors.push(`console.error: ${params.args.map(arg => arg.value ?? arg.description ?? arg.type).join(' ')}`);
        } else if (method === 'Log.entryAdded' && params.entry.level === 'error') {
            errors.push(`${params.entry.source}: ${params.entry.text} ${params.entry.url || ''}`.trim());
        }
    });
    await send('Runtime.enable');
    await send('Log.enable');
    await send('Page.enable');

    // Runs JavaScript in the page and returns its (JSON-serialisable) result. Promises are awaited.
    const evaluate = async expression => {
        const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (exceptionDetails) throw new Error(`in page: ${exceptionDetails.exception?.description || exceptionDetails.text}`);
        return result.value;
    };

    // Polls until the expression is truthy in the page. Navigation can make a poll fail; that just retries.
    const waitFor = async (expression, what = expression, timeout = 20000) => {
        const deadline = Date.now() + timeout;
        while (Date.now() < deadline) {
            const value = await evaluate(expression).catch(() => null);
            if (value) return value;
            await new Promise(resolve => setTimeout(resolve, 50));
        }
        throw new Error(`timed out waiting for ${what}`);
    };

    const goto = async url => {
        await send('Page.navigate', { url });
        await waitFor(`document.readyState === 'complete' && location.href !== 'about:blank'`, `${url} to load`);
    };

    const close = async () => {
        socket.close();
        chrome.removeAllListeners('exit');
        const exited = new Promise(resolve => chrome.once('exit', resolve));
        chrome.kill();
        await exited;
        await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    };

    return { send, evaluate, waitFor, goto, errors, log, close };
}
