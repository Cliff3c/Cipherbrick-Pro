// /js/modules/ui.js
export class UIModule {
    static updateModeUI(currentMode) {
        const encryptBtn = document.getElementById("encryptBtn");
        const decryptBtn = document.getElementById("decryptBtn");
        const runBtn = document.getElementById("processButton");

        if (!encryptBtn || !decryptBtn || !runBtn) {
            console.warn("updateModeUI(): Required elements not found.");
            return;
        }

        // Remove all styling first
        encryptBtn.className = "btn";
        decryptBtn.className = "btn";

        if (currentMode === "encrypt") {
            encryptBtn.classList.add("btn-success", "mode-button-active");
            decryptBtn.classList.add("btn-outline-secondary");
        } else {
            decryptBtn.classList.add("btn-success", "mode-button-active");
            encryptBtn.classList.add("btn-outline-secondary");
        }
    }

    static showMessage(message, type = "info", duration = 5000) {
        const box = document.getElementById("messageBox");

        // Clear any existing timeout
        if (box.dismissTimeout) {
            clearTimeout(box.dismissTimeout);
            box.dismissTimeout = null;
        }

        // Reset classes and content
        box.className = `alert alert-${type} mt-2 fade show`;
        box.textContent = message;
        box.classList.remove("d-none");

        // Auto-dismiss if duration is set
        if (duration > 0) {
            box.dismissTimeout = setTimeout(() => {
                box.classList.remove("show");
                setTimeout(() => {
                    box.classList.add("d-none");
                }, 300); // Allow fade out
            }, duration);
        }
    }

    static updateKeyStrengthUI(result, i18nStrings) {
        const strengthText = document.getElementById("keyStrengthText");
        const strengthBar = document.getElementById("keyStrengthBar");

        if (!strengthText || !strengthBar) return;

        // Reset bar classes
        strengthBar.classList.remove("weak", "moderate", "strong");

        // result.level is an identifier ('none', 'weak', 'moderate', 'strong'), never shown as is.
        const level = result.level;
        strengthBar.classList.add(level === "none" ? "weak" : level);

        if (level === "none") {
            strengthText.setAttribute("data-i18n", "");
            strengthText.textContent = "–";
        } else {
            const fallback = { weak: "Weak", moderate: "Moderate", strong: "Strong" };
            strengthText.setAttribute("data-i18n", `strength_${level}`);
            strengthText.textContent = i18nStrings[`strength_${level}`] || fallback[level];
        }

        strengthBar.style.width = `${result.percent}%`;
    }

    static updateStealthUI() {
        const stealthEnabled = sessionStorage.getItem("stealthMode") === "true";
        const saltField = document.getElementById("salt").parentElement;
        // Hardware Key Mode hides the salt field itself — don't override it
        if (localStorage.getItem('cb.hardwareKeyMode') === 'true') {
            saltField.style.display = 'none';
            return;
        }
        saltField.style.display = stealthEnabled ? "none" : "block";
    }

    static updateInputCharacterCount(inputLength, currentMode) {
        const charCountEl = document.getElementById("inputCharCount");
        const qrLimitNote = document.getElementById("qrLimitNote");

        if (!charCountEl || !qrLimitNote) return;

        charCountEl.textContent = inputLength;

        if (inputLength > 500 && currentMode === "encrypt") {
            charCountEl.classList.add("text-danger");
            qrLimitNote.style.display = "block";
        } else {
            charCountEl.classList.remove("text-danger");
            qrLimitNote.style.display = "none";
        }
    }

