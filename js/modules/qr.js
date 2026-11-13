// /js/modules/qr.js

// Error-correction level and size limits for generated QR codes.
//
// The numbers are what the bundled js/qrcode.min.js actually accepts (measured in Chrome
// for every length from 1 to 3,000 bytes; the browser smoke test checks them):
//
//   level M (15% recovery): up to 2,328 bytes, no gaps
//   level L  (7% recovery): up to 2,950 bytes, no gaps
//   level H (30% recovery): up to 1,270 bytes, and it throws for 192 to 217 bytes
//
// Releases up to v1.1 used H for everything, so a long message (or one of about 96 to
// 116 characters, which lands in that gap) could not be turned into a QR code at all.
//
// A QR code shown on a phone is limited by how small its squares get, not by damage,
// so: level M while the code stays at version 15 or below (77 x 77 squares, about
// 3 pixels each in the 256-pixel preview), and level L, which needs fewer squares for
// the same data, for anything longer.
const QR_LEVEL_M_MAX_BYTES = 409;   // largest payload a version-15 code holds at level M
const QR_MAX_BYTES = 2950;          // largest payload the library can encode at all (level L, version 40)

export class QRModule {
    static get LEVEL_M_MAX_BYTES() { return QR_LEVEL_M_MAX_BYTES; }
    static get MAX_BYTES() { return QR_MAX_BYTES; }

    // Size of a payload as the QR library will store it: UTF-8 bytes, plus a 3-byte
    // marker the library adds when the text is not plain ASCII. (CipherBrick payloads
    // are always ASCII; the marker is counted so the limit stays right if that changes.)
    static payloadByteLength(text) {
        const bytes = new TextEncoder().encode(text).length;
        return bytes === text.length ? bytes : bytes + 3;
    }

    // Returns 'M' or 'L' for a payload of this many bytes, or null if no QR code can hold it.
    static errorCorrectionLevel(byteLength) {
        if (byteLength > QR_MAX_BYTES) return null;
        return byteLength <= QR_LEVEL_M_MAX_BYTES ? 'M' : 'L';
    }

    // True when this payload fits in a QR code.
    static fitsInQRCode(text) {
        return this.errorCorrectionLevel(this.payloadByteLength(text)) !== null;
    }

    // Parses a payload string: CipherBrick|<mode>|[stealth|]<message>. Every way a payload
    // reaches the app (QR scan, audio, the Payload box, the message box) goes through here.
    // The label and the mode are matched in any letter case and whitespace around the
    // string and around the message is dropped; whatever else pasting did to the message
    // itself is dealt with by the decoder for that message.
    static parseCipherBrickQR(text) {
        const trimmed = String(text ?? "").trim();
        if (!/^CipherBrick\|/i.test(trimmed)) return null;

        const parts = trimmed.split("|");
        if (parts.length < 3) return null;

        const mode = parts[1].toLowerCase();
        let stealth = false;
        let payload = "";

        if (parts[2].toLowerCase() === "stealth") {
            stealth = true;
            payload = parts.slice(3).join("|");
        } else {
            payload = parts.slice(2).join("|");
        }

        if (!["encrypt", "decrypt"].includes(mode)) return null;
        return { mode, payload: payload.trim(), stealth };
    }

    // Says which mode a pasted string needs: 'hkpm', 'simple' or 'standard', or null when
    // the string does not say (a bare password-mode ciphertext looks the same in both
    // password modes). Accepts a bare CBHK1 string or a whole payload string.
    static requiredMode(text) {
        const trimmed = String(text ?? "").trim();
        const wrapped = this.parseCipherBrickQR(trimmed);
        if (/^CBHK1:/i.test(wrapped ? wrapped.payload : trimmed)) return 'hkpm';
        if (!wrapped || wrapped.mode !== 'encrypt') return null;
        return wrapped.stealth ? 'simple' : 'standard';
    }

    // Renders the payload as a PNG and passes its data URL to callback.
    // Returns false, without calling callback, when the payload does not fit in a QR code
    // or the library refuses it; the caller tells the user.
    static generateQRCodePNG(text, callback) {
        const level = this.errorCorrectionLevel(this.payloadByteLength(text));
        if (!level) return false;

        const tmpDiv = document.createElement("div");
        tmpDiv.style.position = "absolute";
        tmpDiv.style.left = "-9999px";
        tmpDiv.style.visibility = "hidden";
        document.body.appendChild(tmpDiv);

        const size = 448;
        const padding = 20;

        try {
            new QRCode(tmpDiv, {
                text: text,
                width: size,
                height: size,
                colorDark: "#000000",
                colorLight: "#ffffff",
                correctLevel: QRCode.CorrectLevel[level]
            });
        } catch (err) {
            // The library throws when it cannot fit the data ("code length overflow").
            console.warn("QR code generation failed:", err);
            document.body.removeChild(tmpDiv);
            return false;
        }

        setTimeout(() => {
            try {
                const canvas = tmpDiv.querySelector("canvas");
                if (!canvas) throw new Error("Canvas not found");

                const paddedSize = size + padding * 2;
                const paddedCanvas = document.createElement("canvas");
                paddedCanvas.width = paddedSize;
                paddedCanvas.height = paddedSize;
                const ctx = paddedCanvas.getContext("2d");

                ctx.fillStyle = "#ffffff";
                ctx.fillRect(0, 0, paddedSize, paddedSize);
                ctx.drawImage(canvas, padding, padding, size, size);

                const dataURL = paddedCanvas.toDataURL("image/png");
                callback(dataURL);
            } catch (err) {
                console.error("❌ QR code PNG generation failed:", err);
            } finally {
                document.body.removeChild(tmpDiv);
            }
        }, 300);
        return true;
    }

