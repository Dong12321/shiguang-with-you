const {
  DEFAULT_USERS,
  PALETTES,
  DM_THEMES,
  DEFAULT_CATEGORIES,
  ALL_DOCK_MODULES,
  DEFAULT_DOCK_SLOTS,
  DEFAULT_COUNTDOWNS,
  DEFAULT_WISHLIST,
  DEFAULT_COVER_CONFIG,
  INITIAL_RECORDS
} = require('../../data/mockData');

const {
  pad2,
  getTodayStr,
  getNowTimeStr,
  guessCategoryIcon,
  parseUserDirectives,
  inferMealType,
  formatDateMeta,
  calcDaysMatter,
  parseJpegExifDate,
  parseFilenameDate,
  parseVideoCreationDate,
  buildCalendarCells,
  extractJson
} = require('../../utils/helper');

const {
  uploadPhotoToCloud,
  uploadVideoToCloud,
  callSpaceApi,
  callXiaowerVision,
  callXiaowerChat
} = require('../../utils/cloudClient');

const PREFS_KEY = 'shiguang_personal_prefs_v3';
const LOCAL_FALLBACK_KEY = 'shiguang_v3_state';
const WER_HISTORY_KEY = 'shiguang_wer_history_v1';
const WER_PANEL_SIZE_KEY = 'shiguang_wer_panel_size_v1';
const WER_MARGIN = 8;

function clampPanel(value, min, max) {
  return Math.max(min, Math.min(max, Math.round(value)));
}

function panelTouch(e, id) {
  const points = e.touches && e.touches.length ? e.touches : e.changedTouches;
  if (!points) return null;
  const t = id == null ? points[0] : Array.from(points).find(p => p.identifier === id);
  if (!t) return null;
  const x = Number.isFinite(t.clientX) ? t.clientX : t.pageX;
  const y = Number.isFinite(t.clientY) ? t.clientY : t.pageY;
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y, id: t.identifier } : null;
}

let werSequence = 0;
const werId = prefix => prefix + Date.now() + '_' + (++werSequence);
const retryPhotoRequest = /^(?:(?:请|帮我|麻烦|再帮我)\s*)*(?:重新发送|重发|重试|重新处理|重新识别|再发一次|再试一次|再发一遍)(?:一下)?(?:上一个|上一张|上一条|刚才|刚刚|那个|那张|这张|之前|的|开小差|没处理|未处理|没发出去|失败|没成功|上传|照片|图片|图|记录|消息|[，,。！!\s])*$/;

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