    static clearForm(suppressMessage = false, keepKeySalt = false, i18nStrings = {}) {
        if (!keepKeySalt) {
            const keyInput = document.getElementById("key");
            keyInput.value = "";
            document.getElementById("salt").value = "";
            // A key that was on show (typed or generated) goes back to being hidden.
            if (keyInput.type === "text") document.getElementById("toggleKeyVisibility")?.click();
            sessionStorage.removeItem("cipherKey");
            sessionStorage.removeItem("cipherSalt");
        }

        document.getElementById("inputText").value = "";
        document.getElementById("outputText").value = "";
        document.getElementById("inputLabel").textContent = "Message to Encrypt:";

        if (!suppressMessage) {
            this.showMessage(i18nStrings["form_cleared"] || "All form fields have been cleared.", "info");
        }

        // Reset character counter and QR warning
        const charCount = document.getElementById("inputCharCount");
        const qrNote = document.getElementById("qrLimitNote");
        if (charCount) {
            charCount.textContent = "0";
            charCount.classList.remove("text-danger");
        }
        if (qrNote) qrNote.style.display = "none";

        // Reset key strength indicator (text, width, color, aria, classes)
        const strengthText = document.getElementById('keyStrengthText');
        const strengthBar = document.getElementById('keyStrengthBar');

        if (strengthText) strengthText.textContent = '–';

        if (strengthBar) {
            // width / value
            strengthBar.style.width = '0%';
            strengthBar.setAttribute('aria-valuenow', '0');

            // remove any strength classes your updater may add
            strengthBar.classList.remove('bg-success', 'bg-warning', 'bg-danger');

            // reset inline color to the neutral gray you use initially
            // (matches your markup: style="background-color: #6c757d")
            strengthBar.style.backgroundColor = '#6c757d';
        }
    }

    static updateStatusBar(clipboardExpiresAt, sessionExpiresAt, i18nStrings) {
        const bar = document.getElementById("statusBar");
        if (!bar) return;

        const now = Date.now();
        const clearRemaining = clipboardExpiresAt ? Math.max(0, Math.ceil((clipboardExpiresAt - now) / 1000)) : null;
        const sessionRemaining = sessionExpiresAt ? Math.max(0, Math.ceil((sessionExpiresAt - now) / 1000)) : null;

        const formatTime = (seconds) => {
            if (seconds === null) return "-";
            const m = Math.floor(seconds / 60);
            const s = seconds % 60;
            return m > 0 ? `${m}m ${s}s` : `${s}s`;
        };

        // Determine active mode: HKPM > Simple > Standard
        let modeName;
        if (localStorage.getItem('cb.hardwareKeyMode') === 'true') {
            modeName = i18nStrings['mode_hkpm'] || 'HKPM';
        } else if (sessionStorage.getItem('stealthMode') === 'true') {
            modeName = i18nStrings['mode_simple'] || 'Simple';
        } else {
            modeName = i18nStrings['mode_standard'] || 'Standard';
        }

        const clearLabel = i18nStrings["ClearLabel"] || "Clear";
        const idleLabel = i18nStrings["IdleLabel"] || "Idle";
        const modeLabel = i18nStrings['mode_label'] || 'Mode';

        bar.textContent = `${clearLabel}: ${formatTime(clearRemaining)} | ${idleLabel}: ${formatTime(sessionRemaining)} | ${modeLabel}: ${modeName}`;
    }

    static updateContextActions(currentMode, hasProcessed) {
        // Hide all context sections first
        const sections = document.querySelectorAll('.context-section');
        sections.forEach(el => el.style.display = 'none');

        // Show appropriate section based on mode and state
        if (currentMode === 'encrypt') {
            if (hasProcessed) {
                const section = document.getElementById('encryptAfterActions');
                if (section) section.style.display = 'block';
            } else {
                const section = document.getElementById('encryptBeforeActions');
                if (section) section.style.display = 'block';
            }
        } else { // decrypt mode
            if (hasProcessed) {
                const section = document.getElementById('decryptAfterActions');
                if (section) section.style.display = 'block';
            } else {
                const section = document.getElementById('decryptBeforeActions');
                if (section) section.style.display = 'block';
            }
        }
    }

    static resetContextUI() {
        // Hide all scanner/input areas
        const payloadInput = document.getElementById('payloadInputArea');
        const audioReceiver = document.getElementById('audioReceiver');
        const qrActions = document.getElementById('qrActions');

        if (payloadInput) payloadInput.style.display = 'none';
        if (audioReceiver) audioReceiver.style.display = 'none';
        if (qrActions) qrActions.style.display = 'none';
    }
}