    static generateQRCodeSVG(text, containerId) {
        const qrContainer = document.getElementById(containerId);
        qrContainer.innerHTML = "";

        new QRCode(qrContainer, {
            text: text,
            width: 320,
            height: 320,
            colorDark: "#000000",
            colorLight: "#ffffff",
            correctLevel: QRCode.CorrectLevel[this.errorCorrectionLevel(this.payloadByteLength(text)) || 'L'],
            render: "svg"
        });

        setTimeout(() => {
            const svg = qrContainer.querySelector("svg");
            if (svg) {
                svg.setAttribute("aria-label", "QR Code SVG");
            }
        }, 100);
    }

    static showQRPreview() {
        document.getElementById("qrPreviewHeader").style.display = "block";
        document.getElementById("qrPreviewFooter").style.display = "block";
        document.getElementById("qrOutput").style.display = "flex";
    }

    static hideQRPreview() {
        document.getElementById("qrPreviewHeader").style.display = "none";
        document.getElementById("qrPreviewFooter").style.display = "none";
        document.getElementById("qrOutput").style.display = "none";
        document.getElementById("qrOutput").innerHTML = "";
    }

    static createQRPayload(mode, encryptedText, stealthMode) {
        return stealthMode
            ? `CipherBrick|${mode}|stealth|${encryptedText}`
            : `CipherBrick|${mode}|${encryptedText}`;
    }

    static generateQRCode(currentMode, UIModule, i18nStrings = {}) {
        if (document.getElementById("inputText").value.length > 500) {
            UIModule.showMessage(i18nStrings.qr_input_too_long || "Input too long for QR code generation. Limit is 500 characters.", "warning");

            const qrModalEl = document.getElementById("qrModal");
            const qrModal = bootstrap.Modal.getInstance(qrModalEl) || new bootstrap.Modal(qrModalEl);
            if (qrModal) qrModal.hide();

            return;
        }

        if (currentMode !== "encrypt") {
            UIModule.showMessage(i18nStrings.qr_encrypt_mode_only || "QR Code generation is only available in Encrypt mode.", "warning");
            return;
        }

        const encryptedText = document.getElementById("outputText").value;
        const generateBtn = document.getElementById("generateQRButton");
        const copyBtn = document.getElementById("copyQRButton");
        const saveBtn = document.getElementById("saveQRButton");
        const openBtn = document.getElementById("openQRTabButton");
        const qrContainer = document.getElementById("qrOutput");

        const disableButtons = () => {
            [generateBtn, copyBtn, saveBtn, openBtn].forEach(btn => {
                if (btn) {
                    btn.disabled = true;
                    btn.classList.add("disabled");
                }
            });
        };

        const enableButtons = () => {
            [generateBtn, copyBtn, saveBtn, openBtn].forEach(btn => {
                if (btn) {
                    btn.disabled = false;
                    btn.classList.remove("disabled");
                }
            });
        };

        if (!encryptedText) {
            UIModule.showMessage(i18nStrings.qr_nothing_to_generate || "Nothing to generate. Please encrypt a message first.", "warning");
            disableButtons();
            return;
        }

        const stealth = sessionStorage.getItem("stealthMode") === "true";
        const qrPayload = this.createQRPayload(currentMode, encryptedText, stealth);
        qrContainer.innerHTML = "";

        const qrMode = sessionStorage.getItem("qrMode") || "png";

        if (qrMode === "svg") {
            this.generateQRCodeSVG(qrPayload, "qrOutput");
            this.showQRPreview();
            enableButtons();
        } else {
            this.generateQRCodePNG(qrPayload, (imgSrc) => {
                const imgEl = document.createElement("img");
                imgEl.src = imgSrc;
                imgEl.onload = () => {
                    imgEl.style.maxWidth = "90vw";
                    imgEl.style.maxHeight = "90vw";
                    imgEl.style.width = "100%";
                    imgEl.style.height = "auto";
                    imgEl.style.display = "block";
                    imgEl.style.margin = "0 auto 1rem auto";
                    imgEl.classList.add("fade-in");
                };

                qrContainer.appendChild(imgEl);
                this.showQRPreview();
                enableButtons();
            });
        }
    }
}

