/**
 * Brain Engine — tipos, constantes e utilitários do lado cliente.
 * A lógica de chamada à IA reside no Edge Function supabase/functions/brain-engine/.
 * Este módulo exporta apenas tipos e helpers usados pelo frontend.
 */

export type PillarId = "identidade" | "fundamentos" | "personalidade" | "comunicacao" | "situacoes";

export interface Pillar {
  id: PillarId;
  content: string;
  publishedAt: string | null;
  tokenCount: number;
}

export interface Situation {
  id: string;
  label: string;
  description: string;
  triggers: string[];
  protocol: string;
  priority: "essencial" | "contextual" | "complementar";
  active: boolean;
}

export interface BrainVersion {
  id: string;
  tag: string;
  description: string;
  snapshot: Record<string, unknown>;
  authorId: string | null;
  active: boolean;
  createdAt: string;
}

export interface AdminConfig {
  principalModel: string;
  alternativeModel: string;
  validationModel: string;
  embeddingsModel: string;
}

export interface BrainEngineContext {
  version: string;
  compiledAt: string | null;
  pillars: Pillar[];
  essentialFoundations: string[];
  totalTokens: number;
  cacheHit: boolean;
}

export interface BrainEngineMetrics {
  tokensIn: number;
  tokensOut: number;
  tokensCache: number;
  costUsd: number;
  latencyMs: number;
  model: string;
  contextTokens: number;
}

/** Hardcoded safety numbers — displayed in UI, referenced in Edge Function. */
export const SAFETY_NUMBERS = {
  CVV: "188",
  SAMU: "192",
  DISQUE_100: "100",
} as const;

export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.replace(/\s+/g, " ").trim().length / 4);
}

export function compilePermanentContext(pillars: Pillar[]): string {
  const sections: string[] = [];
  const order: PillarId[] = ["identidade", "fundamentos", "personalidade", "comunicacao", "situacoes"];
  for (const id of order) {
    const p = pillars.find(x => x.id === id);
    if (p?.content) sections.push(`<${id}>\n${p.content}\n</${id}>`);
  }
  return sections.join("\n\n");
}

export function estimateCost(metrics: Pick<BrainEngineMetrics, "tokensIn" | "tokensOut" | "tokensCache">): number {
  const INPUT_PRICE = 3 / 1_000_000;
  const CACHE_PRICE = 0.3 / 1_000_000;
  const OUTPUT_PRICE = 15 / 1_000_000;
  return (
    (metrics.tokensIn - metrics.tokensCache) * INPUT_PRICE +
    metrics.tokensCache * CACHE_PRICE +
    metrics.tokensOut * OUTPUT_PRICE
  );
}
