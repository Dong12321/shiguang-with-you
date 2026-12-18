'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..', 'miniprogram');
const cloud = path.join(root, 'cloudfunctions/xiaowerAi/modelRouter.js');
const client = path.join(root, 'utils/modelRouter.js');
const { pools, createRouter } = require(cloud);
const quota = { statusCode: 403, data: { error: { code: 'AllocationQuota.FreeTierOnly' } } };
const success = { statusCode: 200, data: { choices: [{ message: { content: '{"intent":"chat","reply":"ok"}' } }] } };

test('云端与直连的路由文件相同，候选唯一且纯文字模型不进入视觉池', () => {
  assert.equal(fs.readFileSync(cloud, 'utf8'), fs.readFileSync(client, 'utf8'));
  for (const pool of Object.values(pools)) assert.equal(new Set(pool).size, pool.length);
  assert.ok(!pools.vision.includes('qwen-flash'));
  assert.ok(!pools.chat.includes('qwen3-vl-plus'));
});

for (const mode of ['chat', 'vision']) {
  test(mode + ' 连续耗尽直到最后一个，保留原始请求并复用成功候选', async () => {
    const pool = pools[mode];
    const calls = [];
    const messages = [{ role: 'user', content: mode === 'chat' ? '你好' : [{ type: 'image_url', image_url: { url: 'fixture' } }] }];
    const route = createRouter(async body => {
      calls.push(body);
      return body.model === pool.at(-1) ? success : quota;
    });
    assert.equal((await route(mode, messages)).model, pool.at(-1));
    assert.equal((await route(mode, messages)).model, pool.at(-1));
    assert.deepEqual(calls.map(c => c.model), [...pool, pool.at(-1)]);
    assert.ok(calls.every(c => c.messages === messages));
  });
}

test('全部用尽时每个候选只试一次，冷却到期后允许恢复', async () => {
  let now = 0;
  let sent = 0;
  const route = createRouter(async () => {
    sent++;
    return now ? success : { statusCode: 403, data: { error: { code: 'insufficient_quota' } } };
  }, () => now);
  assert.equal((await route('chat', [])).reason, 'quota');
  assert.equal((await route('chat', [])).reason, 'quota');
  assert.equal(sent, pools.chat.length);
  now += 3600001;
  assert.equal((await route('chat', [])).ok, true);
});

test('临时限流会跳过，短期内不会重复请求，恢复后不会永久封禁', async () => {
  let now = 0;
  const calls = [];
  const route = createRouter(async body => {
    calls.push(body.model);
    return now ? success : { statusCode: 429, data: { code: 'Throttling.RateQuota' } };
  }, () => now);
  assert.equal((await route('vision', [])).ok, false);
  assert.equal((await route('vision', [])).ok, false);
  assert.equal(calls.length, pools.vision.length);
  now += 60001;
  assert.equal((await route('vision', [])).ok, true);
});

test('同一个模型的额度耗尽对图文两池生效', async () => {
  const calls = [];
  const shared = pools.vision[0];
  const index = pools.chat.indexOf(shared);
  assert.ok(index >= 0 && index < pools.chat.length - 1);
  const route = createRouter(async body => {
    calls.push(body.model);
    return body.model === shared || pools.chat.slice(0, index).includes(body.model) ? quota : success;
  });
  await route('vision', []);
  assert.equal(calls[0], shared);
  calls.length = 0;
  assert.equal((await route('chat', [])).model, pools.chat[index + 1]);
  assert.ok(!calls.includes(shared));
});

test('凭据、账户、内容和输入问题不轮询整池', async () => {
  for (const [statusCode, code, reason] of [[401, 'invalid_api_key', 'auth'], [403, 'Arrearage', 'account'],
    [400, 'DataInspectionFailed', 'content'], [400, 'InvalidParameter', 'input']]) {
    let sent = 0;
    const route = createRouter(async () => {
      sent++;
      return { statusCode, data: { error: { code } } };
    });
    assert.equal((await route('chat', [])).reason, reason);
    assert.equal(sent, 1);
  }
});

test('连续服务错误最多三次，下一轮继续后面的候选', async () => {
  const calls = [];
  const route = createRouter(async body => {
    calls.push(body.model);
    return calls.length < 4 ? { statusCode: 503 } : success;
  });
  assert.equal((await route('chat', [])).ok, false);
  assert.equal(calls.length, 3);
  assert.equal((await route('chat', [])).model, pools.chat[3]);
});

test('剩余时间限制每次请求，当前轮预算用完后不再发起新调用', async () => {
  let now = 0;
  const timeouts = [];
  const route = createRouter(async (_, timeout) => {
    timeouts.push(timeout);
    now += timeout;
    throw Error('timeout');
  }, () => now);
  assert.equal((await route('vision', [], 15500)).ok, false);
  assert.deepEqual(timeouts, [12000, 3500]);
});

test('小程序直连按消息类型切换，云端已返回全池不可用时不重复直连', async () => {
  const calls = [];
  const wx = {
    request({ data, success: done }) {
      calls.push(data.model);
      done(calls.length === 1 ? quota : success);
    },
    cloud: { callFunction: ({ success: done }) => done({ result: { ok: false, reason: 'quota' } }) }
  };
  function load(name, dependencies) {
    const module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(path.join(root, 'utils', name), 'utf8'), {
      module, wx, require: id => dependencies[id]
    });
    return module.exports;
  }
  const api = load('xiaowerApi.js', { './modelRouter': require(client) });
  const cloudClient = load('cloudClient.js', { './xiaowerApi': api });
  await api.callXiaowerModel([{ content: [{ type: 'image_url' }] }]);
  await api.callXiaowerModel([{ content: '你好' }]);
  assert.equal((await cloudClient.callXiaowerChat('', '你好')).reason, 'quota');
  assert.deepEqual(calls, [pools.vision[0], pools.vision[1], pools.chat[0]]);
});
