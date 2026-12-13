export type StyleReport = {
  summary: string;
  observations: { title: string; detail: string; quote: string }[];
  tips: { title: string; text: string }[];
  unknown: string;
};
export type StyleRecord = {
  id: string; source: string; rawSource?: string; target: string; relationship: string;
  report: StyleReport; createdAt: number;
};
export type StyleInput = { source: string; rawSource?: string; target: string; relationship: string };
