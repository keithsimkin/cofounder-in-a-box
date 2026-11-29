/**
 * Sprites API gateway client.
 * Never puts provider tokens in env — only connection IDs.
 * MOCK_CONNECTORS=1 forces fixtures. Otherwise each provider is live when a
 * connection ID is set via env or discovered from gateway/list.
 */

const GATEWAY = process.env.GATEWAY_BASE || "https://api.sprites.dev/v1/gateway";
const LIST_URL = "https://api.sprites.dev/v1/gateway/list";
export const MOCK = process.env.MOCK_CONNECTORS === "1";

/** Providers we call through the Sprites gateway. */
export type GatewayProvider =
  | "github"
  | "linear"
  | "stripe"
  | "posthog"
  | "slack"
  | "slack_bot"
  | "resend"
  | "ollama"
  | "openai"
  | "openrouter"
  | "custom_api";

export type DiscoveredConnection = {
  id: string;
  provider: string;
  displayName?: string;
  gatewayBaseUrl?: string;
  name?: string;
};

export type AvailableProvider = {
  provider: string;
  displayName?: string;
  description?: string;
  setupUrl?: string;
  defaultScopes?: string[];
};

type Cache = {
  at: number;
  connections: DiscoveredConnection[];
  available: AvailableProvider[];
};

let cache: Cache | null = null;
const CACHE_MS = 30_000;

function envConnectionId(provider: GatewayProvider): string | undefined {
  const map: Record<GatewayProvider, string | undefined> = {
    github: process.env.GITHUB_CONNECTION_ID,
    linear: process.env.LINEAR_CONNECTION_ID,
    stripe: process.env.STRIPE_CONNECTION_ID,
    posthog:
      process.env.POSTHOG_CONNECTION_ID ||
      process.env.CUSTOM_API_POSTHOG_CONNECTION_ID,
    slack: process.env.SLACK_CONNECTION_ID,
    slack_bot:
      process.env.SLACK_BOT_CONNECTION_ID || process.env.SLACK_CONNECTION_ID,
    resend: process.env.RESEND_CONNECTION_ID || process.env.EMAIL_CONNECTION_ID,
    ollama: process.env.OLLAMA_CONNECTION_ID,
    openai: process.env.OPENAI_CONNECTION_ID,
    openrouter: process.env.OPENROUTER_CONNECTION_ID,
    custom_api: process.env.CUSTOM_API_CONNECTION_ID,
  };
  return map[provider]?.trim() || undefined;
}

function discoveredMatch(provider: string): DiscoveredConnection | undefined {
  if (!cache) return undefined;
  if (provider === "posthog") {
    return (
      cache.connections.find((c) => c.provider === "posthog") ||
      cache.connections.find(
        (c) =>
          c.provider === "custom_api" &&
          /posthog/i.test(`${c.name || ""} ${c.displayName || ""}`),
      )
    );
  }
  if (provider === "slack") {
    return (
      cache.connections.find((c) => c.provider === "slack_bot") ||
      cache.connections.find((c) => c.provider === "slack")
    );
  }
  if (provider === "openrouter") {
    return (
      cache.connections.find((c) => c.provider === "ollama") ||
      cache.connections.find((c) => c.provider === "openrouter") ||
      cache.connections.find((c) => c.provider === "openai")
    );
  }
  return cache.connections.find((c) => c.provider === provider);
}

export function connectionId(provider: GatewayProvider): string | undefined {
  return envConnectionId(provider) || discoveredMatch(provider)?.id;
}

/** Provider slug used in the gateway URL path. */
export function gatewayPathProvider(provider: GatewayProvider): string {
  const discovered = discoveredMatch(provider);
  if (discovered?.provider) return discovered.provider;
  if (provider === "posthog") {
    return process.env.POSTHOG_GATEWAY_PROVIDER || "custom_api";
  }
  if (provider === "slack" && (envConnectionId("slack_bot") || discoveredMatch("slack_bot"))) {
    return "slack_bot";
  }
  if (provider === "openrouter") {
    if (connectionId("ollama")) return "ollama";
    if (!envConnectionId("openrouter") && connectionId("openai")) return "openai";
  }
  return provider;
}

/** Preferred LLM provider for the cofounder planner. */
export function llmProvider(): GatewayProvider | null {
  if (isLive("ollama")) return "ollama";
  if (isLive("openrouter")) return "openrouter";
  if (isLive("openai")) return "openai";
  return null;
}

export function isLive(provider: GatewayProvider): boolean {
  if (MOCK) return false;
  return Boolean(connectionId(provider));
}

export async function refreshConnections(force = false): Promise<Cache> {
  if (!force && cache && Date.now() - cache.at < CACHE_MS) return cache;
  if (MOCK) {
    cache = { at: Date.now(), connections: [], available: [] };
    return cache;
  }
  try {
    const listRes = await fetch(LIST_URL);
    const data = (await listRes.json()) as {
      connections?: Array<Record<string, unknown>>;
      available?: Array<Record<string, unknown>>;
    };
    const connections: DiscoveredConnection[] = (data.connections || [])
      .map((c) => ({
        id: String(c.id || c.connection_id || ""),
        provider: String(c.provider || ""),
        displayName: c.display_name ? String(c.display_name) : undefined,
        gatewayBaseUrl: c.gateway_base_url
          ? String(c.gateway_base_url)
          : undefined,
        name: c.name ? String(c.name) : undefined,
      }))
      .filter((c) => c.id && c.provider);

    const available: AvailableProvider[] = (data.available || []).map((a) => ({
      provider: String(a.provider || ""),
      displayName: a.display_name ? String(a.display_name) : undefined,
      description: a.description ? String(a.description) : undefined,
      setupUrl: a.setup_url ? String(a.setup_url) : undefined,
      defaultScopes: Array.isArray(a.default_scopes)
        ? a.default_scopes.map(String)
        : undefined,
    }));

    cache = { at: Date.now(), connections, available };
    return cache;
  } catch (err) {
    console.warn("[connectors] gateway/list failed", err);
    cache = cache || { at: Date.now(), connections: [], available: [] };
    return cache;
  }
}

export function listDiscovered(): Cache {
  return cache || { at: 0, connections: [], available: [] };
}

export async function gatewayFetch(
  provider: GatewayProvider,
  apiPath: string,
  init: RequestInit = {},
): Promise<Response> {
  if (MOCK) {
    throw new Error(`gatewayFetch called in MOCK mode for ${provider}${apiPath}`);
  }
  await refreshConnections();
  const id = connectionId(provider);
  if (!id) {
    throw new Error(
      `Missing connection id for ${provider}. Create it in Sprites → Connectors and grant the cofounder Sprite access.`,
    );
  }
  const slug = gatewayPathProvider(provider);
  const url = `${GATEWAY}/${slug}/${id}${apiPath.startsWith("/") ? apiPath : `/${apiPath}`}`;
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type") && init.body) {
    headers.set("Content-Type", "application/json");
  }
  // No Authorization — gateway attaches the org credential.
  return fetch(url, { ...init, headers });
}

export async function gatewayJson<T>(
  provider: GatewayProvider,
  apiPath: string,
  init: RequestInit = {},
): Promise<T> {
  const res = await gatewayFetch(provider, apiPath, init);
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!res.ok) {
    throw new Error(
      `${provider} ${apiPath} → ${res.status}: ${typeof body === "string" ? body : JSON.stringify(body)}`,
    );
  }
  return body as T;
}

export function providerStatus(
  provider: GatewayProvider,
): "live" | "mock" | "missing" {
  if (MOCK) return "mock";
  return connectionId(provider) ? "live" : "missing";
}
