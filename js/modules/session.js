// /js/modules/session.js
export class SessionModule {
    static idleTimer = null;
    static sessionCountdown = null;

    // onExpire: what to clear when the session times out. app.js passes
    // CipherBrickApp.clearSensitiveState, the same routine the Reset button uses.
    static resetIdleTimer(UIModule, updateStatusBarCallback, getI18n = () => ({}), onExpire = null) {
        clearTimeout(this.idleTimer);
        const minutes = parseInt(document.getElementById("idleTimeout").value) || 5;
        const timeoutMs = minutes * 60 * 1000;

        // Set expiration timestamp globally
        window.sessionExpiresAt = Date.now() + timeoutMs;

        // Schedule actual clearing
        this.idleTimer = setTimeout(() => {
            if (onExpire) onExpire();
            else this.clearSensitiveData();
            navigator.clipboard.writeText("").catch(() => {});
            const s = getI18n();
            UIModule.showMessage(s.session_expired || "Session expired due to inactivity. All sensitive fields have been cleared.", "warning");
        }, timeoutMs);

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
        // Reset stealth mode on refresh for security
        sessionStorage.removeItem("stealthMode");

        // Clear sensitive inputs on load
        this.clearSensitiveData();

        // Reset clipboard modal checkbox state on load
        const skipCheckbox = document.getElementById("skipClipboardModalCheckbox");
        if (skipCheckbox) skipCheckbox.checked = false;
    }
}