// 云函数和小程序独立打包。改动后将本文件同步到 miniprogram/utils/modelRouter.js。
// 候选来自用户提供的 model_id_type(1).txt，2026-12-15 逐项验证对应输入。
const pools = {
  vision: [
    'qwen3.5-flash-2026-02-23',
    'deepseek-v4.1-flash-1214',
    'qwen3-vl-plus',
    'qwen3.5-27b',
    'qwen3.5-35b-a3b',
    'qwen4-35b-a3b',
    'deepseek-v4.1-flash-1017',
    'qwen3.5-plus-2026-02-15'
  ],
  chat: [
    'qwen-flash',
    'qwen-flash-2025-07-28',
    'deepseek-v4.1-flash-1214',
    'qwen3.5-flash-2026-02-23',
    'qwen3.5-27b',
    'qwen4-35b-a3b',
    'qwen3.5-35b-a3b',
    'qwen-plus-2025-12-01',
    'deepseek-v4.1-flash-1017',
    'qwen3.5-plus-2026-02-15',
    'qwen-plus'
  ]
};

function failureType(status, data) {
  const error = data && (data.error || data);
  const detail = error ? [error.code, error.type, error.message].join(' ') : '';
  if (status === 401 || /invalid[_ .-]?api[_ .-]?key|authenticationerror/i.test(detail)) return 'auth';
  if (status === 402 || /arrearage|accountoverdue|account.*suspended|欠费/i.test(detail)) return 'account';
  if (/datainspection|inappropriate|content[_ .-]?filter|sensitivecontent/i.test(detail)) return 'content';
  if (/allocationquota|insufficient_quota|free tier.*exhausted|quota (?:exceeded|exhausted)|额度.*耗尽/i.test(detail)) return 'quota';
  if (status === 429 || /ratequota|rate_limit/i.test(detail)) return 'limited';
  if (status === 404 || status === 403 || /model[_ .-]?(?:notfound|not_found|unavailable)|invalidmodel/i.test(detail)) return 'unavailable';
  if (status >= 400 && status < 500 && status !== 408) return 'input';
  return 'transient';
}

const stopMessages = {
  auth: '模型密钥无效，请检查百炼配置',
  account: '百炼账号服务不可用，请检查账户状态',
  content: '模型未通过内容检查，请调整输入',
  input: '模型无法处理本次输入，请检查请求参数'
};
const cooldownMs = { quota: 3600000, limited: 60000, unavailable: 600000, transient: 10000 };

function createRouter(post, now = Date.now) {
  // 每个部署实例独立维护游标。同一模型的额度在图文请求之间共享。
  const cursor = { vision: 0, chat: 0 };
  const blocked = new Map();

  return async function route(mode, messages, deadline = now() + 26000) {
    const pool = pools[mode];
    const start = cursor[mode];
    let temporaryFailures = 0;
    let quotaCount = 0;
    for (let offset = 0; offset < pool.length; offset++) {
      const index = (start + offset) % pool.length;
      const model = pool[index];
      const previous = blocked.get(model);
      if (previous && previous.until > now()) {
        if (previous.type === 'quota') quotaCount++;
        continue;
      }
      const remaining = deadline - now();
      if (remaining < 500) break;
      const timeout = Math.min(remaining, mode === 'vision' ? 12000 : 9000);
      let type;
      try {
        const res = await post({ model, messages, temperature: 0.25, max_tokens: 320, enable_thinking: false }, timeout);
        const { statusCode, data } = res;
        const message = data && data.choices && data.choices[0] && data.choices[0].message;
        const content = message && message.content;
        if (statusCode >= 200 && statusCode < 300 && typeof content === 'string' && content.trim() && !data.error) {
          blocked.delete(model);
          cursor[mode] = index;
          return { ok: true, model, content };
        }
        type = failureType(statusCode, data);
      } catch (err) {
        if (/domain list|url not in domain|network is down|ENOTFOUND/i.test(err && (err.errMsg || err.message))) {
          return { ok: false, reason: 'network', error: '无法连接百炼服务' };
        }
        type = 'transient';
      }
      if (stopMessages[type]) return { ok: false, reason: type, error: stopMessages[type] };
      blocked.set(model, { type, until: now() + cooldownMs[type] });
      cursor[mode] = (index + 1) % pool.length;
      if (type === 'quota') quotaCount++;
      // 跳过无额度、无权限和限流的候选，不挤占网络异常的重试次数。
      if (type === 'transient' && ++temporaryFailures >= 3) break;
    }
    if (quotaCount === pool.length) {
      return { ok: false, reason: 'quota', error: '当前候选模型额度均已耗尽' };
    }
    return { ok: false, reason: 'unavailable', error: '候选模型暂时不可用，请稍后重试' };
  };
}

module.exports = { pools, createRouter };
