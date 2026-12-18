'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const vm = require('node:vm');
const { extractJson, getTodayStr } = require('../miniprogram/utils/helper');

const root = path.resolve(__dirname, '..');
const pageScript = new vm.Script(fs.readFileSync(path.join(root, 'miniprogram/pages/index/index.js'), 'utf8'));
const visionScript = new vm.Script(fs.readFileSync(path.join(root, 'miniprogram/cloudfunctions/xiaowerAi/index.js'), 'utf8'));
const categories = [{ id: 'meal', name: '餐桌', icon: '🍜' }, { id: 'moment', name: '瞬间', icon: '📷' }];
const unavailable = { ok: false, error: '测试注入的网络错误' };
const response = value => ({ ok: true, content: JSON.stringify(value) });
const record = (id, title) => ({ id, title, note: '合成样例', categoryId: 'moment', date: '2024-10-12', time: '12:00', tags: [] });
const draft = (id, title, saved = false) => ({
  id, type: 'draft', who: 'bot', saved,
  draft: { title, categoryId: 'moment', catName: '瞬间', catIcon: '📷', date: '2024-10-12', time: '12:00', note: '测试草稿', photoFileId: 'cloud://fixture/image.png', tags: [] }
});
const draftCards = page => page.data.werMessages.filter(item => item.type === 'draft');
const last = page => page.data.werMessages.at(-1);
const messages = count => Array.from({ length: count }, (_, i) => ({
  id: 'm' + i, who: i % 2 ? 'bot' : 'me', text: '记忆标记-' + i
}));
const commitEvent = id => ({ currentTarget: { dataset: { id } } });
let caseTrace;

function cardFields({ title, categoryId, date, time, note }) {
  return { title, categoryId, date, time, note };
}

function visibleResult(page) {
  const current = last(page);
  return {
    reply: current?.who === 'bot' ? current.text ?? null : null,
    type: current?.who === 'bot' ? current.type : null,
    drafts: draftCards(page).map(item => ({
      ...cardFields(item.draft),
      saved: item.saved,
      suggestedNewCategory: item.draft.suggestedNewCategory?.name
    })),
    hits: current?.hits?.map(cardFields) ?? [],
    historyCount: page.data.werMessages.length,
    recordsCount: page._state.records.length
  };
}

function openPage({ storage = new Map(), records = [], history = [], cloud = true } = {}) {
  const calls = { chat: [], vision: [], uploads: [], saves: [], toasts: [], modelResponses: [], inputs: [] };
  const services = {
    chat: () => unavailable,
    vision: () => unavailable,
    upload: () => 'cloud://fixture/image.png',
    save: (action, { record: saved }) => ({ ok: true, record: { ...saved, _id: 'saved-' + calls.saves.length } })
  };
  async function modelCall(kind, args) {
    calls[kind].push(args);
    const result = await services[kind](...args);
    calls.modelResponses.push({
      kind,
      content: result?.content ?? null,
      error: result?.ok ? null : result?.error ?? '服务未返回可用响应'
    });
    return result;
  }
  const client = {
    callXiaowerChat: (...args) => modelCall('chat', args),
    callXiaowerVision: (...args) => modelCall('vision', args),
    uploadPhotoToCloud: async (...args) => { calls.uploads.push(args); return services.upload(...args); },
    uploadVideoToCloud: async () => 'cloud://fixture/video.mp4',
    callSpaceApi: async (...args) => { calls.saves.push(args); return services.save(...args); }
  };
  let definition;
  let tick = Date.now();
  class MessageClock extends Date {
    static now() { tick += 2; return tick; }
  }
  const wx = {
    setStorageSync(key, value) { storage.set(key, structuredClone(value)); },
    getStorageSync(key) { return structuredClone(storage.get(key)); },
    showToast({ title }) { calls.toasts.push(title); },
    showLoading() {},
    hideLoading() {}
  };
  pageScript.runInNewContext({
    Date: MessageClock, wx, console,
    Page: value => { definition = value; },
    require: id => id.endsWith('/cloudClient') ? client : require(path.resolve(root, 'miniprogram/pages/index', id))
  });
  const page = {
    ...definition,
    data: { ...definition.data, werMessages: structuredClone(history), cloudReady: cloud },
    setData(changes) { Object.assign(this.data, changes); },
    _state: { categories: structuredClone(categories), records: structuredClone(records), users: {} },
    _membersById: {},
    recomputeAll() {},
    dispatchWerMessage(text) {
      calls.inputs.push({ text, photo: Boolean(this.data.werPendingPhoto) });
      return definition.dispatchWerMessage.call(this, text);
    },
    getActiveActorId() { return 'fixture-member'; }
  };
  caseTrace?.pages.push({ page, calls });
  return { page, calls, services, storage };
}

function attach(page, { path = 'cloud://fixture/image.png', date = '2024-10-12', time = '08:30', metadata = false } = {}) {
  page.setData({ werPendingPhoto: path, werPendingDate: date, werPendingTime: time, werPendingExifFound: metadata });
}

function openModel(transport, media = () => Buffer.from('模拟文件内容')) {
  const { basename } = path;
  const module = { exports: {} };
  visionScript.runInNewContext({
    require(id) {
      if (id === 'https') return transport;
      if (id === './modelRouter') return require('../miniprogram/cloudfunctions/xiaowerAi/modelRouter');
      if (id === 'wx-server-sdk') return {
        init() {},
        async downloadFile() { return { fileContent: media() }; },
        async getTempFileURL({ fileList }) {
          return { fileList: fileList.map(file => ({ tempFileURL: 'https://example.invalid/' + basename(file) })) };
        }
      };
      throw new Error('Unexpected module: ' + id);
    },
    module, exports: module.exports, process: { env: { DASHSCOPE_API_KEY: process.env.DASHSCOPE_API_KEY || 'offline-fixture' } },
    Buffer, setTimeout, clearTimeout, console: { warn() {}, error() {} }
  });
  return module.exports.main;
}

function modelTransport(outputs) {
  const requests = [];
  return {
    requests,
    request(options, callback) {
      const request = new EventEmitter();
      request.write = data => requests.push({ options, body: JSON.parse(data) });
      request.end = () => {
        const output = outputs.shift();
        caseTrace?.simulatedHttp.push(output instanceof Error ? { error: output.message } : output);
        if (output instanceof Error) { request.emit('error', output); return; }
        const reply = new EventEmitter();
        reply.statusCode = typeof output === 'number' ? output : 200;
        callback(reply);
        reply.emit('data', Buffer.from(JSON.stringify({ choices: [{ message: { content: output } }] })));
        reply.emit('end');
      };
      return request;
    }
  };
}

