import test from 'node:test';
import assert from 'node:assert/strict';
import { readToken, validateForm } from '../src/services/authValidation.js';

test('only expected reset fragments are accepted', () => {
  const token = 'a'.repeat(64);
  assert.equal(readToken('#token=' + token), token);
  for (const hash of ['', '#token=x', '?token=' + token, '#token=' + token + '&other=1'])
    assert.equal(readToken(hash), '');
});

test('new passwords obey UTF-8 limits while existing logins still work', () => {
  const values = { email: 'a@example.org', password: 'short!', name: 'Student' };
  assert.equal(validateForm('login', values), undefined);
  assert.ok(validateForm('register', values));
  assert.ok(validateForm('forgot-password', { email: 'bad' }));
  for (const password of ['Abc123!', 'NoSymbols42 ', '😀'.repeat(19)])
    assert.ok(validateForm('reset-password', { password, confirmPassword: password }));
  const minimum = 'Learn42!';
  assert.equal(validateForm('register', { ...values, password: minimum }), undefined);
  const password = '😀'.repeat(18);
  assert.ok(validateForm('reset-password', { password, confirmPassword: 'different' }));
  assert.equal(validateForm('reset-password', { password, confirmPassword: password }), undefined);
});
