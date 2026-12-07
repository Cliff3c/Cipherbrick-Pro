// /js/modules/session.js
import { ClipboardModule } from './clipboard.js';
export class SessionModule {
    static idleTimer = null;
    static sessionCountdown = null;
    static expiresAt = null;     // when the session runs out; null once it has expired
    static expireNow = () => {}; // set by resetIdleTimer

    // onExpire: what to clear when the session times out. app.js passes
    // CipherBrickApp.clearSensitiveState, the same routine the Reset button uses.
    static resetIdleTimer(UIModule, updateStatusBarCallback, getI18n = () => ({}), onExpire = null) {
        clearTimeout(this.idleTimer);
        const minutes = parseInt(document.getElementById("idleTimeout").value) || 5;
        const timeoutMs = minutes * 60 * 1000;

        // Set expiration timestamp globally (the status bar's countdown reads it)
        this.expiresAt = Date.now() + timeoutMs;
        window.sessionExpiresAt = this.expiresAt;

        // What happens when the session runs out. Called by the timer, or straight away
        // when the page comes back into view after the time has passed (isOverdue).
        this.expireNow = () => {
            clearTimeout(this.idleTimer);
            this.expiresAt = null;
            if (onExpire) onExpire();
            else this.clearSensitiveData();
            const s = getI18n();
            // Only what the app copied, unless the clipboard cannot be read (item 5.8).
            // If the browser refuses now, a notice offers to retry; "Clipboard cleared." is
            // announced only for that later clear (the message below already covers this one).
            let firstResult;
            ClipboardModule.clearOrReport(s, (result) => {
                window.clipboardExpiresAt = null;
                if (result === "cleared" && firstResult === "refused") {
                    try { window.dispatchEvent(new CustomEvent('cb:clipboard-cleared')); } catch { }
                }
            }).then(result => { firstResult = result; });
            UIModule.showMessage(s.session_expired || "Session expired due to inactivity. All sensitive fields have been cleared.", "warning");
        };
        this.idleTimer = setTimeout(() => this.expireNow(), timeoutMs);

        // Live countdown updater
        clearInterval(this.sessionCountdown);
        this.sessionCountdown = setInterval(() => {
            const now = Date.now();
            if (now >= window.sessionExpiresAt) {
                clearInterval(this.sessionCountdown);
                window.sessionExpiresAt = null;
            }
            updateStatusBarCallback();
        }, 1000);
    }

    // True when the session has run out but has not been cleared yet. Browsers delay or
    // skip timers while a page is hidden (a phone in a pocket), so the timer alone can
    // fire late.
    static isOverdue() {
        return this.expiresAt !== null && Date.now() >= this.expiresAt;
    }

    static initializeIdleTimer(UIModule, updateStatusBarCallback, getI18n = () => ({}), onExpire = null) {
        ["click", "mousemove", "keypress", "touchstart"].forEach(evt => {
            document.addEventListener(evt, () => this.resetIdleTimer(UIModule, updateStatusBarCallback, getI18n, onExpire));
        });

        this.resetIdleTimer(UIModule, updateStatusBarCallback, getI18n, onExpire);
    }

    // The four main fields and the session's stored values. On its own this is used at
    // page load; during a session it runs as part of CipherBrickApp.clearSensitiveState().
    static clearSensitiveData() {
        document.getElementById("key").value = "";
        document.getElementById("salt").value = "";
        document.getElementById("inputText").value = "";
        document.getElementById("outputText").value = "";
        sessionStorage.removeItem("cipherKey");
        sessionStorage.removeItem("cipherSalt");
        sessionStorage.removeItem("hk.myPublicKey");
        sessionStorage.removeItem("hk.recipientPublicKey");
        sessionStorage.removeItem("hk.lastSenderPublicKey");
        sessionStorage.removeItem("cbwizard_keys");
        sessionStorage.removeItem("cipherBrickAppState");
    }

    static initializeSessionSecurity() {
        // Clear sensitive inputs on load
        this.clearSensitiveData();

        // Reset clipboard modal checkbox state on load
        const skipCheckbox = document.getElementById("skipClipboardModalCheckbox");
        if (skipCheckbox) skipCheckbox.checked = false;
    }
}