export interface ModelInfo {
  displayName: string;
  family: string;
  company: string;
  color: string;
}

export const MODEL_CATALOG = {
  "gpt-5-4": { displayName: "OpenAI GPT 5.4", family: "OpenAI GPT", company: "OpenAI", color: "#10A37F" },
  "gpt-5-4-mini": { displayName: "OpenAI GPT 5.4 Mini", family: "OpenAI GPT", company: "OpenAI", color: "#74AA9C" },
  "gpt-5-5": { displayName: "OpenAI GPT 5.5", family: "OpenAI GPT", company: "OpenAI", color: "#22C7A9" },
  "gpt-5-6-sol": { displayName: "OpenAI GPT 5.6 Sol", family: "OpenAI GPT", company: "OpenAI", color: "#37F6E7" },
  "gpt-5-6-terra": { displayName: "OpenAI GPT 5.6 Terra", family: "OpenAI GPT", company: "OpenAI", color: "#2DD4BF" },
  "gpt-5-6-luna": { displayName: "OpenAI GPT 5.6 Luna", family: "OpenAI GPT", company: "OpenAI", color: "#14B8A6" },
  "gpt-6-3-astra": { displayName: "OpenAI GPT 6.3 Astra", family: "OpenAI GPT", company: "OpenAI", color: "#60F5BC" },
  "fable-5": { displayName: "Claude Fable 5", family: "Claude", company: "Anthropic", color: "#C96656" },
  "sonnet-4-6": { displayName: "Claude Sonnet 4.6", family: "Claude", company: "Anthropic", color: "#D97757" },
  "opus-4-6": { displayName: "Claude Opus 4.6", family: "Claude", company: "Anthropic", color: "#E58A65" },
  "opus-4-8": { displayName: "Claude Opus 4.8", family: "Claude", company: "Anthropic", color: "#F2A07B" },
  "opus-5": { displayName: "Claude Opus 5", family: "Claude", company: "Anthropic", color: "#FFB68F" },
  "opus-5-6": { displayName: "Claude Opus 5.6", family: "Claude", company: "Anthropic", color: "#FF8A4C" },
  "gemini-3-1-pro": { displayName: "Google Gemini 3.1 Pro", family: "Google Gemini", company: "Google", color: "#4285F4" },
  "gemini-neon-4": { displayName: "Google Gemini Neon 4", family: "Google Gemini", company: "Google", color: "#00C2FF" },
  "gemma-4-12b": { displayName: "Google Gemma 4 12B", family: "Google Gemma", company: "Google", color: "#34A853" },
  "qwen-3-6-27b": { displayName: "Qwen3.6-27B", family: "Qwen", company: "Alibaba", color: "#B86CFF" },
  "qwen3.6-35b-a3b": { displayName: "Qwen3.6-35B-A3B", family: "Qwen", company: "Alibaba", color: "#D946EF" },
  "mai-code-1-flash": { displayName: "Microsoft MAI-Code-1-Flash", family: "Microsoft MAI", company: "Microsoft", color: "#00A4EF" },
  "mai-code-2": { displayName: "Microsoft MAI Code 2", family: "Microsoft MAI", company: "Microsoft", color: "#4C88FF" },
  "mai-code-2-flash": { displayName: "Microsoft MAI Code 2 Flash", family: "Microsoft MAI", company: "Microsoft", color: "#66D9EF" },
  "copilot-fusion-standard": { displayName: "Copilot Fusion Standard", family: "Copilot Fusion", company: "GitHub", color: "#8B7CFF" },
  "minimax-m2-7": { displayName: "MiniMax M2.7", family: "MiniMax", company: "MiniMax", color: "#FF4D6D" },
  hy3: { displayName: "Tencent Hy3", family: "Tencent Hy", company: "Tencent", color: "#00B8A9" },
} as const satisfies Record<string, ModelInfo>;

export type KnownModelId = keyof typeof MODEL_CATALOG;

