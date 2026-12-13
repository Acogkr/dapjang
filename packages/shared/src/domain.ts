export const FREE_DAILY = 5;
export const VOICE_LIMITS = { examples: 3, chars: 300 } as const;
export type VoiceExample = { id: string; text: string; createdAt: number };
export type RecentConversation = { id:string; title:string; personName:string|null; updatedAt:number };
export const CREDIT_PACK = { credits: 100, amount: 3000, name: "답장 100회 이용권" } as const;
export const TEMPORARY_CREDIT_PACKS = [
  { id: "100", credits: 100, amount: 3000 },
  { id: "200", credits: 200, amount: 6000 },
  { id: "300", credits: 300, amount: 9000 },
] as const;
export const TEMPORARY_BILLING = true;
export type TemporaryTicket = { id: string; credits: number; previewAmount: number; createdAt: number };
export type Reply = { label: string; text: string; checks?: import("./people").ExpressionCheck[] };
export type Conversation = {
  id: string; title: string; source: string; rawSource?: string; relationship: string;
  replies: Reply[]; selectedIndex: number | null; feeling: string; tone: string;
  finalText: string; createdAt: number; updatedAt: number;
  review?: { text:string;checks:import("./people").ExpressionCheck[] };
  personId?: string | null; threadId?: string | null; purpose?: string; mustInclude?: string;
};
export type Usage = { freeRemaining: number; credits: number; temporaryCredits: number; dailyLimit: number; resetsAt: string };
export type Profile = {
  authProvider?: "google" | "local";
  user: { name: string; email: string } | null;
  usage: Usage | null;
  aiReady: boolean;
  paymentsReady: boolean;
  paymentMode: "demo" | "test" | "live" | null;
  recentConversation?: RecentConversation | null;
};
export function koreaDay(now = Date.now()) {
  return new Date(now + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
export function nextReset(now = Date.now()) {
  return new Date(Date.parse(`${koreaDay(now)}T00:00:00+09:00`) + 86400000).toISOString();
}
export function usageView(account: { day_key: string; free_used: number; credits: number; temporary_credits?: number }, now = Date.now()): Usage {
  return { freeRemaining: Math.max(0, FREE_DAILY - (account.day_key === koreaDay(now) ? account.free_used : 0)), credits: account.credits, temporaryCredits: account.temporary_credits ?? 0, dailyLimit: FREE_DAILY, resetsAt: nextReset(now) };
}
export function verifyPayment(payment: Record<string, unknown>, order: {id: string; amount: number}, key: string) {
  return payment.status === "DONE" && payment.orderId === order.id && payment.totalAmount === order.amount && payment.paymentKey === key && payment.currency === "KRW";
}
