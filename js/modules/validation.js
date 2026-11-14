// /js/modules/validation.js
const COMMON_WORDS = [
    'password','passw0rd','p@ssword','welcome','admin','login','letmein','qwerty',
    'monkey','dragon','master','shadow','sunshine','princess','batman','superman',
    'football','baseball','soccer','trustno1','iloveyou','summer','winter','spring',
    'autumn','hello','access','michael','jennifer','charlie','thomas','jessica',
    'pepper','hunter','joshua','robert','daniel','starwars','mustang',];
const KEYBOARD_SEQS = ['qwerty','qwertz','asdfgh','zxcvbn','12345','67890','abcdef','123456','654321','098765'];

// Stands for one predictable part of a key (a common word, a keyboard run, a year).
const PREDICTABLE = '\u0000';
const reversed = text => [...text].reverse().join('');

export class ValidationModule {
    // How long a key is once its predictable parts are discounted.
    //
    // A common word, a keyboard run (forwards or backwards) or a year counts as one
    // character, and so does a run of three or more of the same character: that is
    // roughly what each costs an attacker to guess. A stretch that repeats an earlier
    // part of the key counts as one character too (see withoutRepeats). A key built from
    // very few distinct characters counts for at most three times that number.
    //
    // Only the first 1,000 characters are examined. That is far more than any rating
    // needs, and it keeps the search for repeats (which slows with the square of the
    // length) to a few milliseconds if someone pastes a very long text.
    static effectiveKeyLength(key) {
        let text = key.slice(0, 1000).toLowerCase();
        for (const word of COMMON_WORDS) text = text.split(word).join(PREDICTABLE);
        for (const run of KEYBOARD_SEQS) text = text.split(run).join(PREDICTABLE).split(reversed(run)).join(PREDICTABLE);
        text = text.replace(/(19|20)\d{2}/g, PREDICTABLE);
        text = text.replace(/(.)\1{2,}/gsu, '$1');
        text = this.withoutRepeats(text);

        const characters = [...text];
        return Math.min(characters.length, new Set(characters).size * 3);
    }

    // Replaces every stretch of 4 or more characters that repeats an earlier part of the
    // key with a single PREDICTABLE character: "abcabcabcabc" keeps "abc" and one more
    // character, and so does "Kz7!qv-then-Kz7!qv" for its second "Kz7!qv".
    // (Shorter repeats are left alone: ordinary words share plenty of 2- and 3-letter runs.)
    static withoutRepeats(text) {
        const characters = [...text];
        let result = '';
        let position = 0;
        while (position < characters.length) {
            // Longest run starting here that also starts somewhere earlier (the two may overlap).
            let longest = 0;
            for (let earlier = 0; earlier < position; earlier++) {
                let length = 0;
                while (position + length < characters.length && characters[earlier + length] === characters[position + length]) length++;
                if (length > longest) longest = length;
            }
            if (longest >= 4) {
                result += PREDICTABLE;
                position += longest;
            } else {
                result += characters[position];
                position++;
            }
        }
        return result;
    }

    // Rates a key. Returns { level, effectiveLength, percent }.
    //
    // level is a stable identifier: 'none' (empty), 'weak', 'moderate' or 'strong'.
    // It is not a label: the page shows the translated string strength_<level>.
    //
    // Length decides the rating (see effectiveKeyLength); using three or more kinds of
    // character (lower case, upper case, digits, anything else) lowers the bar a little:
    //
    //   strong    effective length 20+, or 16+ with three kinds of character.
    //             Never for a key shorter than 16 characters.
    //   moderate  effective length 12+, or 10+ with three kinds of character.
    //   weak      everything else.
    static calculateKeyStrength(key) {
        if (!key) return { level: 'none', effectiveLength: 0, percent: 0 };

        const effectiveLength = this.effectiveKeyLength(key);
        const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter(kind => kind.test(key)).length;
        const varied = kinds >= 3;

        if ([...key].length >= 16 && (effectiveLength >= 20 || (effectiveLength >= 16 && varied))) {
            return { level: 'strong', effectiveLength, percent: 100 };
        }
        if (effectiveLength >= 12 || (effectiveLength >= 10 && varied)) {
            return { level: 'moderate', effectiveLength, percent: 60 };
        }
        return { level: 'weak', effectiveLength, percent: 25 };
    }

    static validateInput(input, mode) {
        const errors = [];
        const errorKeys = [];
        if (!input || input.trim().length === 0) {
            errors.push(mode === 'encrypt' ? 'Message is required.' : 'Encrypted message is required.');
            errorKeys.push(mode === 'encrypt' ? 'validation_message_required' : 'validation_ciphertext_required');
        }
        if (mode === 'encrypt' && input.length > 500) {
            errors.push('Message exceeds the 500-character limit.');
            errorKeys.push('validation_message_too_long');
        }
        // errors: English; errorKeys: the matching translated strings (app.js shows those)
        return {
            isValid: errors.length === 0,
            errors: errors,
            errorKeys: errorKeys
        };
    }

    static validateKey(key) {
        if (!key || key.trim().length === 0) {
            return { isValid: false, error: 'Key is required.', errorKey: 'validation_key_required' };
        }

        return { isValid: true };
    }

    static validateSalt(salt, simpleMode = false) {
        if (simpleMode) {
            return { isValid: true }; // Simple mode makes its own random salt
        }

        if (!salt || salt.trim().length === 0) {
            return { isValid: false, error: 'Salt is required when not in Simple mode.', errorKey: 'validation_salt_required' };
        }

        return { isValid: true };
    }
}