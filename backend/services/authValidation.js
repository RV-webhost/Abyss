const isValidEmail = email => typeof email === 'string' && email.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

function passwordError(password) {
    if (typeof password !== 'string' || [...password].length < 8)
        return 'Use at least 8 characters.';
    if (!/[\p{P}\p{S}]/u.test(password)) return 'Include at least one special character, such as ! or @.';
    if (Buffer.byteLength(password) > 72) return 'Use at most 72 UTF-8 bytes.';
}

module.exports = { isValidEmail, passwordError };
