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
    // roughly what each costs an attacker to guess. A key built from very few distinct
    // characters ("abababab…") counts for at most three times that number.
    static effectiveKeyLength(key) {
        let text = key.toLowerCase();
        for (const word of COMMON_WORDS) text = text.split(word).join(PREDICTABLE);
        for (const run of KEYBOARD_SEQS) text = text.split(run).join(PREDICTABLE).split(reversed(run)).join(PREDICTABLE);
        text = text.replace(/(19|20)\d{2}/g, PREDICTABLE);
        text = text.replace(/(.)\1{2,}/gsu, '$1');

        const characters = [...text];
        return Math.min(characters.length, new Set(characters).size * 3);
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
        if (!input || input.trim().length === 0) {
            errors.push(`${mode === 'encrypt' ? 'Message' : 'Encrypted data'} is required`);
        }
        if (mode === 'encrypt' && input.length > 500) {
            errors.push('Message exceeds 500 character limit');
        }
        return {
            isValid: errors.length === 0,
            errors: errors
        };
    }

    static validateKey(key) {
        if (!key || key.trim().length === 0) {
            return { isValid: false, error: 'Key is required' };
        }

        return { isValid: true };
    }

    static validateSalt(salt, stealthMode = false) {
        if (stealthMode) {
            return { isValid: true }; // Salt not needed in stealth mode
        }

        if (!salt || salt.trim().length === 0) {
            return { isValid: false, error: 'Salt is required when not in stealth mode' };
        }

        return { isValid: true };
    }
}