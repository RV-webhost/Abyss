export function validateForm(mode, { email, password, confirmPassword, name }) {
  if (mode !== 'reset-password' && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())))
    return 'Enter a valid email address.';
  if (mode === 'register' && !name.trim()) return 'Enter your full name.';
  if (mode === 'register' || mode === 'reset-password') {
    if ([...password].length < 8) return 'Use at least 8 characters.';
    if (!/[\p{P}\p{S}]/u.test(password)) return 'Include at least one special character, such as ! or @.';
    if (new TextEncoder().encode(password).length > 72) return 'Use at most 72 UTF-8 bytes.';
    if (mode === 'reset-password' && password !== confirmPassword) return 'Passwords must match.';
  }
}

export function readToken(hash) {
  return /^#token=[a-f0-9]{64}$/.test(hash) ? hash.slice(7) : '';
}
