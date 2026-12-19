/**
 * Allowlisted upstream providers. This list must stay in sync with
 * `PROVIDERS` in contract/src/logic.rs: the contract builds the URL, and
 * the user's delegation grant lists these hosts in `allowed_hosts`.
 * Adding a provider means changing both places and re-granting.
 */
export interface Provider {
  id: string;
  label: string;
  host: string;
  path: string;
  defaultModel: string;
  /** Where a user gets a key for this provider. */
  keyUrl: string;
}

export const PROVIDERS: Provider[] = [
  {
    id: "groq",
    label: "Groq",
    host: "api.groq.com",
    path: "/openai/v1/chat/completions",
    defaultModel: "llama-3.3-70b-versatile",
    keyUrl: "https://console.groq.com/keys",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    host: "openrouter.ai",
    path: "/api/v1/chat/completions",
    // Free-tier model so a fresh OpenRouter key works with zero balance.
    // Sent explicitly on every act; the deployed contract's own default
    // only applies to direct invokes that omit `model`.
    defaultModel: "nvidia/nemotron-3.5-lightning:free",
    keyUrl: "https://openrouter.ai/keys",
  },
  {
    id: "openai",
    label: "OpenAI",
    host: "api.openai.com",
    path: "/v1/chat/completions",
    defaultModel: "gpt-4o-mini",
    keyUrl: "https://platform.openai.com/api-keys",
  },
];

export const ALLOWED_HOSTS: string[] = PROVIDERS.map((p) => p.host);

export function providerById(id: string): Provider | undefined {
  return PROVIDERS.find((p) => p.id === id);
}

export function validateApiKey(key: string): string | null {
  if (key.length < 8 || key.length > 512) return "API key must be 8..512 characters";
  if (/[\s\u0000-\u001f\u007f]/.test(key)) return "API key must not contain whitespace";
  return null;
}

export function validatePrompt(prompt: string): string | null {
  const trimmed = prompt.trim();
  if (!trimmed) return "Prompt is empty";
  if (trimmed.length > 8000) return "Prompt must be at most 8000 characters";
  return null;
}
