export function textChanges(original: string, revised: string): { text: string; changed: boolean }[] {
  const a = original.match(/\s+|[^\s]+/g) || [], b = revised.match(/\s+|[^\s]+/g) || [];
  // Drafts are bounded to 2,000 chars; word-level LCS never calls the AI.
  const rows = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) rows[i][j] = a[i] === b[j] ? rows[i + 1][j + 1] + 1 : Math.max(rows[i + 1][j], rows[i][j + 1]);
  const unchanged = new Set<number>();
  let i = 0, j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { unchanged.add(j); i++; j++; }
    else if (rows[i + 1][j] >= rows[i][j + 1]) i++;
    else j++;
  }
  return b.map((text, index) => ({ text, changed: Boolean(text.trim()) && !unchanged.has(index) }));
}
