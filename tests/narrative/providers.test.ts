import { expect, it, describe, vi } from "vitest";
import type { HttpRequest, HttpTransport, SecretStore } from "@xueluo/contracts/ports";
import { PublicModelConfigSchema, SaveModelConfigInputSchema } from "@xueluo/contracts";
import type { ModelProvider, SaveModelConfigInput } from "@xueluo/contracts";
import type { StoryContext } from "@xueluo/contracts/internal";
import { createGameRuntime } from "@xueluo/engine";
import { internalFixtures } from "../../packages/contracts/src/fixtures/internal.js";
import { createModelNarrator, validateProposal } from "../../packages/engine/src/narrative/index.js";
import { summarizeZodIssues } from "../../packages/engine/src/narrative/diagnostics.js";
import { InvalidProposal } from "../../packages/engine/src/domain/narrative.js";
import { createModelService, ModelError } from "../../packages/engine/src/providers/index.js";
import { createStoryIndex, manualPath } from "../../packages/engine/src/retrieval/index.js";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { deferred, expectPromptRepair, storySource } from "../support/game.js";
import { createSqliteSandbox } from "../support/sqlite-sandbox.js";

function secretStore(): SecretStore {
  const values = new Map<string,string>();
  return { get: async k => values.get(k) ?? null, set: async (k,v) => { values.set(k,v); }, delete: async k => { values.delete(k); } };
}
function config(provider: ModelProvider): SaveModelConfigInput {
  return { provider, base_url:"https://example.test", model:"example-model", api_key:"sample-local-test-credential" };
}
const envelopes = {
  openai_compatible: (text:string) => ({ choices:[{ finish_reason:"stop", message:{ content:text } }] }),
  gemini: (text:string) => ({ candidates:[{ finishReason:"STOP", content:{ parts:[{ thought:true, text:"private" },{ text }] } }] }),
  anthropic: (text:string) => ({ stop_reason:"end_turn", content:[{ type:"thinking", thinking:"private" },{ type:"text", text }] }),
};
function transport(body: unknown, status = 200) {
  return { request: vi.fn(async (_req: HttpRequest) => ({ status, headers:{}, text:JSON.stringify(body) })) };
}
describe("BYOK requests over the injected local transport", () => {
  it.each([
    ["openai_compatible","/v1/chat/completions","Authorization"],
    ["gemini","/v1beta/models/example-model:generateContent","x-goog-api-key"],
    ["anthropic","/v1/messages","x-api-key"],
  ] as const)("forms a %s request, tests before saving and returns redacted settings", async (provider, path, header) => {
    const http = transport(envelopes[provider]("OK"));
    const service = createModelService(http,secretStore());
    const input = config(provider);
    expect(await service.test(null,input)).toEqual({ok:true});
    expect((await service.getPublic(input)).has_api_key).toBe(false);
    const saved = await service.save(input,null);
    expect(saved.has_api_key).toBe(true);
    expect(JSON.stringify(saved)).not.toContain(input.api_key!);
    expect(await service.generate(saved,"SYSTEM","CURRENT TURN")).toBe("OK");
    const req = http.request.mock.lastCall![0];
    expect(req.headers[header]).toContain(input.api_key);
    expect(req.url).toBe(input.base_url+path);
    expect(req.body).toContain("CURRENT TURN");
    expect(req.url+req.body).not.toContain(input.api_key!);
  });
  it("fails closed on foreign endpoints, credential-bearing URLs and explicitly cleared keys", async () => {
    const http = transport(envelopes.openai_compatible("OK"));
    const service = createModelService(http,secretStore());
    const input = config("openai_compatible");
    const saved = await service.save(input,null);
    expect(await service.test(saved,{ ...input,base_url:"https://unrelated.test",api_key:undefined })).toMatchObject({ok:false,error:{code:"MODEL_NOT_CONFIGURED"}});
    await expect(service.save({...input,base_url:"https://example.test/v1?key=unsafe"},saved)).rejects.toThrow("INVALID_INPUT");
    expect((await service.save({...input,api_key:null},saved)).has_api_key).toBe(false);
    expect(http.request).not.toHaveBeenCalled();
  });
  it("maps transport hangs, abort, echoed secrets and upstream errors to bounded safe results", async () => {
    const input = config("anthropic");
    const hanging: HttpTransport = { request: () => new Promise(() => {}) };
    const service = createModelService(hanging,secretStore(),10);
    const saved = await service.save(input,null);
    expect(await service.test(saved)).toMatchObject({ok:false,error:{code:"MODEL_NETWORK_ERROR"}});
    const signal = new AbortController();
    const request = service.generate(saved,"s","u",signal.signal);
    signal.abort();
    await expect(request).rejects.toThrow("GENERATION_FAILED");
    const failure = await createModelService(transport(input.api_key,403),secretStore()).test(null,input);
    expect(JSON.stringify(failure)).not.toContain(input.api_key!);
    const echo = await createModelService(transport(envelopes.anthropic(input.api_key!)),secretStore()).test(null,input);
    expect(echo).toMatchObject({ok:false});
  });
  it("rejects a response marked truncated by the provider", async () => {
    const input = config("openai_compatible");
    const capped = transport({choices:[{ finish_reason:"length", message:{ content:"{}" } }]});
    expect(await createModelService(capped,secretStore()).test(null,input)).toMatchObject({ok:false,error:{code:"GENERATION_FAILED"}});
  });
  it("marks only long Anthropic systems as ephemeral without changing the original text", async () => {
    const http = transport(envelopes.anthropic("OK"));
    const service = createModelService(http, secretStore());
    const settings = await service.save(config("anthropic"), null);
    const short = "甲".repeat(2047);
    const long = short + "乙";
    await service.test(settings);
    await service.generate(settings, short, "两个请求的用户文本相同");
    await service.generate(settings, long, "两个请求的用户文本相同");
    const [probe, small, large] = http.request.mock.calls.map(([req]) => JSON.parse(req.body!));
    expect(probe.system).toBe("只回复 OK。");
    expect(small.system).toBe(short);
    expect(large.system).toEqual([{ type: "text", text: long, cache_control: { type: "ephemeral" } }]);
    expect(large.messages).toEqual(small.messages);
  });
  it.each([
    [400, { error: { message: "Unknown field: cache_control" } }],
    [400, { error: { message: "Invalid type for 'system': expected a string, but got an array." } }],
    [422, { detail: [{ type: "string_type", loc: ["body", "system"], msg: "Input should be a valid string" }] }],
  ])("retries once for a %i proxy rejecting Anthropic prompt caching, then remembers by endpoint and model", async (status, body) => {
    const ok = { status: 200, headers: {}, text: JSON.stringify(envelopes.anthropic("OK")) };
    const http = { request: vi.fn(async (_req: HttpRequest) => ok)
      .mockResolvedValueOnce({ status, headers: {}, text: JSON.stringify(body) }) };
    const service = createModelService(http, secretStore());
    const input = config("anthropic");
    const settings = await service.save(input, null);
    const system = "稳定原稿".repeat(800);
    await expect(service.generate(settings, system, "首次")).resolves.toBe("OK");
    await expect(service.generate(settings, system, "再次")).resolves.toBe("OK");
    const other = await service.save({ ...input, model: "other-model" }, settings);
    await expect(service.generate(other, system, "另一模型")).resolves.toBe("OK");
    const requests = http.request.mock.calls.map(([req]) => JSON.parse(req.body!));
    expect(requests.map(req => Array.isArray(req.system))).toEqual([true, false, false, true]);
    expect(requests[1]).toEqual({ ...requests[0], system });
  });
  it.each([400, 429] as const)("does not retry a %i failure unrelated to Anthropic system format", async status => {
    const http = transport({ error: { message: "Invalid model or quota" } }, status);
    const service = createModelService(http, secretStore());
    const settings = await service.save(config("anthropic"), null);
    await expect(service.generate(settings, "甲".repeat(2048), "问题")).rejects.toMatchObject({ code: "GENERATION_FAILED" });
    expect(http.request).toHaveBeenCalledTimes(1);
  });
  it.each([
    ["openai_compatible", { choices: [{ finish_reason: "length", message: { content: "private model output" } }] }, "finish_reason=length"],
    ["gemini", { candidates: [{ finishReason: "UPSTREAM_PRIVATE_STOP", content: { parts: [] } }] }, "finishReason=other"],
    ["anthropic", { stop_reason: "max_tokens", content: [] }, "stop_reason=max_tokens"],
    ["openai_compatible", { choices: [{ message: { content: { private_field: "private model output" } } }] }, "$.choices[0].message.content=invalid_type"],
  ] as const)("keeps %s envelope diagnostics internal and bounded", async (provider,body,cause) => {
    const http = transport(body);
    const service = createModelService(http,secretStore());
    const settings = await service.save(config(provider),null);
    const error = await service.generate(settings,"s","u").catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(ModelError);
    if (!(error instanceof ModelError)) throw new Error("Missing provider error");
    expect(error.message).toBe("GENERATION_FAILED");
    expect(error.internalReason).toContain(cause);
    expect(error.internalReason).not.toMatch(/UPSTREAM_PRIVATE_STOP|private model output|private_field/);
    expect(JSON.stringify(error)).not.toContain("internalReason");
    expect(JSON.stringify(error.publicDetail())).not.toContain(cause);
  });
  it.each(["openai_compatible","gemini","anthropic"] as const)("requests provider JSON mode only for %s narrative calls", async provider => {
    const http = transport(envelopes[provider]("OK"));
    const service = createModelService(http, secretStore());
    const input = config(provider);
    const settings = await service.save(input,null);
    await service.test(settings);
    await service.generate(settings,"主持 JSON","测试",undefined,"json");
    const [probe, generation] = http.request.mock.calls.map(([req]) => JSON.parse(req.body!));
    expect(probe.response_format ?? probe.generationConfig?.responseMimeType).toBeUndefined();
    if (provider === "openai_compatible") expect(generation.response_format).toEqual({ type:"json_object" });
    else if (provider === "gemini") expect(generation.generationConfig.responseMimeType).toBe("application/json");
    else expect(generation.response_format ?? generation.generationConfig).toBeUndefined();
  });
  it.each([
    ["anthropic", "https://api.minimaxi.com/anthropic/v1", "MiniMax-M4", true],
    ["anthropic", "https://api.minimax.cn/anthropic/v1", "MiniMax-M4", true],
    ["anthropic", "https://api.minimax.io/anthropic/v1", "claude-example", false],
    ["anthropic", "https://example.test", "MiniMax-M4", false],
    ["openai_compatible", "https://api.minimaxi.com/v1", "MiniMax-M4", false],
  ] as const)("scopes M4 effort to native Anthropic model calls (%s, %s, %s)", async (provider, base_url, model, tuned) => {
    const http = transport(envelopes[provider]("OK"));
    const service = createModelService(http, secretStore());
    const settings = await service.save({ ...config(provider), base_url, model }, null);
    await service.test(settings);
    await service.generate(settings, "正文", "玩家输入", undefined, "json", "writer");
    await service.generate(settings, "提取", "正文", undefined, "json", "extractor");
    const [probe, ...storyCalls] = http.request.mock.calls.map(([req]) => JSON.parse(req.body!));
    expect(probe.output_config).toBeUndefined();
    for (const storyCall of storyCalls) {
      expect(storyCall.output_config).toEqual(tuned ? { effort: "low" } : undefined);
      expect(storyCall.max_tokens).toBe(4096);
      expect(storyCall.thinking).toBeUndefined();
    }
  });
  it.each([
    ["openai_compatible","response_format","Unsupported parameter: response_format."],
    ["gemini","responseMimeType",'Unknown name "responseMimeType" at generation_config.'],
  ] as const)("falls back once for a %s proxy rejecting the JSON option", async (provider, option, reason) => {
    const http = transport(envelopes[provider]("{}"));
    http.request.mockResolvedValueOnce({status:400,headers:{},text:JSON.stringify({error:{message:reason}})});
    const service = createModelService(http,secretStore());
    const settings = await service.save(config(provider),null);
    const generate = () => service.generate(settings,"JSON","故事",undefined,"json");
    await expect(generate()).resolves.toBe("{}");
    await expect(generate()).resolves.toBe("{}");
    expect(http.request.mock.calls.map(([req]) => req.body?.includes(option))).toEqual([true,false,false]);
    expect(http.request.mock.calls[0]![0].url).toBe(http.request.mock.calls[1]![0].url);
  });
  it.each([
    [401,"response_format is unsupported"],[429,"response_format is unsupported"],[500,"response_format is unsupported"],
    [400,"Unknown model id"],[422,"Prompt exceeded maximum length"],
  ] as const)("does not retry unrelated provider failure %i %s", async (status, message) => {
    const http = transport({error:{message}},status);
    const service = createModelService(http,secretStore());
    const settings = await service.save(config("openai_compatible"),null);
    await expect(service.generate(settings,"JSON","故事",undefined,"json")).rejects.toMatchObject({code:"GENERATION_FAILED"});
    expect(http.request).toHaveBeenCalledTimes(1);
  });

  it.each(["glm-4.7", "z-ai/glm-4.7-flash", "glm-4.7-flashx"])("uses fast JSON generation for %s", async model => {
    const http = transport(envelopes.openai_compatible("{}"));
    const service = createModelService(http,secretStore());
    const settings = await service.save({...config("openai_compatible"),model},null);
    await service.test(settings);
    await service.generate(settings,"主持 JSON","本轮剧情",undefined,"json");
    const [probe, generation] = http.request.mock.calls.map(([req]) => JSON.parse(req.body!));
    expect(probe.thinking).toBeUndefined();
    expect(generation.thinking).toEqual({type:"disabled"});
    expect(generation.response_format).toEqual({type:"json_object"});
  });

  it("caches each rejected optional capability separately for the same endpoint and model", async () => {
    const http = transport(envelopes.openai_compatible("{}"));
    http.request
      .mockResolvedValueOnce({status:422,headers:{},text:JSON.stringify({detail:[{
        type:"extra_forbidden",loc:["body","thinking"],msg:"Extra inputs are not permitted. Use response_format for output.",
      }]})})
      .mockResolvedValueOnce({status:400,headers:{},text:JSON.stringify({error:{message:"Unknown parameter: response_format"}})});
    const service = createModelService(http,secretStore());
    const input = {...config("openai_compatible"), model:"glm-4.7"};
    const first = await service.save(input,null);
    const otherModel = await service.save({...input,model:"glm-4.7-flash"},first);
    const otherEndpoint = await service.save({...input,base_url:"https://other.example.test/v1"},first);
    for (const settings of [first,first,otherModel,otherEndpoint]) {
      await expect(service.generate(settings,"JSON","故事",undefined,"json")).resolves.toBe("{}");
    }
    expect(http.request.mock.calls.map(([req]) => {
      const payload = JSON.parse(req.body!);
      return [payload.thinking?.type ?? null,payload.response_format?.type ?? null];
    })).toEqual([
      ["disabled","json_object"], [null,"json_object"], [null,null], [null,null],
      ["disabled","json_object"], ["disabled","json_object"],
    ]);
  });

  it.each([
    [429,"Unknown parameter: thinking"],
    [400,"Unknown model name. The thinking parameter accepts an object."],
  ])("does not downgrade thinking for unrelated HTTP %i errors", async (status, message) => {
    const http = transport({error:{message}},status);
    const service = createModelService(http,secretStore());
    const settings = await service.save({...config("openai_compatible"),model:"glm-4.7"},null);
    await expect(service.generate(settings,"JSON","故事",undefined,"json")).rejects.toMatchObject({code:"GENERATION_FAILED"});
    expect(http.request).toHaveBeenCalledTimes(1);
  });

  it("keeps optional capability negotiation inside the configured timeout", async () => {
    vi.useFakeTimers();
    try {
      const request = vi.fn<HttpTransport["request"]>(() => new Promise(() => {}));
      const http: HttpTransport = { request };
      request.mockImplementationOnce(async () => {
        await new Promise<void>(resolve => setTimeout(resolve,14_000));
        return {status:422,headers:{},text:'{"error":"thinking is not supported"}'};
      });
      const service = createModelService(http,secretStore());
      const settings = await service.save({...config("openai_compatible"),model:"glm-4.7",timeout_seconds:15},null);
      const result = expect(service.generate(settings,"JSON","故事",undefined,"json")).rejects.toMatchObject({code:"MODEL_NETWORK_ERROR"});
      await vi.advanceTimersByTimeAsync(14_000);
      expect(request).toHaveBeenCalledTimes(2);
      expect(request.mock.lastCall![0].signal?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1_000);
      await result;
      expect(request.mock.lastCall![0].signal?.aborted).toBe(true);
    } finally { vi.useRealTimers(); }
  });

  it("persists the timeout over SQLite reopen, applies it to requests and retains legacy defaults", async () => {
    const sqlite = await createSqliteSandbox();
    try {
      const http = transport(envelopes.openai_compatible("OK"));
      const shared = { http, secrets:secretStore(), storySource };
      const first = await createGameRuntime({...shared,sqlite:sqlite.open()});
      const input = config("openai_compatible");
      const legacy = await first.saveModelConfig(input);
      expect(legacy.timeout_seconds).toBeUndefined();
      expect(await first.testModelConnection()).toEqual({ok:true});
      const saved = await first.saveModelConfig({...input,api_key:undefined,timeout_seconds:75});
      expect(PublicModelConfigSchema.parse(saved).timeout_seconds).toBe(75);
      expect(saved.has_api_key).toBe(true);

      const reopened = await createGameRuntime({...shared,sqlite:sqlite.open()});
      expect(await reopened.getModelConfig()).toEqual(saved);
      expect(await reopened.saveModelConfig({...input,api_key:undefined})).toEqual(saved);
      expect(await reopened.testModelConnection({...input,api_key:undefined,timeout_seconds:15})).toEqual({ok:true});
      expect(await reopened.testModelConnection()).toEqual({ok:true});
      const provider = createModelService(http,shared.secrets);
      await provider.generate(saved,"JSON","故事",undefined,"json");
      expect(http.request.mock.calls.map(([request]) => request.timeoutMs)).toEqual([45_000,15_000,75_000,75_000]);
    } finally { await sqlite.dispose(); }
  });

  it.each([14,180.1,181,"60"])("rejects invalid timeout %s before contacting a provider", async timeout_seconds => {
    const input = {...config("openai_compatible"),timeout_seconds};
    expect(SaveModelConfigInputSchema.safeParse(input).success).toBe(false);
    const http = transport(envelopes.openai_compatible("OK"));
    const service = createModelService(http,secretStore());
    expect(await service.test(null,input as SaveModelConfigInput)).toMatchObject({ok:false,error:{code:"INVALID_INPUT"}});
    expect(http.request).not.toHaveBeenCalled();
  });
});