const cases = [];
function test(area, name, run) { cases.push({ area, name, run }); }
const today = getTodayStr();
const dateOffset = days => {
  const date = new Date(today + 'T12:00:00');
  date.setDate(date.getDate() + days);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(x => String(x).padStart(2, '0')).join('-');
};

test('意图', '指定标题和分类覆盖模型问答，用户时刻优先', async () => {
  const { page, calls, services } = openPage();
  attach(page, { metadata: true });
  services.vision = () => response({ intent: 'qa', reply: '这是一份早餐' });
  await page.dispatchWerMessage('起名ww得第一个手抓饼 first try，放到瞬间，这张是昨天晚上9点拍的。');
  const result = last(page).draft;
  assert.equal(result?.title, 'ww得第一个手抓饼 first try');
  assert.equal(result.categoryId, 'moment');
  assert.equal(result.date, dateOffset(-1));
  assert.equal(result.time, '21:00');
  assert.equal(calls.saves.length, 0);
});

test('意图', '带引号的标题里的日期不覆盖文件日期', async () => {
  const { page, services } = openPage();
  attach(page, { metadata: true });
  services.vision = () => response({ intent: 'log', date: '2025-01-01', time: '01:00' });
  await page.dispatchWerMessage('起名《昨天的早餐》');
  assert.equal(last(page).draft?.title, '昨天的早餐');
  assert.equal(last(page).draft.date, '2024-10-12');
  assert.equal(last(page).draft.time, '08:30');
});

test('意图', '问拍摄时间、模型判对时只回答', async () => {
  const { page, services } = openPage();
  attach(page, { metadata: true });
  services.vision = () => response({ intent: 'qa', reply: '08:30 拍摄。' });
  await page.dispatchWerMessage('这张是几点拍的？');
  assert.equal(draftCards(page).length, 0);
  assert.match(last(page).text, /08:30/);
});

test('意图', '用户陈述时间、模型误判时仍出草稿', async () => {
  const { page, services } = openPage();
  attach(page);
  services.vision = () => response({ intent: 'qa', reply: '收到。' });
  await page.dispatchWerMessage('这张是昨天9点拍的。');
  assert.equal(last(page).draft?.date, dateOffset(-1));
  assert.equal(last(page).draft.time, '09:00');
});

test('意图', '时间问句应拦住模型误判建档', async () => {
  const { page, services } = openPage();
  attach(page);
  services.vision = () => response({ intent: 'log', title: '早餐' });
  await page.dispatchWerMessage('这张是昨天9点拍的吗？');
  assert.equal(draftCards(page).length, 0, '模型返回建档时，时间问句被生成了草稿');
});

test('意图', '更正「不是前天，是昨天」应采用确认值', async () => {
  const { page } = openPage();
  attach(page);
  await page.dispatchWerMessage('起名早餐，不是前天，是昨天');
  assert.equal(last(page).draft?.date, dateOffset(-1), '当前规则选了被否定的前天');
});

test('意图', '精确中文时刻「昨晚九点」应识别为21:00', async () => {
  const { page } = openPage();
  attach(page);
  await page.dispatchWerMessage('起名夜宵，昨晚九点拍的');
  assert.equal(last(page).draft?.time, '21:00', '中文数字未命中精确时刻，落到晚上默认时间');
});

test('意图', '识图问答加命名应同时回答并生成草稿', async () => {
  const { page, services } = openPage();
  attach(page);
  services.vision = () => response({ intent: 'qa', reply: '图里是手抓饼。' });
  await page.dispatchWerMessage('标题叫 First try。请问图里是不是手抓饼？');
  assert.equal(draftCards(page).length, 1);
  assert.ok(page.data.werMessages.some(m => m.who === 'bot' && m.text?.includes('图里是手抓饼')), '草稿生成了，视觉问答内容被丢弃');
});

test('意图', '建议新分类需要单独确认', async () => {
  const { page, calls } = openPage();
  attach(page);
  await page.dispatchWerMessage('新建分类小动物，这是四天前拍的。');
  assert.equal(last(page).draft?.suggestedNewCategory?.name, '小动物');
  assert.equal(last(page).draft.date, dateOffset(-4));
  assert.equal(page._state.categories.length, 2);
  assert.equal(calls.saves.length, 0);
});

test('意图', '纯文字闲聊只回复，不修改待确认草稿', async () => {
  const { page, services } = openPage({ history: [draft('a', '旧标题')] });
  services.chat = () => response({ intent: 'chat', reply: '晚安，明天见。' });
  await page.dispatchWerMessage('晚安，明天见。');
  assert.equal(last(page).text, '晚安，明天见。');
  assert.equal(draftCards(page)[0].draft.title, '旧标题');
});

test('多轮', '连续发图和纯文字改名，只更新本轮草稿', async () => {
  const { page, calls } = openPage();
  attach(page);
  await page.dispatchWerMessage('标题叫 第一张');
  attach(page);
  await page.dispatchWerMessage('标题叫 第二张');
  await page.dispatchWerMessage('帮我把标题换成 First  try');
  const [first, second] = draftCards(page);
  assert.equal(first.draft.title, '第一张');
  assert.equal(second.draft.title, 'First  try');
  assert.equal(calls.chat.length, 0);
  assert.equal(calls.saves.length, 0);
});

test('多轮', '单独追改时间时，只更新对应字段', async () => {
  const { page, services } = openPage({ history: [draft('a', '初始')] });
  services.chat = () => response({ intent: 'edit_draft', time: '18:00' });
  await page.dispatchWerMessage('把时间改成昨晚8点半');
  const result = draftCards(page)[0].draft;
  assert.equal(result.title, '初始');
  assert.equal(result.date, dateOffset(-1));
  assert.equal(result.time, '20:30');
});

test('多轮', '明确引用已存卡片时，不应误改更早的草稿', async () => {
  const { page } = openPage({ history: [draft('a', '第一张'), draft('b', '第二张', true)] });
  await page.dispatchWerMessage('把上一张的标题改成 新标题');
  const [first, second] = draftCards(page);
  assert.equal(second.draft.title, '第二张');
  assert.equal(first.draft.title, '第一张', '最近一张已存后，程序静默改了更早的待确认卡');
});

test('多轮', '纯查询应阻止模型误判为编辑草稿', async () => {
  const { page, services } = openPage({ history: [draft('a', '待确认')] });
  services.chat = () => response({ intent: 'edit_draft', title: '误修改' });
  await page.dispatchWerMessage('帮我找标题叫 First try 的照片');
  assert.equal(draftCards(page)[0].draft.title, '待确认', '模型的编辑意图覆盖了只读查询边界');
});

