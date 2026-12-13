// Catch repeated answers without an additional model call. Semantic differences
// still require scenario-based review; this only rejects equivalent text.
export function hasRepeatedReplies(replies: { text: string }[]) {
  const keys = replies.map(reply => reply.text.normalize("NFKC").toLocaleLowerCase("ko-KR").replace(/[\p{P}\p{S}\s]/gu, ""));
  return keys.some(key => !key) || new Set(keys).size !== keys.length;
}
