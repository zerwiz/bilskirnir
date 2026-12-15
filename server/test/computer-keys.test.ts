import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KEYSYM, SENTINEL, keysymForChar, pressesFor, specialKeysym, tapPoint } from '../../web/src/lib/computer-keys.js';

test('letters, digits and punctuation are their own key symbols; Latin-1 and beyond are Unicode symbols', () => {
  assert.equal(keysymForChar('a'), 0x61);
  assert.equal(keysymForChar('A'), 0x41);
  assert.equal(keysymForChar(' '), 0x20);
  assert.equal(keysymForChar('å'), 0xe5);
  assert.equal(keysymForChar('€'), 0x01000000 + 0x20ac);
  assert.equal(keysymForChar('\n'), KEYSYM.Enter);
  assert.equal(keysymForChar('\t'), KEYSYM.Tab);
  assert.equal(keysymForChar('​'), null, 'the sentinel is never typed');
  assert.equal(keysymForChar('\u0007'), null);
});

test('what a phone keyboard does becomes key presses: text, Backspace, Delete and Enter', () => {
  assert.deepEqual(pressesFor('insertText', 'hi'), [{ keysym: 0x68 }, { keysym: 0x69 }]);
  assert.deepEqual(pressesFor('deleteContentBackward', null), [{ keysym: KEYSYM.Backspace }]);
  assert.deepEqual(pressesFor('deleteContentForward', null), [{ keysym: KEYSYM.Delete }]);
  assert.deepEqual(pressesFor('insertLineBreak', null), [{ keysym: KEYSYM.Enter }]);
  assert.deepEqual(pressesFor('insertParagraph', null), [{ keysym: KEYSYM.Enter }]);
  assert.deepEqual(pressesFor('insertText', null), []);
  assert.deepEqual(pressesFor('historyUndo', null), []);
  assert.deepEqual(pressesFor('insertText', `${SENTINEL}x`), [{ keysym: 0x78 }]);
});

test('the keys a keyboard has beside the letters', () => {
  for (const k of ['Enter', 'Backspace', 'Tab', 'Escape', 'Delete', 'ArrowUp', 'ArrowLeft', 'Home', 'End', 'PageDown']) assert.ok(specialKeysym(k), k);
  assert.equal(specialKeysym('a'), null);
  assert.equal(specialKeysym('Shift'), null);
});

test('a touch on the picture is a point of the remote screen, clamped to it', () => {
  const box = { left: 10, top: 20, width: 200, height: 100 };
  const screen = { width: 1280, height: 800 };
  assert.deepEqual(tapPoint(box, 10, 20, screen), { x: 0, y: 0 });
  assert.deepEqual(tapPoint(box, 210, 120, screen), { x: 1279, y: 799 });
  assert.deepEqual(tapPoint(box, 110, 70, screen), { x: 640, y: 400 });
  assert.deepEqual(tapPoint(box, -50, 500, screen), { x: 0, y: 799 });
});
