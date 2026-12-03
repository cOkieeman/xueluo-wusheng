/**
 * Shared Node host helper for listing available models across OpenAI-compatible,
 * Google Gemini, and Anthropic endpoints without browser CORS restrictions.
 */

function normalizeBaseUrl(rawUrl) {
  const url = new URL(String(rawUrl || '').trim());
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('接口地址须以 http:// 或 https:// 开头');
  }
  return url.toString().replace(/\/+$/, '');
}

function credentialKey(provider, normalizedBaseUrl) {
  return `xueluo.model.${provider}.${encodeURIComponent(normalizedBaseUrl)}`;
}

function buildModelsUrl(provider, normalizedBaseUrl) {
  const url = new URL(normalizedBaseUrl);
  const defaultVersion = provider === 'gemini' ? 'v1beta' : 'v1';
  if (url.pathname === '/' || url.pathname === '') {
    url.pathname = `/${defaultVersion}`;
  }
  const root = url.toString().replace(/\/+$/, '');
  if (provider === 'gemini') {
    const base = root.endsWith('/models') ? root : `${root}/models`;
    return `${base}?pageSize=200`;
  }
  return root.endsWith('/models') ? root : `${root}/models`;
}

export async function fetchAvailableModels({ provider, baseUrl, apiKey, secretStore }) {
  let normalized;
  try {
    normalized = normalizeBaseUrl(baseUrl);
  } catch (err) {
    return {
      ok: false,
      models: [],
      message: err instanceof Error ? err.message : '接口地址格式不正确'
    };
  }

  let effectiveKey = typeof apiKey === 'string' ? apiKey.trim() : '';
  if (!effectiveKey && secretStore) {
    try {
      effectiveKey = (await secretStore.get(credentialKey(provider, normalized))) || '';
    } catch {
      effectiveKey = '';
    }
  }

  if (!effectiveKey) {
    return {
      ok: false,
      models: [],
      message: '请先填写 API Key（或先保存当前地址的密钥）后再拉取模型。'
    };
  }

  const targetUrl = buildModelsUrl(provider, normalized);
  const headers = { Accept: 'application/json' };
  if (provider === 'gemini') {
    headers['x-goog-api-key'] = effectiveKey;
  } else if (provider === 'anthropic') {
    headers['x-api-key'] = effectiveKey;
    headers['anthropic-version'] = '2023-06-01';
  } else {
    headers.Authorization = `Bearer ${effectiveKey}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 18_000);

  try {
    const res = await fetch(targetUrl, {
      method: 'GET',
      headers,
      signal: controller.signal
    });

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        models: [],
        message: `鉴权未通过（HTTP ${res.status}），请检查 API Key 是否有效。`
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        models: [],
        message: `拉取失败（HTTP ${res.status}），请检查接口地址是否支持模型列表。`
      };
    }

    const bodyText = await res.text();
    let parsed;
    try {
      parsed = JSON.parse(bodyText);
    } catch {
      return {
        ok: false,
        models: [],
        message: '接口返回的不是有效 JSON，请确认接口地址正确。'
      };
    }

    const list = [];
    const seen = new Set();

    const addItem = (id, label) => {
      const cleanId = String(id || '').trim();
      if (!cleanId || seen.has(cleanId)) return;
      seen.add(cleanId);
      list.push(label && label !== cleanId ? { id: cleanId, label } : { id: cleanId });
    };

    if (provider === 'gemini' && Array.isArray(parsed?.models)) {
      for (const item of parsed.models) {
        const methods = Array.isArray(item?.supportedGenerationMethods)
          ? item.supportedGenerationMethods
          : null;
        if (methods && !methods.includes('generateContent')) continue;
        const rawName = String(item?.name || '');
        const cleanId = rawName.replace(/^models\//, '');
        addItem(cleanId, item?.displayName);
      }
    } else if (Array.isArray(parsed?.data)) {
      for (const item of parsed.data) {
        addItem(item?.id, item?.display_name || item?.name);
      }
    } else if (Array.isArray(parsed?.models)) {
      for (const item of parsed.models) {
        if (typeof item === 'string') {
          addItem(item);
        } else {
          addItem(item?.id || item?.name, item?.displayName || item?.display_name);
        }
      }
    }

    list.sort((a, b) => a.id.localeCompare(b.id));

    if (list.length === 0) {
      return {
        ok: false,
        models: [],
        message: '接口连接成功，但未返回可用模型列表，可继续手动输入模型名。'
      };
    }

    return {
      ok: true,
      models: list,
      message: `已拉取 ${list.length} 个模型`
    };
  } catch (err) {
    const isAbort = err && typeof err === 'object' && err.name === 'AbortError';
    return {
      ok: false,
      models: [],
      message: isAbort ? '拉取模型超时，请检查网络连接。' : '无法连接到该接口地址，请检查网络或代理设置。'
    };
  } finally {
    clearTimeout(timer);
  }
}