Page({
  data: {
    statusBarTop: 44,
    subpageTopPad: 96,
    winWidth: 375,
    winHeight: 812,

    // 小wer 图标与对话框可拖动位置
    werOrbX: 310,
    werOrbY: 560,
    werPanelLeft: 17,
    werPanelTop: 150,
    werPanelWidth: 340,
    werPanelHeight: 420,
    werBottomInset: 0,
    showWerSize: false,
    werBounds: {},
    werAdjusting: false,

    // 云端双人同步状态
    cloudReady: false,
    cloudSyncing: false,
    spaceName: '食光与你',
    spaceInviteCode: '',
    spaceMembers: [],
    memberCount: 1,
    joinCodeDraft: '',
    importingSeed: false,

    // 个人外观与底部栏偏好（按本机独立保存，两人皮肤互不干扰）
    themeMode: 'light',
    themePalette: 'cream',
    themeRadius: 'soft',
    palettes: PALETTES,
    paletteNames: PALETTES.map(p => p.name),
    paletteIndex: 0,
    currentPaletteObj: PALETTES[0],
    dmThemes: DM_THEMES,

    activePage: 'home',
    homeView: 'wall',
    currentRole: 'me',
    currentRoleName: '我',
    users: DEFAULT_USERS,
    heroAvatars: [],

    dockLeft: [],
    dockRight: [],
    dockSlotItems: [],
    editingSlotIdx: 3,
    dockPoolItems: [],

    heroPhotos: [],
    heroActiveIdx: 0,
    pinnedDmView: null,

    categoryChips: [],
    allCatsSelected: true,
    multiSelectCount: 0,

    wallGroups: [],

    calYear: 2026,
    calMonth: 11,
    selectedCalDate: '2026-11-18',
    selectedCalLabel: '11月18日 周三',
    carouselEnabled: true,
    carouselTick: 0,
    weekdays: ['日', '一', '二', '三', '四', '五', '六'],
    calendarCells: [],
    selectedDayItems: [],

    leafGroups: [],

    countdownViews: [],
    showDmFocus: false,
    dmFocusView: null,
    showDmEditor: false,
    dmForm: {
      id: null,
      title: '',
      date: '2027-01-01',
      repeatYearly: false,
      pinned: false,
      theme: 'sunset'
    },

    spinPick: null,
    isSpinning: false,
    spinFilter: 'all',
    spinFilterOptions: [
      { id: 'all', label: '🍽️ 全部' },
      { id: '午餐', label: '☀️ 午餐' },
      { id: '晚餐', label: '🌙 晚餐' },
      { id: '夜宵', label: '🍢 夜宵' },
      { id: 'date', label: '☕ 探店' }
    ],
    spinPoolCount: 0,
    spinRecentMeals: [],
    mealTotalCount: 0,

    wishlist: [],
    filteredWishlist: [],
    wishFilter: 'all',
    wishDoneCount: 0,
    wishTotalCount: 0,
    wishProgressStyle: 'width:0%;',
    wishPresets: ['🍲 一起吃顿热乎火锅', '🌅 去看一场日落', '🎬 周末宅家看电影', '🍰 打卡一家甜品店'],
    wishDraft: '',

    statRows: [],
    activeDaysCount: 0,
    totalLikesCount: 0,
    totalCommentsCount: 0,
    memberStats: [],
    timeSlotStats: [],
    topTags: [],
    totalRecordCount: 0,

    blindPick: null,
    blindDaysAgoLabel: '',
    blindShuffling: false,
    blindHistory: [],

    werTucked: false,
    showWerPanel: false,
    werMessages: [],
    werDynamicSuggs: [],
    werInput: '',
    werPendingPhoto: '',
    werPendingVideo: '',
    werPendingIsLive: false,
    werPendingDate: '',
    werPendingTime: '',
    werPendingExifFound: false,
    werBusy: false,
    werQueued: 0,

    showDetail: false,
    detailItem: null,
    detailPlayingLive: false,
    commentDraft: '',

    showEditRecord: false,
    editForm: {
      id: '',
      title: '',
      note: '',
      categoryId: 'meal',
      date: '',
      time: '',
      tagsText: ''
    },
    editCatOptions: [],
    editSubmitting: false,

    showPublish: false,
    pubPhoto: '',
    pubPhotoFileId: '',
    pubVideo: '',
    pubIsLive: false,
    pubCategoryId: 'meal',
    pubDate: '',
    pubTime: '',
    pubTitle: '',
    pubNote: '',
    pubTags: ['#日常'],
    pubTagsText: '#日常',
    pubAiLoading: false,
    pubSubmitting: false,
    pubCatOptions: [],

    showCover: false,
    coverTab: 'slideshow',
    coverMode: 'slideshow',
    coverCatChips: [],
    coverPickCat: 'all',
    coverPhotoChoices: [],
    coverFixedPhoto: '',

    showAvatar: false,
    avatarRole: 'me',
    avatarUser: DEFAULT_USERS.me,
    avatarNameDraft: '我',

    showCatMgr: false,
    catManageList: [],
    editingCatId: '',
    newCatIcon: '✈️',
    newCatName: ''
  },

  _state: null,
  _prefs: null,
  _myOpenid: '',
  _membersById: {},
  _heroTimer: null,
  _calTimer: null,
  _spinTimer: null,
  _werGesture: null,

  onLoad(options) {
    this.initSafeArea();
    this.loadPersonalPrefs();
    this.loadLocalFallbackState();
    this.loadWerHistory();
    this.recomputeAll();
    this.syncNavBarColor();
    this.startTimers();

    const inviteCode = (options && options.inviteCode) || '';
    this.syncFromCloud(inviteCode, false);
  },

  onShow() {
    this.startTimers();
    const now = Date.now();
    if (this.data.cloudReady && (!this._lastSyncTs || now - this._lastSyncTs > 3000)) {
      this._lastSyncTs = now;
      this.syncFromCloud('', true);
    }
  },

  onHide() {
    if (this._werGesture) this.onWerGestureEnd({ type: 'touchcancel' });
    this.stopTimers();
  },

  onUnload() {
    this._cancelWerQueue();
    this.stopTimers();
    if (this._spinTimer) clearInterval(this._spinTimer);
  },

  onPullDownRefresh() {
    this.syncFromCloud('', false).finally(() => {
      wx.stopPullDownRefresh();
    });
  },

  onShareAppMessage() {
    const code = this.data.spaceInviteCode;
    return {
      title: `邀请你加入「${this.data.spaceName}」，一起记录我们的三餐与日常 ♥`,
      path: code ? `/pages/index/index?inviteCode=${code}` : '/pages/index/index',
      imageUrl: this.data.heroPhotos[0] || '/assets/photos/IMG_9749.jpg'
    };
  },

  onResize(e) {
    this.initSafeArea(e.size);
  },

  initSafeArea(size) {
    let win = {};
    let menu;
    try { win = (wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()) || {}; } catch (e) {}
    try { menu = wx.getMenuButtonBoundingClientRect(); } catch (e) {}
    const winWidth = (size && size.windowWidth) || win.windowWidth || 375;
    const winHeight = (size && size.windowHeight) || win.windowHeight || 812;
    const statusBarTop = win.statusBarHeight || (menu && menu.top) || 44;
    const subpageTopPad = menu && menu.bottom ? menu.bottom + 14 : statusBarTop + 46;
    const werBottomInset = win.safeArea ? Math.max(0, (win.screenHeight || winHeight) - win.safeArea.bottom) : 0;
    const bottom = Math.max(1, winHeight - werBottomInset - WER_MARGIN);
    const top = Math.min(subpageTopPad, Math.max(0, bottom - 240));
    const maxW = Math.max(1, winWidth - 2 * WER_MARGIN);
    const maxH = bottom - top;
    this._werGesture = null;
    this.setData({
      statusBarTop, subpageTopPad, winWidth, winHeight, werBottomInset,
      werOrbX: Math.max(12, winWidth - 68),
      werOrbY: Math.max(120, winHeight - 172),
      werAdjusting: false,
      werBounds: { top, bottom, maxW, maxH, minW: Math.min(244, maxW), minH: Math.min(260, maxH) }
    });
    let saved;
    try { saved = wx.getStorageSync(WER_PANEL_SIZE_KEY); } catch (e) {}
    this._restoreWerPanel(saved || {});
  },

  _restoreWerPanel(saved) {
    const { winWidth, winHeight } = this.data;
    // 兼容旧版本只保存宽度和聊天区高度的格式。
    const w = Number(saved.w) || Math.min(460, winWidth * 0.86);
    const panelHeight = Number(saved.panelHeight) ||
      (Number(saved.h) ? Number(saved.h) + 238 * winWidth / 750 : winHeight * 0.54);
    this._setWerPanel({
      w, panelHeight,
      left: Number.isFinite(saved.left) ? saved.left : (winWidth - w) / 2,
      top: Number.isFinite(saved.top) ? saved.top : winHeight * 0.2
    });
  },

  _werPanelRect() {
    const { werPanelLeft: left, werPanelTop: top, werPanelWidth: w, werPanelHeight: panelHeight } = this.data;
    return { left, top, w, panelHeight };
  },

  _setWerPanel(rect) {
    const { minW, minH, maxW, maxH, top, bottom } = this.data.werBounds;
    const width = clampPanel(rect.w, minW, maxW);
    const height = clampPanel(rect.panelHeight, minH, maxH);
    const next = {
      werPanelLeft: clampPanel(rect.left, WER_MARGIN, this.data.winWidth - WER_MARGIN - width),
      werPanelTop: clampPanel(rect.top, top, bottom - height),
      werPanelWidth: width,
      werPanelHeight: height
    };
    if (Object.keys(next).some(k => next[k] !== this.data[k])) this.setData(next);
  },

  _saveWerPanel() {
    try { wx.setStorageSync(WER_PANEL_SIZE_KEY, this._werPanelRect()); } catch (e) {}
  },

  onWerGestureStart(e) {
    const start = panelTouch(e);
    if (!start || this._werGesture) return;
    const resize = e.currentTarget.dataset.mode === 'resize';
    this._werGesture = { start, resize, rect: this._werPanelRect() };
    if (resize) this.setData({ werAdjusting: true });
  },

  onWerGestureMove(e) {
    const g = this._werGesture;
    if (!g) return;
    const t = panelTouch(e, g.start.id);
    if (!t) return;
    const dx = t.x - g.start.x;
    const dy = t.y - g.start.y;
    const { left, top, w, panelHeight } = g.rect;
    this._setWerPanel(g.resize
      ? { left, top, w: w + dx, panelHeight: panelHeight + dy }
      : { left: left + dx, top: top + dy, w, panelHeight });
  },

  onWerGestureEnd(e) {
    const g = this._werGesture;
    if (!g) return;
    if (e.type !== 'touchcancel' && e.changedTouches && e.changedTouches.length) {
      const end = { touches: e.changedTouches };
      if (g.start.id != null && Array.from(e.changedTouches).every(t => t.identifier != null && t.identifier !== g.start.id)) return;
      this.onWerGestureMove(end);
    }
    this._werGesture = null;
    if (g.resize) this.setData({ werAdjusting: false });
    this._saveWerPanel();
  },

  onOpenWerSize() {
    this.setData({ showWerSize: true });
  },

  onWerSizeSlider(e) {
    const key = e.currentTarget.dataset.axis === 'width' ? 'w' : 'panelHeight';
    this._setWerPanel({ ...this._werPanelRect(), [key]: e.detail.value });
  },

  onRestoreWerDefault() {
    this._restoreWerPanel({});
  },

  onCloseWerSize() {
    this._saveWerPanel();
    this.setData({ showWerSize: false });
  },

  loadWerHistory() {
    try {
      const saved = wx.getStorageSync(WER_HISTORY_KEY);
      if (Array.isArray(saved) && saved.length) {
        const werMessages = saved.slice(-20);
        // 旧版本只在后续发言时才可能把通用错误存进历史，严格配对相邻的原图。
        werMessages.forEach((m, i) => {
          const prev = werMessages[i - 1];
          if (m.who !== 'bot' || m.text !== '网络开了个小差，稍后再试试哦～' || !prev ||
              prev.who !== 'me' || !prev.photo || !/^u\d{13}$/.test(prev.id) || /◎ LIVE/.test(prev.text)) return;
          const sent = new Date(Number(prev.id.slice(1)));
          const pDate = `${sent.getFullYear()}-${pad2(sent.getMonth() + 1)}-${pad2(sent.getDate())}`;
          const pTime = `${pad2(sent.getHours())}:${pad2(sent.getMinutes())}`;
          const text = prev.text === '（发了一张照片）' ? '' : prev.text;
          m.retry = { text, photo: prev.photo, video: '', isLive: false, pDate, pTime, exifFound: false,
            directive: parseUserDirectives(text, this._state.categories, pDate, pTime, pDate) };
          m.text = '这张照片上次处理失败，若原图已失效请重新选图。';
        });
        this.setData({ werMessages });
      }
    } catch (e) {}
  },

  saveWerHistory(msgs) {
    try {
      const clean = (msgs || []).filter(m => !m.loading).slice(-20)
        .map(m => m.saving ? { ...m, saving: false } : m);
      wx.setStorageSync(WER_HISTORY_KEY, clean);
    } catch (e) {}
  },

  loadPersonalPrefs() {
    let p = null;
    try { p = wx.getStorageSync(PREFS_KEY); } catch (e) {}
    this._prefs = (p && p.theme) ? p : {
      theme: { mode: 'light', palette: 'cream', radius: 'soft' },
      dockSlots: deepClone(DEFAULT_DOCK_SLOTS),
      selectedCats: [],
      carouselEnabled: true
    };
  },

  savePersonalPrefs() {
    try { wx.setStorageSync(PREFS_KEY, this._prefs); } catch (e) {}
  },

  loadLocalFallbackState() {
    let saved = null;
    try { saved = wx.getStorageSync(LOCAL_FALLBACK_KEY); } catch (e) {}
    if (saved && Array.isArray(saved.records)) {
      this._state = saved;
    } else {
      this._state = {
        spaceName: '食光与你',
        inviteCode: '',
        users: deepClone(DEFAULT_USERS),
        members: [
          Object.assign({ openid: 'me', isMe: true }, DEFAULT_USERS.me),
          Object.assign({ openid: 'ta', isMe: false }, DEFAULT_USERS.ta)
        ],
        categories: deepClone(DEFAULT_CATEGORIES),
        countdowns: deepClone(DEFAULT_COUNTDOWNS),
        wishlist: deepClone(DEFAULT_WISHLIST),
        coverConfig: deepClone(DEFAULT_COVER_CONFIG),
        records: deepClone(INITIAL_RECORDS)
      };
    }
    this._rebuildMemberMap();
    const meals = this._state.records.filter(r => r.categoryId === 'meal');
    this._spinId = (meals[0] && meals[0].id) || '';
    this._blindId = (this._state.records[0] && this._state.records[0].id) || '';
  },

  saveLocalFallbackState() {
    try { wx.setStorageSync(LOCAL_FALLBACK_KEY, this._state); } catch (e) {}
  },

  _rebuildMemberMap() {
    this._membersById = {};
    const list = this._state.members || [];
    list.forEach(m => { this._membersById[m.openid] = m; });
    if (this._state.users) {
      if (this._state.users.me && !this._membersById.me) this._membersById.me = this._state.users.me;
      if (this._state.users.ta && !this._membersById.ta) this._membersById.ta = this._state.users.ta;
    }
  },

  /**
   * 从微信云开发 spaceApi 拉取当前用户与共享空间的完整数据
   */
  async syncFromCloud(inviteCode, silent) {
    if (!silent) this.setData({ cloudSyncing: true });
    const res = await callSpaceApi('bootstrap', inviteCode ? { inviteCode } : {});
    if (!silent) this.setData({ cloudSyncing: false });

    if (res && res.ok && res.data) {
      this._applyCloudBundle(res.data);
      if (inviteCode) {
        wx.showToast({ title: '已加入共享小窝 ♥', icon: 'success' });
      }
    }
  },

  _applyCloudBundle(bundle) {
    this._myOpenid = bundle.openid;
    const space = bundle.space || {};
    const members = (bundle.members || []).map(m => Object.assign({}, m, {
      avatarFileId: m.avatar || '',
      avatar: m.avatarUrl || m.avatar || ''
    }));
    const cloudRecords = (bundle.records || []).map(r => ({
      id: r._id,
      date: r.date,
      time: r.time,
      categoryId: r.categoryId || 'meal',
      mealType: r.mealType || '日常',
      title: r.title || '今日记录',
      note: r.note || '',
      photoFileId: r.photoFileId || r.photo || '',
      photo: r.photoUrl || r.photo || '/assets/photos/IMG_9749.jpg',
      videoFileId: r.videoFileId || r.video || '',
      video: r.videoUrl || r.video || '',
      isLive: Boolean(r.isLive || r.video),
      tags: Array.isArray(r.tags) ? r.tags : [],
      author: r.authorOpenid || bundle.openid,
      likes: Array.isArray(r.likes) ? r.likes : [],
      comments: (r.comments || []).map(c => ({
        author: c.authorOpenid || c.author || bundle.openid,
        text: c.text,
        count: Number(c.count) || 1
      }))
    }));

    const meObj = members.find(m => m.isMe) || members[0] || Object.assign({ openid: bundle.openid, isMe: true }, DEFAULT_USERS.me);
    const partnerObj = members.find(m => !m.isMe) || null;
    const rawCover = space.coverConfig || deepClone(DEFAULT_COVER_CONFIG);
    const coverConfig = Object.assign({}, rawCover, {
      fixedPhoto: rawCover.fixedPhoto || '',
      fixedPhotoUrl: rawCover.fixedPhotoUrl || rawCover.fixedPhoto || ''
    });

    this._state = {
      spaceId: space._id,
      spaceName: space.name || '食光与你',
      inviteCode: space.inviteCode || '',
      members,
      users: {
        me: meObj,
        ta: partnerObj || Object.assign({ openid: 'ta', isMe: false }, DEFAULT_USERS.ta)
      },
      categories: Array.isArray(space.categories) && space.categories.length ? space.categories : deepClone(DEFAULT_CATEGORIES),
      countdowns: Array.isArray(space.countdowns) && space.countdowns.length ? space.countdowns : deepClone(DEFAULT_COUNTDOWNS),
      wishlist: Array.isArray(space.wishlist) ? space.wishlist : [],
      coverConfig,
      records: cloudRecords
    };

    this._rebuildMemberMap();

    // 若云端记录日期不是 2026-11，则自动定位日历到最新一条记录所在月份
    if (cloudRecords.length > 0) {
      const latest = cloudRecords[0].date;
      const parts = latest.split('-').map(Number);
      if (parts.length === 3) {
        this.setData({
          calYear: parts[0],
          calMonth: parts[1],
          selectedCalDate: latest
        });
      }
    }

    this.setData({
      cloudReady: true,
      currentRole: bundle.openid
    });
    this.recomputeAll();
    this.startTimers();
  },

  async pushSpaceConfigToCloud(fields) {
    if (!this.data.cloudReady) {
      this.saveLocalFallbackState();
      return;
    }
    const payload = {};
    fields.forEach(k => { payload[k] = this._state[k]; });
    await callSpaceApi('updateSpace', payload);
  },

  syncNavBarColor() {
    try {
      const isDark = this._prefs.theme.mode === 'dark';
      wx.setNavigationBarColor({
        frontColor: isDark ? '#ffffff' : '#000000',
        backgroundColor: isDark ? '#151413' : '#FAF7F3'
      });
    } catch (e) {}
  },

  startTimers() {
    this.stopTimers();
    if (this._state && this._state.coverConfig.mode === 'slideshow') {
      this._heroTimer = setInterval(() => {
        if (this.data.activePage !== 'home' || this.data.heroPhotos.length <= 1) return;
        const nextIdx = (this.data.heroActiveIdx + 1) % this.data.heroPhotos.length;
        this.setData({ heroActiveIdx: nextIdx });
      }, 3600);
    }
    if (this._prefs && this._prefs.carouselEnabled && this.data.homeView === 'calendar') {
      this._calTimer = setInterval(() => {
        if (this.data.activePage !== 'home' || this.data.homeView !== 'calendar' || !this._prefs.carouselEnabled) return;
        this.setData({ carouselTick: this.data.carouselTick + 1 });
        this.recomputeCalendarOnly();
      }, 2400);
    }
  },

  stopTimers() {
    if (this._heroTimer) { clearInterval(this._heroTimer); this._heroTimer = null; }
    if (this._calTimer) { clearInterval(this._calTimer); this._calTimer = null; }
  },

  getCatObj(id) {
    const cats = this._state.categories;
    return cats.find(c => c.id === id) || cats[0] || { id: 'other', name: '日常', icon: '📌', color: '#888888' };
  },

  getDmThemeObj(id) {
    return DM_THEMES.find(t => t.id === id) || DM_THEMES[0];
  },

  getAuthorObj(authorId) {
    return this._membersById[authorId] || this._state.users.me || DEFAULT_USERS.me;
  },

  getActiveActorId() {
    return this.data.cloudReady ? this._myOpenid : this.data.currentRole;
  },

  decorateRecord(r) {
    const u = this.getAuthorObj(r.author);
    const cat = this.getCatObj(r.categoryId);
    const meta = formatDateMeta(r.date);
    const likes = r.likes || [];
    const actorId = this.getActiveActorId();

    // 合并相同文案的互动/留言为 +1/+2 计数（兼容历史重复数据，防止刷屏）
    const mergedComments = [];
    const seenMap = {};
    (r.comments || []).forEach(c => {
      if (!c || !c.text) return;
      const key = String(c.text).trim();
      const cnt = Number(c.count) || 1;
      if (seenMap[key] !== undefined) {
        mergedComments[seenMap[key]].count += cnt;
      } else {
        seenMap[key] = mergedComments.length;
        mergedComments.push({ author: c.author, text: key, count: cnt });
      }
    });

    const comments = mergedComments.map(c => {
      const cu = this.getAuthorObj(c.author);
      return {
        authorName: cu.name,
        authorShort: cu.short,
        authorAvatar: cu.avatar || '',
        authorBg: cu.bg || DEFAULT_USERS.me.bg,
        text: c.text,
        count: c.count,
        plusCount: c.count > 1 ? c.count - 1 : 0
      };
    });

    return Object.assign({}, r, {
      authorName: u.name,
      authorShort: u.short,
      authorAvatar: u.avatar || '',
      authorBg: u.bg || DEFAULT_USERS.me.bg,
      catIcon: cat.icon,
      catName: cat.name,
      catColor: cat.color,
      dateShort: meta.short,
      dateWeek: meta.week,
      likeCount: likes.length,
      likedByMe: likes.indexOf(actorId) !== -1,
      canDelete: !this.data.cloudReady || r.author === this._myOpenid,
      isLive: Boolean(r.isLive || r.video),
      video: r.video || '',
      displayComments: comments
    });
  },

  getFilteredDecorated() {
    const sel = this._prefs.selectedCats || [];
    return this._state.records
      .filter(r => sel.length === 0 || sel.indexOf(r.categoryId) !== -1)
      .sort((a, b) => (b.date + ' ' + b.time).localeCompare(a.date + ' ' + a.time))
      .map(r => this.decorateRecord(r));
  },

  recomputeCalendarOnly() {
    const filtered = this.getFilteredDecorated();
    const byDate = {};
    filtered.forEach(item => {
      if (!byDate[item.date]) byDate[item.date] = [];
      byDate[item.date].push(item);
    });
    const calendarCells = buildCalendarCells(
      this.data.calYear,
      this.data.calMonth,
      byDate,
      this.data.selectedCalDate,
      this._prefs.carouselEnabled,
      this.data.carouselTick
    );
    this.setData({ calendarCells });
  },

  recomputeAll() {
    const st = this._state;
    const pr = this._prefs;
    const records = st.records.slice().sort((a, b) => (b.date + ' ' + b.time).localeCompare(a.date + ' ' + a.time));
    const filtered = this.getFilteredDecorated();
    const selCats = pr.selectedCats || [];

    // 1. 封面轮播照片池（使用已签名 URL，确保被邀请成员也清晰可见）
    let heroPhotos = [];
    const fixedDisplay = st.coverConfig.fixedPhotoUrl || st.coverConfig.fixedPhoto;
    if (st.coverConfig.mode === 'fixed' && fixedDisplay) {
      heroPhotos = [fixedDisplay];
    } else {
      const sCats = st.coverConfig.slideshowCats || [];
      heroPhotos = records
        .filter(r => sCats.length === 0 || sCats.indexOf(r.categoryId) !== -1)
        .map(r => r.photo);
      if (!heroPhotos.length) {
        heroPhotos = [fixedDisplay || '/assets/photos/IMG_9749.jpg'];
      }
    }
    const heroActiveIdx = heroPhotos.length ? (this.data.heroActiveIdx % heroPhotos.length) : 0;

    // 2. 顶部头像组（真实云成员：单人展示 1 个头像，双人展示叠戴 2 个头像）
    const heroAvatars = (st.members && st.members.length ? st.members : [st.users.me]).slice(0, 3);

    // 3. 分类筛选胶囊
    const categoryChips = st.categories.map(c => ({
      id: c.id,
      name: c.name,
      icon: c.icon,
      color: c.color,
      selected: selCats.indexOf(c.id) !== -1
    }));

    // 4. 分组（照片墙 / 日历 / 枝叶时间轴）
    const byDate = {};
    filtered.forEach(item => {
      if (!byDate[item.date]) byDate[item.date] = [];
      byDate[item.date].push(item);
    });
    const sortedDates = Object.keys(byDate).sort((a, b) => b.localeCompare(a));

    const wallGroups = sortedDates.map(date => {
      const meta = formatDateMeta(date);
      return { date, short: meta.short, week: meta.week, items: byDate[date] };
    });

    let seq = 0;
    const leafGroups = sortedDates.map(date => {
      const meta = formatDateMeta(date);
      const rows = byDate[date].map(item => {
        const isLeft = seq % 2 === 0;
        seq += 1;
        return { id: item.id, isLeft, item };
      });
      return { date, dot: meta.dot, week: meta.week, rows };
    });

    let selectedCalDate = this.data.selectedCalDate;
    const monthPrefix = `${this.data.calYear}-${pad2(this.data.calMonth)}`;
    if (!byDate[selectedCalDate]) {
      const inMonth = sortedDates.filter(d => d.indexOf(monthPrefix) === 0);
      if (inMonth.length) selectedCalDate = inMonth[0];
    }
    const calendarCells = buildCalendarCells(
      this.data.calYear,
      this.data.calMonth,
      byDate,
      selectedCalDate,
      pr.carouselEnabled,
      this.data.carouselTick
    );
    const selMeta = formatDateMeta(selectedCalDate);

    // 5. Days Matter
    const countdownViews = st.countdowns
      .slice()
      .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0))
      .map(c => {
        const info = calcDaysMatter(c);
        const th = this.getDmThemeObj(c.theme);
        const dmMeta = formatDateMeta(c.date);
        return Object.assign({}, c, {
          mode: info.mode,
          label: info.label,
          prefix: info.prefix,
          days: info.days,
          extra: info.extra,
          fullDate: dmMeta.full,
          themeBg: th.bg,
          themeHead: th.head
        });
      });
    const pinnedDmView = countdownViews.find(c => c.pinned) || countdownViews[0] || null;

    // 6. 底部栏 4 槽位
    const slots = pr.dockSlots;
    const toMod = id => ALL_DOCK_MODULES.find(m => m.id === id) || ALL_DOCK_MODULES[0];
    const dockSlotItems = slots.map((id, idx) => Object.assign({ slotIdx: idx }, toMod(id)));
    const activeSlotModId = slots[this.data.editingSlotIdx];
    const dockPoolItems = ALL_DOCK_MODULES.map(m => ({
      id: m.id,
      name: m.name,
      ico: m.ico,
      inUse: slots.indexOf(m.id) !== -1,
      isCurrent: activeSlotModId === m.id
    }));

    // 7. 吃什么 / 心愿单 / 统计 / 回忆盲盒
    const foodPoolAll = records.filter(r => r.categoryId === 'meal' || r.categoryId === 'date');
    const meals = records.filter(r => r.categoryId === 'meal');
    const sf = this.data.spinFilter || 'all';
    const spinPool = sf === 'all'
      ? (meals.length ? meals : foodPoolAll)
      : (sf === 'date'
        ? records.filter(r => r.categoryId === 'date')
        : meals.filter(r => r.mealType === sf));
    const effectiveSpinPool = spinPool.length ? spinPool : (meals.length ? meals : records);
    const spinTarget = effectiveSpinPool.find(m => m.id === this._spinId) || effectiveSpinPool[0] || null;
    const spinRecentMeals = (foodPoolAll.length ? foodPoolAll : records).slice(0, 6).map(r => this.decorateRecord(r));

    const blindTarget = records.find(r => r.id === this._blindId) || records[0] || null;
    let blindDaysAgoLabel = '';
    if (blindTarget && blindTarget.date) {
      const todayMs = new Date(`${getTodayStr()}T00:00:00`).getTime();
      const targetMs = new Date(`${blindTarget.date}T00:00:00`).getTime();
      const diffDays = Math.round((todayMs - targetMs) / 86400000);
      if (diffDays <= 0) blindDaysAgoLabel = '就在今天 · 新鲜出炉';
      else if (diffDays === 1) blindDaysAgoLabel = '1 天前的记忆';
      else blindDaysAgoLabel = `${diffDays} 天前的记忆`;
    }

    // 心愿单统计与筛选
    const wishAll = Array.isArray(st.wishlist) ? st.wishlist : [];
    const wishTotalCount = wishAll.length;
    const wishDoneCount = wishAll.filter(w => w.done).length;
    const wishPct = wishTotalCount ? Math.round((wishDoneCount / wishTotalCount) * 100) : 0;
    const wf = this.data.wishFilter || 'all';
    const filteredWishlist = wishAll.filter(w => {
      if (wf === 'todo') return !w.done;
      if (wf === 'done') return !!w.done;
      return true;
    });

    // 统计深度洞察
    const totalCount = records.length || 1;
    const statRows = st.categories.map(c => {
      const cnt = records.filter(r => r.categoryId === c.id).length;
      const pct = Math.round((cnt / totalCount) * 100);
      return {
        id: c.id,
        icon: c.icon,
        name: c.name,
        color: c.color,
        count: cnt,
        pct,
        barStyle: `width:${pct}%;background:${c.color};`
      };
    });

    const uniqueDates = new Set(records.map(r => r.date).filter(Boolean));
    const activeDaysCount = uniqueDates.size;
    let totalLikesCount = 0;
    let totalCommentsCount = 0;
    const tagCounter = {};
    const slotCounts = [0, 0, 0, 0]; // 清晨 05-10, 午间 10-14, 午后 14-18, 夜晚 18-05

    records.forEach(r => {
      totalLikesCount += Array.isArray(r.likes) ? r.likes.length : 0;
      (r.comments || []).forEach(c => { totalCommentsCount += (Number(c.count) || 1); });
      (r.tags || []).forEach(t => {
        const cleanT = String(t || '').trim();
        if (cleanT) tagCounter[cleanT] = (tagCounter[cleanT] || 0) + 1;
      });
      const hr = parseInt((r.time || '12:00').split(':')[0], 10);
      if (hr >= 5 && hr < 10) slotCounts[0] += 1;
      else if (hr >= 10 && hr < 14) slotCounts[1] += 1;
      else if (hr >= 14 && hr < 18) slotCounts[2] += 1;
      else slotCounts[3] += 1;
    });

    const memberStats = heroAvatars.map((m, idx) => {
      const cnt = records.filter(r => r.author === m.openid).length;
      const pct = records.length ? Math.round((cnt / records.length) * 100) : 0;
      const colors = ['#D46B58', '#5E846C', '#C28F47'];
      return {
        openid: m.openid,
        name: m.name,
        short: m.short,
        avatar: m.avatar || '',
        bg: m.bg,
        count: cnt,
        pct,
        barStyle: `width:${pct}%;background:${colors[idx % colors.length]};`
      };
    });

    const slotMeta = [
      { id: 'morning', icon: '🌅', label: '清晨', range: '05-10' },
      { id: 'noon', icon: '☀️', label: '午间', range: '10-14' },
      { id: 'afternoon', icon: '🧋', label: '午后', range: '14-18' },
      { id: 'night', icon: '🌙', label: '夜晚', range: '18-05' }
    ];
    const maxSlot = Math.max(1, ...slotCounts);
    const timeSlotStats = slotMeta.map((s, idx) => ({
      id: s.id,
      icon: s.icon,
      label: s.label,
      range: s.range,
      count: slotCounts[idx],
      barStyle: `height:${Math.max(14, Math.round((slotCounts[idx] / maxSlot) * 100))}%;`
    }));

    const topTags = Object.keys(tagCounter)
      .map(name => ({ name, count: tagCounter[name] }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);

    // 8. 小wer 动态开场推荐
    const mealSample = meals[0] || records[0];
    const momentSample = records.find(r => r.categoryId === 'moment') || records[records.length - 1];
    const werDynamicSuggs = [];
    if (mealSample) {
      werDynamicSuggs.push({
        icon: '🔍',
        label: `翻翻上次做的「${mealSample.title}」`,
        query: `找一下${mealSample.title.slice(0, 4)}`
      });
    }
    if (momentSample && momentSample.id !== (mealSample && mealSample.id)) {
      werDynamicSuggs.push({
        icon: '✨',
        label: `找找「${momentSample.title}」那张照片`,
        query: `找一下${momentSample.title.slice(0, 4)}`
      });
    }
    werDynamicSuggs.push({
      icon: '✍️',
      label: '帮我记一下今晚刚做的番茄牛腩',
      query: '帮我记一下今晚做的番茄牛腩，超下饭'
    });

    const coverCatChips = st.categories.map(c => ({
      id: c.id,
      name: c.name,
      icon: c.icon,
      active: (st.coverConfig.slideshowCats || []).indexOf(c.id) !== -1
    }));
    const coverPhotoChoices = records
      .filter(r => this.data.coverPickCat === 'all' || r.categoryId === this.data.coverPickCat)
      .map(r => ({
        id: r.id,
        photo: r.photo,
        fileId: r.photoFileId || r.photo,
        active: st.coverConfig.fixedPhoto === (r.photoFileId || r.photo) || st.coverConfig.fixedPhoto === r.photo
      }));

    const pubCatOptions = st.categories.map(c => ({
      id: c.id,
      name: c.name,
      icon: c.icon,
      active: this.data.pubCategoryId === c.id
    }));

    const actorObj = this.getAuthorObj(this.getActiveActorId());
    const pIdx = Math.max(0, PALETTES.findIndex(p => p.id === pr.theme.palette));

    const patch = {
      spaceName: st.spaceName || '食光与你',
      spaceInviteCode: st.inviteCode || '',
      spaceMembers: heroAvatars,
      memberCount: heroAvatars.length,
      heroAvatars,
      themeMode: pr.theme.mode,
      themePalette: pr.theme.palette,
      paletteIndex: pIdx,
      currentPaletteObj: PALETTES[pIdx] || PALETTES[0],
      themeRadius: pr.theme.radius,
      users: st.users,
      currentRoleName: actorObj.name,
      dockLeft: dockSlotItems.slice(0, 2),
      dockRight: dockSlotItems.slice(2, 4),
      dockSlotItems,
      dockPoolItems,
      heroPhotos,
      heroActiveIdx,
      pinnedDmView,
      categoryChips,
      allCatsSelected: selCats.length === 0,
      multiSelectCount: selCats.length,
      wallGroups,
      leafGroups,
      selectedCalDate,
      selectedCalLabel: `${selMeta.short} ${selMeta.week}`,
      carouselEnabled: pr.carouselEnabled,
      calendarCells,
      selectedDayItems: byDate[selectedCalDate] || [],
      countdownViews,
      spinPick: spinTarget ? this.decorateRecord(spinTarget) : null,
      spinPoolCount: effectiveSpinPool.length,
      spinRecentMeals,
      mealTotalCount: meals.length,
      wishlist: wishAll,
      filteredWishlist,
      wishDoneCount,
      wishTotalCount,
      wishProgressStyle: `width:${wishPct}%;`,
      statRows,
      activeDaysCount,
      totalLikesCount,
      totalCommentsCount,
      memberStats,
      timeSlotStats,
      topTags,
      totalRecordCount: records.length,
      blindPick: blindTarget ? this.decorateRecord(blindTarget) : null,
      blindDaysAgoLabel,
      werDynamicSuggs,
      coverMode: st.coverConfig.mode,
      coverCatChips,
      coverPhotoChoices,
      coverFixedPhoto: st.coverConfig.fixedPhoto,
      catManageList: st.categories,
      pubCatOptions
    };

    if (this.data.showDetail && this.data.detailItem) {
      const fresh = st.records.find(r => r.id === this.data.detailItem.id);
      if (fresh) patch.detailItem = this.decorateRecord(fresh);
    }
    if (this.data.showDmFocus && this.data.dmFocusView) {
      const freshDm = countdownViews.find(c => c.id === this.data.dmFocusView.id);
      if (freshDm) patch.dmFocusView = freshDm;
    }

    this.setData(patch);
  },

  // ========= 双人云端小窝绑定 & 自定义小窝名称 & 初始照片一键迁移上云 =========
  onEditSpaceName() {
    const current = this.data.spaceName || '食光与你';
    wx.showModal({
      title: '修改小窝名称',
      editable: true,
      placeholderText: '输入你们专属的名字（最多12字）',
      content: current,
      confirmText: '保存',
      success: async res => {
        if (!res.confirm) return;
        const nextName = (res.content || '').trim().slice(0, 12);
        if (!nextName) {
          wx.showToast({ title: '名称不能为空', icon: 'none' });
          return;
        }
        this._state.spaceName = nextName;
        this.recomputeAll();
        if (this.data.cloudReady) {
          const out = await callSpaceApi('updateSpace', { name: nextName });
          if (out && out.ok) {
            wx.showToast({ title: '小窝名称已双人同步', icon: 'success' });
          } else {
            wx.showToast({ title: '同步失败，请稍后重试', icon: 'none' });
          }
        } else {
          this.saveLocalFallbackState();
          wx.showToast({ title: '名称已更新', icon: 'success' });
        }
      }
    });
  },

  onCopyInviteCode() {
    const code = this.data.spaceInviteCode;
    if (!code) return;
    wx.setClipboardData({
      data: code,
      success: () => wx.showToast({ title: '邀请码已复制', icon: 'none' })
    });
  },

  onJoinCodeInput(e) {
    this.setData({ joinCodeDraft: (e.detail.value || '').toUpperCase() });
  },

  async onJoinSpace() {
    const code = (this.data.joinCodeDraft || '').trim().toUpperCase();
    if (!code) {
      wx.showToast({ title: '请输入 6 位邀请码', icon: 'none' });
      return;
    }
    wx.showLoading({ title: '正在加入小窝…' });
    const res = await callSpaceApi('joinSpace', { inviteCode: code });
    wx.hideLoading();
    if (res && res.ok && res.data) {
      this.setData({ joinCodeDraft: '' });
      this._applyCloudBundle(res.data);
      wx.showToast({ title: '已加入共享小窝 ♥', icon: 'success' });
    } else {
      wx.showToast({ title: (res && res.message) || '加入失败', icon: 'none' });
    }
  },

  onLeaveSpace() {
    wx.showModal({
      title: '退出当前共享小窝？',
      content: '退出后会回到你的个人独立小窝，原小窝的照片仍保留。',
      success: async res => {
        if (!res.confirm) return;
        wx.showLoading({ title: '处理中…' });
        const out = await callSpaceApi('leaveSpace');
        wx.hideLoading();
        if (out && out.ok && out.data) {
          this._applyCloudBundle(out.data);
          wx.showToast({ title: '已回到个人小窝', icon: 'none' });
        }
      }
    });
  },

  async onImportSeedToCloud() {
    if (!this.data.cloudReady || this.data.importingSeed) return;
    this.setData({ importingSeed: true });
    wx.showLoading({ title: '上传照片到云端 (0/10)' });
    try {
      const uploaded = [];
      for (let i = 0; i < INITIAL_RECORDS.length; i++) {
        const rec = INITIAL_RECORDS[i];
        wx.showLoading({ title: `同步照片 (${i + 1}/${INITIAL_RECORDS.length})` });
        const fileID = await uploadPhotoToCloud(rec.photo, 'photos');
        uploaded.push({
          date: rec.date,
          time: rec.time,
          categoryId: rec.categoryId,
          mealType: rec.mealType,
          title: rec.title,
          note: rec.note,
          photo: fileID,
          tags: rec.tags
        });
      }
      const res = await callSpaceApi('batchAddRecords', { records: uploaded });
      wx.hideLoading();
      this.setData({ importingSeed: false });
      if (res && res.ok && res.data) {
        this._applyCloudBundle(res.data);
        wx.showToast({ title: '10 张初始照片已同步上云！', icon: 'success' });
      }
    } catch (e) {
      wx.hideLoading();
      this.setData({ importingSeed: false });
      wx.showToast({ title: '导入失败，请稍后重试', icon: 'none' });
    }
  },

  onManualCloudRefresh() {
    this.syncFromCloud('', false).then(() => {
      wx.showToast({ title: this.data.cloudReady ? '已同步最新云端数据' : '请先在开发者工具部署云函数', icon: 'none' });
    });
  },

  // ========= 页面 & 首页视图切换 =========
  onOpenPage(e) {
    this.setData({ activePage: e.currentTarget.dataset.id, showDmFocus: false });
    this.startTimers();
  },

  onSwitchHomeView(e) {
    this.setData({ homeView: e.currentTarget.dataset.view });
    this.startTimers();
  },

  onToggleCatFilter(e) {
    const id = e.currentTarget.dataset.id;
    const sel = (this._prefs.selectedCats || []).slice();
    if (id === 'all') {
      this._prefs.selectedCats = [];
    } else {
      const idx = sel.indexOf(id);
      if (idx >= 0) sel.splice(idx, 1);
      else sel.push(id);
      this._prefs.selectedCats = sel.length === this._state.categories.length ? [] : sel;
    }
    this.savePersonalPrefs();
    this.recomputeAll();
  },

  onToggleCarousel() {
    this._prefs.carouselEnabled = !this._prefs.carouselEnabled;
    this.savePersonalPrefs();
    this.setData({ carouselTick: this._prefs.carouselEnabled ? this.data.carouselTick : 0 });
    this.recomputeAll();
    this.startTimers();
  },

  onShiftMonth(e) {
    const delta = Number(e.currentTarget.dataset.delta);
    let y = this.data.calYear;
    let m = this.data.calMonth + delta;
    if (m < 1) { m = 12; y -= 1; }
    if (m > 12) { m = 1; y += 1; }
    this.setData({ calYear: y, calMonth: m });
    this.recomputeAll();
  },

  onSelectCalDay(e) {
    const date = e.currentTarget.dataset.date;
    if (!date) return;
    this.setData({ selectedCalDate: date });
    this.recomputeAll();
  },

  // ========= Days Matter 大屏独立展示 & 编辑（云同步） =========
  onOpenDmFocus(e) {
    const id = e.currentTarget.dataset.id;
    const found = this.data.countdownViews.find(c => c.id === id) || this.data.countdownViews[0];
    if (!found) return;
    this.setData({ showDmFocus: true, dmFocusView: found });
  },

  onCloseDmFocus() { this.setData({ showDmFocus: false }); },

  onPinCountdown(e) {
    const id = e.currentTarget.dataset.id;
    this._state.countdowns.forEach(c => { c.pinned = (c.id === id); });
    this.recomputeAll();
    this.pushSpaceConfigToCloud(['countdowns']);
    wx.showToast({ title: '已置顶到主页', icon: 'none' });
  },

  onOpenDmEditor(e) {
    const id = e.currentTarget.dataset.id || '';
    const existing = id ? this._state.countdowns.find(c => c.id === id) : null;
    const form = existing
      ? deepClone(existing)
      : { id: null, title: '', date: '2027-01-01', repeatYearly: false, pinned: false, theme: 'sunset' };
    this.setData({ showDmEditor: true, dmForm: form });
  },

  onCloseDmEditor() { this.setData({ showDmEditor: false }); },
  onDmTitleInput(e) { this.setData({ 'dmForm.title': e.detail.value }); },
  onDmDateChange(e) { this.setData({ 'dmForm.date': e.detail.value }); },
  onDmThemePick(e) { this.setData({ 'dmForm.theme': e.currentTarget.dataset.id }); },
  onDmRepeatToggle(e) { this.setData({ 'dmForm.repeatYearly': e.detail.value }); },

  onSaveDm() {
    const form = deepClone(this.data.dmForm);
    form.title = (form.title || '').trim();
    if (!form.title || !form.date) {
      wx.showToast({ title: '请填写名称和日期', icon: 'none' });
      return;
    }
    if (form.id) {
      const idx = this._state.countdowns.findIndex(c => c.id === form.id);
      if (idx >= 0) this._state.countdowns[idx] = form;
    } else {
      form.id = 'dm' + Date.now();
      this._state.countdowns.unshift(form);
    }
    this.setData({ showDmEditor: false });
    this.recomputeAll();
    this.pushSpaceConfigToCloud(['countdowns']);
    if (this.data.showDmFocus) {
      const updated = this.data.countdownViews.find(c => c.id === form.id);
      if (updated) this.setData({ dmFocusView: updated });
    }
    wx.showToast({ title: '已同步保存', icon: 'none' });
  },

  onDeleteDm() {
    const id = this.data.dmForm.id;
    if (!id) return;
    if (this._state.countdowns.length <= 1) {
      wx.showToast({ title: '至少保留 1 条', icon: 'none' });
      return;
    }
    this._state.countdowns = this._state.countdowns.filter(c => c.id !== id);
    if (!this._state.countdowns.some(c => c.pinned)) this._state.countdowns[0].pinned = true;
    this.setData({ showDmEditor: false, showDmFocus: false });
    this.recomputeAll();
    this.pushSpaceConfigToCloud(['countdowns']);
    wx.showToast({ title: '已删除', icon: 'none' });
  },

  // ========= 纯粹「设置」：个人外观 + 4 槽位底部栏 =========
  onSetThemeMode(e) {
    this._prefs.theme.mode = e.currentTarget.dataset.mode;
    this.savePersonalPrefs();
    this.recomputeAll();
    this.syncNavBarColor();
  },

  onSetThemePalette(e) {
    this._prefs.theme.palette = e.currentTarget.dataset.id;
    this.savePersonalPrefs();
    this.recomputeAll();
  },

  onPickThemePalette(e) {
    const idx = Number(e.detail.value);
    const chosen = PALETTES[idx];
    if (!chosen) return;
    this._prefs.theme.palette = chosen.id;
    this.savePersonalPrefs();
    this.recomputeAll();
  },

  onSetThemeRadius(e) {
    this._prefs.theme.radius = e.currentTarget.dataset.radius;
    this.savePersonalPrefs();
    this.recomputeAll();
  },

  onToggleRole() {
    if (this.data.cloudReady) {
      wx.showToast({ title: '云端模式已自动识别微信身份', icon: 'none' });
      return;
    }
    const next = this.data.currentRole === 'me' ? 'ta' : 'me';
    this.setData({ currentRole: next });
    this.recomputeAll();
  },

  onSelectDockSlot(e) {
    this.setData({ editingSlotIdx: Number(e.currentTarget.dataset.idx) });
    this.recomputeAll();
  },

  onMoveDockSlot(e) {
    const delta = Number(e.currentTarget.dataset.delta);
    const cur = this.data.editingSlotIdx;
    const target = cur + delta;
    if (target < 0 || target > 3) return;
    const slots = this._prefs.dockSlots;
    const tmp = slots[cur];
    slots[cur] = slots[target];
    slots[target] = tmp;
    this.savePersonalPrefs();
    this.setData({ editingSlotIdx: target });
    this.recomputeAll();
  },

  onAssignDockModule(e) {
    const modId = e.currentTarget.dataset.id;
    const cur = this.data.editingSlotIdx;
    const slots = this._prefs.dockSlots;
    const existingIdx = slots.indexOf(modId);
    if (existingIdx === cur) return;
    if (existingIdx >= 0) {
      const tmp = slots[cur];
      slots[cur] = modId;
      slots[existingIdx] = tmp;
    } else {
      if (slots[cur] === 'settings') {
        wx.showToast({ title: '用左移/右移可把设置调到任意位置', icon: 'none' });
        return;
      }
      slots[cur] = modId;
    }
    this.savePersonalPrefs();
    this.recomputeAll();
  },

  // ========= 吃什么 / 心愿单 / 盲盒 =========
  onSetSpinFilter(e) {
    const id = e.currentTarget.dataset.id || 'all';
    this.setData({ spinFilter: id });
    this._spinId = '';
    this.recomputeAll();
  },

  onPickSpinDish(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    this._spinId = id;
    this.recomputeAll();
  },

  onAddSpinToWish() {
    const pick = this.data.spinPick;
    if (!pick) return;
    const text = `再吃一次「${pick.title}」`;
    if (this._state.wishlist.some(w => w.text === text && !w.done)) {
      wx.showToast({ title: '已经在心愿单里啦', icon: 'none' });
      return;
    }
    this._state.wishlist.unshift({ id: 'w' + Date.now(), text, done: false });
    this.recomputeAll();
    this.pushSpaceConfigToCloud(['wishlist']);
    wx.showToast({ title: '已加入双人心愿单 ✨', icon: 'success' });
  },

  onRunSpin() {
    const sf = this.data.spinFilter || 'all';
    const meals = this._state.records.filter(r => r.categoryId === 'meal');
    const pool = sf === 'all'
      ? (meals.length ? meals : this._state.records)
      : (sf === 'date'
        ? this._state.records.filter(r => r.categoryId === 'date')
        : meals.filter(r => r.mealType === sf));
    const list = pool.length ? pool : this._state.records;
    if (!list.length || this.data.isSpinning) return;
    this.setData({ isSpinning: true });
    let n = 0;
    this._spinTimer = setInterval(() => {
      this._spinId = list[Math.floor(Math.random() * list.length)].id;
      this.recomputeAll();
      n += 1;
      if (n >= 8) {
        clearInterval(this._spinTimer);
        this._spinTimer = null;
        this.setData({ isSpinning: false });
      }
    }, 85);
  },

  onSetWishFilter(e) {
    this.setData({ wishFilter: e.currentTarget.dataset.filter || 'all' });
    this.recomputeAll();
  },
  onWishInput(e) { this.setData({ wishDraft: e.detail.value }); },
  onQuickAddWish(e) {
    const text = (e.currentTarget.dataset.text || '').trim();
    if (!text) return;
    this._state.wishlist.unshift({ id: 'w' + Date.now(), text, done: false });
    this.recomputeAll();
    this.pushSpaceConfigToCloud(['wishlist']);
    wx.showToast({ title: '已加入心愿单 ✨', icon: 'none' });
  },
  onAddWish() {
    const text = (this.data.wishDraft || '').trim();
    if (!text) return;
    this._state.wishlist.unshift({ id: 'w' + Date.now(), text, done: false });
    this.setData({ wishDraft: '' });
    this.recomputeAll();
    this.pushSpaceConfigToCloud(['wishlist']);
  },
  onToggleWish(e) {
    const id = e.currentTarget.dataset.id;
    const item = this._state.wishlist.find(w => w.id === id);
    if (item) item.done = !item.done;
    this.recomputeAll();
    this.pushSpaceConfigToCloud(['wishlist']);
  },
  onDeleteWish(e) {
    const id = e.currentTarget.dataset.id;
    this._state.wishlist = this._state.wishlist.filter(w => w.id !== id);
    this.recomputeAll();
    this.pushSpaceConfigToCloud(['wishlist']);
    wx.showToast({ title: '已移除', icon: 'none' });
  },

  onNextBlindbox() {
    const list = this._state.records;
    if (!list.length || this.data.blindShuffling) return;
    const prev = this.data.blindPick;
    this.setData({ blindShuffling: true });
    setTimeout(() => {
      const candidates = list.length > 1 ? list.filter(r => r.id !== this._blindId) : list;
      const chosen = candidates[Math.floor(Math.random() * candidates.length)] || list[0];
      this._blindId = chosen.id;
      let hist = (this.data.blindHistory || []).slice();
      if (prev && prev.id !== chosen.id) {
        hist = [prev].concat(hist.filter(h => h.id !== prev.id)).slice(0, 4);
      }
      this.setData({ blindShuffling: false, blindHistory: hist });
      this.recomputeAll();
    }, 320);
  },

  onPickBlindHistory(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    this._blindId = id;
    this.recomputeAll();
  },

  // ========= 换封面 & 换头像 & 分类管理（云同步） =========
  onOpenCover() {
    this.setData({ showCover: true, coverTab: this._state.coverConfig.mode });
    this.recomputeAll();
  },
  onCloseCover() { this.setData({ showCover: false }); },

  onSwitchCoverTab(e) {
    const tab = e.currentTarget.dataset.tab;
    this._state.coverConfig.mode = tab;
    this.setData({ coverTab: tab });
    this.recomputeAll();
    this.startTimers();
    this.pushSpaceConfigToCloud(['coverConfig']);
  },

  onToggleCoverCat(e) {
    const id = e.currentTarget.dataset.id;
    const list = this._state.coverConfig.slideshowCats || [];
    const idx = list.indexOf(id);
    if (idx >= 0) list.splice(idx, 1);
    else list.push(id);
    this._state.coverConfig.slideshowCats = list;
    this.recomputeAll();
    this.startTimers();
    this.pushSpaceConfigToCloud(['coverConfig']);
  },

  onFilterCoverPick(e) {
    this.setData({ coverPickCat: e.currentTarget.dataset.id });
    this.recomputeAll();
  },

  onPickFixedCover(e) {
    const fileId = e.currentTarget.dataset.fileid || e.currentTarget.dataset.photo;
    const displayUrl = e.currentTarget.dataset.photo;
    this._state.coverConfig.mode = 'fixed';
    this._state.coverConfig.fixedPhoto = fileId;
    this._state.coverConfig.fixedPhotoUrl = displayUrl;
    this.recomputeAll();
    this.startTimers();
    this.pushSpaceConfigToCloud(['coverConfig']);
    wx.showToast({ title: '封面已同步', icon: 'none' });
  },

  onUploadLocalCover() {
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      success: async res => {
        let path = res.tempFiles[0].tempFilePath;
        if (this.data.cloudReady) {
          wx.showLoading({ title: '上传封面…' });
          try {
            path = await uploadPhotoToCloud(path, 'covers');
          } catch (e) {}
          wx.hideLoading();
        }
        this._state.coverConfig.mode = 'fixed';
        this._state.coverConfig.fixedPhoto = path;
        this.setData({ showCover: false });
        this.recomputeAll();
        this.startTimers();
        this.pushSpaceConfigToCloud(['coverConfig']);
        wx.showToast({ title: '封面已同步', icon: 'none' });
      }
    });
  },

  onOpenAvatar(e) {
    const openid = e.currentTarget.dataset.openid;
    if (this.data.cloudReady && openid !== this._myOpenid) {
      wx.showToast({ title: '点击自己的头像可修改资料哦', icon: 'none' });
      return;
    }
    const u = this.getAuthorObj(openid);
    this.setData({
      showAvatar: true,
      avatarRole: openid,
      avatarUser: u,
      avatarNameDraft: u.name
    });
  },
  onCloseAvatar() { this.setData({ showAvatar: false }); },

  onAvatarNameInput(e) {
    this.setData({ avatarNameDraft: e.detail.value });
  },

  async onSaveAvatarName() {
    const name = (this.data.avatarNameDraft || '').trim();
    if (!name) return;
    if (this.data.cloudReady) {
      wx.showLoading({ title: '同步昵称…' });
      const res = await callSpaceApi('updateProfile', { name });
      wx.hideLoading();
      if (res && res.ok && res.data) {
        this._applyCloudBundle(res.data);
        this.setData({ showAvatar: false });
        wx.showToast({ title: '昵称已云端同步', icon: 'success' });
      } else {
        wx.showToast({ title: (res && res.message) || '昵称同步失败，请重试', icon: 'none' });
      }
    } else {
      const u = this.getAuthorObj(this.data.avatarRole);
      u.name = name;
      u.short = name.slice(0, 2);
      this.saveLocalFallbackState();
      this.recomputeAll();
      this.setData({ showAvatar: false });
      wx.showToast({ title: '昵称已更新', icon: 'none' });
    }
  },

  onChooseAvatarPhoto() {
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: async res => {
        const localPath = res.tempFiles[0].tempFilePath;
        if (this.data.cloudReady) {
          wx.showLoading({ title: '上传并同步头像…' });
          try {
            const fileID = await uploadPhotoToCloud(localPath, 'avatars');
            if (!fileID || fileID.indexOf('cloud://') !== 0) {
              throw new Error('云存储上传未返回有效 fileID');
            }
            const up = await callSpaceApi('updateProfile', {
              avatar: fileID,
              name: (this.data.avatarNameDraft || '').trim()
            });
            wx.hideLoading();
            if (up && up.ok && up.data) {
              this._applyCloudBundle(up.data);
              this.setData({ showAvatar: false });
              wx.showToast({ title: '头像已同步到双人空间', icon: 'success' });
            } else {
              wx.showToast({ title: (up && up.message) || '头像写入云端失败', icon: 'none' });
            }
          } catch (e) {
            wx.hideLoading();
            console.error('[avatar upload error]', e);
            wx.showToast({ title: '头像上传失败，请检查网络重试', icon: 'none' });
          }
        } else {
          const u = this.getAuthorObj(this.data.avatarRole);
          u.avatar = localPath;
          this.saveLocalFallbackState();
          this.recomputeAll();
          this.setData({ showAvatar: false });
          wx.showToast({ title: '头像已更新', icon: 'none' });
        }
      }
    });
  },

  onOpenCatMgr() { this.setData({ showCatMgr: true, editingCatId: '', newCatIcon: '✈️', newCatName: '' }); },
  onCloseCatMgr() { this.setData({ showCatMgr: false, editingCatId: '', newCatName: '' }); },
  onNewCatIconInput(e) { this.setData({ newCatIcon: e.detail.value }); },
  onNewCatNameInput(e) { this.setData({ newCatName: e.detail.value }); },

  onStartEditCategory(e) {
    const id = e.currentTarget.dataset.id;
    const cat = this._state.categories.find(c => c.id === id);
    if (!cat) return;
    this.setData({
      editingCatId: cat.id,
      newCatIcon: cat.icon || '✨',
      newCatName: cat.name || ''
    });
  },

  onCancelEditCategory() {
    this.setData({ editingCatId: '', newCatIcon: '✈️', newCatName: '' });
  },

  onAddCategory() {
    const name = (this.data.newCatName || '').trim().slice(0, 8);
    const icon = (this.data.newCatIcon || '').trim() || guessCategoryIcon(name);
    if (!name) {
      wx.showToast({ title: '请输入分类名称', icon: 'none' });
      return;
    }
    if (this.data.editingCatId) {
      const target = this._state.categories.find(c => c.id === this.data.editingCatId);
      if (target) {
        target.name = name;
        target.icon = icon;
      }
      this.setData({ editingCatId: '', newCatIcon: '✈️', newCatName: '' });
      this.recomputeAll();
      this.pushSpaceConfigToCloud(['categories']);
      wx.showToast({ title: `已修改为「${name}」`, icon: 'success' });
      return;
    }
    const colors = ['#D46B58', '#5E846C', '#C28F47', '#4E7FA8', '#9D6B9E'];
    this._state.categories.push({
      id: 'cat_' + Date.now(),
      name,
      icon,
      color: colors[this._state.categories.length % colors.length]
    });
    this.setData({ newCatName: '', newCatIcon: '✈️' });
    this.recomputeAll();
    this.pushSpaceConfigToCloud(['categories']);
    wx.showToast({ title: `已添加「${name}」`, icon: 'success' });
  },

  onDeleteCategory(e) {
    const id = e.currentTarget.dataset.id;
    if (this._state.categories.length <= 1) {
      wx.showToast({ title: '至少保留 1 个分类', icon: 'none' });
      return;
    }
    this._state.categories = this._state.categories.filter(c => c.id !== id);
    this._prefs.selectedCats = (this._prefs.selectedCats || []).filter(x => x !== id);
    this.savePersonalPrefs();
    this.recomputeAll();
    this.pushSpaceConfigToCloud(['categories']);
  },

  // ========= 画廊级详情页（云同步点赞/防刷屏+1+2/编辑/实况播放/删除） =========
  onOpenDetail(e) {
    const id = e.currentTarget.dataset.id;
    const item = this._state.records.find(r => r.id === id);
    if (!item) return;
    this.setData({
      showWerPanel: false,
      showDetail: true,
      detailPlayingLive: false,
      detailItem: this.decorateRecord(item),
      detailPhotoFailed: false,
      commentDraft: ''
    });
  },
  onCloseDetail() { this.setData({ showDetail: false, detailPlayingLive: false }); },
  onDetailPhotoError(e) {
    const item = this.data.detailItem;
    if (!item || e.currentTarget.dataset.src !== item.photo) return;
    if (item.photoFileId && item.photoFileId !== item.photo) {
      this.setData({ detailItem: { ...item, photo: item.photoFileId } });
    } else {
      this.setData({ detailPhotoFailed: true });
    }
  },
  onPreviewPhoto(e) {
    const src = e.currentTarget.dataset.src;
    if (src) wx.previewImage({ current: src, urls: [src] });
  },

  onToggleLivePlay() {
    if (!this.data.detailItem || !this.data.detailItem.video) return;
    this.setData({ detailPlayingLive: !this.data.detailPlayingLive });
  },

  onLiveEnded() {
    this.setData({ detailPlayingLive: false });
  },

  // 详情页编辑记录
  onEditSavedWerRecord(e) {
    const card = this.data.werMessages.find(m => m.id === e.currentTarget.dataset.id);
    if (!card || !card.saved) return;
    const record = this._savedWerRecord(card);
    if (!record) {
      wx.showToast({ title: '请从画册打开原记录编辑', icon: 'none' });
      return;
    }
    this.onOpenDetail({ currentTarget: { dataset: { id: record.id } } });
    this.onOpenEditRecord();
  },

  _savedWerRecord(card) {
    if (card.recordId) return this._state.records.find(r => r.id === card.recordId);
    // 旧卡没有记录 ID，只在云文件唯一匹配时恢复关联，避免按同名标题误改。
    const file = card.draft && card.draft.photoFileId;
    if (!file || !file.startsWith('cloud://')) return null;
    const matches = this._state.records.filter(r => r.photoFileId === file);
    if (matches.length !== 1) return null;
    card.recordId = matches[0].id;
    return matches[0];
  },

  onOpenEditRecord() {
    const d = this.data.detailItem;
    if (!d) return;
    const editCatOptions = this._state.categories.map(c => ({
      id: c.id,
      name: c.name,
      icon: c.icon,
      active: c.id === d.categoryId
    }));
    this.setData({
      showEditRecord: true,
      detailPlayingLive: false,
      editSubmitting: false,
      editCatOptions,
      editForm: {
        id: d.id,
        newPhoto: '',
        title: d.title || '',
        note: d.note || '',
        categoryId: d.categoryId || 'meal',
        date: d.date || getTodayStr(),
        time: d.time || getNowTimeStr(),
        tagsText: Array.isArray(d.tags) ? d.tags.join(' ') : ''
      }
    });
  },
  onCloseEditRecord() {
    if (!this.data.editSubmitting) this.setData({ showEditRecord: false });
  },
  onChooseEditPhoto() {
    const id = this.data.editForm.id;
    if (this.data.editSubmitting) return;
    wx.chooseMedia({
      count: 1, mediaType: ['image'], sizeType: ['original'],
      success: res => {
        const file = res.tempFiles[0];
        if (file && this.data.showEditRecord && this.data.editForm.id === id && !this.data.editSubmitting) {
          this.setData({ 'editForm.newPhoto': file.tempFilePath });
        }
      }
    });
  },
  onEditRecCat(e) {
    const catId = e.currentTarget.dataset.id;
    const editCatOptions = this._state.categories.map(c => ({
      id: c.id,
      name: c.name,
      icon: c.icon,
      active: c.id === catId
    }));
    this.setData({ 'editForm.categoryId': catId, editCatOptions });
  },
  onEditRecDate(e) { this.setData({ 'editForm.date': e.detail.value }); },
  onEditRecTime(e) { this.setData({ 'editForm.time': e.detail.value }); },
  onEditRecTitle(e) { this.setData({ 'editForm.title': e.detail.value }); },
  onEditRecNote(e) { this.setData({ 'editForm.note': e.detail.value }); },
  onEditRecTags(e) { this.setData({ 'editForm.tagsText': e.detail.value }); },

  async onSaveEditRecord() {
    if (this.data.editSubmitting) return;
    const f = this.data.editForm;
    const title = (f.title || '').trim();
    if (!title) {
      wx.showToast({ title: '请填写标题', icon: 'none' });
      return;
    }
    const mealType = inferMealType(f.time, f.categoryId, this._state.categories);
    const tags = (f.tagsText || '')
      .split(/[\s,，]+/)
      .map(s => s.trim())
      .filter(Boolean)
      .map(s => (s.indexOf('#') === 0 ? s : '#' + s));

    const patch = {
      title,
      note: (f.note || '').trim(),
      categoryId: f.categoryId,
      mealType,
      date: f.date || getTodayStr(),
      time: f.time || getNowTimeStr(),
      tags: tags.length ? tags : [`#${this.getCatObj(f.categoryId).name}`]
    };

    const cloud = this.data.cloudReady;
    if (!this._state.records.some(r => r.id === f.id)) {
      wx.showToast({ title: '找不到原记录，请刷新画册', icon: 'none' });
      return;
    }
    this.setData({ editSubmitting: true });
    wx.showLoading({ title: '保存修改…', mask: true });
    let error = '';
    let updated;
    try {
      if (f.newPhoto) patch.photo = cloud ? await uploadPhotoToCloud(f.newPhoto, 'photos') : f.newPhoto;
      if (cloud) {
        const res = await callSpaceApi('updateRecord', { recordId: f.id, patch });
        if (!res || !res.ok) error = (res && res.message) || '保存失败，请重试';
        else {
          updated = res.record;
          if (f.newPhoto && (!updated || updated.photo !== patch.photo)) error = '云端未更新照片，请检查服务版本';
        }
      }
    } catch (err) {
      error = '保存失败，请检查网络后重试';
    } finally {
      wx.hideLoading();
      this.setData({ editSubmitting: false });
    }
    const target = this._state.records.find(r => r.id === f.id);
    if (error || !target) {
      wx.showToast({ title: error || '找不到原记录，请刷新画册', icon: 'none' });
      return;
    }
    if (updated) {
      Object.keys(patch).forEach(key => {
        if (updated[key] !== undefined) patch[key] = updated[key];
      });
    }
    Object.assign(target, patch);
    if (patch.photo) target.photoFileId = patch.photo;
    if (updated && updated.photoUrl) target.photo = updated.photoUrl;
    if (!cloud) this.saveLocalFallbackState();
    const werMessages = this.data.werMessages.map(m => {
      if (m.hits) return { ...m, hits: m.hits.map(r => r.id === f.id ? target : r) };
      if (!m.saved || m.recordId !== f.id) return m;
      const cat = this.getCatObj(target.categoryId);
      return { ...m, draft: { ...m.draft, ...patch, catIcon: cat.icon, catName: cat.name,
        photo: target.photo, photoFileId: target.photoFileId || target.photo } };
    });
    this.setData({ showEditRecord: false, detailItem: this.decorateRecord(target), detailPhotoFailed: false, werMessages });
    this.saveWerHistory(werMessages);
    this.recomputeAll();
    wx.showToast({ title: cloud ? '修改已同步' : '修改已保存', icon: 'success' });
  },

  async onToggleLike(e) {
    const id = e.currentTarget.dataset.id;
    const item = this._state.records.find(r => r.id === id);
    if (!item) return;
    const actor = this.getActiveActorId();
    const idx = item.likes.indexOf(actor);
    if (idx >= 0) item.likes.splice(idx, 1);
    else item.likes.push(actor);
    this.recomputeAll();

    if (this.data.cloudReady) {
      const res = await callSpaceApi('toggleLike', { recordId: id });
      if (res && res.ok && Array.isArray(res.likes)) {
        item.likes = res.likes;
        this.recomputeAll();
      }
    } else {
      this.saveLocalFallbackState();
    }
  },

  onCommentInput(e) { this.setData({ commentDraft: e.detail.value }); },
  onQuickEmojiComment(e) { this.appendComment(e.currentTarget.dataset.text); },
  onEchoComment(e) {
    const txt = (e.currentTarget.dataset.text || '').trim();
    if (txt) this.appendComment(txt);
  },
  onSubmitComment() {
    const txt = (this.data.commentDraft || '').trim();
    if (txt) this.appendComment(txt);
  },

  async appendComment(rawText) {
    if (!this.data.detailItem) return;
    const text = String(rawText || '').trim();
    if (!text) return;
    const id = this.data.detailItem.id;
    const item = this._state.records.find(r => r.id === id);
    if (!item) return;
    const actor = this.getActiveActorId();

    // 防止相同 ping/留言刷屏：同文案直接 +1 / +2 累加
    const existed = item.comments.find(c => c && String(c.text || '').trim() === text);
    if (existed) {
      existed.count = (Number(existed.count) || 1) + 1;
    } else {
      item.comments.push({ author: actor, text, count: 1 });
    }
    this.setData({ commentDraft: '' });
    this.recomputeAll();

    if (this.data.cloudReady) {
      const res = await callSpaceApi('addComment', { recordId: id, text });
      if (res && res.ok && Array.isArray(res.comments)) {
        item.comments = res.comments.map(c => ({
          author: c.authorOpenid || c.author || actor,
          text: c.text,
          count: Number(c.count) || 1
        }));
        this.recomputeAll();
      }
    } else {
      this.saveLocalFallbackState();
    }
  },

  onDeleteRecord() {
    if (!this.data.detailItem) return;
    const id = this.data.detailItem.id;
    wx.showModal({
      title: '删除这条记录？',
      content: '删除后双方画册中都会同步移除。',
      success: async res => {
        if (!res.confirm) return;
        this._state.records = this._state.records.filter(r => r.id !== id);
        this.setData({ showDetail: false });
        this.recomputeAll();
        if (this.data.cloudReady) {
          await callSpaceApi('deleteRecord', { recordId: id });
        } else {
          this.saveLocalFallbackState();
        }
        wx.showToast({ title: '已删除', icon: 'none' });
      }
    });
  },

  // ========= 自动提取照片 EXIF/XMP/文件名 & 实况视频 MP4·MOV 原始拍摄时间 =========
  _extractMediaCaptureTime(tempFile, onDone) {
    if (!tempFile || !tempFile.tempFilePath) {
      if (onDone) onDone(null);
      return;
    }
    const fs = wx.getFileSystemManager();
    const isVideo = tempFile.fileType === 'video';
    const filePath = tempFile.tempFilePath;

    const finish = parsed => {
      if (parsed) {
        if (onDone) onDone(parsed);
        return;
      }
      const fromName = parseFilenameDate(filePath);
      if (onDone) onDone(fromName || null);
    };

    const parseBuf = buf => (isVideo ? parseVideoCreationDate(buf) : parseJpegExifDate(buf));

    const readSlice = (position, length, cb) => {
      const opts = {
        filePath,
        success: fRes => cb(parseBuf(fRes.data)),
        fail: () => cb(null)
      };
      if (position !== null && length !== null && length > 0) {
        opts.position = position;
        opts.length = length;
      }
      fs.readFile(opts);
    };

    // 先获取精确文件大小，严防 length > fileSize 导致微信 readFile 直接报 out of range！
    const runWithSize = fileSize => {
      if (!fileSize || fileSize <= 0) {
        // 无法获取大小时，图片直接整文件读取
        if (!isVideo) {
          readSlice(null, null, finish);
        } else {
          finish(null);
        }
        return;
      }

      const headLen = Math.min(fileSize, 524288); // 最多读头部 512KB，绝不越界
      readSlice(0, headLen, headParsed => {
        if (headParsed) {
          finish(headParsed);
          return;
        }
        // 若头部未命中且文件 > 512KB，再读尾部 256KB（兼容 iPhone MOV/MP4 尾置 moov 与 HEIC 尾置 Exif）
        if (fileSize > headLen) {
          const tailLen = Math.min(262144, fileSize - headLen);
          const tailPos = fileSize - tailLen;
          readSlice(tailPos, tailLen, finish);
        } else {
          finish(null);
        }
      });
    };

    if (tempFile.size && tempFile.size > 0) {
      runWithSize(tempFile.size);
    } else if (fs.getFileInfo) {
      fs.getFileInfo({
        filePath,
        success: info => runWithSize(info && info.size),
        fail: () => runWithSize(0)
      });
    } else {
      runWithSize(0);
    }
  },

  // ========= 3 秒极速发布（云存储永久存图 + ◎ LIVE 实况卡片 + EXIF/MP4拍摄时间 + 小wer一键识图） =========
  onOpenPublish() {
    const firstCat = (this._state.categories[0] && this._state.categories[0].id) || 'meal';
    this.setData({
      showPublish: true,
      pubPhoto: '',
      pubPhotoFileId: '',
      pubVideo: '',
      pubIsLive: false,
      pubCategoryId: firstCat,
      pubDate: getTodayStr(),
      pubTime: getNowTimeStr(),
      pubTitle: '',
      pubNote: '',
      pubTags: ['#日常'],
      pubTagsText: '#日常',
      pubAiLoading: false,
      pubSubmitting: false
    });
    this.recomputeAll();
  },
  onClosePublish() { this.setData({ showPublish: false }); },

  onChoosePubPhoto() {
    wx.chooseMedia({
      count: 1,
      mediaType: ['mix'],
      maxDuration: 15,
      sizeType: ['original'],
      sourceType: ['album', 'camera'],
      success: res => {
        const tf = res.tempFiles[0];
        if (!tf) return;
        const isVideo = tf.fileType === 'video';
        const coverPath = isVideo ? (tf.thumbTempFilePath || '/assets/photos/IMG_9488.jpg') : tf.tempFilePath;
        this.setData({
          pubPhoto: coverPath,
          pubPhotoFileId: '',
          pubVideo: isVideo ? tf.tempFilePath : '',
          pubIsLive: isVideo
        });
        if (isVideo) {
          wx.showToast({ title: '已载入 ◎ LIVE 实况片段', icon: 'none' });
        }
        this._extractMediaCaptureTime(tf, meta => {
          if (meta) {
            this.setData({ pubDate: meta.date, pubTime: meta.time });
            wx.showToast({ title: `已识别拍摄时间 ${meta.date} ${meta.time}`, icon: 'none' });
          } else if (!isVideo) {
            wx.showToast({ title: '该图无原片拍摄时间，可点上方日期修改', icon: 'none' });
          }
        });
      }
    });
  },

  async onPubAutoFill() {
    if (!this.data.pubPhoto || this.data.pubAiLoading) return;
    this.setData({ pubAiLoading: true });
    let errHint = '';
    try {
      let targetPhoto = this.data.pubPhotoFileId || this.data.pubPhoto;
      if (this.data.cloudReady && targetPhoto.indexOf('cloud://') !== 0) {
        targetPhoto = await uploadPhotoToCloud(targetPhoto, 'photos');
        this.setData({ pubPhotoFileId: targetPhoto });
      }
      const catDesc = this._state.categories.map(c => `${c.id}(${c.name})`).join('、');
      const systemPrompt = `你是双人生活相册助手「小wer」，这是一个记录美食、宠物、风景、出行、探店等一切生活瞬间的相册，绝不局限于吃饭！请客观识别画面主体。`;
      const prompt = `可用分类：${catDesc}。请观察照片主体并严格只输出合法JSON：
{"title":"不超过12字自然标题","categoryId":"从上述分类中选最匹配的id","note":"25字以内温柔描述","tags":["#标签1","#标签2"],"suggestedNewCategory":null}
若画面内容（如小猫/小狗/旅行等）与现有分类都不太贴合，可额外给出 "suggestedNewCategory":{"name":"建议分类名(2-4字)","icon":"合适emoji"}。`;

      const res = await callXiaowerVision(targetPhoto, prompt, { systemPrompt });
      if (!res || !res.ok) {
        errHint = (res && res.error) || '';
      }
      const parsed = res && res.ok ? extractJson(res.content) : null;
      if (parsed) {
        const validCat = this._state.categories.some(c => c.id === parsed.categoryId)
          ? parsed.categoryId
          : this.data.pubCategoryId;
        const nextTags = Array.isArray(parsed.tags) && parsed.tags.length ? parsed.tags : this.data.pubTags;
        this.setData({
          pubTitle: parsed.title || this.data.pubTitle,
          pubCategoryId: validCat,
          pubNote: parsed.note || this.data.pubNote,
          pubTags: nextTags,
          pubTagsText: nextTags.join(' '),
          pubAiLoading: false
        });
        this.recomputeAll();
        const sug = parsed.suggestedNewCategory;
        if (sug && sug.name && !this._state.categories.some(c => c.name === sug.name)) {
          wx.showToast({ title: `小wer已填好，可建「${sug.name}」分类`, icon: 'none' });
        } else {
          wx.showToast({ title: '小wer 已识别填好', icon: 'none' });
        }
        return;
      }
    } catch (e) {
      errHint = (e && (e.errMsg || e.message)) || '';
    }
    this.setData({ pubAiLoading: false });
    wx.showToast({
      title: errHint ? `识图失败：${String(errHint).slice(0, 22)}` : '识别失败，请稍后重试',
      icon: 'none',
      duration: 2800
    });
  },

  onPickPubCat(e) {
    this.setData({ pubCategoryId: e.currentTarget.dataset.id });
    this.recomputeAll();
  },
  onPubDateChange(e) { this.setData({ pubDate: e.detail.value }); },
  onPubTimeChange(e) { this.setData({ pubTime: e.detail.value }); },
  onPubTitleInput(e) { this.setData({ pubTitle: e.detail.value }); },
  onPubNoteInput(e) { this.setData({ pubNote: e.detail.value }); },
  onPubTagsInput(e) {
    const val = e.detail.value || '';
    const tags = val
      .split(/[\s,，]+/)
      .map(s => s.trim())
      .filter(Boolean)
      .map(s => (s.indexOf('#') === 0 ? s : '#' + s));
    this.setData({ pubTagsText: val, pubTags: tags.length ? tags : ['#日常'] });
  },

  async onSubmitPublish() {
    if (this.data.pubSubmitting) return;
    this.setData({ pubSubmitting: true });
    wx.showLoading({ title: this.data.pubIsLive ? '上传实况中…' : '保存中…' });

    const date = this.data.pubDate || getTodayStr();
    const time = this.data.pubTime || getNowTimeStr();
    const mealType = inferMealType(time, this.data.pubCategoryId, this._state.categories);
    const title = (this.data.pubTitle || '').trim() || `今日${mealType}`;
    const note = (this.data.pubNote || '').trim() || '记录这一刻的美好。';
    let photo = this.data.pubPhotoFileId || this.data.pubPhoto || '/assets/photos/IMG_9488.jpg';
    let video = this.data.pubVideo || '';
    const isLive = Boolean(this.data.pubIsLive && video);

    try {
      if (this.data.cloudReady) {
        if (photo.indexOf('cloud://') !== 0) {
          photo = await uploadPhotoToCloud(photo, 'photos');
        }
        if (isLive && video && video.indexOf('cloud://') !== 0) {
          video = await uploadVideoToCloud(video, 'videos');
        }
        const addRes = await callSpaceApi('addRecord', {
          record: {
            date,
            time,
            categoryId: this.data.pubCategoryId,
            mealType,
            title,
            note,
            photo,
            video,
            isLive,
            tags: this.data.pubTags
          }
        });
        if (addRes && addRes.ok && addRes.record) {
          const r = addRes.record;
          this._state.records.unshift({
            id: r._id,
            date: r.date,
            time: r.time,
            categoryId: r.categoryId,
            mealType: r.mealType,
            title: r.title,
            note: r.note,
            photoFileId: r.photoFileId || r.photo,
            photo: r.photoUrl || r.photo,
            videoFileId: r.videoFileId || r.video || '',
            video: r.videoUrl || r.video || '',
            isLive: Boolean(r.isLive || r.video),
            tags: r.tags,
            author: r.authorOpenid,
            likes: r.likes,
            comments: []
          });
        }
      } else {
        this._state.records.unshift({
          id: 'r' + Date.now(),
          date,
          time,
          categoryId: this.data.pubCategoryId,
          mealType,
          title,
          note,
          photo,
          video,
          isLive,
          tags: this.data.pubTags,
          author: this.getActiveActorId(),
          likes: [this.getActiveActorId()],
          comments: []
        });
        this.saveLocalFallbackState();
      }
    } catch (e) {
      wx.hideLoading();
      this.setData({ pubSubmitting: false });
      wx.showToast({ title: '上传失败，请稍后重试', icon: 'none' });
      return;
    }

    wx.hideLoading();
    const parts = date.split('-').map(Number);
    this.setData({
      pubSubmitting: false,
      showPublish: false,
      activePage: 'home',
      calYear: parts[0],
      calMonth: parts[1],
      selectedCalDate: date
    });
    this.recomputeAll();
    wx.showToast({ title: this.data.cloudReady ? '已同步到双人画册' : '已存入画册', icon: 'success' });
  },

  // ========= 小狗圆球浮窗「小wer」（多轮记忆 + 精准指令识别 + 可编辑建档卡 + 自由拖动） =========
  onToggleWerTuck() { this.setData({ werTucked: !this.data.werTucked }); },

  onWerOrbTouchStart() { this._orbMoved = false; },

  onWerOrbMove(e) {
    if (e && e.detail && e.detail.source === 'touch') {
      this._orbMoved = true;
    }
  },

  onTapWerOrb() {
    if (this._orbMoved) {
      this._orbMoved = false;
      return;
    }
    if (this.data.werTucked) {
      this.setData({ werTucked: false });
      return;
    }
    this.setData({ showWerPanel: !this.data.showWerPanel });
  },

  onCloseWerPanel() {
    this._werGesture = null;
    this.setData({ showWerPanel: false, showWerSize: false, werAdjusting: false });
  },

  onResetWerChat() {
    this._cancelWerQueue();
    this.setData({ werMessages: [], werInput: '', werBusy: false, werQueued: 0 });
    this.onClearWerAttach();
    this.saveWerHistory([]);
    wx.showToast({ title: '已清空本轮记忆', icon: 'none' });
  },

  onWerInput(e) { this.setData({ werInput: e.detail.value }); },

  onPickWerPhoto() {
    wx.chooseMedia({
      count: 1,
      mediaType: ['mix'],
      maxDuration: 15,
      sizeType: ['original'],
      sourceType: ['album', 'camera'],
      success: res => {
        const tf = res.tempFiles[0];
        if (!tf) return;
        const isVideo = tf.fileType === 'video';
        const coverPath = isVideo ? (tf.thumbTempFilePath || '/assets/photos/IMG_9488.jpg') : tf.tempFilePath;
        this.setData({
          werPendingPhoto: coverPath,
          werPendingVideo: isVideo ? tf.tempFilePath : '',
          werPendingIsLive: isVideo,
          werPendingDate: getTodayStr(),
          werPendingTime: getNowTimeStr(),
          werPendingExifFound: false
        });
        this._extractMediaCaptureTime(tf, meta => {
          if (meta && this.data.werPendingPhoto === coverPath) {
            this.setData({
              werPendingDate: meta.date,
              werPendingTime: meta.time,
              werPendingExifFound: true
            });
            wx.showToast({ title: `已识别拍摄时间 ${meta.date} ${meta.time}`, icon: 'none' });
          }
        });
      }
    });
  },

  onClearWerAttach() {
    this.setData({
      werPendingPhoto: '',
      werPendingVideo: '',
      werPendingIsLive: false,
      werPendingDate: '',
      werPendingTime: '',
      werPendingExifFound: false
    });
  },

  onTapWerSugg(e) { this.dispatchWerMessage(e.currentTarget.dataset.query); },
  onSendWer() { this.dispatchWerMessage(this.data.werInput); },

  // 构建多轮对话上下文记忆（供小wer跨轮记住之前的对话与最近建档草稿）
  _buildWerHistory(msgs) {
    const out = [];
    (msgs || []).slice(-10).forEach(m => {
      if (m.loading) return;
      if (m.who === 'me') {
        const prefix = m.photo ? '[用户发了一张照片] ' : '';
        out.push({ role: 'user', content: prefix + (m.text || '') });
      } else if (m.type === 'draft' && m.draft) {
        const d = m.draft;
        out.push({
          role: 'assistant',
          content: `已生成建档草稿(${m.saved ? '已存入' : m.retry ? '识图失败，仅有本地草稿，未存入' : '待修改/确认'})：标题「${d.title}」，分类「${d.catName}」(${d.categoryId})，日期 ${d.date} ${d.time}，描述「${d.note}」。`
        });
      } else if (m.text) {
        out.push({ role: 'assistant', content: m.text });
      }
    });
    return out;
  },

  _latestWerTask(msgs) {
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].retry || msgs[i].draft) return msgs[i];
    }
    return null;
  },

  _cancelWerQueue() {
    this._werGeneration = (this._werGeneration || 0) + 1;
    this._werTail = null;
  },

  onRetryWerPhoto(e) {
    return this._enqueueWerTurn({ retryId: e.currentTarget.dataset.id, text: '重试这张照片' });
  },

  dispatchWerMessage(presetText) {
    const text = (presetText || '').trim();
    const photo = this.data.werPendingPhoto;
    const video = this.data.werPendingVideo;
    const isLive = Boolean(this.data.werPendingIsLive && video);
    const pDate = this.data.werPendingDate || getTodayStr();
    const pTime = this.data.werPendingTime || getNowTimeStr();
    const exifFound = Boolean(this.data.werPendingExifFound);
    if (!text && !photo) return;
    const directive = parseUserDirectives(text, this._state.categories, pDate, pTime);
    this.onClearWerAttach();
    this.setData({ werInput: '' });
    return this._enqueueWerTurn({ text, photo, video, isLive, pDate, pTime, exifFound, directive });
  },

  // 每次点击先快照输入，轮到执行时再读取上一轮产生的草稿和失败状态。
  _enqueueWerTurn(turn) {
    const generation = this._werGeneration || 0;
    const previous = this._werTail;
    if (previous) this.setData({ werQueued: this.data.werQueued + 1 });
    const run = async () => {
      if (previous) await previous;
      if ((this._werGeneration || 0) !== generation) return;
      if (previous) this.setData({ werQueued: this.data.werQueued - 1 });
      await this._processWerTurn(turn, generation);
    };
    const pending = run().finally(() => {
      if (this._werTail === pending) {
        this._werTail = null;
        this.setData({ werBusy: false });
      }
    });
    this._werTail = pending;
    return pending;
  },

  async _processWerTurn(turn, generation) {
    const cancelled = () => (this._werGeneration || 0) !== generation;
    const msgs = this.data.werMessages.slice();
    const wantsRetry = turn.retryId || (!turn.photo && retryPhotoRequest.test(turn.text));
    const latest = this._latestWerTask(msgs);
    const specificFailure = /开小差|失败|没处理|未处理|没成功|没发出去/.test(turn.text);
    const failed = wantsRetry && msgs.slice().reverse().find(m =>
      m.retry && !m.saved && !m.saving && (turn.retryId ? turn.retryId === m.id : specificFailure || m === latest));
    if (turn.retryId && !failed) return;
    const request = failed ? { ...failed.retry } : turn;
    const { text, photo, video, isLive, pDate, pTime, exifFound, directive } = request;
    const historyBefore = this._buildWerHistory(msgs);
    msgs.push({ id: werId('u'), who: 'me', type: 'text', text: turn.text || (isLive ? '（发了一段 ◎ LIVE 实况）' : '（发了一张照片）'), photo: photo || '' });
    const loadingId = werId('l');
    msgs.push({ id: loadingId, who: 'bot', type: 'text', loading: true, text: photo ? '小wer 正在看图并理解你的要求…' : '小wer 正在思考中…' });

    this.setData({ werMessages: msgs, werBusy: true });
    const finish = reply => {
      if (cancelled()) return;
      const current = this.data.werMessages.filter(m => m.id !== loadingId);
      const source = failed && current.find(m => m.id === failed.id);
      if (failed && (!source || !source.retry || source.saved || source.saving)) {
        reply = { text: '原草稿已修改或存入，已保留你的操作。' };
      } else if (source) {
        // 重试只保留一个可操作的结果，避免旧兜底卡被重复存入。
        current[current.indexOf(source)] = { id: source.id, who: 'bot', type: 'text', text: '这张照片已重新处理，结果见下方。' };
      }
      current.push({ id: werId('b'), who: 'bot', type: 'text', ...reply });
      this.setData({ werMessages: current });
      this.saveWerHistory(current);
    };

    let stage = '处理';
    try {
      if (wantsRetry && !failed) {
        finish({ text: '没有找到可重试的失败照片。请重新选择原图发送。' });
        return;
      }
      const asksPrevious = /^(?:请问)?(?:上一个|上一条|上一张|刚才的|刚刚的)(?:记录|照片|图片|草稿)?(?:在哪里|在哪儿?|去哪了|呢|存了吗|保存了吗|存好了吗|处理好了吗)[？?。！!]*$/.test(text);
      if (!photo && latest && (asksPrevious || (latest.saved && /(?:改|换|修改)/.test(text) && /上一[张条]|这[张条]|标题/.test(text)))) {
        const saved = latest.saved && this._savedWerRecord(latest);
        if (saved) finish({ type: 'hits', text: '这条记录已存入画册，点开可编辑。', hits: [saved] });
        else if (latest.saved) finish({ text: '上一条已标记存入，请在画册里打开对应记录编辑。' });
        else if (latest.retry) finish({ text: '上一张照片' + (latest.retry.text ? '「' + latest.retry.text + '」' : '') + '还没处理成功，未存入画册。可以点重试或说“重新发送上一个”。' });
        else finish({ text: '上一条「' + latest.draft.title + '」还在上方草稿中，确认后才会存入画册。' });
        return;
      }
      const categories = this._state.categories;
      const catDesc = categories.map(c => `${c.id}(${c.name})`).join('、');
      // 第一层：规则引擎前置提取高频指令（已有分类、显式新建分类、相对日期/N天前、纯净描述）
      const looksLikeLookup = /^(?:(?:请|麻烦|帮我|可以|能不能|小wer)[，,\s]*)*(?:找|查找|查一下|搜索|搜一下|翻翻|回忆一下)/.test(text);
      const looksLikeQuestion = looksLikeLookup || /[？?]|什么|怎么|几点|几号|哪[一天个种]|识别.*时间|拍摄时间\s*$|吗[。！!]?$/.test(text);
      const specifiedTitle = looksLikeLookup ? null : directive.explicitTitle;

      // ==================== 场景 A：用户发了照片/实况（先判断是「提问/查询」还是「建档存入」） ====================
      if (photo) {
        let cloudFileId = request.cloudFileId || photo;
        let res;
        if (this.data.cloudReady && cloudFileId.indexOf('cloud://') !== 0) {
          stage = '上传';
          try {
            cloudFileId = await uploadPhotoToCloud(cloudFileId, 'photos');
            if (cancelled()) return;
            request.cloudFileId = cloudFileId;
          } catch (err) {
            res = { ok: false, error: err.errMsg || err.message };
          }
        }

        const exifHint = exifFound
          ? `已从文件元数据读取到原始拍摄时间：${pDate} ${pTime}`
          : `未读取到文件EXIF拍摄时间（微信相册在传输iOS HEIC或压缩图时会自动抹除原片拍摄时间，因此目前默认时间仅为当前时间 ${pDate} ${pTime}）`;

        const systemPrompt = `你是双人生活相册助手「小wer」，今天是 ${getTodayStr()}。
这是一个记录美食、宠物、风景、出行、探店、日常等一切生活瞬间的相册，绝不局限于吃饭。
可用已有分类：${catDesc}。
本张图片的元数据状态：${exifHint}。

核心规则：
1. 先判断用户的真实意图！
   - 如果用户是在【提问/识别某个信息】（例如“识别拍摄的时间”“这是什么猫”“图里有字吗”“几点拍的”），请输出 intent="qa"，并在 reply 中**直接、诚实、准确地回答用户的问题**！
     * 特别注意：如果用户问拍摄时间，且元数据里没有 EXIF，请先看照片画面本身有没有水印/小票/时钟等可见时间；若画面里也没有，请诚实告诉用户「微信相册传图时抹掉了这张图的拍摄时间，画面里也没有可见日期，你可以直接告诉我大概哪天拍的，我帮你存入」。
   - 如果用户没提问，或明确要求记录/存入/分类（如留空、“存入”、“添加到猫猫狗狗”、“四天前的照片”），输出 intent="log"，生成建档草稿！
2. 用户明确提供标题、分类或拍摄时间时（如“起名我的第一份早餐”“这张是昨天9点拍的”），按建档处理。若仅请你起名，简要拟定标题。不要把操作指令放进 title 或 note。
3. 若画面主体（如宠物/旅行等）与已有分类不贴合或用户要求新建，请在 suggestedNewCategory 给出建议的新分类名和 emoji。`;

        const prompt = `用户附言：「${text || '无（直接发图建档）'}」。
前置规则提取参考：用户指定标题=${specifiedTitle ? JSON.stringify(specifiedTitle) : '无'}，已有分类=${directive.explicitCategoryId || '未指定'}，要求新建分类=${directive.requestedNewCategory ? directive.requestedNewCategory.name : '无'}，解析日期=${directive.resolvedDate}，解析时间=${directive.resolvedTime}。
请严格只输出合法 JSON（不要解释文字）：
- 提问/识别信息：{"intent":"qa","reply":"直接诚实回答用户的问题"}
- 识图建档：{"intent":"log","reply":"简短温暖回复","title":"4-10字画面简短标题","categoryId":"已有分类中最匹配的id","date":"YYYY-MM-DD","time":"HH:MM","note":"10-32字温柔描述","tags":["#标签1","#标签2"],"suggestedNewCategory":null}`;

        if (!res) {
          stage = '识别';
          res = await callXiaowerVision(cloudFileId, prompt, { systemPrompt, history: historyBefore });
          if (cancelled()) return;
        }
        if (res && res.ok) stage = '解析';
        const result = res && res.ok ? extractJson(res.content) : null;
        const modelResult = result && (result.intent === 'qa' || result.intent === 'log' || result.title) ? result : null;

        const hasLogDirective = specifiedTitle || (!looksLikeQuestion && (
          directive.explicitCategoryId || directive.requestedNewCategory || directive.explicitDate || directive.explicitTime
          || /^(?:(?:请|麻烦|帮我)\s*)*(?:把(?:这张|这个)?(?:图|照片|图片)\s*)?(?:存入|保存|建档|归档)/.test(text)
        ));
        if (!hasLogDirective && ((modelResult && modelResult.intent === 'qa') || (!modelResult && looksLikeQuestion))) {
          let qaReply = (modelResult && modelResult.reply) || '';
          if (!qaReply) {
            qaReply = /时间|几点|几号|哪天/.test(text)
              ? (exifFound
                ? `这张照片的原始拍摄时间是 ${pDate} ${pTime} 哦～如果想存入画册直接告诉我一声就行！`
                : '这张照片暂时读不到原始拍摄时间。如果你记得大概哪天拍的，可以告诉我，我帮你建档。')
              : '网络开了个小差，稍后再问我一次试试哦～';
          }
          finish({ text: qaReply, retry: modelResult && modelResult.reply ? null : request });
          return;
        }
        const parsed = modelResult && modelResult.intent !== 'qa' ? modelResult : null;

        // 决定分类：用户显式指定 > 大模型判断 > 偏向“瞬间”而不是强行塞进“餐桌”
        let catId = directive.explicitCategoryId;
        if (!catId && parsed && categories.some(c => c.id === parsed.categoryId)) {
          catId = parsed.categoryId;
        }
        if (!catId) {
          const momentCat = categories.find(c => c.id === 'moment');
          catId = (momentCat && momentCat.id) || categories[0].id;
        }
        const cat = this.getCatObj(catId);

        // 合并建议新建的分类（用户明确提出优先，其次大模型兜底建议）
        let suggestedNewCategory = directive.requestedNewCategory || null;
        if (!suggestedNewCategory && parsed && parsed.suggestedNewCategory && parsed.suggestedNewCategory.name) {
          const sName = String(parsed.suggestedNewCategory.name).trim().slice(0, 8);
          if (sName && sName !== 'null' && !categories.some(c => c.name === sName)) {
            suggestedNewCategory = {
              name: sName,
              icon: parsed.suggestedNewCategory.icon || guessCategoryIcon(sName)
            };
          }
        }

        const finalDate = directive.explicitDate || (exifFound && pDate)
          || (parsed && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date) ? parsed.date : pDate);
        const finalTime = directive.explicitTime || (exifFound && pTime)
          || (parsed && /^\d{2}:\d{2}$/.test(parsed.time) ? parsed.time : pTime);

        // 标题生成严格规则：
        // 1) 若用户明确指代了标题（如「标题叫XX」），优先采用 explicitTitle
        // 2) 否则由小wer视觉识别画面后简要填写（4~10字）
        // 3) 即使离线/识图失败，也绝不把「存入」「保存」等用户意图词当成 title 或 note！
        const fallbackSubject = suggestedNewCategory ? suggestedNewCategory.name : cat.name;
        const finalTitle = specifiedTitle
          || (parsed && parsed.title ? String(parsed.title).trim().slice(0, 14) : '')
          || `${fallbackSubject}小记`;
        const finalNote = (parsed && parsed.note ? String(parsed.note).trim() : '')
          || (!directive.isPureDirective && directive.cleanContent && directive.cleanContent.length >= 4 ? directive.cleanContent : '记录这一刻的美好瞬间。');

        let botReply = '已整理好草稿，点卡片可修改标题与描述：';
        if (suggestedNewCategory) {
          botReply = `已整理好草稿，点卡片可新建并使用「${suggestedNewCategory.icon} ${suggestedNewCategory.name}」分类：`;
        } else if (specifiedTitle) {
          botReply = '已按你指定的标题建好草稿，点卡片可修改：';
        } else if (parsed) {
          botReply = '汪！已根据照片拟好标题与描述，点卡片可修改：';
        }

        if (!modelResult) botReply = `照片${stage}失败，尚未存入。可以重试识图，或直接修改并确认下方草稿。` +
          (stage === '上传' ? '若原图已失效，请重新选图。' : '');
        finish({
          retry: modelResult ? null : request,
          type: 'draft',
          text: botReply,
          saved: false,
          draft: {
            title: finalTitle,
            categoryId: catId,
            catIcon: cat.icon,
            catName: cat.name,
            suggestedNewCategory,
            date: finalDate,
            time: finalTime,
            note: finalNote,
            tags: (parsed && Array.isArray(parsed.tags) && parsed.tags.length) ? parsed.tags : [`#${fallbackSubject}`],
            photoFileId: cloudFileId,
            photo: photo,
            videoFileId: video,
            video: video,
            isLive
          }
        });
        return;
      }

      // ==================== 场景 B：纯文字（规则前置 + 大模型全意图兜底） ====================
      const latestDraftMsg = latest && latest.draft && !latest.saved && !latest.saving ? latest : null;
      const startsNewRecord = /^(?:(?:请|麻烦|帮我)\s*)*(?:(?:新建|新增)(?:一条)?(?:生活)?记录|再记一条)/.test(text);
      const editByTitle = latestDraftMsg && specifiedTitle && !startsNewRecord;
      const editTitleLocally = editByTitle && /^(?:(?:请|帮我|麻烦|把|给|这个|这张|上一张|这条|上一条|照片|草稿|卡片|的)\s*)*$/.test(directive.cleanContent);
      const idxStr = this._state.records
        .slice(0, 40)
        .map(r => `[${r.id}] ${r.date} ${r.time} (${this.getCatObj(r.categoryId).name}) ${r.title} - ${r.note} ${(r.tags || []).join(' ')}`)
        .join('\n');

      const draftHint = latestDraftMsg
        ? `\n当前有一条待确认草稿：标题「${latestDraftMsg.draft.title}」，分类「${latestDraftMsg.draft.catName}」(${latestDraftMsg.draft.categoryId})，时间 ${latestDraftMsg.draft.date} ${latestDraftMsg.draft.time}，描述「${latestDraftMsg.draft.note}」。若用户是在修改草稿，输出 intent="edit_draft"。`
        : '';

      const sysPrompt = `你是双人生活相册助手「小wer」，今天是 ${getTodayStr()}。可用分类：${catDesc}。${draftHint}
现有回忆记录索引：
${idxStr}

请结合多轮对话记忆理解用户真实意图，严格只输出 JSON（绝不要把“新建分类/添加到XX/四天前”等指令词放进 title）：
1) 修改上一条待确认草稿：{"intent":"edit_draft","reply":"简短确认","title":"新标题(可选)","categoryId":"新分类id(可选)","date":"YYYY-MM-DD(可选)","time":"HH:MM(可选)","note":"新描述(可选)","suggestedNewCategory":{"name":"新分类名","icon":"emoji"}}
2) 查找/回忆过去的记录：{"intent":"search","reply":"简短温暖回复","hitIds":["id1","id2"]}
3) 新建生活记录：{"intent":"log","reply":"简短回复","title":"简短标题","categoryId":"最匹配分类id","date":"YYYY-MM-DD","time":"HH:MM","note":"温柔描述","tags":["#标签"],"suggestedNewCategory":null}
4) 闲聊、建议或追问：{"intent":"chat","reply":"结合上下文记忆的温暖回复"}`;

      const res = editTitleLocally ? null : await callXiaowerChat(sysPrompt, text, { history: historyBefore });
      if (cancelled()) return;
      const parsed = res && res.ok ? extractJson(res.content) : null;
      const draftEdits = !looksLikeLookup && !startsNewRecord && parsed && parsed.intent === 'edit_draft' ? parsed : null;
      const editByLocalFields = !parsed && !looksLikeQuestion && !startsNewRecord
        && /改成|改为|换成|修改|放到|移到|时间|拍的|拍摄的|新建/.test(text)
        && (directive.explicitCategoryId || directive.requestedNewCategory || directive.explicitDate || directive.explicitTime);

      if (latestDraftMsg && (editByTitle || draftEdits || editByLocalFields)) {
        const target = this.data.werMessages.find(m => m.id === latestDraftMsg.id);
        if (target && target.draft && !target.saved && !target.saving) {
          this._markWerDraftEdited(target);
          const newCatId = directive.explicitCategoryId || (draftEdits && categories.some(c => c.id === draftEdits.categoryId) ? draftEdits.categoryId : target.draft.categoryId);
          const cat = this.getCatObj(newCatId);
          target.draft.categoryId = newCatId;
          target.draft.catIcon = cat.icon;
          target.draft.catName = cat.name;
          if (directive.requestedNewCategory) {
            target.draft.suggestedNewCategory = directive.requestedNewCategory;
          } else if (draftEdits && draftEdits.suggestedNewCategory && draftEdits.suggestedNewCategory.name) {
            target.draft.suggestedNewCategory = draftEdits.suggestedNewCategory;
          }
          if (directive.explicitDate) target.draft.date = directive.explicitDate;
          else if (draftEdits && /^\d{4}-\d{2}-\d{2}$/.test(draftEdits.date)) target.draft.date = draftEdits.date;
          if (directive.explicitTime) target.draft.time = directive.explicitTime;
          else if (draftEdits && /^\d{2}:\d{2}$/.test(draftEdits.time)) target.draft.time = draftEdits.time;
          target.draft.title = specifiedTitle || (draftEdits && draftEdits.title) || target.draft.title;
          if (draftEdits && draftEdits.note) target.draft.note = draftEdits.note;
        } else {
          finish({ text: '草稿正在保存或已存入，请在画册中编辑。' });
          return;
        }
        finish({
          text: (draftEdits && draftEdits.reply) || '好嘞！已经更新上面那张建档卡啦，确认没问题点「一键确认存入」就行～'
        });
      } else if (!startsNewRecord && parsed && parsed.intent === 'search') {
        const hits = (Array.isArray(parsed.hitIds) ? parsed.hitIds : [])
          .map(id => this._state.records.find(r => r.id === id))
          .filter(Boolean);
        finish(
          hits.length
            ? { type: 'hits', text: parsed.reply || '找到这些回忆啦：', hits }
            : { text: parsed.reply || '暂时没找到匹配的记录呢～' }
        );
      } else if (looksLikeLookup && parsed && ['log', 'edit_draft'].includes(parsed.intent)) {
        finish({ text: '没能确定你要找的照片，请再给我一个关键词或日期。' });
      } else if (parsed && (parsed.intent === 'log' || startsNewRecord)) {
        const catId = directive.explicitCategoryId || (categories.some(c => c.id === parsed.categoryId) ? parsed.categoryId : categories[0].id);
        const cat = this.getCatObj(catId);
        let sugCat = directive.requestedNewCategory || null;
        if (!sugCat && parsed.suggestedNewCategory && parsed.suggestedNewCategory.name && !categories.some(c => c.name === parsed.suggestedNewCategory.name)) {
          sugCat = {
            name: String(parsed.suggestedNewCategory.name).slice(0, 8),
            icon: parsed.suggestedNewCategory.icon || guessCategoryIcon(parsed.suggestedNewCategory.name)
          };
        }
        finish({
          type: 'draft',
          text: parsed.reply || '草稿好啦，可直接修改或点左侧补照片：',
          saved: false,
          draft: {
            title: specifiedTitle || parsed.title || (!directive.isPureDirective && directive.cleanContent.slice(0, 12)) || `${sugCat ? sugCat.name : cat.name}小记`,
            categoryId: catId,
            catIcon: cat.icon,
            catName: cat.name,
            suggestedNewCategory: sugCat,
            date: directive.explicitDate || parsed.date || directive.resolvedDate,
            time: directive.explicitTime || parsed.time || directive.resolvedTime,
            note: parsed.note || directive.cleanContent || '记录这一刻的美好。',
            tags: Array.isArray(parsed.tags) && parsed.tags.length ? parsed.tags : [`#${cat.name}`],
            photoFileId: '',
            photo: '',
            videoFileId: '',
            video: '',
            isLive: false
          }
        });
      } else if (parsed && parsed.reply) {
        finish({ text: parsed.reply });
      } else {
        if (directive.explicitCategoryId || directive.requestedNewCategory || startsNewRecord || /记|做了|吃了|添加|保存|存一下/.test(text)) {
          const catId = directive.explicitCategoryId || ((categories.find(c => c.id === 'moment') || categories[0]).id);
          const cat = this.getCatObj(catId);
          const subj = directive.requestedNewCategory ? directive.requestedNewCategory.name : cat.name;
          const title = specifiedTitle || (!directive.isPureDirective && directive.cleanContent.slice(0, 12)) || `${subj}小记`;
          finish({
            type: 'draft',
            text: directive.requestedNewCategory
              ? `已为你准备好新建「${directive.requestedNewCategory.icon} ${directive.requestedNewCategory.name}」分类的草稿：`
              : '草稿已生成，你可以直接修改标题/分类/时间或补照片：',
            saved: false,
            draft: {
              title,
              categoryId: cat.id,
              catIcon: cat.icon,
              catName: cat.name,
              suggestedNewCategory: directive.requestedNewCategory || null,
              date: directive.resolvedDate,
              time: directive.resolvedTime,
              note: (!directive.isPureDirective && directive.cleanContent) || '记录这一刻的美好。',
              tags: [`#${subj}`],
              photoFileId: '',
              photo: '',
              videoFileId: '',
              video: '',
              isLive: false
            }
          });
        } else {
          const kw = text.replace(/找一下|翻翻|上次|那张|照片|我们/g, '').trim();
          const hits = this._state.records.filter(r =>
            (r.title + r.note + (r.tags || []).join('') + this.getCatObj(r.categoryId).name).indexOf(kw) !== -1
          );
          finish(
            hits.length
              ? { type: 'hits', text: `找到 ${hits.length} 条相关回忆：`, hits: hits.slice(0, 3) }
              : { text: '没找到相关记录呢，换个关键词或直接发照片给我试试～' }
          );
        }
      }
    } catch (e) {
      finish(photo
        ? { text: `照片${stage}失败，未存入画册。请重试，若原图已失效请重新选图。`, retry: request }
        : { text: '这条消息暂时处理失败，请再试一次。' });
    }
  },

  // ========= 建档卡片内直接编辑（标题 / 分类 / 日期 / 时间 / 描述 / 补换照片） =========
  _markWerDraftEdited(target) {
    if (!target.retry) return;
    target.retry = null;
    target.text = '已按你的修改保留草稿，确认后存入画册。';
  },

  _updateDraftField(msgId, updater) {
    const msgs = this.data.werMessages.slice();
    const target = msgs.find(m => m.id === msgId);
    if (!target || !target.draft || target.saved || target.saving) return;
    this._markWerDraftEdited(target);
    updater(target.draft);
    this.setData({ werMessages: msgs });
    this.saveWerHistory(msgs);
  },

  onEditDraftTitle(e) {
    this._updateDraftField(e.currentTarget.dataset.id, d => { d.title = e.detail.value; });
  },

  onEditDraftNote(e) {
    this._updateDraftField(e.currentTarget.dataset.id, d => { d.note = e.detail.value; });
  },

  onEditDraftCat(e) {
    const msgId = e.currentTarget.dataset.id;
    const catId = e.currentTarget.dataset.cat;
    const cat = this.getCatObj(catId);
    this._updateDraftField(msgId, d => {
      d.categoryId = cat.id;
      d.catIcon = cat.icon;
      d.catName = cat.name;
    });
  },

  onEditDraftDate(e) {
    this._updateDraftField(e.currentTarget.dataset.id, d => { d.date = e.detail.value; });
  },

  onEditDraftTime(e) {
    this._updateDraftField(e.currentTarget.dataset.id, d => { d.time = e.detail.value; });
  },

  onPatchDraftPhoto(e) {
    const msgId = e.currentTarget.dataset.id;
    const card = this.data.werMessages.find(m => m.id === msgId);
    if (!card || card.saving) return;
    if (card.saved) return this.onEditSavedWerRecord(e);
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sizeType: ['original'],
      sourceType: ['album', 'camera'],
      success: res => {
        const tf = res.tempFiles[0];
        if (!tf) return;
        const path = tf.tempFilePath;
        this._updateDraftField(msgId, draft => {
          draft.photo = path;
          draft.photoFileId = path;
        });
        this._extractMediaCaptureTime(tf, meta => {
          if (meta) this._updateDraftField(msgId, draft => {
            if (draft.photo !== path) return;
            draft.date = meta.date;
            draft.time = meta.time;
          });
        });
      }
    });
  },

  onApplySuggestedCat(e) {
    const msgId = e.currentTarget.dataset.id;
    const msgs = this.data.werMessages.slice();
    const target = msgs.find(m => m.id === msgId);
    if (!target || !target.draft || target.saved || target.saving || !target.draft.suggestedNewCategory) return;
    this._markWerDraftEdited(target);
    const sug = target.draft.suggestedNewCategory;
    let cat = this._state.categories.find(c => c.name === sug.name);
    if (!cat) {
      const colors = ['#D46B58', '#5E846C', '#C28F47', '#4E7FA8', '#9D6B9E'];
      cat = {
        id: 'cat_' + Date.now(),
        name: sug.name,
        icon: sug.icon || guessCategoryIcon(sug.name),
        color: colors[this._state.categories.length % colors.length]
      };
      this._state.categories.push(cat);
      this.pushSpaceConfigToCloud(['categories']);
    }
    target.draft.categoryId = cat.id;
    target.draft.catIcon = cat.icon;
    target.draft.catName = cat.name;
    target.draft.suggestedNewCategory = null;
    this.setData({ werMessages: msgs });
    this.saveWerHistory(msgs);
    this.recomputeAll();
    wx.showToast({ title: `已新建并选用「${cat.name}」`, icon: 'success' });
  },

  async onCommitWerDraft(e) {
    const msgId = e.currentTarget.dataset.id;
    const msgs = this.data.werMessages.slice();
    const target = msgs.find(m => m.id === msgId);
    if (!target || !target.draft || target.saved || target.saving) return;
    target.saving = true;
    this.setData({ werMessages: msgs });
    let recordId;
    const d = target.draft;
    const mealType = inferMealType(d.time, d.categoryId, this._state.categories);

    wx.showLoading({ title: d.isLive ? '上传实况并存入…' : '存入画册…', mask: true });
    let photoToSave = d.photoFileId || d.photo || '/assets/photos/IMG_9488.jpg';
    let videoToSave = d.videoFileId || d.video || '';
    const isLive = Boolean(d.isLive && videoToSave);
    try {
      if (this.data.cloudReady) {
        if (photoToSave.indexOf('cloud://') !== 0) {
          photoToSave = await uploadPhotoToCloud(photoToSave, 'photos');
        }
        if (isLive && videoToSave && videoToSave.indexOf('cloud://') !== 0) {
          videoToSave = await uploadVideoToCloud(videoToSave, 'videos');
        }
        const addRes = await callSpaceApi('addRecord', {
          record: {
            date: d.date,
            time: d.time,
            categoryId: d.categoryId,
            mealType,
            title: (d.title || '').trim() || `${d.catName}小记`,
            note: (d.note || '').trim(),
            photo: photoToSave,
            video: videoToSave,
            isLive,
            tags: d.tags
          }
        });
        if (!addRes || !addRes.ok || !addRes.record || !addRes.record._id) {
          throw new Error('Missing saved record');
        }
        recordId = addRes.record._id;
        const r = addRes.record;
        this._state.records.unshift({
          id: r._id,
          date: r.date,
          time: r.time,
          categoryId: r.categoryId,
          mealType: r.mealType,
          title: r.title,
          note: r.note,
          photoFileId: r.photoFileId || r.photo,
          photo: r.photoUrl || r.photo || d.photo,
          videoFileId: r.videoFileId || r.video || '',
          video: r.videoUrl || d.video || '',
          isLive: Boolean(r.isLive || r.video),
          tags: r.tags,
          author: r.authorOpenid,
          likes: r.likes,
          comments: []
        });
      } else {
        recordId = 'r' + Date.now();
        this._state.records.unshift({
          id: recordId,
          date: d.date,
          time: d.time,
          categoryId: d.categoryId,
          mealType,
          title: (d.title || '').trim() || `${d.catName}小记`,
          note: (d.note || '').trim(),
          photo: photoToSave,
          video: videoToSave,
          isLive,
          tags: d.tags,
          author: this.getActiveActorId(),
          likes: [this.getActiveActorId()],
          comments: []
        });
        this.saveLocalFallbackState();
      }
    } catch (err) {
      const current = this.data.werMessages.find(m => m.id === msgId);
      if (current) {
        current.saving = false;
        this.setData({ werMessages: this.data.werMessages });
      }
      wx.hideLoading();
      wx.showToast({ title: '存入失败，请重试', icon: 'none' });
      return;
    }

    wx.hideLoading();
    const current = this.data.werMessages.find(m => m.id === msgId);
    if (current) {
      Object.assign(current, { saved: true, saving: false, retry: null, recordId, text: '已存入画册，可以继续编辑。' });
      current.draft.photoFileId = photoToSave;
      if (photoToSave.startsWith('cloud://')) current.draft.photo = photoToSave;
      this.setData({ werMessages: this.data.werMessages });
      this.saveWerHistory(this.data.werMessages);
    }
    this.recomputeAll();
    wx.showToast({ title: `已同步：${d.title}`, icon: 'success' });
  },

  noop() {}
});
