export interface DiffLine {
  type: 'context' | 'add' | 'remove';
  text: string;
}

export interface DiffResult {
  lines: DiffLine[];
  truncated: boolean;
}

export const DEFAULT_MAX_DIFF_LINES = 400;

const BINARY_PROBE_BYTES = 8192;
const MAX_LCS_CELLS = 250_000;
const CONTEXT_RADIUS = 2;

/**
 * Checks whether a buffer looks like valid UTF-8 text (no NUL bytes in the
 * leading chunk and decodable with fatal UTF-8 validation).
 */
export function isProbablyText(buf: ArrayBuffer): boolean {
  const bytes = new Uint8Array(buf);
  const probeLen = Math.min(bytes.length, BINARY_PROBE_BYTES);
  for (let i = 0; i < probeLen; i++) {
    if (bytes[i] === 0) return false;
  }
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

function splitLines(text: string): string[] {
  if (text.length === 0) return [];
  return text.replace(/\r\n/g, '\n').split('\n');
}

function computeMiddleOps(aMid: string[], bMid: string[]): DiffLine[] {
  const n = aMid.length;
  const m = bMid.length;

  if (n * m > MAX_LCS_CELLS) {
    const fallback: DiffLine[] = [];
    for (const line of aMid) fallback.push({ type: 'remove', text: line });
    for (const line of bMid) fallback.push({ type: 'add', text: line });
    return fallback;
  }

  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    const row = dp[i];
    const nextRow = dp[i + 1];
    for (let j = m - 1; j >= 0; j--) {
      if (aMid[i] === bMid[j]) {
        row[j] = nextRow[j + 1] + 1;
      } else {
        row[j] = nextRow[j] >= row[j + 1] ? nextRow[j] : row[j + 1];
      }
    }
  }

  const ops: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (aMid[i] === bMid[j]) {
      ops.push({ type: 'context', text: aMid[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ type: 'remove', text: aMid[i] });
      i++;
    } else {
      ops.push({ type: 'add', text: bMid[j] });
      j++;
    }
  }
  while (i < n) {
    ops.push({ type: 'remove', text: aMid[i++] });
  }
  while (j < m) {
    ops.push({ type: 'add', text: bMid[j++] });
  }
  return ops;
}

/**
 * Produces a line-by-line diff from `serverText` (marked as `remove`) to
 * `localText` (marked as `add`), keeping at most `CONTEXT_RADIUS` context
 * lines around edits and capping total output lines at `maxLines`.
 */
export function diffLines(
  serverText: string,
  localText: string,
  maxLines = DEFAULT_MAX_DIFF_LINES,
): DiffResult {
  const a = splitLines(serverText);
  const b = splitLines(localText);

  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
    prefix++;
  }

  let aEnd = a.length;
  let bEnd = b.length;
  while (aEnd > prefix && bEnd > prefix && a[aEnd - 1] === b[bEnd - 1]) {
    aEnd--;
    bEnd--;
  }

  if (prefix === a.length && prefix === b.length) {
    return { lines: [], truncated: false };
  }

  const aMid = a.slice(prefix, aEnd);
  const bMid = b.slice(prefix, bEnd);

  const preContextStart = Math.max(0, prefix - CONTEXT_RADIUS);
  const sufContextEnd = Math.min(a.length, aEnd + CONTEXT_RADIUS);

  const raw: DiffLine[] = [];
  for (let k = preContextStart; k < prefix; k++) {
    raw.push({ type: 'context', text: a[k] });
  }
  raw.push(...computeMiddleOps(aMid, bMid));
  for (let k = aEnd; k < sufContextEnd; k++) {
    raw.push({ type: 'context', text: a[k] });
  }

  // Filter interior context lines so only lines within CONTEXT_RADIUS of an
  // edit remain visible; prefix/suffix slices above are already bounded.
  const keep = new Uint8Array(raw.length);
  for (let idx = 0; idx < raw.length; idx++) {
    if (raw[idx].type !== 'context') {
      const from = Math.max(0, idx - CONTEXT_RADIUS);
      const to = Math.min(raw.length - 1, idx + CONTEXT_RADIUS);
      for (let k = from; k <= to; k++) keep[k] = 1;
    }
  }

  const filtered = raw.filter((_, idx) => keep[idx] === 1);
  if (filtered.length > maxLines) {
    return { lines: filtered.slice(0, maxLines), truncated: true };
  }
  return { lines: filtered, truncated: false };
}
