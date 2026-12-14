process.env.BOT_TOKEN = process.env.BOT_TOKEN || '123:test-token';
process.env.MISTICPAY_CLIENT_ID = process.env.MISTICPAY_CLIENT_ID || 'test';
process.env.MISTICPAY_CLIENT_SECRET = process.env.MISTICPAY_CLIENT_SECRET || 'test';
const { test } = require('node:test');
const assert = require('node:assert/strict');

const auth = require('../build/webAuth');

test('web password hash verifies only the right password', () => {
  const hash = auth.hashWebPassword('segredo123');
  assert.ok(auth.verifyWebPassword('segredo123', hash));
  assert.ok(!auth.verifyWebPassword('errada123', hash));
  assert.ok(!auth.verifyWebPassword('segredo123', null));
  assert.match(auth.validateWebPassword('123'), /pelo menos/);
  assert.equal(auth.validateWebPassword('boa-senha'), null);
});

test('session token is signed, bound to the password and tamper-proof', () => {
  const hash = auth.hashWebPassword('segredo123');
  const token = auth.createWebSessionToken(7362058155, hash);
  const session = auth.readWebSessionToken(token);
  assert.equal(session.telegramId, 7362058155);
  assert.equal(session.passwordVersion, auth.passwordVersion(hash));
  assert.notEqual(session.passwordVersion, auth.passwordVersion(auth.hashWebPassword('segredo123')));
  const forged = token.replace(/^\d+/, '1111');
  assert.equal(auth.readWebSessionToken(forged), null);
});

test('login lock after repeated failures', () => {
  const key = 'id:test-lock';
  for (let i = 0; i < 5; i++) auth.registerLoginFailure(key);
  assert.ok(auth.isLoginLocked(key));
  auth.clearLoginFailures(key);
  assert.ok(!auth.isLoginLocked(key));
});
