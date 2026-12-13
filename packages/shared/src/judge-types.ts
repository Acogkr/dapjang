export const JUDGE_CATEGORIES = {
  cause: { label: "갈등의 원인", weight: 3 },
  escalation: { label: "표현과 압박", weight: 2 },
  repair: { label: "갈등 수습", weight: 1 },
} as const;
export type JudgeSide = "self" | "other";
export type JudgeReport = {
  status: "assessed" | "insufficient";
  summary: string;
  participants: { side: JudgeSide; name: string; share: number | null; points: number; consideration: string }[];
  factors: {
    side: JudgeSide; category: keyof typeof JUDGE_CATEGORIES; severity: number;
    title: string; detail: string;
    evidence: { sender: string; quote: string; messageIndex: number }[];
  }[];
  missing: string[];
  nextStep: string;
};
export type JudgeRecord = {
  id: string; source: string; rawSource?: string; relationship: string;
  report: JudgeReport; createdAt: number;
};
