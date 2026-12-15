export interface GemMeta {
  id: 'sapphire' | 'emerald' | 'amethyst' | 'amber' | 'crystal';
  label: string;
  color: string;
  glow: string;
}

export const GEMS: Record<GemMeta['id'], GemMeta> = {
  sapphire: { id: 'sapphire', label: '사파이어 · 분산/메시징', color: '#3b82f6', glow: 'rgba(59, 130, 246, 0.45)' },
  emerald: { id: 'emerald', label: '에메랄드 · DB/성능', color: '#10b981', glow: 'rgba(16, 185, 129, 0.45)' },
  amethyst: { id: 'amethyst', label: '자수정 · AI/LLM', color: '#a855f7', glow: 'rgba(168, 85, 247, 0.45)' },
  amber: { id: 'amber', label: '호박석 · 운영/인프라', color: '#f59e0b', glow: 'rgba(245, 158, 11, 0.45)' },
  crystal: { id: 'crystal', label: '크리스탈 · 백엔드', color: '#06b6d4', glow: 'rgba(6, 182, 212, 0.45)' },
};

export function pickGem(tags: string[]): GemMeta {
  const joined = tags.join(' ').toLowerCase();
  if (/(llm|mcp|ai|agent|rag|sllm|gemini|ollama)/.test(joined)) return GEMS.amethyst;
  if (/(db|database|sql|mariadb|postgres|교착|deadlock|인덱스|트랜잭션)/.test(joined)) return GEMS.emerald;
  if (/(운영|배포|관측|loki|alloy|azure|docker|pm2|무중단|ci)/.test(joined)) return GEMS.amber;
  if (/(분산|rabbitmq|bullmq|outbox|fencing|shovel|큐|메시징)/.test(joined)) return GEMS.sapphire;
  return GEMS.crystal;
}

export interface MiningRank {
  level: number;
  title: string;
  minPosts: number;
  nextPosts: number | null;
}

const RANKS: MiningRank[] = [
  { level: 1, title: '탐사 초입', minPosts: 0, nextPosts: 3 },
  { level: 2, title: '갱도 개척자', minPosts: 3, nextPosts: 7 },
  { level: 3, title: '심층 채굴가', minPosts: 7, nextPosts: 14 },
  { level: 4, title: '광맥 마스터', minPosts: 14, nextPosts: 30 },
  { level: 5, title: '대지 설계자', minPosts: 30, nextPosts: null },
];

export function getMiningStats(postCount: number) {
  const depthMeters = postCount * 10;
  let current = RANKS[0];
  for (const r of RANKS) {
    if (postCount >= r.minPosts) current = r;
  }
  const progressPct =
    current.nextPosts === null
      ? 100
      : Math.min(100, Math.round(((postCount - current.minPosts) / (current.nextPosts - current.minPosts)) * 100));
  const remaining = current.nextPosts === null ? 0 : Math.max(0, current.nextPosts - postCount);

  return {
    postCount,
    depthMeters,
    rank: current,
    progressPct,
    remaining,
  };
}

export function buildRecentDays(postDates: string[], days = 28) {
  const countByDate = new Map<string, number>();
  for (const d of postDates) {
    countByDate.set(d, (countByDate.get(d) ?? 0) + 1);
  }
  const latest = postDates.length > 0 ? new Date(postDates[0]) : new Date();
  const list: { date: string; count: number }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const dt = new Date(latest);
    dt.setDate(latest.getDate() - i);
    const key = dt.toISOString().slice(0, 10);
    list.push({ date: key, count: countByDate.get(key) ?? 0 });
  }
  return list;
}