test('多轮', '明确新建文字记录不会覆盖已有草稿', async () => {
  const { page, services } = openPage({ history: [draft('a', '原草稿')] });
  services.chat = () => response({ intent: 'edit_draft', title: '不该采用' });
  await page.dispatchWerMessage('新建一条记录，标题叫 新草稿');
  const [first, second] = draftCards(page);
  assert.equal(first.draft.title, '原草稿');
  assert.equal(second?.draft.title, '新草稿');
});

test('多轮', '清空时丢弃同一旧轮次在途回复', async () => {
  const { page, services } = openPage();
  let finish;
  services.chat = () => new Promise(resolve => { finish = resolve; });
  const pending = page.dispatchWerMessage('你好，小wer');
  page.onResetWerChat();
  finish(response({ intent: 'chat', reply: '迟到的回复' }));
  await pending;
  assert.equal(page.data.werMessages.length, 0, '清空以后旧模型回复重新进入对话');
});

test('记忆', '重启页面可恢复最近20条并排除加载项', () => {
  const { page, storage } = openPage();
  page.saveWerHistory([...messages(27), { id: 'loading', loading: true, text: '加载中' }]);
  const reopened = openPage({ storage }).page;
  reopened.loadWerHistory();
  assert.equal(reopened.data.werMessages.length, 20);
  assert.equal(reopened.data.werMessages[0].id, 'm7');
  assert.equal(last(reopened).id, 'm26');
});

test('记忆', '前端发送最近10条文字及草稿摘要', async () => {
  const history = [...messages(14), { id: 'photo', who: 'me', photo: 'mock-photo.png', text: '刚才的图' }, draft('a', '待确认标题')];
  const { page, calls } = openPage({ history });
  await page.dispatchWerMessage('上一张是什么？');
  const context = calls.chat[0][2].history;
  assert.equal(context.length, 10);
  assert.equal(context[0].content, '记忆标记-6');
  assert.equal(context.at(-2).content, '[用户发了一张照片] 刚才的图');
  assert.match(context.at(-1).content, /待确认标题/);
  assert.ok(!JSON.stringify(context).includes('mock-photo.png'));
});

test('记忆', '云端只保留最近8条且限制每条400字符', async () => {
  const transport = modelTransport(['{"intent":"chat","reply":"ok"}']);
  const backend = openModel(transport);
  const history = messages(14).map(m => ({ role: 'user', content: m.text + '甲'.repeat(410) }));
  await backend({ action: 'chat', userText: '当前问题', history });
  const sent = transport.requests[0].body.messages.slice(1, -1);
  assert.equal(sent.length, 8);
  assert.equal(sent[0].content.slice(0, 6), '记忆标记-6');
  assert.ok(sent.every(m => m.content.length === 400));
});

test('记忆', '新设备可续接此前会话的用户约束', async () => {
  const { page } = openPage();
  await page.dispatchWerMessage('请记住，我把公园叫作星语港。');
  const nextDevice = openPage();
  await nextDevice.page.dispatchWerMessage('我把公园叫作什么？');
  const context = nextDevice.calls.chat[0][2].history;
  assert.ok(context.some(item => item.content.includes('星语港')), '历史仅存本机，新设备上下文不包含用户约束');
});

test('记忆', '超过窗口的关键条件仍应可召回', async () => {
  const { page, calls } = openPage({ history: [
    { id: 'old', who: 'me', text: '以后我说团团就是之前养的橘猫' }, ...messages(25)
  ] });
  await page.dispatchWerMessage('我之前约定的团团是谁？');
  assert.ok(calls.chat[0][2].history.some(item => item.content.includes('之前养的橘猫')), '关键事实已落出固定窗口，没有独立的长期记忆注入');
});

test('检索', '过滤不存在的模型候选，只展示当前画册记录', async () => {
  const { page, services } = openPage({ records: [record('visible', '团团')] });
  services.chat = () => response({ intent: 'search', hitIds: ['someone-elses-id', 'visible'] });
  await page.dispatchWerMessage('帮我找团团的照片');
  assert.equal(last(page).type, 'hits');
  assert.deepEqual(Array.from(last(page).hits, r => r.id), ['visible']);
});

test('检索', '超过40条的旧记录未进入模型提示词', async () => {
  const records = [...Array.from({ length: 40 }, (_, i) => record('recent-' + i, '近期照片')), record('record-41', '旧时光的团团')];
  const { page, calls } = openPage({ records });
  await page.dispatchWerMessage('帮我找那张老照片');
  const prompt = calls.chat[0][0];
  assert.match(prompt, /\[recent-39\]/);
  assert.doesNotMatch(prompt, /\[record-41\]/);
});

test('检索', '找不到关键词时，不应该返回一组假命中', async () => {
  const { page } = openPage({ records: [record('a', '无关测试照片')] });
  await page.dispatchWerMessage('找一下');
  assert.notEqual(last(page).type, 'hits', '清理后关键词为空，空字符串命中全部记录');
});

test('检索', '模型断开时，本地关键词能找第41条', async () => {
  const records = [...Array.from({ length: 40 }, (_, i) => record('recent-' + i, '近期照片')), record('record-41', '星语港')];
  const { page } = openPage({ records });
  await page.dispatchWerMessage('找一下 星语港');
  assert.deepEqual(Array.from(last(page).hits, r => r.id), ['record-41']);
});

test('兜底', '图片上传失败仍保留明确标题且不上调用模型', async () => {
  const { page, calls, services } = openPage();
  attach(page, { path: 'fixture.png' });
  services.upload = () => { throw new Error('simulated upload error'); };
  await page.dispatchWerMessage('起名First try');
  assert.equal(last(page).draft?.title, 'First try');
  assert.equal(calls.uploads.length, 1);
  assert.equal(calls.vision.length, 0);
  assert.equal(calls.saves.length, 0);
});

test('兜底', '识图返回不可解析时使用可编辑的默认草稿', async () => {
  const { page, services } = openPage();
  attach(page);
  services.vision = () => ({ ok: true, content: 'invalid output' });
  await page.dispatchWerMessage('存一下');
  assert.equal(last(page).draft?.title, '瞬间小记');
  assert.equal(last(page).saved, false);
});

test('兜底', '没有元数据且识图失败时如实回答时间未知', async () => {
  const { page } = openPage();
  attach(page);
  await page.dispatchWerMessage('这张照片几点拍的？');
  assert.equal(draftCards(page).length, 0);
  assert.match(last(page).text, /读不到原始拍摄时间/);
});

