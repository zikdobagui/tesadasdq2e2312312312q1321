const { test } = require('node:test');
const assert = require('node:assert/strict');
const { calculateTransactionFee } = require('../build/fees');
const { premiumizeHtml, premiumEmojiTransformer } = require('../build/premiumEmojis');
test('gate + minimum margin for fixed, percent and personalized zero rates', () => {
  assert.equal(calculateTransactionFee(10, 'percent', 3), 1.2);
  assert.equal(calculateTransactionFee(100, 'percent', 3), 3.5);
  assert.equal(calculateTransactionFee(10, 'fixed', 0), 1.2);
  assert.equal(calculateTransactionFee(10, 'fixed', 2), 2.5);
  assert.equal(calculateTransactionFee(10, 'percent', 0), 1.2);
  assert.throws(() => calculateTransactionFee(NaN, 'fixed', 1));
});
test('premium HTML is idempotent and preserves custom emoji, code and attributes', () => {
  const source = '<b>✅ Pago</b> <tg-emoji emoji-id="123">💰</tg-emoji><code>✅</code><a href="https://example.com/✅">ok</a>';
  const result = premiumizeHtml(source);
  assert.match(result, /<b><tg-emoji emoji-id="5776375003280838798">✅<\/tg-emoji> Pago<\/b>/);
  assert.ok(result.includes('<tg-emoji emoji-id="123">💰</tg-emoji>'));
  assert.ok(result.includes('<code>✅</code>'));
  assert.ok(result.includes('href="https://example.com/✅"'));
  assert.equal(premiumizeHtml(result), result);
});
test('transformer covers announcement text, captions and keyboard icons', async () => {
  const payload = { parse_mode: 'HTML', text: '✅ 👤 💰 🔔', caption: '🚀', reply_markup: { inline_keyboard: [[{ text: '🚀 Bot', url: 'https://t.me/examplebot' }]] } };
  await premiumEmojiTransformer(async (_method, output) => {
    assert.equal((output.text.match(/<tg-emoji /g) || []).length, 4);
    assert.match(output.caption, /<tg-emoji /);
    assert.equal(output.reply_markup.inline_keyboard[0][0].text, 'Bot');
    assert.ok(output.reply_markup.inline_keyboard[0][0].icon_custom_emoji_id);
    return { ok: true, result: true };
  }, 'sendMessage', payload);
});
