import { z } from "zod";
import {
  SaveModelConfigInputSchema,
  type ConnectionTestResult, type PublicModelConfig, type RuntimeErrorDto, type SaveModelConfigInput,
} from "@xueluo/contracts";
import type { HttpTransport, SecretStore } from "@xueluo/contracts/ports";
import { summarizeZodIssues } from "../narrative/diagnostics.js";

export type ModelSettings = Omit<PublicModelConfig, "has_api_key">;
type ModelSettingsInput = Omit<ModelSettings, "extractor_model"> & { extractor_model?: string | null };
const defaults: ModelSettings = { provider: "openai_compatible", base_url: "https://api.openai.com/v1", model: "gpt-4o-mini" };
const explanations = {
  MODEL_NOT_CONFIGURED: "请先填写模型地址、模型名和 API Key。",
  MODEL_NETWORK_ERROR: "模型服务未能完成连接，请检查地址和网络。",
  INVALID_INPUT: "请检查模型地址、模型名、超时和密钥格式。",
  INVALID_PROPOSAL: "主持提案格式或内容不符合本回合要求。",
  GENERATION_FAILED: "模型未能完成本次请求，请检查模型设置后重试。",
} as const;
type FailureCode = keyof typeof explanations;
export class ModelError extends Error {
  readonly internalReason?: string;
  constructor(readonly code: FailureCode, internalReason?: string) {
    super(code);
    Object.defineProperty(this, "internalReason", { value: internalReason, enumerable: false });
  }
  publicDetail(): RuntimeErrorDto {
    return {
      code: this.code, message: explanations[this.code],
      retryable: ["MODEL_NETWORK_ERROR", "GENERATION_FAILED", "INVALID_PROPOSAL"].includes(this.code),
      recovery: this.code === "INVALID_PROPOSAL" ? "get_turn" : "model_config",
    };
  }
}

function normalize(input: ModelSettingsInput): ModelSettings {
  const rawExtractor = typeof input.extractor_model === "string" ? input.extractor_model.trim() : undefined;
  const extractorModel = rawExtractor ? rawExtractor : undefined;
  const parsed = SaveModelConfigInputSchema.safeParse({
    provider: input.provider, base_url: input.base_url, model: input.model,
    ...(extractorModel !== undefined ? { extractor_model: extractorModel } : {}),
    timeout_seconds: input.timeout_seconds,
  });
  if (!parsed.success) throw new ModelError("INVALID_INPUT", "provider settings failed validation");
  const url = new URL(parsed.data.base_url);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash ||
      !input.model.trim() || /[\r\n\0]/.test(input.model) ||
      (extractorModel !== undefined && /[\r\n\0]/.test(extractorModel))) {
    throw new ModelError("INVALID_INPUT", "provider endpoint or model name invalid");
  }
  const { provider, model, timeout_seconds } = parsed.data;
  return { provider, base_url: url.toString().replace(/\/+$/, ""), model: model.trim(),
    ...(extractorModel !== undefined ? { extractor_model: extractorModel } : {}),
    ...(timeout_seconds !== undefined ? { timeout_seconds } : {}) };
}

function credentialId(settings: ModelSettings) {
  // Scope credentials to the exact API endpoint. Edits and unsaved tests cannot redirect an existing key.
  return "xueluo.model." + settings.provider + "." + encodeURIComponent(settings.base_url);
}

function sameEndpoint(stored: ModelSettings | null, settings: ModelSettings) {
  return stored !== null && credentialId(normalize(stored)) === credentialId(settings);
}

function route(base: string, suffix: string, version: string) {
  const url = new URL(base);
  if (url.pathname === "/") url.pathname = "/" + version;
  const root = url.toString().replace(/\/+$/, "");
  return root.endsWith("/" + suffix) ? root : root + "/" + suffix;
}

const openAiEnvelope = z.object({ choices: z.array(z.object({
  finish_reason: z.string().nullish(), message: z.object({ content: z.string().min(1) }),
})).min(1) });
const geminiEnvelope = z.object({ candidates: z.array(z.object({
  finishReason: z.string().optional(),
  content: z.object({ parts: z.array(z.object({ text: z.string().optional(), thought: z.boolean().optional() })) }),
})).min(1) });
const anthropicEnvelope = z.object({
  stop_reason: z.string().nullish(), content: z.array(z.object({ type: z.string(), text: z.string().optional() })),
});