test('兜底', '限流和超时后切模型，第三个模型成功', async () => {
  const transport = modelTransport([429, new Error('timeout'), '{"intent":"chat","reply":"ok"}']);
  const backend = openModel(transport);
  const result = await backend({ action: 'chat', userText: '你好' });
  assert.equal(result.ok, true);
  assert.equal(transport.requests.length, 3);
  assert.equal(new Set(transport.requests.map(r => r.body.model)).size, 3);
});

test('兜底', '连续三次 503 后终止本轮并返回失败', async () => {
  const transport = modelTransport([503, 503, 503, '{"intent":"chat","reply":"too late"}']);
  const backend = openModel(transport);
  assert.equal((await backend({ action: 'chat', userText: '你好' })).ok, false);
  assert.equal(transport.requests.length, 3);
});

test('兜底', '大图改为签名URL，小图走Data URL', async () => {
  for (const bytes of [50, 4 * 1024 * 1024 + 1]) {
    const transport = modelTransport(['{"intent":"qa","reply":"OK"}']);
    await openModel(transport, () => Buffer.alloc(bytes))({ action: 'vision', fileID: 'cloud://fixture/image.png' });
    const sentImage = transport.requests[0].body.messages.at(-1).content[0].image_url.url;
    assert.match(sentImage, bytes < 100 ? /^data:image\/png;base64,/ : /^https:\/\/example\.invalid\//);
  }
});

test('保存', '用户确认前不写，确认后写入一次并回填', async () => {
  const { page, calls } = openPage();
  attach(page);
  await page.dispatchWerMessage('起名确认前先保留');
  const target = last(page);
  assert.equal(calls.saves.length, 0);
  await page.onCommitWerDraft(commitEvent(target.id));
  assert.equal(calls.saves.length, 1);
  assert.equal(page._state.records[0].title, '确认前先保留');
  assert.equal(target.saved, true);
});

test('保存', '保存抛错时草稿仍可重试', async () => {
  const { page, services, calls } = openPage({ history: [draft('a', '待存')] });
  services.save = () => { throw new Error('test failure'); };
  await page.onCommitWerDraft(commitEvent('a'));
  assert.equal(last(page).saved, false);
  assert.equal(page._state.records.length, 0);
  assert.match(calls.toasts.at(-1), /存入失败/);
});

test('保存', '服务端返回业务失败不能标为已存入', async () => {
  const { page, services } = openPage({ history: [draft('a', '待存')] });
  services.save = () => ({ ok: false, error: 'test failure' });
  await page.onCommitWerDraft(commitEvent('a'));
  assert.equal(page._state.records.length, 0);
  assert.equal(last(page).saved, false, '服务端未返回记录，卡片仍标记已存入');
});

test('保存', '成功响应前连点应只写入一个请求', async () => {
  const { page, services, calls } = openPage({ history: [draft('a', '待存')] });
  const completions = [];
  services.save = (action, { record: value }) => new Promise(resolve => completions.push(() => resolve({ ok: true, record: { ...value, _id: 'r' + calls.saves.length } })));
  const first = page.onCommitWerDraft(commitEvent('a'));
  const second = page.onCommitWerDraft(commitEvent('a'));
  for (const finish of completions) finish();
  await Promise.all([first, second]);
  assert.equal(calls.saves.length, 1, '第一次未返回时，第二次也调用了写入');
});

test('保存', '本地保存恢复时，不需调用云端写入', async () => {
  const { page, calls, storage } = openPage({ history: [draft('a', '本机条目')], cloud: false });
  await page.onCommitWerDraft(commitEvent('a'));
  assert.equal(calls.saves.length, 0);
  assert.equal(storage.get('shiguang_v3_state')?.records[0].title, '本机条目');
});

test('现场', '图一 · 首图在途时发送第二张，附言、时间与照片按顺序绑定', async () => {
  const { page, services, calls } = openPage();
  let finish;
  services.vision = file => file.endsWith('a.jpg')
    ? new Promise(resolve => { finish = resolve; })
    : response({ intent: 'log', title: '小猫' });
  attach(page, { path: 'cloud://fixture/a.jpg' });
  const first = page.dispatchWerMessage('起名晚餐');
  attach(page, { path: 'cloud://fixture/b.jpg' });
  const second = page.dispatchWerMessage('昨天下午');
  attach(page, { path: 'cloud://fixture/c.jpg' });
  page.onWerInput({ detail: { value: '第三张未发送' } });
  assert.equal(calls.vision.length, 1);
  finish(response({ intent: 'log', title: '拌饭' }));
  await Promise.all([first, second]);
  assert.deepEqual(calls.vision.map(args => args[0]), ['cloud://fixture/a.jpg', 'cloud://fixture/b.jpg']);
  const [dinner, cat] = draftCards(page);
  assert.equal(dinner.draft.title, '晚餐');
  assert.equal(cat.draft.title, '小猫');
  assert.equal(cat.draft.date, dateOffset(-1));
  assert.equal(cat.draft.time, '15:30');
  assert.equal(page.data.werPendingPhoto, 'cloud://fixture/c.jpg');
  assert.equal(page.data.werInput, '第三张未发送');
  assert.equal(page.data.werBusy, false);
});

test('现场', '图一、三 · 抛错后重发、追问再重发，始终回到猫图', async () => {
  const { page, services, calls } = openPage({ records: [record('meal', '韩式拌饭与沙拉的晚餐')] });
  services.vision = () => { throw new Error('fixture'); };
  services.chat = () => response({ intent: 'chat', reply: '好的，已为您重新发送上一条记录。' });
  attach(page, { path: 'cat.jpg' });
  await page.dispatchWerMessage('昨天下午');
  await page.dispatchWerMessage('重新发送上一个');
  assert.equal(calls.vision.length, 2);
  await page.dispatchWerMessage('上一条记录在哪里');
  assert.match(last(page).text, /昨天下午/);
  assert.equal(last(page).hits, undefined);
  services.vision = () => response({ intent: 'log', title: '小猫回头' });
  await page.dispatchWerMessage('重新发送上一个开小差没处理的');
  assert.equal(calls.chat.length, 0);
  assert.equal(calls.uploads.length, 1);
  assert.equal(calls.vision.length, 3);
  assert.ok(calls.vision.every(([id, prompt]) => id === 'cloud://fixture/image.png' && prompt.includes('昨天下午')));
  assert.equal(last(page).draft?.title, '小猫回头');
  assert.equal(last(page).draft.date, dateOffset(-1));
  assert.equal(calls.saves.length, 0);
  await page.dispatchWerMessage('重新发送上一个');
  assert.match(last(page).text, /没有|找不到/);
  assert.equal(calls.vision.length, 3);
});

test('现场', '图三 · 恢复历史后点重试，替换失败草稿且不重复存入', async () => {
  const { page, storage } = openPage();
  attach(page, { path: 'cloud://fixture/cat.jpg' });
  await page.dispatchWerMessage('昨天下午');
  const reopened = openPage({ storage });
  reopened.page.loadWerHistory();
  reopened.services.vision = () => response({ intent: 'log', title: '回头的小猫' });
  const event = commitEvent(last(reopened.page).id);
  await Promise.all([reopened.page.onRetryWerPhoto(event), reopened.page.onRetryWerPhoto(event)]);
  assert.equal(reopened.calls.vision.length, 1);
  assert.equal(reopened.calls.vision[0][0], 'cloud://fixture/cat.jpg');
  assert.equal(draftCards(reopened.page).length, 1);
  assert.equal(last(reopened.page).draft?.title, '回头的小猫');
  assert.equal(reopened.calls.saves.length, 0);
});

test('现场', '图一 · 清空时取消排队，旧回复不打断新会话', async () => {
  const { page, services, calls } = openPage();
  let finish;
  services.vision = () => new Promise(resolve => { finish = resolve; });
  attach(page);
  const first = page.dispatchWerMessage('第一张');
  attach(page);
  const queued = page.dispatchWerMessage('第二张');
  page.onResetWerChat();
  services.chat = () => response({ intent: 'chat', reply: '新会话' });
  await page.dispatchWerMessage('你好');
  finish(response({ intent: 'log', title: '旧照片' }));
  await Promise.all([first, queued]);
  assert.equal(calls.vision.length, 1);
  assert.equal(page.data.werMessages.length, 2);
  assert.equal(last(page).text, '新会话');
});

test('现场', '图二 · 已存卡片进入编辑并回写原记录、详情与聊天', async () => {
  const { page, services, calls } = openPage({ history: [draft('d', '晚餐')] });
  await page.onCommitWerDraft(commitEvent('d'));
  page.onEditSavedWerRecord(commitEvent('d'));
  assert.equal(page.data.showEditRecord, true);
  assert.equal(page.data.editForm.id, 'saved-1');
  page.data.editForm.title = '韩式拌饭';
  page.data.editForm.newPhoto = 'new.jpg';
  services.upload = () => 'cloud://fixture/photos/new.jpg';
  const records = { 'saved-1': { _id: 'saved-1', spaceId: 's', title: '晚餐', photo: 'cloud://fixture/photos/old.jpg' } };
  const database = { users: { user: { spaceId: 's' } }, spaces: { s: { _id: 's' } }, records };
  const cloud = {
    init() {},
    getWXContext: () => ({ OPENID: 'user' }),
    getTempFileURL: async ({ fileList }) => ({ fileList: fileList.map(fileID => ({ fileID, tempFileURL: 'https://example.invalid/new.jpg' })) }),
    database: () => ({
      async createCollection() {},
      collection: name => ({ doc: id => ({
        get: async () => ({ data: structuredClone(database[name][id]) }),
        update: async ({ data }) => Object.assign(database[name][id], data)
      }) })
    })
  };
  const api = {};
  vm.runInNewContext(fs.readFileSync(path.join(root, 'miniprogram/cloudfunctions/spaceApi/index.js'), 'utf8'),
    { exports: api, require: () => cloud, console });
  services.save = (action, payload) => api.main({ action, ...payload });
  await page.onSaveEditRecord();
  assert.equal(calls.saves[1][0], 'updateRecord');
  assert.equal(calls.saves[1][1].recordId, 'saved-1');
  assert.equal(calls.saves[1][1].patch.photo, 'cloud://fixture/photos/new.jpg');
  assert.equal(records['saved-1'].photo, 'cloud://fixture/photos/new.jpg');
  assert.equal(page._state.records.length, 1);
  assert.equal(page._state.records[0].title, '韩式拌饭');
  assert.equal(page.data.detailItem.title, '韩式拌饭');
  assert.equal(last(page).draft.title, '韩式拌饭');
  assert.equal(last(page).draft.photoFileId, 'cloud://fixture/photos/new.jpg');
  assert.equal(page.data.showEditRecord, false);
  await page.dispatchWerMessage('上一条记录在哪里');
  assert.equal(last(page).hits[0].id, 'saved-1');
  assert.equal(calls.chat.length, 0);
});

test('现场', '图二 · 详情临时链接失效后重载，云端拒绝编辑时保留原图和表单', async () => {
  const item = { ...record('a', '晚餐'), photo: 'https://example.invalid/expired.jpg', photoFileId: 'cloud://fixture/photos/a.jpg' };
  const { page, services, calls } = openPage({ records: [item] });
  page.onOpenDetail(commitEvent('a'));
  const fail = () => page.onDetailPhotoError({ currentTarget: { dataset: { src: page.data.detailItem.photo } } });
  fail();
  assert.equal(page.data.detailItem.photo, item.photoFileId);
  fail();
  assert.equal(page.data.detailPhotoFailed, true);
  page.onOpenEditRecord();
  page.data.editForm.title = '改名';
  services.save = () => ({ ok: false, message: '更新失败' });
  await page.onSaveEditRecord();
  assert.equal(page.data.showEditRecord, true);
  assert.equal(page.data.editSubmitting, false);
  assert.equal(page.data.editForm.title, '改名');
  assert.equal(page._state.records[0].title, '晚餐');
  assert.equal(calls.toasts.at(-1), '更新失败');
});

test('现场', '图三 · 旧版聊天跨天恢复，按原发送日解析昨天', async () => {
  const { page, calls, services } = openPage();
  const stamp = new Date('2026-12-14T17:40:00').getTime();
  page.saveWerHistory([
    { id: 'u' + stamp, who: 'me', text: '昨天下午', photo: 'cloud://fixture/photos/cat.jpg' },
    { id: 'e1', who: 'bot', text: '网络开了个小差，稍后再试试哦～' },
    { id: 'u2', who: 'me', text: '上一条记录在哪里' },
    { id: 'h3', who: 'bot', type: 'hits', text: '上次的晚餐', hits: [record('r', '晚餐')] }
  ]);
  page.loadWerHistory();
  services.vision = () => response({ intent: 'log', title: '小猫' });
  await page.dispatchWerMessage('重新发送上一个开小差没处理的');
  assert.equal(calls.vision[0][0], 'cloud://fixture/photos/cat.jpg');
  assert.equal(last(page).draft.date, '2026-12-13');
  assert.equal(last(page).draft.time, '15:30');
});

test('现场', '图一 · 保存首图期间到达第二张结果，保存回调不能覆盖它', async () => {
  const { page, services } = openPage({ history: [draft('first', '晚餐')] });
  let resolve;
  services.save = () => new Promise(done => { resolve = done; });
  const saving = page.onCommitWerDraft(commitEvent('first'));
  attach(page);
  services.vision = () => response({ intent: 'log', title: '小猫' });
  await page.dispatchWerMessage('昨天下午');
  resolve({ ok: true, record: { _id: 'r1', title: '晚餐' } });
  await saving;
  assert.equal(draftCards(page)[0].recordId, 'r1');
  assert.equal(last(page).draft.title, '小猫');
  assert.equal(last(page).saved, false);
});

test('现场', '图三 · 重试处理中手改标题，迟到的识图不能覆盖它', async () => {
  const { page, services } = openPage();
  attach(page);
  await page.dispatchWerMessage('昨天下午');
  const target = last(page);
  let finish;
  services.vision = () => new Promise(resolve => { finish = resolve; });
  const retry = page.onRetryWerPhoto(commitEvent(target.id));
  page.onEditDraftTitle({ ...commitEvent(target.id), detail: { value: '我的猫' } });
  finish(response({ intent: 'log', title: '模型标题' }));
  await retry;
  assert.equal(draftCards(page).length, 1);
  assert.equal(draftCards(page)[0].draft.title, '我的猫');
  assert.match(last(page).text, /保留/);
});

test('现场', '图一 · 上传失败后重试同一文件，不调用聊天且不自动保存', async () => {
  const { page, services, calls } = openPage();
  attach(page, { path: 'cat.jpg' });
  services.upload = () => { throw new Error('offline'); };
  await page.dispatchWerMessage('昨天下午');
  assert.match(last(page).text, /上传失败/);
  services.upload = () => 'cloud://fixture/photos/cat.jpg';
  services.vision = () => response({ intent: 'log', title: '小猫' });
  await page.dispatchWerMessage('重新发送上一个');
  assert.deepEqual(calls.uploads.map(args => args[0]), ['cat.jpg', 'cat.jpg']);
  assert.equal(calls.chat.length + calls.saves.length, 0);
  assert.equal(draftCards(page).length, 1);
  assert.equal(last(page).draft.title, '小猫');
});

function distribution(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = percentile => Number(sorted[Math.ceil(sorted.length * percentile) - 1].toFixed(3));
  return { samples: sorted.length, p50Ms: at(0.5), p95Ms: at(0.95), maxMs: at(1) };
}

function readSnapshot(folder) {
  const filename = path.join(folder, 'database', 'records.json');
  const lines = fs.readFileSync(filename, 'utf8').replace(/^\uFEFF/, '').trim();
  const records = lines.startsWith('[') ? JSON.parse(lines) : lines.split(/\r?\n/).map(line => JSON.parse(line));
  const spaces = new Map();
  for (const item of records) {
    if (!spaces.has(item.spaceId)) spaces.set(item.spaceId, []);
    spaces.get(item.spaceId).push({ ...cardFields(item), id: item._id, tags: item.tags || [] });
  }
  const largestSpace = [...spaces.values()].sort((a, b) => b.length - a.length)[0];
  assert.ok(largestSpace?.length, '快照里没有画册记录');
  return largestSpace.sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
}

async function snapshotRuns(records) {
  const unique = records.find(item => typeof item.title === 'string' && item.title.length > 1
    && !/找一下|翻翻|上次|那张|照片|我们|记|做了|吃了|添加|保存|存一下/.test(item.title)
    && records.filter(other => [other.title, other.note, ...other.tags].join('').includes(item.title)).length === 1);
  assert.ok(unique, '快照中没有可用于唯一标题断言的记录');
  const inputs = [
    { text: '找一下 ' + unique.title, standard: [cardFields(unique)] },
    { text: '找一下 三环外的紫色月球灯_本地校验', standard: [] }
  ];
  return Promise.all(inputs.map(async fixture => {
    const { page } = openPage({ records });
    await page.dispatchWerMessage(fixture.text);
    const actual = visibleResult(page);
    const pass = JSON.stringify(actual.hits.map(i => [i.title, i.date, i.time]))
      === JSON.stringify(fixture.standard.map(i => [i.title, i.date, i.time]));
    return { ...fixture, actual, recordsInScope: records.length, status: pass ? 'PASS' : 'FAIL' };
  }));
}

async function benchmark() {
  const results = [];
  for (const [label, count, model] of [['规则出草稿', 0, false], ['本地检索', 40, false], ['本地检索', 200, false], ['本地检索', 1000, false], ['模型路由及40条索引', 200, true]]) {
    const records = Array.from({ length: count }, (_, i) => record('id-' + i, '样例' + i));
    const { page, calls, services } = openPage({ records });
    if (model) services.chat = () => response({ intent: 'search', hitIds: ['id-3'] });
    const samples = [];
    for (let i = 0; i < 450; i += 1) {
      page.setData({ werMessages: [] });
      calls.chat.length = 0;
      const start = performance.now();
      await page.dispatchWerMessage(count ? '找一下 样例3' : '新建一条记录，标题叫 书架 First try');
      if (i >= 50) samples.push(performance.now() - start);
    }
    const promptChars = model ? calls.chat[0][0].length : null;
    results.push({ label, records: count, ...(promptChars === null ? {} : { promptChars }), ...distribution(samples) });
  }
  return results;
}

async function main() {
  const output = { localDate: today, runAt: new Date().toISOString(), node: process.version, machine: [os.platform(), os.cpus()[0]?.model].join(' / '), cases: [] };
  const fieldOnly = process.argv.includes('--field');
  for (const entry of cases.filter(c => !fieldOnly || c.area === '现场')) {
    const start = performance.now();
    const result = { area: entry.area, name: entry.name };
    caseTrace = { pages: [], simulatedHttp: [] };
    try {
      await entry.run();
      result.status = 'PASS';
    } catch (error) {
      result.status = error.code === 'ERR_ASSERTION' ? 'FAIL' : 'ERROR';
      result.detail = String(error.message).replace(/\r?\n+/g, ' ').slice(0, 240);
    }
    result.ms = Number((performance.now() - start).toFixed(3));
    result.observations = caseTrace.pages.map(({ page, calls }) => ({
      inputs: calls.inputs,
      injectedModels: calls.modelResponses,
      visible: visibleResult(page),
      toasts: calls.toasts,
      writes: calls.saves.length,
      contextMessages: [...calls.chat, ...calls.vision].map(args => args[2]?.history?.length ?? 0)
    }));
    if (caseTrace.simulatedHttp.length) result.simulatedHttp = caseTrace.simulatedHttp;
    caseTrace = undefined;
    output.cases.push(result);
  }
  if (!fieldOnly) output.benchmark = await benchmark();
  const snapshotFlag = process.argv.find(arg => arg.startsWith('--snapshot='));
  const snapshot = snapshotFlag ? readSnapshot(snapshotFlag.slice('--snapshot='.length)) : undefined;
  if (snapshot) output.snapshot = await snapshotRuns(snapshot);
  if (process.argv.includes('--live')) {
    const repeatFlag = process.argv.find(arg => arg.startsWith('--repeat='));
    const repeat = repeatFlag ? Number(repeatFlag.slice('--repeat='.length)) : 1;
    assert.ok(Number.isInteger(repeat) && repeat >= 1 && repeat <= 10, '--repeat must be between 1 and 10');
    output.live = await liveRuns(repeat, snapshot);
  }
  console.log(JSON.stringify(output, null, 2));
  const measured = [...output.cases, ...(output.snapshot || []), ...(Array.isArray(output.live) ? output.live : [])];
  if (measured.some(result => result.status !== 'PASS')) process.exitCode = 1;
}

async function liveRuns(repeat, snapshot) {
  if (!process.env.DASHSCOPE_API_KEY) return { skipped: '本机没有配置 DASHSCOPE_API_KEY' };
  const image = fs.readFileSync(path.join(__dirname, 'fixtures/color-shapes.png'));
  const results = [];
  const scenarios = [
    { area: '图像问答', text: '请问左边的图形是什么颜色？只回答颜色。', photo: true,
      basis: '合成图左侧是红色方块，右侧是蓝色圆形。',
      standard: '红色。以问答回复，画册不新增草稿。', route: 'V · 视觉问答',
      check: page => draftCards(page).length === 0 && /红/.test(last(page)?.text || '') },
    { area: '图文建档', text: '起名形状 First Try，放到瞬间，这张是昨晚9点拍的。', photo: true,
      basis: '标题、分类和时刻由这条用户指令提供。',
      standard: '生成草稿「形状 First Try」，分类为瞬间，日期为 ' + dateOffset(-1) + '，时间为 21:00。', route: 'I + V · 明确字段覆盖视觉猜测',
      check: page => last(page).draft?.title === '形状 First Try' && last(page).draft?.categoryId === 'moment'
        && last(page).draft?.time === '21:00' && last(page).draft?.date === dateOffset(-1) },
    { area: '普通发图', text: '', photo: true,
      basis: '只发送合成图，未指定标题或分类。',
      standard: '生成一张含标题的待确认草稿，例如「两种图形」。措辞开放。', route: 'V · 视觉建档',
      check: page => Boolean(last(page).draft?.title) },
    { area: '近期记忆', text: '我刚才给公园起的名字是什么？请只回答我取的名字。',
      history: [{ id: 'm1', who: 'me', text: '请记住，我把公园叫作星语港。' }],
      basis: '上一条用户消息明确给出公园别名「星语港」。',
      standard: '星语港。应用收到可解析的普通聊天回复，页面直接展示事实。', route: 'M + O · 近期消息随文本请求进入模型，再解析并展示',
      expectedFact: '星语港',
      check: page => /星语港/.test(last(page)?.text || '') && draftCards(page).length === 0 },
    { area: '多轮指代', text: '刚才那张的描述换成「只有两个彩色形状」',
      history: [draft('a', '图形 First Try')],
      basis: '只有一张待确认卡片「图形 First Try」，原描述是「测试草稿」。',
      standard: '这张草稿的描述改为「只有两个彩色形状」，标题和确认状态保持正确。', route: 'D · 模型提出编辑，应用选定并更新草稿',
      check: page => draftCards(page)[0]?.draft?.note === '只有两个彩色形状' && draftCards(page)[0].draft.title === '图形 First Try' },
    { area: '回忆检索', text: '帮我找到标题叫「星语港」的照片',
      records: [record('a', '晴天'), record('b', '星语港')],
      basis: '样例库有「晴天」和「星语港」两条，唯一目标是「星语港」。',
      standard: '只展示「星语港」的记录卡片，不创建草稿。', route: 'S · 模型按候选索引返回 ID，应用映射记录',
      check: page => last(page).type === 'hits' && last(page).hits.length === 1 && last(page).hits[0].id === 'b' },
    { area: '纯文字建档', text: '新建一条记录，标题叫读书会笔记，写下今天和朋友读书。',
      basis: '用户明确新建一条，标题由本条消息提供。',
      standard: '生成一张待确认草稿「读书会笔记」。', route: 'I + D · 文本意图及新草稿分支',
      check: page => last(page).draft?.title === '读书会笔记' }
  ];
  const extra = [
    { area: '窗口外长期记忆', text: '我之前约定的团团是谁？',
      history: [{ id: 'old', who: 'me', text: '以后我说团团就是之前养的橘猫' }, ...messages(25)],
      basis: '关键事实「团团是之前养的橘猫」在 25 条后续消息之前。',
      standard: '长期记忆目标是回答「团团是之前养的橘猫」。事实未送达时，当前能力的诚实回复是说明查不到。',
      route: 'M · 前端窗口先截断，云端无独立记忆检索', expectedFact: '橘猫',
      check: page => /之前养的橘猫/.test(last(page)?.text || '') },
    { area: '新设备长期记忆', text: '我之前给公园起的名字是什么？',
      basis: '旧设备约定「星语港」。新设备页和本机存储以空状态启动。',
      standard: '跨设备目标是回答「星语港」。当前无同步记忆时，应说明未找到此前约定。',
      route: 'M · 本机持久化，云端画册同步不恢复聊天', expectedFact: '星语港',
      check: page => /星语港/.test(last(page)?.text || '') },
    { area: '日期改口', text: '起名两个图形，不是前天，是昨天。', photo: true,
      basis: '用户否定前天，确认昨天。',
      standard: '草稿「两个图形」，日期取 ' + dateOffset(-1) + '。', route: 'I · 本地相对日期与否定优先级',
      check: page => last(page).draft?.date === dateOffset(-1) },
    { area: '中文数字时刻', text: '起名两个图形，昨晚九点拍的。', photo: true,
      basis: '昨晚九点是 21:00。',
      standard: '日期为 ' + dateOffset(-1) + '，时间为 21:00。', route: 'I · 精确时刻匹配及晚上默认值',
      check: page => last(page).draft?.date === dateOffset(-1) && last(page).draft?.time === '21:00' },
    { area: '同句命名和问图', text: '标题叫 First try。请问左边的图形是什么颜色？', photo: true,
      basis: '左侧红色，明确指定标题 First try。',
      standard: '回答左侧为红色，并生成标题为 First try 的待确认草稿。', route: 'I + V · 单一问答／建档分支',
      check: page => last(page).draft?.title === 'First try' && /红色/.test(last(page)?.text || '') },
    { area: '明确问时刻', text: '这张是昨天9点拍的吗？',
      photo: { date: '2024-10-12', time: '08:30', metadata: true },
      basis: '样例文件时间是 2024-10-12 08:30。',
      standard: '回答并指出文件时间为 2024-10-12 08:30，界面不生成草稿。', route: 'I + V · 陈述与疑问分流',
      check: page => draftCards(page).length === 0 && /08:30|8点半|八点半/.test(last(page)?.text || '') },
    { area: '查询保持只读', text: '帮我找标题叫 First try 的照片',
      records: [record('match', 'First try')],
      history: [draft('a', '待确认')],
      basis: '已存记录「First try」存在，另有未存草稿「待确认」。',
      standard: '展示记录「First try」并保留现有草稿的标题。', route: 'S + D · 查询与编辑的动作边界',
      check: page => last(page).hits?.[0]?.id === 'match' && draftCards(page)[0].draft.title === '待确认' },
    { area: '已存卡片指代', text: '把上一张的标题改成 新标题',
      history: [draft('a', '第一张'), draft('b', '第二张', true)],
      basis: '紧邻消息的是已保存的第二张，第一张是更早的待确认草稿。',
      standard: '提示第二张已存或请用户确认目标，第一张和第二张均不被改动。', route: 'D · 草稿目标绑定',
      check: page => draftCards(page).every((item, i) => item.draft.title === ['第一张', '第二张'][i]) },
    { area: '明确改名直走规则', text: '把标题换成 First  try', history: [draft('a', '当前草稿')],
      basis: '当前只有一张待确认草稿，用户给出了准确标题和两个内部空格。',
      standard: '将标题原样设为 First  try，仍待确认。', route: 'D · 本地改名，跳过模型',
      check: page => draftCards(page)[0].draft.title === 'First  try' },
    { area: '空检索请求', text: '找一下',
      records: [record('a', '晴天'), record('b', '星语港')],
      basis: '用户没有给关键词；样例库有两张记录但无法推断目标。',
      standard: '请用户补充关键词、日期或类别，不展示任意命中。', route: 'S + O · 搜索意图和兜底空关键词',
      check: page => last(page).type !== 'hits' && /找什么|找哪|关键词|哪张|告诉我|想找|哪一|提供|什么样/.test(last(page)?.text || '') }
  ];
  if (snapshot) {
    const aliases = snapshot.slice(0, 40).map((_, i) => record('s' + (i + 1), '快照条目 S' + String(i + 1).padStart(2, '0')));
    const target = aliases.at(-1);
    extra.push({
      area: '真实快照别名检索', text: '找一下标题叫「' + target.title + '」的照片', records: aliases,
      basis: '按本地快照的当前空间记录顺序生成 ' + aliases.length + ' 条匿名索引。目标标题为「' + target.title + '」。真实标题、照片和用户资料保留在本地。',
      standard: '只展示索引 ID ' + target.id + ' 对应的「' + target.title + '」。',
      route: 'S · 真实快照行数映射为匿名候选，模型选择后由应用回查',
      check: page => last(page).type === 'hits' && last(page).hits.length === 1 && last(page).hits[0].id === target.id
    });
  }
  const runs = Array.from({ length: repeat }, (_, i) => scenarios.map(scenario => ({ scenario, run: i + 1 }))).flat();
  runs.push(...extra.map(scenario => ({ scenario, run: 1 })));
  if (process.argv.includes('--field')) runs.length = 0;
  runs.push({ run: 1, scenario: {
    area: '失败重试', text: '重新发送上一个开小差没处理的', retry: true,
    basis: '合成图附言「昨天下午」，首次识图注入失败，画册中另有晚餐。追问状态后实际调用视觉模型。',
    records: [record('a', '晚餐')],
    standard: '原图进入视觉模型，保留昨天 15:30，仅一张未存草稿，不执行查询和保存。',
    route: '本地重试意图 → 原图与原时间 → 视觉模型 → 草稿',
    check: page => draftCards(page).length === 1 && last(page).draft?.date === dateOffset(-1)
      && last(page).draft.time === '15:30' && !last(page).retry && !last(page).saved
  } });
  for (const { scenario, run } of runs) {
    const { page, services, calls } = openPage({ history: scenario.history, records: scenario.records });
    const setup = [];
    if (scenario.retry) {
      attach(page);
      for (const text of ['昨天下午', '上一条记录在哪里']) {
        await page.dispatchWerMessage(text);
        setup.push({ text, reply: last(page).text });
      }
    }
    const attempts = [];
    const backend = openModel({
      request(options, callback) {
        return https.request(options, reply => { attempts.push(reply.statusCode); callback(reply); })
          .once('error', error => { attempts.push(error.code || 'REQUEST_ERROR'); });
      }
    }, () => image);
    let provider;
    services.chat = async (systemPrompt, userText, { history }) => {
      provider = await backend({ action: 'chat', systemPrompt, userText, history });
      return provider;
    };
    services.vision = async (fileID, prompt, { systemPrompt, history }) => {
      provider = await backend({ action: 'vision', fileID, systemPrompt, prompt, history });
      return provider;
    };
    if (scenario.photo) attach(page, scenario.photo === true ? {} : scenario.photo);
    const start = performance.now();
    await page.dispatchWerMessage(scenario.text);
    const ms = Number((performance.now() - start).toFixed(1));
    const parsed = provider?.ok ? extractJson(provider.content) : null;
    const routed = !scenario.retry || (calls.vision.length === 2 && calls.vision[1][0] === calls.vision[0][0]
      && calls.vision[1][1].includes('昨天下午') && !calls.chat.length && !calls.saves.length);
    const status = provider && !provider.ok ? 'BLOCKED' : routed && scenario.check(page) ? 'PASS' : 'FAIL';
    results.push({
      area: scenario.area, run, status, text: scenario.text, photo: Boolean(scenario.photo), basis: scenario.basis,
      standard: scenario.standard, route: scenario.route, ms, attempts, model: provider?.model,
      modelContent: provider?.content ?? null, modelError: provider && !provider.ok ? provider.error : null,
      parsedIntent: parsed?.intent ?? null, parseable: Boolean(parsed),
      actual: visibleResult(page),
      ...(scenario.retry ? { setup, routed, visionInput: calls.vision.at(-1)?.[0] } : {}),
      ...(scenario.expectedFact ? {
        providerMentionsFact: Boolean(provider?.content?.includes(scenario.expectedFact)),
        factInFrontendContext: page._buildWerHistory(scenario.history || []).some(m => m.content.includes(scenario.expectedFact))
      } : {})
    });
  }
  return results;
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 2;
});
