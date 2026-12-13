/** Why a model has no rows in RTU - Data Registers. Each reason is taken from the curated extraction notes (data/curated/*.json),
 *  i.e. from what the imported manual itself says. Key = text contained in the model name (lower case). */
const GAPS: [string, string][] = [];

export function registerGapReason(modelName: string | undefined): string | null {
  if (!modelName) return null;
  const n = modelName.toLowerCase();
  return GAPS.find(([k]) => n.includes(k))?.[1] ?? null;
}
