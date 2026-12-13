export type ExpressionCheck = { quote: string; reason: string; alternative: string };
export type Person = { id: string; name: string; relationship: string; notes: string; myTone: string; createdAt: number; updatedAt: number };
export type PersonTopic = { id: string; title: string; updatedAt: number };
export type ScreenshotReading = { messages: { side: "left" | "right" | "unknown"; text: string }[]; note: string };

// Keep previous topics outside the request, and bound the remembered context.
// A chosen draft is not evidence that a message was sent.
export function recentReplyContext(rows: { source: string; final_text: string; replies_json: string; selected_index: number | null }[]) {
  return rows.slice(0, 2).reverse().map(row => {
    let selectedDraft = row.final_text;
    if (!selectedDraft && row.selected_index !== null) {
      try { selectedDraft = JSON.parse(row.replies_json)[row.selected_index]?.text || ""; } catch { /* older malformed record */ }
    }
    return { source: row.source.slice(-1600), selectedDraft: selectedDraft.slice(0, 600) };
  });
}

export const REPLY_PURPOSES = ["", "마음 전하기", "부탁·제안하기", "거절하기", "서운함 전하기", "약속 정하기", "오해 풀기", "대화 마무리"] as const;
