'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const folder = path.resolve(__dirname, '../miniprogram/pages/index');
const pageScript = new vm.Script(fs.readFileSync(path.join(folder, 'index.js'), 'utf8'));
const template = fs.readFileSync(path.join(folder, 'index.wxml'), 'utf8');

function open(width = 375, height = 812, storage = new Map(), inset = 34) {
  let page;
  const wx = {
    getWindowInfo: () => ({ windowWidth: width, windowHeight: height, screenHeight: height, safeArea: { bottom: height - inset } }),
    getMenuButtonBoundingClientRect: () => ({ bottom: 76 }),
    getStorageSync: key => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, value)
  };
  pageScript.runInNewContext({
    wx, Page: def => { page = def; },
    require: id => id.endsWith('/cloudClient') ? {} : require(path.resolve(folder, id))
  });
  page.setData = changes => Object.assign(page.data, changes);
  page.initSafeArea();
  page.onTapWerOrb();
  return page;
}

// 从实际页面模板解析绑定，避免直接调用一个用户根本触发不了的方法。
function gesture(page, cls, start, id = 0) {
  const tag = template.match(new RegExp('<view class="' + cls + '"[^>]*>'))[0];
  const attr = Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
  const fire = (type, point, identifier = id) => {
    const touches = point ? [{ identifier, ...point }] : [];
    page[attr['catch' + type]]({
      type, currentTarget: { dataset: { mode: attr['data-mode'] } },
      touches: type === 'touchend' ? [] : touches, changedTouches: touches
    });
  };
  fire('touchstart', start);
  return fire;
}

const xy = (clientX, clientY) => ({ clientX, clientY });
const rect = p => ({ ...p._werPanelRect() });

test('拖动标题栏支持两个轴，松手保存位置，重开恢复', () => {
  const storage = new Map();
  const p = open(375, 812, storage);
  const before = rect(p);
  const fire = gesture(p, 'wer-head-left', xy(70, 180));
  fire('touchmove', xy(58, 240));
  assert.deepEqual(rect(p), { ...before, left: before.left - 12, top: before.top + 60 });
  assert.equal(storage.size, 0);
  fire('touchend', xy(60, 242));
  assert.equal(rect(p).left, before.left - 10);
  assert.deepEqual(rect(open(375, 812, storage)), rect(p));
});

test('右下角支持单独缩宽、增高，手势中显示尺寸，不触发发送', () => {
  const storage = new Map();
  const p = open(390, 844, storage);
  const before = rect(p);
  const fire = gesture(p, 'wer-resize-grip', xy(344, 598));
  assert.equal(p.data.werAdjusting, true);
  fire('touchmove', xy(300, 598));
  assert.deepEqual(rect(p), { ...before, w: before.w - 44 });
  fire('touchend', xy(300, 645));
  assert.deepEqual(rect(p), { ...before, w: before.w - 44, panelHeight: before.panelHeight + 47 });
  assert.equal(p.data.werAdjusting, false);
  assert.equal(p.data.werMessages.length, 0);
  assert.deepEqual(rect(open(390, 844, storage)), rect(p));
});

test('顶部手柄支持 page 坐标，第二根手指和中断后的移动无效', () => {
  const p = open();
  const before = rect(p);
  const fire = gesture(p, 'wer-drag-bar-wrap', { pageX: 120, pageY: 400 });
  fire('touchmove', xy(100, 100), 1);
  fire('touchend', xy(100, 100), 1);
  assert.deepEqual(rect(p), before);
  fire('touchmove', { pageX: 126, pageY: 357 });
  fire('touchcancel');
  fire('touchmove', xy(15, 15));
  assert.deepEqual(rect(p), { ...before, left: before.left + 6, top: before.top - 43 });
});

for (const [width, height, inset] of [[320, 568, 0], [375, 812, 34], [430, 932, 34], [844, 390, 21], [768, 1024, 20]]) {
  test(width + '×' + height + ' 触及四边并缩放到极限，按钮仍在可见范围', () => {
    const p = open(width, height, new Map(), inset);
    const fire = gesture(p, 'wer-head-left', xy(100, 100));
    fire('touchmove', xy(-5000, -5000));
    assert.equal(rect(p).left, 8);
    assert.equal(rect(p).top, 90);
    fire('touchend', xy(5000, 5000));
    assert.equal(rect(p).top + rect(p).panelHeight, height - inset - 8);
    assert.equal(rect(p).left + rect(p).w, width - 8);
    const resize = gesture(p, 'wer-resize-grip', xy(200, 300));
    resize('touchmove', xy(-5000, -5000));
    assert.equal(rect(p).w, 244);
    assert.equal(rect(p).panelHeight, 260);
    resize('touchend', xy(5000, 5000));
    assert.deepEqual(rect(p), { left: 8, top: 90, w: width - 16, panelHeight: height - inset - 98 });
  });
}

test('尺寸滑杆和恢复默认不改聊天内容，窗口改变时回到可见区域', () => {
  const p = open();
  const initial = rect(p);
  p.data.werInput = '未发出';
  p.onOpenWerSize();
  for (const [axis, value] of [['width', 277], ['height', 391]]) {
    p.onWerSizeSlider({ currentTarget: { dataset: { axis } }, detail: { value } });
  }
  assert.deepEqual(rect(p), { ...initial, w: 277, panelHeight: 391 });
  p.onRestoreWerDefault();
  assert.deepEqual(rect(p), initial);
  p.onCloseWerSize();
  assert.equal(p.data.showWerSize, false);
  p.onResize({ size: { windowWidth: 320, windowHeight: 480 } });
  assert.ok(rect(p).left + rect(p).w <= 312);
  assert.ok(rect(p).top + rect(p).panelHeight <= 438);
  assert.equal(p.data.werInput, '未发出');
});

test('拖动悬浮球后，下一次点击能直接打开窗口', () => {
  const p = open();
  p.onCloseWerPanel();
  p.onWerOrbTouchStart();
  p.onWerOrbMove({ detail: { source: 'touch' } });
  p.onWerOrbTouchStart();
  p.onTapWerOrb();
  assert.equal(p.data.showWerPanel, true);
});

test('兼容历史 h、panelHeight 和越界的旧尺寸', () => {
  const saved = new Map([['shiguang_wer_panel_size_v1', { w: 265, h: 220 }]]);
  assert.equal(rect(open(375, 812, saved)).panelHeight, 339);
  saved.set('shiguang_wer_panel_size_v1', { w: 2000, panelHeight: 900, left: -10, top: 1000 });
  assert.deepEqual(rect(open(375, 812, saved)), { left: 8, top: 90, w: 359, panelHeight: 680 });
});
