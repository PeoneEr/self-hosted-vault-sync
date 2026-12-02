import { diffLines, isProbablyText } from '../diff';

function toBuf(s: string): ArrayBuffer {
  return new TextEncoder().encode(s).buffer as ArrayBuffer;
}

test('isProbablyText accepts valid UTF-8 text and rejects NUL or invalid UTF-8 bytes', () => {
  expect(isProbablyText(toBuf('hello\nпривет 🌍\n'))).toBe(true);
  expect(isProbablyText(new Uint8Array([0x41, 0x00, 0x42]).buffer as ArrayBuffer)).toBe(false);
  expect(isProbablyText(new Uint8Array([0xff, 0xfe, 0xfd]).buffer as ArrayBuffer)).toBe(false);
});

test('diffLines returns empty lines when texts match (ignoring CRLF)', () => {
  expect(diffLines('a\r\nb\r\n', 'a\nb\n')).toEqual({ lines: [], truncated: false });
});

test('diffLines marks removed server lines, added local lines, and bounded context', () => {
  const server = ['1', '2', '3', 'old', '5', '6', '7', '8'].join('\n');
  const local = ['1', '2', '3', 'new', '5', '6', '7', '8'].join('\n');
  const res = diffLines(server, local);
  expect(res.truncated).toBe(false);
  expect(res.lines).toEqual([
    { type: 'context', text: '2' },
    { type: 'context', text: '3' },
    { type: 'remove', text: 'old' },
    { type: 'add', text: 'new' },
    { type: 'context', text: '5' },
    { type: 'context', text: '6' },
  ]);
});

test('diffLines truncates output past maxLines', () => {
  const a = Array.from({ length: 50 }, (_, i) => `s${i}`).join('\n');
  const b = Array.from({ length: 50 }, (_, i) => `l${i}`).join('\n');
  const res = diffLines(a, b, 10);
  expect(res.truncated).toBe(true);
  expect(res.lines).toHaveLength(10);
});
