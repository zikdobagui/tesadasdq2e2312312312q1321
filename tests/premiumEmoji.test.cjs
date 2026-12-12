const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const exported = {};
vm.runInNewContext(fs.readFileSync('build/premiumEmoji.js', 'utf8'), {
  exports: exported,
  require: () => ({ repositories: { getSetting: () => JSON.stringify([{ emoji: '✨', id: '123' }]) } }),
});
const icons = [{ emoji: '✨', id: '123' }];
test('remaps UTF-16 formatting offsets when fallback changes emoji length', () => {
  const result = exported.animateText('😀 hello', [{ type: 'bold', offset: 3, length: 5 }], icons);
  assert.equal(result.text, '✨ hello');
  assert.equal(result.entities[0].offset, 2);
  assert.equal(result.entities[0].length, 5);
  assert.equal(result.entities[1].custom_emoji_id, '123');
});
test('preserves existing custom emoji, code and HTML attributes', () => {
  const result = exported.animateText('😀', [{ type: 'custom_emoji', offset: 0, length: 2, custom_emoji_id: '456' }], icons);
  assert.equal(result.text, '😀');
  assert.equal(result.entities.length, 1);
  assert.equal(exported.animateHtml('<a href="https://example.org/😀">😀</a><code>😀</code><tg-emoji emoji-id="456">😀</tg-emoji>', icons), '<a href="https://example.org/😀"><tg-emoji emoji-id="123">✨</tg-emoji></a><code>😀</code><tg-emoji emoji-id="456">😀</tg-emoji>');
});
test('transformer preserves upload instances and original keyboard on retry', async () => {
  let transform;
  exported.installPremiumEmoji({ api: { config: { use: fn => { transform = fn; } } } });
  const photo = new (class Upload {})();
  const payload = { photo, caption: '😀', reply_markup: { inline_keyboard: [[{ text: '😀 Abrir', callback_data: 'open' }]] } };
  await transform(async (_, data) => {
    assert.equal(data.photo, photo);
    assert.equal(data.reply_markup.inline_keyboard[0][0].icon_custom_emoji_id, '123');
  }, 'sendPhoto', payload);
  assert.equal(payload.caption, '😀');
  assert.equal(payload.reply_markup.inline_keyboard[0][0].text, '😀 Abrir');
});