function output(settings: ModelSettings, text: string) {
  const origin = "provider " + settings.provider;
  if (text.length > 1_000_000) throw new ModelError("GENERATION_FAILED", origin + " response exceeds size limit");
  let json: unknown;
  try { json = JSON.parse(text); }
  catch { throw new ModelError("GENERATION_FAILED", origin + " envelope JSON.parse failed"); }
  const stopError = (field: string, value: string, known: string[]) =>
    new ModelError("GENERATION_FAILED", origin + " " + field + "=" + (known.includes(value) ? value : "other"));
  try {
    if (settings.provider === "openai_compatible") {
      const first = openAiEnvelope.parse(json).choices[0]!;
      if (first.finish_reason && first.finish_reason !== "stop") {
        throw stopError("finish_reason", first.finish_reason, ["length", "content_filter", "tool_calls", "function_call"]);
      }
      return first.message.content;
    }
    if (settings.provider === "gemini") {
      const first = geminiEnvelope.parse(json).candidates[0]!;
      if (first.finishReason && first.finishReason !== "STOP") {
        throw stopError("finishReason", first.finishReason, ["MAX_TOKENS", "SAFETY", "RECITATION", "BLOCKLIST", "PROHIBITED_CONTENT",
          "SPII", "MALFORMED_FUNCTION_CALL", "OTHER"]);
      }
      const answer = first.content.parts.filter(part => !part.thought).map(part => part.text ?? "").join("");
      if (answer.trim()) return answer;
    } else {
      const body = anthropicEnvelope.parse(json);
      if (body.stop_reason && !["stop_sequence", "end_turn"].includes(body.stop_reason)) {
        throw stopError("stop_reason", body.stop_reason, ["max_tokens", "tool_use", "pause_turn", "refusal", "model_context_window_exceeded"]);
      }
      const answer = body.content.filter(part => part.type === "text").map(part => part.text ?? "").join("");
      if (answer.trim()) return answer;
    }
  } catch (error) {
    if (error instanceof ModelError) throw error;
    const detail = error instanceof z.ZodError ? summarizeZodIssues(error.issues) : "could not read envelope";
    throw new ModelError("GENERATION_FAILED", origin + " envelope: " + detail);
  }
  throw new ModelError("GENERATION_FAILED", origin + " envelope contains no answer text");
}

const unsupportedOption = /unsupported|not supported|do(?:es)? not support|unknown|unrecognized|unexpected|not (?:allowed|permitted)|cannot find|不支持|未知字段/i;
const glmWithOptionalThinking = /(?:^|\/)glm-4\.7(?:-flashx?)?$/i;
const miniMaxAnthropicHosts = new Set(["api.minimaxi.com", "api.minimax.cn", "api.minimax.io"]);
const rejectionBeforeField = /(?:unsupported|unknown|unrecognized|unexpected|do(?:es)? not support|cannot find)(?:\s+(?:request|arguments?|fields?|parameters?|param|name|options?|property|input|supplied)){0,5}[\s'"`:=]+$|(?:不支持|未知字段)[\s'"`:=]*(?:参数|字段)?[\s'"`:=]*$/i;
const rejectionAfterField = /^[\s'"`]*(?:(?:parameters?|fields?|options?)\s+)?(?:(?:is|are|was)\s+)?(?:unsupported|not (?:supported|allowed|permitted)|不支持)/i;

