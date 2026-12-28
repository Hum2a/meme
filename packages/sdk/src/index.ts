export const DEFAULT_BASE_URL = "https://meme.humza.website";

export interface MemeClientOptions {
  baseUrl?: string;
  apiKey?: string;
  fetchImpl?: typeof fetch;
}

export class MemeApiError extends Error {
  readonly status: number;
  readonly body: unknown;

  constructor(status: number, body: unknown, message?: string) {
    super(message ?? MemeApiError.formatMessage(status, body));
    this.name = "MemeApiError";
    this.status = status;
    this.body = body;
  }

  private static formatMessage(status: number, body: unknown): string {
    if (body && typeof body === "object") {
      const record = body as Record<string, unknown>;
      if (typeof record.error === "string") {
        return `Meme API error (${status}): ${record.error}`;
      }
      if (typeof record.message === "string") {
        return `Meme API error (${status}): ${record.message}`;
      }
    }
    if (typeof body === "string" && body.trim().length > 0) {
      return `Meme API error (${status}): ${body.trim()}`;
    }
    return `Meme API error (${status})`;
  }
}

export interface HealthResponse {
  ok: boolean;
  service: string;
  version: string;
  architecture: string;
  environment: string;
  bindings: {
    d1: boolean;
    r2: boolean;
    assets: boolean;
  };
  timestamp: string;
}

export interface MemeLayer {
  id: string;
  type?: string;
  text: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  fontSize?: number;
  color?: string;
  strokeColor?: string;
  strokeWidth?: number;
  align?: "left" | "center" | "right";
  uppercase?: boolean;
  [key: string]: unknown;
}

export interface MemeDocument {
  schemaVersion: number;
  templateId: string;
  width: number;
  height: number;
  layers: MemeLayer[];
  captionMode?: "short" | "long-lore-drop";
  captionText?: string;
  altText?: string;
  createdBy?: "human" | "agent";
  customBackgroundDataUrl?: string;
  id?: string;
  [key: string]: unknown;
}

export interface MemeTemplate {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  width: number;
  height: number;
  license?: string;
  source?: string;
  tags?: string[];
  defaultLayers: MemeLayer[];
  [key: string]: unknown;
}

export interface ListTemplatesParams {
  category?: string;
  q?: string;
}

export interface ListTemplatesResponse {
  templates: MemeTemplate[];
  total: number;
}

export interface CreateMemeResponse {
  ok: boolean;
  id: string;
  slug: string;
  url: string;
  apiUrl: string;
  imageUploadUrl: string;
  imageCdnUrl: string;
  document: MemeDocument;
}

export interface MemeSummary {
  id: string;
  slug: string;
  templateId: string;
  captionMode?: string;
  captionText?: string | null;
  createdBy?: string;
  createdAt?: number;
  imageCdnUrl: string;
}

export interface ListMemesResponse {
  memes: MemeSummary[];
  total: number;
}

export interface MemeDetailResponse {
  id: string;
  slug: string;
  templateId: string;
  document: MemeDocument;
  captionMode?: string;
  captionText?: string | null;
  imageCdnUrl: string | null;
  igDryRun?: Record<string, unknown>;
}

export interface CaptionCheckResponse {
  ok: boolean;
  flaggedTerms?: string[];
  issues?: string[];
  warnings?: string[];
  characterCount?: number;
  maxCharacters?: number;
  [key: string]: unknown;
}

export type AiGenerationKind =
  | "deterministic-caption"
  | "ai-caption"
  | "ai-image-draft"
  | "ai-image-hd";

export interface AiCostEstimateResponse {
  kind: AiGenerationKind;
  count: number;
  unitCostUsd: number;
  estimatedCostUsd: number;
  defaultCapUsd: number;
  requiresApproval: boolean;
  [key: string]: unknown;
}

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema?: Record<string, unknown>;
}

export interface ListMcpToolsResponse {
  server: string;
  protocol: string;
  tools: McpToolDefinition[];
}

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id: number;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcError {
  code: number;
  message: string;
  data?: unknown;
}

export interface JsonRpcResponse<TResult = unknown> {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: TResult;
  error?: JsonRpcError;
}

export class MemeClient {
  readonly baseUrl: string;
  private readonly apiKey?: string;
  private readonly fetchImpl: typeof fetch;
  private nextRpcId = 1;

  constructor(options: MemeClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.apiKey = options.apiKey;
    const resolvedFetch = options.fetchImpl ?? globalThis.fetch;
    if (typeof resolvedFetch !== "function") {
      throw new Error("No fetch implementation available. Pass options.fetchImpl.");
    }
    this.fetchImpl = resolvedFetch.bind(globalThis);
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    if (this.apiKey) {
      headers.set("Authorization", `Bearer ${this.apiKey}`);
    }
    if (init.body !== undefined && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      ...init,
      headers,
    });

    const body = await this.parseResponseBody(res);
    if (!res.ok) {
      throw new MemeApiError(res.status, body);
    }
    return body as T;
  }

  private async parseResponseBody(res: Response): Promise<unknown> {
    const contentType = res.headers.get("content-type") ?? "";
    if (contentType.toLowerCase().includes("json")) {
      return res.json().catch(() => null);
    }
    const text = await res.text().catch(() => "");
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }

  async health(): Promise<HealthResponse> {
    return this.request<HealthResponse>("/api/v1/health");
  }

  async listTemplates(params: ListTemplatesParams = {}): Promise<ListTemplatesResponse> {
    const search = new URLSearchParams();
    if (params.category !== undefined) {
      search.set("category", params.category);
    }
    if (params.q !== undefined) {
      search.set("q", params.q);
    }
    const qs = search.toString();
    return this.request<ListTemplatesResponse>(`/api/v1/templates${qs ? `?${qs}` : ""}`);
  }

  async getMeme(slug: string): Promise<MemeDetailResponse> {
    return this.request<MemeDetailResponse>(`/api/v1/memes/${encodeURIComponent(slug)}`);
  }

  async listMemes(limit?: number): Promise<ListMemesResponse> {
    const qs = limit !== undefined ? `?limit=${encodeURIComponent(String(limit))}` : "";
    return this.request<ListMemesResponse>(`/api/v1/memes${qs}`);
  }

  async createMeme(doc: MemeDocument): Promise<CreateMemeResponse> {
    return this.request<CreateMemeResponse>("/api/v1/memes", {
      method: "POST",
      body: JSON.stringify(doc),
    });
  }

  async checkCaption(caption: string, account?: string): Promise<CaptionCheckResponse> {
    const payload: Record<string, string> = { caption };
    if (account !== undefined) {
      payload.account = account;
    }
    return this.request<CaptionCheckResponse>("/api/v1/captions/check", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async estimateAiCost(
    kind: AiGenerationKind,
    count = 1
  ): Promise<AiCostEstimateResponse> {
    return this.request<AiCostEstimateResponse>("/api/v1/ai/estimate", {
      method: "POST",
      body: JSON.stringify({ kind, count }),
    });
  }

  async mcpCall<TResult = unknown>(
    method: string,
    params?: Record<string, unknown>
  ): Promise<JsonRpcResponse<TResult>> {
    const payload: JsonRpcRequest = {
      jsonrpc: "2.0",
      id: this.nextRpcId++,
      method,
      ...(params !== undefined ? { params } : {}),
    };
    return this.request<JsonRpcResponse<TResult>>("/api/v1/mcp", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async listMcpTools(): Promise<ListMcpToolsResponse> {
    return this.request<ListMcpToolsResponse>("/api/v1/mcp/tools");
  }
}
