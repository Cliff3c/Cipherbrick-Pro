// /js/modules/clipboard.js
export class ClipboardModule {
    // SHA-256 of the last text the app copied (never the text itself), held in memory only,
    // so that a later automatic clear can leave alone anything copied from elsewhere since.
    static lastCopiedHash = null;
    static #pendingNotice = null;   // the "could not be cleared" notice, while it is shown

    static async #hash(text) {
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
        return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
    }

    // True only if the page may already read the clipboard. Asking the Permissions API
    // never shows a prompt; browsers that do not know "clipboard-read" throw, which means no.
    static async #canReadWithoutPrompt() {
        try {
            const status = await navigator.permissions?.query({ name: "clipboard-read" });
            return status?.state === "granted";
        } catch {
            return false;
        }
    }

    // Clears the clipboard, unless it can be read without a permission prompt and holds
    // something other than what the app last copied. When it cannot be read, it is
    // cleared anyway, as in earlier releases. Never causes a permission prompt.
    // Returns "cleared", "left" (it held something else) or "refused" (the browser
    // would not let the page write, usually because the page did not have focus).
    static async clearIfOurs() {
        if (await this.#canReadWithoutPrompt()) {
            let current = null;
            try { current = await navigator.clipboard.readText(); } catch { /* cannot tell: clear anyway */ }
            if (current !== null && (!this.lastCopiedHash || await this.#hash(current) !== this.lastCopiedHash)) {
                return "left";
            }
        }
        try {
            await navigator.clipboard.writeText("");
            this.lastCopiedHash = null;
            return "cleared";
        } catch {
            return "refused";
        }
    }

    // clearIfOurs, and if the browser refuses, the notice with a button that tries again
    // (and so does the next tap or key press anywhere in the app). onDone(result) is
    // called once, with "cleared", "left" or "dismissed".
    static async clearOrReport(i18nStrings = {}, onDone = () => {}) {
        const result = await this.clearIfOurs();
        if (result === "refused") this.#showRefusedNotice(i18nStrings, onDone);
        else onDone(result);
        return result;
    }

    static #showRefusedNotice(i18nStrings, onDone) {
        const notice = document.getElementById("clipboardNotice");
        if (this.#pendingNotice) {                 // already waiting: also tell this caller
            this.#pendingNotice.callbacks.push(onDone);
            return;
        }
        const state = { callbacks: [onDone] };
        this.#pendingNotice = state;

        const finish = (result) => {
            document.removeEventListener("pointerdown", retry, true);
            document.removeEventListener("keydown", retry, true);
            notice?.classList.add("d-none");
            this.#pendingNotice = null;
            state.callbacks.forEach(callback => callback(result));
        };
        // A tap, click or key press lets the page write to the clipboard again.
        const retry = async (event) => {
            if (event?.target?.closest?.("#clipboardNoticeDismiss")) return;
            try {
                await navigator.clipboard.writeText("");
                this.lastCopiedHash = null;
                finish("cleared");
            } catch { /* still refused: keep waiting */ }
        };
        state.retry = retry;
        state.dismiss = () => finish("dismissed");

        const text = document.getElementById("clipboardNoticeText");
        if (text) text.textContent = i18nStrings.clipboard_clear_refused || "The clipboard could not be cleared automatically. It will be cleared the next time you tap or type in the app.";
        notice?.classList.remove("d-none");
        document.addEventListener("pointerdown", retry, true);
        document.addEventListener("keydown", retry, true);
    }

    // Wired to the notice's buttons in app.js.
    static retryPendingClear() { this.#pendingNotice?.retry(); }
    static dismissPendingClear() { this.#pendingNotice?.dismiss(); }

    static async copyToClipboard(text, UIModule, updateStatusBarCallback, i18nStrings = {}) {
        // If called from a click event, use the default output field.
        if (text instanceof Event || typeof text !== "string" || !text.trim()) {
            text = document.getElementById("outputText").value;
        }

        if (!text) {
            UIModule.showMessage(i18nStrings.clipboard_nothing_to_copy || "Nothing to copy. The output field is empty.", "warning");
            return;
        }

        const timeoutSec = parseInt(document.getElementById("clipboardTimeout").value) || 30;
        const autoClearMs = timeoutSec * 1000;

        try {
            // Use Clipboard API if available.
            if (navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(text);
                this.lastCopiedHash = await this.#hash(text);
            } else {
                // Fallback for older browsers.
                const tempInput = document.createElement("textarea");
                tempInput.value = text;
                document.body.appendChild(tempInput);
                tempInput.select();
                document.execCommand("copy");
                document.body.removeChild(tempInput);
            }

            const copiedMsg = (i18nStrings.clipboard_copied_seconds || "Copied! Clipboard will be cleared in {seconds} seconds.").replace('{seconds}', timeoutSec);
            UIModule.showMessage(copiedMsg, "info");

            // Set expiration timestamp globally
            window.clipboardExpiresAt = Date.now() + autoClearMs;

            if (window.clipboardCountdown) clearInterval(window.clipboardCountdown);

            window.clipboardCountdown = setInterval(() => {
                const now = Date.now();
                const remainingMs = window.clipboardExpiresAt - now;

                if (remainingMs <= 0) {
                    clearInterval(window.clipboardCountdown);
                    // The countdown ends (clipboardExpiresAt = null) only once the clipboard
                    // has been cleared, or the user has dismissed the notice saying it could not be.
                    this.handleClipboardClearTimeout(UIModule, i18nStrings);
                }

                updateStatusBarCallback();
            }, 1000);
        } catch (err) {
            console.error("Copy failed", err);
            UIModule.showMessage(i18nStrings.clipboard_copy_error || "Error copying to clipboard.", "danger");
        }
    }

    static async handleClipboardClearTimeout(UIModule, i18nStrings = {}) {
        const skipModal = sessionStorage.getItem("skipClipboardModal") === "true";

        if (skipModal) {
            await this.clearOrReport(i18nStrings, (result) => {
                window.clipboardExpiresAt = null;
                if (typeof UIModule?.updateStatusBar === 'function') {
                    UIModule.updateStatusBar(window.clipboardExpiresAt, window.sessionExpiresAt, i18nStrings);
                }
                if (result === "cleared") {
                    try { window.dispatchEvent(new CustomEvent('cb:clipboard-cleared')); } catch { }
                }
            });
            return;
        }

        // Show blocking modal; do NOT clear yet.
        const modalEl = document.getElementById("clipboardClearModal");
        const modal = bootstrap.Modal.getInstance(modalEl) || new bootstrap.Modal(modalEl, {
            backdrop: 'static',
            keyboard: false
        });
        modal.show();
    }

    static async clearClipboardManually(UIModule, i18nStrings = {}) {
        try {
            await navigator.clipboard.writeText("");
            this.lastCopiedHash = null;
            UIModule.showMessage(i18nStrings.clipboard_manually_cleared || "Clipboard manually cleared.", "info");
        } catch (err) {
            console.error("Manual clipboard clear failed", err);
            UIModule.showMessage(i18nStrings.clipboard_clear_failed || "Clipboard could not be cleared. Try copying something else.", "danger");
        }

        // Save checkbox preference
        const checkbox = document.getElementById("skipClipboardModalCheckbox");
        if (checkbox && checkbox.checked) {
            sessionStorage.setItem("skipClipboardModal", "true");
        }

        // Close modal
        const modalEl = document.getElementById("clipboardClearModal");
        const modal = bootstrap.Modal.getInstance(modalEl);
        if (modal) modal.hide();

        window.clipboardExpiresAt = null;
        if (typeof UIModule?.updateStatusBar === 'function') {
            UIModule.updateStatusBar(window.clipboardExpiresAt, window.sessionExpiresAt, i18nStrings);
        }
        try { window.dispatchEvent(new CustomEvent('cb:clipboard-cleared')); } catch { }

    }
}