const FALLBACK_COLOR = "#8B8BA7";
const warnedModelIds = new Set<string>();
const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const MODEL_NAME_ALIASES = new Map<string, string>();
const MODEL_SORT_ORDER = new Map([
  ["gpt-5-6-sol", 0],
  ["gpt-5-6-terra", 1],
  ["gpt-5-6-luna", 2],
  ["gpt-6-3-astra", 3],
]);

for (const [modelId, model] of Object.entries(MODEL_CATALOG)) {
  MODEL_NAME_ALIASES.set(modelId.toLowerCase(), model.displayName);
  MODEL_NAME_ALIASES.set(model.displayName.toLowerCase(), model.displayName);
}

for (const [alias, modelId] of Object.entries({
  "opus 5.6": "opus-5-6",
  "gpt 5.4": "gpt-5-4",
  "gpt 5.4 mini": "gpt-5-4-mini",
  "gpt 5.5": "gpt-5-5",
  "gpt 5.6 luna": "gpt-5-6-luna",
  "gpt 5.6 sol": "gpt-5-6-sol",
  "gpt 5.6 terra": "gpt-5-6-terra",
  "gpt 6.3 astra": "gpt-6-3-astra",
  "astra 6.3": "gpt-6-3-astra",
  "gemini 3.1 pro": "gemini-3-1-pro",
  "gemini neon 4": "gemini-neon-4",
  "gemini 4 neon": "gemini-neon-4",
  "gemma 4 12b": "gemma-4-12b",
  hy3: "hy3",
  "mai-code-1-flash": "mai-code-1-flash",
  "mai code 2": "mai-code-2",
  "mai-code-2": "mai-code-2",
  "mai code 2 flash": "mai-code-2-flash",
  "mai-code-2-flash": "mai-code-2-flash",
  "minimax-m2-7": "minimax-m2-7",
  "minimax m2.7": "minimax-m2-7",
  "qwen3.6-27b": "qwen-3-6-27b",
  "qwen3.6 35b a3b": "qwen3.6-35b-a3b",
  "copilot fusion standard": "copilot-fusion-standard",
})) {
  MODEL_NAME_ALIASES.set(alias, MODEL_CATALOG[modelId as KnownModelId].displayName);
}

function fallbackDisplayName(modelId: string): string {
  return modelId
    .split("-")
    .map((part) => (part.length <= 3 ? part.toUpperCase() : `${part[0].toUpperCase()}${part.slice(1)}`))
    .join(" ");
}

export function isKnownModelId(modelId: string): modelId is KnownModelId {
  return Object.prototype.hasOwnProperty.call(MODEL_CATALOG, modelId);
}

export function getModelInfo(modelId: string, fallbackName?: string): ModelInfo {
  if (isKnownModelId(modelId)) return MODEL_CATALOG[modelId];

  if (process.env.NODE_ENV !== "production" && !warnedModelIds.has(modelId)) {
    warnedModelIds.add(modelId);
    console.warn(`[modelCatalog] Missing model identity for "${modelId}".`);
  }

  return {
    displayName: fallbackName || fallbackDisplayName(modelId),
    family: "Other",
    company: "Other",
    color: FALLBACK_COLOR,
  };
}

export function getModelDisplayName(modelId: string, fallbackName?: string): string {
  return getModelInfo(modelId, fallbackName).displayName;
}

export function getModelColor(modelId: string): string {
  return getModelInfo(modelId).color;
}

export function resolveModelName(name: string): string {
  return MODEL_NAME_ALIASES.get(name.trim().toLowerCase()) ?? name;
}

export function compareModelIds(a: string, b: string): number {
  const aOrder = MODEL_SORT_ORDER.get(a);
  const bOrder = MODEL_SORT_ORDER.get(b);

  if (aOrder !== undefined || bOrder !== undefined) {
    if (aOrder === undefined) return -1;
    if (bOrder === undefined) return 1;
    return aOrder - bOrder;
  }

  return collator.compare(getModelDisplayName(a), getModelDisplayName(b)) || a.localeCompare(b);
}

export function compareModels(a: { modelId: string }, b: { modelId: string }): number {
  return compareModelIds(a.modelId, b.modelId);
}