describe("model proposal parsing", () => {
  const sourced = { ...internalFixtures.S01.proposals[0]!, sources: [manualPath + "#第三段 偷听教学"] };
  const { blocks, ...fields } = sourced;
  const writerJson = JSON.stringify({ blocks });
  const json = JSON.stringify(fields);
  const ctx: StoryContext = { story_version: "v20.0", campaign_id: "c", branch_id: "b", turn_id: "t", generation_attempt_id: "a",
    state_version: 0, session_revision: 0, command: internalFixtures.S01.commands[0]!, state: internalFixtures.S01.initial_state, history: [] };
  const index = createStoryIndex({ readText: path => readFile(resolve("哀鸿·雪落无声_v20.0", path), "utf8") });

  function response(content: string) {
    return { status: 200, headers: {}, text: JSON.stringify(envelopes.openai_compatible(content)) };
  }
  function replies(first: string, ...rest: string[]) {
    const answers = [first, ...rest];
    const http = transport(envelopes.openai_compatible(answers.pop()!));
    for (const answer of answers) http.request.mockResolvedValueOnce(response(answer));
    return http;
  }
  function outboundMessages(http: ReturnType<typeof transport>) {
    return http.request.mock.calls.map(([req]) => JSON.parse(req.body!).messages as Array<{ content: string }>);
  }
  function stage(messages: Array<{ content: string }>) {
    return messages[0]!.content.match(/^【[^】]+】/u)?.[0];
  }

  it.each(["{", '{"events":"wrong shape","response_point":{"type":"free_action"}}'])("repairs one invalid form in the same task without rewriting blocks: %s", async invalid => {
    const http = replies(writerJson, invalid, json);
    const service = createModelService(http,secretStore());
    const stored = await service.save(config("openai_compatible"),null);
    const getSettings = vi.fn(async () => stored);
    const trace = vi.fn();
    const failed = vi.fn(async (_context: StoryContext, _reason: string) => {});
    const narrator = createModelNarrator(service,index,getSettings,trace,failed);
    await expect(narrator.propose(ctx)).resolves.toEqual(sourced);
    expect(getSettings).toHaveBeenCalledTimes(1);
    expect(trace).toHaveBeenCalledTimes(1);
    expect(failed).toHaveBeenCalledTimes(1);
    expect(failed.mock.calls[0]![0]).toBe(ctx);
    expect(failed.mock.calls[0]![1]).toContain(invalid === "{" ? "proposal JSON.parse:" : "$.events=invalid_type");
    expect(trace.mock.calls[0]![0]).toMatchObject({generation_attempt_id:ctx.generation_attempt_id});
    expect(http.request).toHaveBeenCalledTimes(3);
    const [writer, first, retry] = outboundMessages(http);
    expect([writer!, first!, retry!].map(stage)).toEqual(["【正文生成】", "【协议提取】", "【协议提取】"]);
    expect(JSON.parse(first![1]!.content).blocks).toEqual(blocks);
    expectPromptRepair(first![1]!.content, retry![1]!.content);
    expect(retry![0]!.content).toBe(first![0]!.content);
  });

  it("rejects blocks added by the extractor and retries with the same writer text", async () => {
    const changed = "这一句来自填表回复，不能覆盖作者正文。";
    const http = replies(writerJson, JSON.stringify({ ...fields,
      blocks: [{ kind: "narration", text: changed }],
    }), json);
    const service = createModelService(http, secretStore());
    const settings = await service.save(config("openai_compatible"), null);
    const record = vi.fn(async () => {});
    const narrator = createModelNarrator(service, index, async () => settings, undefined, record);
    await expect(narrator.propose(ctx)).resolves.toEqual(sourced);
    const outbound = outboundMessages(http);
    expect(outbound.map(stage)).toEqual(["【正文生成】", "【协议提取】", "【协议提取】"]);
    expectPromptRepair(outbound[1]![1]!.content, outbound[2]![1]!.content);
    expect(JSON.stringify(outbound)).not.toContain(changed);
    expect(record).toHaveBeenCalledWith(ctx, expect.stringContaining("attempts to replace blocks"));
  });
  it("retains three failures and stops after two repairs even when the diagnostics sink fails", async () => {
    const http = replies(writerJson, "private raw response", JSON.stringify({ ...fields, events: 0 }));
    const service = createModelService(http,secretStore());
    const settings = await service.save(config("openai_compatible"),null);
    const failed = vi.fn(async (_context: StoryContext, _reason: string) => { throw new Error("unavailable sink"); });
    const result = createModelNarrator(service,index,async () => settings,undefined,failed).propose(ctx);
    await expect(result).rejects.toMatchObject({code:"INVALID_PROPOSAL",message:"INVALID_PROPOSAL",
      internalReason:expect.stringContaining("$.events=invalid_type")});
    expect(failed).toHaveBeenCalledTimes(2);
    expect(failed.mock.calls[0]![1]).toContain("proposal JSON.parse:");
    expect(failed.mock.calls[0]![1]).not.toContain("private raw response");
    expect(failed.mock.calls[1]![1]).toContain("$.events=invalid_type");
    expect(http.request).toHaveBeenCalledTimes(4);
    expect(outboundMessages(http).map(stage)).toEqual(["【正文生成】", "【协议提取】", "【协议提取】", "【协议提取】"]);
  });
  it.each([
    ["short key shaped like a source", "R4", "unknown or unloaded", "named_id"],
    ["unknown free text", "private-topic/api_key=secret-value\n", "unknown or unloaded", "other"],
    ["ambiguous loaded sources", "00§5.1", "ambiguous", "numbered"],
  ])("identifies %s by position, match count and digest without disclosing the value", async (_case,ref,issue,shape) => {
    const http = replies(writerJson, JSON.stringify({ ...fields, sources:[sourced.sources[0],ref] }));
    const service = createModelService(http,secretStore());
    const settings = await service.save({...config("openai_compatible"),api_key:"R4"},null);
    const failed = vi.fn(async () => {});
    const result = await createModelNarrator(service,index,async () => settings,undefined,failed).propose(ctx).catch((e:unknown) => e);
    expect(result).toBeInstanceOf(ModelError);
    if (!(result instanceof ModelError)) throw new Error("Missing narrative error");
    expect(result.internalReason).toContain("proposal sources[1] " + issue + " matches=" + (issue === "ambiguous" ? 2 : 0));
    expect(result.internalReason).toContain("shape=" + shape);
    expect(result.internalReason).toMatch(/sha256=[a-f0-9]{16}$/);
    expect(result.internalReason).not.toContain(ref!.trim());
    expect(failed).toHaveBeenCalledTimes(2);
    expect(http.request).toHaveBeenCalledTimes(4);
    if (shape === "other") for (const [req] of http.request.mock.calls) expect(req.body).not.toContain("secret-value");
  });
  it("redacts unknown Zod paths and arbitrary issue messages while preserving schema positions", () => {
    const summary = summarizeZodIssues([{code:"custom",path:["events",3,"forged-secret-key"],message:"private issue data"}]);
    expect(summary).toBe("$.events[3].[field]=custom");
    const result = () => validateProposal({...sourced,blocks:[{kind:"narration",text:"secret",super_secret_key:"private"}]},ctx);
    expect(result).toThrow(expect.objectContaining({message:"INVALID_PROPOSAL", internalReason: "proposal unexpected fields: $.blocks[0]=unrecognized_keys"}));
  });
  it("preserves distinct reasons for speaker ownership and hidden identity", () => {
    const base = { ...sourced, decision:undefined };
    expect(() => validateProposal({...base,blocks:[{kind:"narration",speaker:"player",text:"密文"}]},ctx))
      .toThrow(expect.objectContaining({internalReason:"proposal blocks[0].speaker speaks for player"}));
    const hidden: StoryContext = {...ctx,state:{ ...ctx.state, identity_known:false,visibility:"unknown_voice" }};
    expect(() => validateProposal({...base,blocks:[{kind:"narration",text:"林姑娘在门后。"}]},hidden))
      .toThrow(expect.objectContaining({internalReason:"proposal block reveals unknown speaker identity"}));
  });
  it("keeps a locked roll through capability fallback and format repair", async () => {
    const resolved = { ...internalFixtures.S01.proposals[1], sources:[] };
    const { blocks: resolvedBlocks, ...resolvedFields } = resolved;
    const http = transport(envelopes.openai_compatible(JSON.stringify(resolvedFields)));
    http.request
      .mockResolvedValueOnce({status:422,headers:{},text:'{"error":"unsupported response_format"}'})
      .mockResolvedValueOnce(response(JSON.stringify({ blocks: resolvedBlocks })))
      .mockResolvedValueOnce(response("{"));
    const service = createModelService(http,secretStore());
    const settings = await service.save(config("openai_compatible"),null);
    const locked: StoryContext = { ...ctx, decision:{
      decision_id:"locked",turn_id:ctx.turn_id,status:"rolled_locked",action_summary:"听清话语",difficulty_dc:10,
      specialty_key:"cunning",bonus:2,success_stakes:"听清",failure_stakes:"被风声盖住",allow_gm_roll:true,allow_player_self_roll:true,
      rule_ref:"00§5.1",roll_source:"player_self_report",raw_roll:8,total:10,succeeded:true,
    } };
    expect(() => validateProposal(sourced,locked))
      .toThrow(expect.objectContaining({internalReason:"proposal decision attempts to reopen locked roll"}));
    await expect(createModelNarrator(service,index,async () => settings).propose(locked)).resolves.toEqual(resolved);
    expect(http.request).toHaveBeenCalledTimes(4);
    const outbound = outboundMessages(http);
    expect(outbound.map(stage)).toEqual(["【正文生成】", "【正文生成】", "【协议提取】", "【协议提取】"]);
    expect(outbound[0]![1]!.content).toBe(outbound[1]![1]!.content);
    expect(JSON.parse(outbound[0]![1]!.content).已定判定).toMatchObject({ 动作: "听清话语" });
    expect(outbound[0]![1]!.content).not.toMatch(/raw_roll|decision_id/u);
    for (const messages of outbound.slice(2)) {
      const user = messages[1]!.content;
      expect(JSON.parse(user).decision).toEqual(locked.decision);
      expect(JSON.parse(user).blocks).toEqual(resolvedBlocks);
    }
  });

  it("reports allowlisted source and context validation failures before any model request", async () => {
    const http = transport(envelopes.openai_compatible(json));
    const service = createModelService(http,secretStore());
    const unavailable = createStoryIndex({ readText: async () => { throw new Error("sensitive local path"); } });
    const narrator = createModelNarrator(service,unavailable,async () => null);
    await expect(narrator.propose(ctx)).rejects.toMatchObject({
      code:"GENERATION_FAILED", message:"GENERATION_FAILED", internalReason:"story context source: STORY_SOURCE_UNAVAILABLE",
    });
    await expect(narrator.propose({...ctx,state_version:-1})).rejects.toMatchObject({
      code:"GENERATION_FAILED", internalReason:"story context schema: $.state_version=too_small",
    });
    expect(http.request).not.toHaveBeenCalled();
  });
  it.each([
    ["absent", undefined, []],
    ["title", ["第三段 偷听教学"], sourced.sources],
    ["qualified alias", ["00§5.1 第三段"], sourced.sources],
    ["numbered chapter", ["00§1.1"], [manualPath + "#1.1 玩家授权与NPC行动"]],
  ] as const)("normalizes %s source references", async (_label,sources,normalized) => {
    await expect(propose(JSON.stringify({...fields,sources}))).resolves.toEqual({...sourced,sources:normalized});
  });
  it.each([
    ["invented", { ...fields, sources:["private/01#R1"] }],
    ["unloaded", { ...fields, sources:["R4"] }],
    ["ambiguous", { ...fields, sources:["00§5.1"] }],
    ["private field", { ...fields, narrator_notes:"只供主持" }],
    ["forged event", { ...fields, events:[{type:"tutorial_used"}] }],
  ])("continues rejecting %s on both repair attempts", async (_label, payload) => {
    const http = replies(writerJson, JSON.stringify(payload));
    const service = createModelService(http,secretStore());
    const settings = await service.save(config("openai_compatible"),null);
    await expect(createModelNarrator(service,index,async () => settings).propose(ctx)).rejects.toMatchObject({code:"INVALID_PROPOSAL"});
    expect(http.request).toHaveBeenCalledTimes(4);
    expect(outboundMessages(http).map(stage)).toEqual(["【正文生成】", "【协议提取】", "【协议提取】", "【协议提取】"]);
  });

  it.each(["obsolete","aborted"] as const)("sends no next request for an %s attempt", async mode => {
    const http = transport(envelopes.openai_compatible("{"));
    const service = createModelService(http,secretStore());
    const settings = await service.save(config("openai_compatible"),null);
    const abort = new AbortController();
    const record = vi.fn(async () => {
      if (mode === "obsolete") return false;
      abort.abort();
    });
    const narrator = createModelNarrator(service,index,async () => settings,undefined,record);
    await expect(narrator.propose(ctx,abort.signal)).rejects.toMatchObject({
      code: mode === "obsolete" ? "INVALID_PROPOSAL" : "GENERATION_FAILED",
    });
    expect(record).toHaveBeenCalledTimes(1);
    expect(http.request).toHaveBeenCalledTimes(1);
  });

  it.each(["【正文生成】", "【协议提取】"] as const)("cancels an in-flight %s request without starting any more model work", async target => {
    const started = deferred<HttpRequest>();
    const request = vi.fn((req: HttpRequest) => {
      const messages = JSON.parse(req.body!).messages as Array<{ content: string }>;
      if (stage(messages) !== target) return Promise.resolve(response(writerJson));
      started.resolve(req);
      return new Promise<ReturnType<typeof response>>(() => {});
    });
    const service = createModelService({ request }, secretStore());
    const settings = await service.save(config("openai_compatible"), null);
    const cancellation = new AbortController();
    const validate = vi.fn();
    const narrator = createModelNarrator(service, index, async () => settings);
    const result = narrator.propose(ctx, cancellation.signal, validate);
    const sent = await started.promise;
    expect(sent.signal?.aborted).toBe(false);
    cancellation.abort();
    await expect(result).rejects.toMatchObject({ code: "GENERATION_FAILED" });
    expect(sent.signal?.aborted).toBe(true);
    expect(request).toHaveBeenCalledTimes(target === "【正文生成】" ? 1 : 2);
    expect(validate).not.toHaveBeenCalled();
  });

  it("answers an out-of-character question without an extractor request or proposed events", async () => {
    const reply = { kind: "ooc_answer", text: "判定结果由本局骰值决定。" };
    const http = replies(JSON.stringify({ blocks: [reply] }));
    const service = createModelService(http, secretStore());
    const settings = await service.save(config("openai_compatible"), null);
    const narrator = createModelNarrator(service, index, async () => settings);
    const ooc: StoryContext = { ...ctx, command: { ...ctx.command,
      command_type: "ooc_question", payload: { text: "这个判定如何处理？" } } };
    await expect(narrator.propose(ooc)).resolves.toMatchObject({ blocks: [reply], events: [] });
    expect(http.request).toHaveBeenCalledTimes(1);
    expect(outboundMessages(http).map(stage)).not.toContain("【协议提取】");
  });

  it("routes a body correction back to the writer and a question correction back to the extractor", async () => {
    const rejectedText = "不应回传的模型草稿";
    const draft = JSON.stringify({ blocks: [{ kind: "narration", text: rejectedText }] });
    const blankQuestion = JSON.stringify({ ...fields, response_point: { type: "npc_question_pending", question: " " } });
    const http = replies(draft, json, writerJson, blankQuestion, json);
    const service = createModelService(http,secretStore());
    const settings = await service.save(config("openai_compatible"),null);
    const privateRule = "Block projection: speaker offstage";
    const validate = vi.fn()
      .mockImplementationOnce(() => { throw new InvalidProposal("Absent character speech",privateRule); });
    const record = vi.fn(async (_ctx: StoryContext, _reason: string) => {});
    const narrator = createModelNarrator(service,index,async () => settings,undefined,record);
    await expect(narrator.propose(ctx,undefined,validate)).resolves.toEqual(sourced);
    expect(validate).toHaveBeenCalledTimes(2);
    expect(record.mock.calls.map(([,reason]) => reason)).toEqual([privateRule,"proposal response_point.question is blank"]);
    const outbound = outboundMessages(http);
    expect(outbound.map(stage)).toEqual(["【正文生成】", "【协议提取】", "【正文生成】", "【协议提取】", "【协议提取】"]);
    expect(expectPromptRepair(outbound[0]![1]!.content, outbound[2]![1]!.content)).toContain("林翩翩此刻没有可见可闻的接触");
    expect(expectPromptRepair(outbound[3]![1]!.content, outbound[4]![1]!.content)).toContain("用非空 question 概括现场的问题");
    expect(outbound[2]![0]!.content).toBe(outbound[0]![0]!.content);
    expect(outbound[4]![0]!.content).toBe(outbound[3]![0]!.content);
    expect(JSON.parse(outbound[1]![1]!.content).blocks).toEqual(JSON.parse(draft).blocks);
    expect(JSON.parse(outbound[3]![1]!.content).blocks).toEqual(blocks);
    expect(JSON.stringify(outbound)).not.toContain(privateRule);
    expect(JSON.stringify(outbound.slice(2))).not.toContain(rejectedText);
  });

  it.each(["GENERATION_FAILED","MODEL_NETWORK_ERROR"] as const)("ends immediately on %s during repair", async code => {
    const service = createModelService(transport(envelopes.openai_compatible("{}")),secretStore());
    const generate = vi.spyOn(service,"generate").mockResolvedValueOnce(writerJson).mockResolvedValueOnce("{")
      .mockRejectedValueOnce(new ModelError(code));
    const record = vi.fn(async () => {});
    const narrator = createModelNarrator(service,index,async () => null,undefined,record);
    await expect(narrator.propose(ctx)).rejects.toMatchObject({code});
    expect(generate).toHaveBeenCalledTimes(3);
    expect(record).toHaveBeenCalledTimes(1);
  });

  async function propose(text: string, target: "writer" | "extractor" = "extractor") {
    const input = config("openai_compatible");
    const http = target === "writer" ? replies(text) : replies(writerJson, text);
    const models = createModelService(http,secretStore());
    const saved = await models.save(input,null);
    const narrator = createModelNarrator(models,index,async () => saved);
    return narrator.propose(ctx);
  }
  const fenced = (body: string, lang = "json") => "```" + lang + "\n" + body + "\n```";
  it.each([
    ["padded JSON", "  \r\n" + json + "\t "],
    ["JSON fence", fenced(json)],
    ["unlabelled fence", fenced(json, "")],
    ["compact JSON fence", "```json " + json + " ```"],
    ["closing fence beside JSON", "```\n" + json + "```"],
    ["padded CRLF fence", "\t\r\n```JSON \t\r\n\r\n" + json + "\r\n\r\n```  \r\n"],
  ])("accepts %s", async (_label, response) => {
    await expect(propose(response!)).resolves.toEqual(sourced);
  });
  it.each([
    ["truncated JSON", json.slice(0, -1)],
    ["truncated JSON inside a fence", fenced(json.slice(0, -1))],
    ["unclosed fence", "```json\n" + json],
    ["wrong language", fenced(json, "javascript")],
    ["leading explanation", "提案如下。\n" + fenced(json)],
    ["trailing explanation", fenced(json) + "\n完。"],
    ["two fences", fenced(json) + "\n" + fenced(json)],
    ["two JSON values", fenced(json + "\n" + json)],
    ["incomplete schema", fenced('{"events":[]}')],
    ["private proposal field", fenced(JSON.stringify({ ...fields, narrator_notes: "只供主持查阅" }))],
    ["private field nested in a block", fenced(JSON.stringify({
      blocks: [{ ...blocks[0], reflection: "私有资料" }],
    })), "writer"],
    ["unknown source", fenced(JSON.stringify({ ...fields, sources: ["invented"] }))],
  ])("rejects %s", async (_label, result, target?: string) => {
    await expect(propose(result!, target === "writer" ? "writer" : "extractor")).rejects.toMatchObject({ code: "INVALID_PROPOSAL" });
  });

  it("routes Stage 2 extraction to optional extractor_model and reports live generation stages", async () => {
    const http = replies(writerJson, json);
    const secrets = secretStore();
    const models = createModelService(http, secrets);
    const saved = await models.save({ ...config("openai_compatible"), model: "writer-pro", extractor_model: "extractor-flash" }, null);
    expect(saved.extractor_model).toBe("extractor-flash");
    const stages: string[] = [];
    const narrator = createModelNarrator(models, index, async () => saved);
    await expect(narrator.propose(ctx, undefined, undefined, stage => stages.push(stage))).resolves.toEqual(sourced);
    expect(stages).toEqual(["writing", "extracting"]);
    const sentModels = http.request.mock.calls.map(([req]) => (JSON.parse(req.body!) as { model: string }).model);
    expect(sentModels).toEqual(["writer-pro", "extractor-flash"]);

    const cleared = await models.save({ ...config("openai_compatible"), model: "writer-pro", extractor_model: null }, saved);
    expect(cleared.extractor_model).toBeUndefined();
  });
});