function rejectedOption(reason: string, option: RegExp) {
  for (const match of reason.matchAll(option)) {
    const before = reason.slice(Math.max(0, match.index - 100), match.index);
    const after = reason.slice(match.index + match[0].length);
    if (rejectionBeforeField.test(before) || rejectionAfterField.test(after)) return true;
    // Some proxies identify the rejected param separately, or report a field path for extra inputs.
    if (/"(?:param|field)"\s*:\s*"$/i.test(before) && unsupportedOption.test(reason)) return true;
    if (/"loc"\s*:\s*\[\s*"body"\s*,\s*"$/i.test(before) && /extra_forbidden|extra inputs are not permitted/i.test(reason)) return true;
  }
  return false;
}

function rejectsCachedSystem(reason: string): boolean {
  return rejectedOption(reason, /\b(?:cache_control|system\s+(?:array|blocks?))\b/gi) ||
    /\bsystem\b[^\r\n;]{0,90}\b(?:must be (?:a )?string|expected (?:a )?string|should be (?:a )?valid string)\b/i.test(reason) ||
    (/"loc"\s*:\s*\[\s*"body"\s*,\s*"system"\s*\]/i.test(reason) && /"type"\s*:\s*"string_type"/i.test(reason));
}

export function createModelService(http: HttpTransport, secrets: SecretStore, defaultTimeoutMs = 45_000) {
  if (!Number.isFinite(defaultTimeoutMs) || defaultTimeoutMs <= 0) throw new ModelError("INVALID_INPUT", "provider timeout setting invalid");
  const plainJsonOnly = new Set<string>();
  const defaultThinkingOnly = new Set<string>();
  const plainSystemOnly = new Set<string>();

  async function ask(
    settings: ModelSettings, key: string | null, system: string, user: string, tokenLimit: number, signal?: AbortSignal,
    format: "text" | "json" = "text",
  ) {
    if (!key) throw new ModelError("MODEL_NOT_CONFIGURED", "provider credential missing");
    if (/[\r\n\0]/.test(key)) throw new ModelError("INVALID_INPUT", "provider credential format invalid");
    const { provider, base_url, model } = settings;
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    let url: string;
    let body: object;
    let jsonOption: object | undefined;
    const capability = JSON.stringify([provider, base_url, model]);
    if (provider === "gemini") {
      const modelId = model.replace(/^models\//, "");
      if (!modelId || !/^[A-Za-z0-9._:-]+$/.test(modelId)) throw new ModelError("INVALID_INPUT", "provider gemini model identifier invalid");
      headers["x-goog-api-key"] = key;
      url = route(base_url, "models/" + encodeURIComponent(modelId) + ":generateContent", "v1beta");
      body = { systemInstruction: { parts: [{ text: system }] }, contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: { maxOutputTokens: tokenLimit } };
      jsonOption = { generationConfig: { maxOutputTokens: tokenLimit, responseMimeType: "application/json" } };
    } else if (provider === "anthropic") {
      headers["x-api-key"] = key;
      headers["anthropic-version"] = "2023-06-01";
      url = route(base_url, "messages", "v1");
      // M4 always thinks. Its default effort is max and can spend the entire output budget before producing JSON.
      const tuneEffort = format === "json" && /^minimax-m4$/i.test(model) &&
        miniMaxAnthropicHosts.has(new URL(base_url).hostname);
      body = { model, max_tokens: tokenLimit, system, messages: [{ role: "user", content: user }],
        ...(tuneEffort ? { output_config: { effort: "low" } } : {}) };
    } else {
      headers.Authorization = "Bearer " + key;
      url = route(base_url, "chat/completions", "v1");
      body = { model, max_tokens: tokenLimit, stream: false, messages: [{ role: "system", content: system }, { role: "user", content: user }] };
      jsonOption = { response_format: { type: "json_object" } };
    }
    let requestJson = format === "json" && jsonOption !== undefined && !plainJsonOnly.has(capability);
    let disableThinking = format === "json" && provider === "openai_compatible" &&
      glmWithOptionalThinking.test(model) && !defaultThinkingOnly.has(capability);
    let cacheSystem = provider === "anthropic" && system.length >= 2048 && !plainSystemOnly.has(capability);
    const timeoutMs = settings.timeout_seconds === undefined ? defaultTimeoutMs : settings.timeout_seconds * 1000;
    const controller = new AbortController();
    const cancel = () => controller.abort();
    signal?.addEventListener("abort", cancel, { once: true });
    const timer = setTimeout(cancel, timeoutMs);
    try {
      if (signal?.aborted) throw new ModelError("GENERATION_FAILED", "provider request cancelled");
      const interruption = () => signal?.aborted
        ? new ModelError("GENERATION_FAILED", "provider request cancelled")
        : new ModelError("MODEL_NETWORK_ERROR", "provider request timed out");
      // Some native transports cannot cancel an in-flight request. Drop late responses in either case.
      const interrupted = new Promise<never>((_, reject) => {
        controller.signal.addEventListener("abort", () => reject(interruption()), { once: true });
      });
      const send = () => {
        if (controller.signal.aborted) throw interruption();
        const payload = { ...body, ...(requestJson ? jsonOption : {}),
          ...(disableThinking ? { thinking: { type: "disabled" } } : {}),
          ...(cacheSystem ? { system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }] } : {}) };
        return Promise.race([
          http.request({ url, method: "POST", headers, body: JSON.stringify(payload), timeoutMs, signal: controller.signal }), interrupted,
        ]);
      };
      let result = await send();
      // Each retry removes an option explicitly rejected by the provider, within the same timeout budget.
      while (result.status === 400 || result.status === 422) {
        const reason = result.text.slice(0, 8192).replace(/\\"/g, '"');
        const jsonField = provider === "gemini" ? /\bresponse_?mime_?type\b/gi : /\b(?:response_format|json_object)\b/gi;
        const rejectedJson = requestJson && rejectedOption(reason, jsonField);
        const rejectedThinking = disableThinking && rejectedOption(reason, /\bthinking(?:\.type)?\b/gi);
        const rejectedSystem = cacheSystem && rejectsCachedSystem(reason);
        if (!rejectedJson && !rejectedThinking && !rejectedSystem) break;
        if (rejectedJson) {
          plainJsonOnly.add(capability);
          requestJson = false;
        }
        if (rejectedThinking) {
          defaultThinkingOnly.add(capability);
          disableThinking = false;
        }
        if (rejectedSystem) {
          plainSystemOnly.add(capability);
          cacheSystem = false;
        }
        result = await send();
      }
      if (result.status < 200 || result.status >= 300) {
        const status = Number.isInteger(result.status) && result.status >= 100 && result.status <= 599 ? result.status : "invalid";
        throw new ModelError("GENERATION_FAILED", "provider " + provider + " HTTP status=" + status);
      }
      const answer = output(settings, result.text);
      if (key.length >= 8 && answer.includes(key)) throw new ModelError("GENERATION_FAILED", "provider answer matched configured credential");
      return answer;
    } catch (error) {
      throw error instanceof ModelError ? error : new ModelError("MODEL_NETWORK_ERROR", "provider transport failed");
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
    }
  }

  function userInput(input: SaveModelConfigInput, previous: ModelSettings | null) {
    const result = SaveModelConfigInputSchema.safeParse(input);
    if (!result.success || (input.api_key != null && (!input.api_key.trim() || /[\r\n\0]/.test(input.api_key)))) throw new ModelError("INVALID_INPUT");
    const extractor_model = input.extractor_model === undefined
      ? previous?.extractor_model
      : input.extractor_model === null || !input.extractor_model.trim()
        ? undefined
        : input.extractor_model.trim();
    return normalize({
      provider: input.provider,
      base_url: input.base_url,
      model: input.model,
      ...(extractor_model !== undefined ? { extractor_model } : {}),
      timeout_seconds: input.timeout_seconds ?? previous?.timeout_seconds,
    });
  }
  async function readKey(settings: ModelSettings) {
    try { return await secrets.get(credentialId(settings)); }
    catch { throw new ModelError("MODEL_NOT_CONFIGURED", "provider credential store unavailable"); }
  }
  return {
    async getPublic(stored: ModelSettingsInput | null): Promise<PublicModelConfig> {
      const settings = normalize(stored ?? defaults);
      return { ...settings, has_api_key: stored !== null && !!await readKey(settings) };
    },
    async save(input: SaveModelConfigInput, previous: ModelSettingsInput | null): Promise<PublicModelConfig> {
      const settings = userInput(input, previous ? normalize(previous) : null);
      const id = credentialId(settings);
      try {
        if (input.api_key === null || (input.api_key === undefined && !sameEndpoint(previous ? normalize(previous) : null, settings))) await secrets.delete(id);
        else if (input.api_key !== undefined) await secrets.set(id, input.api_key);
      } catch { throw new ModelError("MODEL_NOT_CONFIGURED"); }
      return { ...settings, has_api_key: !!await readKey(settings) };
    },
    async test(stored: ModelSettingsInput | null, override?: SaveModelConfigInput): Promise<ConnectionTestResult> {
      try {
        if (!stored && !override) throw new ModelError("MODEL_NOT_CONFIGURED");
        const prevNormalized = stored ? normalize(stored) : null;
        const settings = override ? userInput(override, prevNormalized) : prevNormalized!;
        const key = override?.api_key === undefined
          ? (sameEndpoint(prevNormalized, settings) ? await readKey(settings) : null)
          : override.api_key;
        await ask(settings, key, "只回复 OK。", "连接测试", 256);
        return { ok: true };
      } catch (error) {
        return { ok: false, error: (error instanceof ModelError ? error : new ModelError("GENERATION_FAILED")).publicDetail() };
      }
    },
    async generate(
      stored: ModelSettingsInput | null,
      system: string,
      user: string,
      signal?: AbortSignal,
      format: "text" | "json" = "text",
      role: "writer" | "extractor" = "writer",
    ) {
      if (!stored) throw new ModelError("MODEL_NOT_CONFIGURED", "provider settings missing");
      const settings = normalize(stored);
      const effective = role === "extractor" && settings.extractor_model
        ? { ...settings, model: settings.extractor_model }
        : settings;
      return ask(effective, await readKey(settings), system, user, 4096, signal, format);
    },
  };
}

export type ModelService = ReturnType<typeof createModelService>;
