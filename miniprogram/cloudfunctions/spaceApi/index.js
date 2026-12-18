const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const DEFAULT_CATEGORIES = [
  { id: 'meal', name: '餐桌', icon: '🍽️', color: '#D46B58' },
  { id: 'moment', name: '瞬间', icon: '✨', color: '#C28F47' },
  { id: 'date', name: '探店', icon: '☕', color: '#5E846C' }
];

const DEFAULT_COUNTDOWNS = [
  { id: 'dm1', title: '我们在一起', date: '2025-07-02', repeatYearly: false, pinned: true, theme: 'sunset' },
  { id: 'dm2', title: '跨年烛光晚餐', date: '2026-12-31', repeatYearly: true, pinned: false, theme: 'night' }
];

const DEFAULT_WISHLIST = [
  { id: 'w1', text: '周末一起炖一锅番茄牛腩煲', done: false },
  { id: 'w2', text: '一起拍一组傍晚散步的照片', done: false }
];

const AVATAR_BGS = [
  'linear-gradient(135deg, #E18A77, #C9604D)',
  'linear-gradient(135deg, #7FA38D, #5A7F69)'
];

function genInviteCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return out;
}

async function ensureCollections() {
  const names = ['users', 'spaces', 'records'];
  for (const name of names) {
    try {
      await db.createCollection(name);
    } catch (e) {}
  }
}

/**
 * 服务端管理员权限换取 cloud:// 的临时 HTTPS 签名链接
 * 彻底解决“被邀请的另一半因云存储默认仅创建者可读而看不到图片”的问题！
 */
async function resolveCloudUrls(fileIds) {
  const unique = Array.from(new Set(
    (fileIds || []).filter(f => typeof f === 'string' && f.indexOf('cloud://') === 0)
  ));
  const map = {};
  if (!unique.length) return map;

  for (let i = 0; i < unique.length; i += 50) {
    const chunk = unique.slice(i, i + 50);
    try {
      const res = await cloud.getTempFileURL({ fileList: chunk });
      (res.fileList || []).forEach(item => {
        if (item.fileID && item.tempFileURL) {
          map[item.fileID] = item.tempFileURL;
        }
      });
    } catch (e) {
      console.warn('[getTempFileURL chunk err]', e);
    }
  }
  return map;
}

async function createPersonalSpace(openid) {
  const inviteCode = genInviteCode();
  const spaceDoc = {
    name: '食光与你',
    inviteCode,
    members: [openid],
    categories: DEFAULT_CATEGORIES,
    countdowns: DEFAULT_COUNTDOWNS,
    wishlist: DEFAULT_WISHLIST,
    coverConfig: {
      mode: 'slideshow',
      slideshowCats: ['moment', 'meal'],
      fixedPhoto: ''
    },
    createdAt: Date.now(),
    updatedAt: Date.now()
  };
  const addRes = await db.collection('spaces').add({ data: spaceDoc });
  return Object.assign({ _id: addRes._id }, spaceDoc);
}

async function getOrCreateUserAndSpace(openid) {
  let user = null;
  try {
    const uRes = await db.collection('users').doc(openid).get();
    user = uRes.data;
  } catch (e) {
    user = null;
  }

  let space = null;
  if (user && user.spaceId) {
    try {
      const sRes = await db.collection('spaces').doc(user.spaceId).get();
      space = sRes.data;
    } catch (e) {
      space = null;
    }
  }

  if (!space) {
    space = await createPersonalSpace(openid);
  }

  if (!user) {
    const newUser = {
      _id: openid,
      name: '我',
      short: '我',
      avatar: '',
      bg: AVATAR_BGS[0],
      spaceId: space._id,
      createdAt: Date.now()
    };
    await db.collection('users').add({ data: newUser });
    user = newUser;
  } else if (user.spaceId !== space._id) {
    await db.collection('users').doc(openid).update({ data: { spaceId: space._id } });
    user.spaceId = space._id;
  }

  return { user, space };
}

/**
 * 自动清理同一空间下因重复导入产生的完全重复记录（同 date + time + title + note）
 */
async function dedupeRecords(rawRecords) {
  const seen = new Set();
  const kept = [];
  const dupIds = [];

  // 按创建时间升序保留最早那条（含已有评论/点赞优先）
  const sorted = (rawRecords || []).slice().sort((a, b) => {
    const scoreA = (a.comments ? a.comments.length : 0) + (a.likes ? a.likes.length : 0);
    const scoreB = (b.comments ? b.comments.length : 0) + (b.likes ? b.likes.length : 0);
    if (scoreB !== scoreA) return scoreB - scoreA;
    return (a.createdAt || 0) - (b.createdAt || 0);
  });

  for (const r of sorted) {
    const sig = `${r.date || ''}|${r.time || ''}|${r.title || ''}|${r.note || ''}`;
    if (seen.has(sig)) {
      dupIds.push(r._id);
    } else {
      seen.add(sig);
      kept.push(r);
    }
  }

  // 静默清理重复数据库文档
  for (const id of dupIds) {
    try {
      await db.collection('records').doc(id).remove();
    } catch (e) {}
  }

  // 恢复按日期时间倒序返回
  kept.sort((a, b) => `${b.date || ''} ${b.time || ''}`.localeCompare(`${a.date || ''} ${a.time || ''}`));
  return kept;
}

async function loadSpaceBundle(openid, space) {
  const memberIds = Array.isArray(space.members) && space.members.length ? space.members : [openid];
  const mRes = await db.collection('users').where({ _id: _.in(memberIds) }).get();
  const memberMap = {};
  (mRes.data || []).forEach(u => { memberMap[u._id] = u; });

  const rRes = await db.collection('records')
    .where({ spaceId: space._id })
    .orderBy('date', 'desc')
    .orderBy('time', 'desc')
    .limit(200)
    .get();

  const cleanRecords = await dedupeRecords(rRes.data || []);

  // 收集本空间全部 cloud:// 图片/视频路径，统一服务端签名为所有成员可读的 HTTPS 链接
  const fileIdsToSign = [];
  cleanRecords.forEach(r => {
    if (r.photo) fileIdsToSign.push(r.photo);
    if (r.video) fileIdsToSign.push(r.video);
  });
  memberIds.forEach(id => {
    const u = memberMap[id];
    if (u && u.avatar) fileIdsToSign.push(u.avatar);
  });
  if (space.coverConfig && space.coverConfig.fixedPhoto) {
    fileIdsToSign.push(space.coverConfig.fixedPhoto);
  }
  const urlMap = await resolveCloudUrls(fileIdsToSign);

  const members = memberIds.map((id, idx) => {
    const u = memberMap[id] || { _id: id, name: idx === 0 ? '我' : 'TA', short: idx === 0 ? '我' : 'TA', avatar: '' };
    const isMe = id === openid;
    const displayName = u.name === '我' && !isMe ? 'TA' : (u.name || (isMe ? '我' : 'TA'));
    const rawAvatar = u.avatar || '';
    return {
      openid: id,
      isMe,
      name: displayName,
      short: (u.short && !(u.short === '我' && !isMe)) ? u.short : displayName.slice(0, 2),
      avatar: rawAvatar,
      avatarUrl: urlMap[rawAvatar] || rawAvatar,
      bg: u.bg || AVATAR_BGS[idx % AVATAR_BGS.length]
    };
  });

  const signedRecords = cleanRecords.map(r => Object.assign({}, r, {
    photoFileId: r.photo || '',
    photoUrl: urlMap[r.photo] || r.photo || '',
    videoFileId: r.video || '',
    videoUrl: urlMap[r.video] || r.video || '',
    isLive: Boolean(r.isLive || r.video)
  }));

  const signedSpace = Object.assign({}, space);
  if (signedSpace.coverConfig) {
    const fp = signedSpace.coverConfig.fixedPhoto || '';
    signedSpace.coverConfig = Object.assign({}, signedSpace.coverConfig, {
      fixedPhotoUrl: urlMap[fp] || fp
    });
  }

  return {
    openid,
    space: signedSpace,
    members,
    records: signedRecords
  };
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const action = event && event.action;

  try {
    await ensureCollections();

    if (action === 'bootstrap') {
      let { user, space } = await getOrCreateUserAndSpace(OPENID);

      const inviteCode = (event.inviteCode || '').trim().toUpperCase();
      if (inviteCode && inviteCode !== space.inviteCode) {
        const findRes = await db.collection('spaces').where({ inviteCode }).limit(1).get();
        if (findRes.data && findRes.data.length) {
          const targetSpace = findRes.data[0];
          const members = Array.isArray(targetSpace.members) ? targetSpace.members.slice() : [];
          if (members.indexOf(OPENID) === -1 && members.length < 6) {
            members.push(OPENID);
            await db.collection('spaces').doc(targetSpace._id).update({
              data: { members, updatedAt: Date.now() }
            });
            targetSpace.members = members;
          }
          await db.collection('users').doc(OPENID).update({
            data: { spaceId: targetSpace._id, bg: AVATAR_BGS[1] }
          });
          space = targetSpace;
        }
      }

      const bundle = await loadSpaceBundle(OPENID, space);
      return { ok: true, data: bundle };
    }

    const { space } = await getOrCreateUserAndSpace(OPENID);

    if (action === 'joinSpace') {
      const code = (event.inviteCode || '').trim().toUpperCase();
      if (!code) return { ok: false, message: '请输入邀请码' };
      const findRes = await db.collection('spaces').where({ inviteCode: code }).limit(1).get();
      if (!findRes.data || !findRes.data.length) {
        return { ok: false, message: '未找到对应邀请码，请核对后再试' };
      }
      const target = findRes.data[0];
      if (target._id === space._id) {
        return { ok: false, message: '你已经在这个小窝里啦' };
      }
      const members = Array.isArray(target.members) ? target.members.slice() : [];
      if (members.indexOf(OPENID) === -1) {
        if (members.length >= 6) return { ok: false, message: '该小窝成员已满' };
        members.push(OPENID);
        await db.collection('spaces').doc(target._id).update({
          data: { members, updatedAt: Date.now() }
        });
        target.members = members;
      }
      await db.collection('users').doc(OPENID).update({
        data: { spaceId: target._id, bg: AVATAR_BGS[1] }
      });
      const bundle = await loadSpaceBundle(OPENID, target);
      return { ok: true, data: bundle };
    }

    if (action === 'leaveSpace') {
      const members = (space.members || []).filter(id => id !== OPENID);
      if (members.length > 0) {
        await db.collection('spaces').doc(space._id).update({
          data: { members, updatedAt: Date.now() }
        });
      }
      const personal = await createPersonalSpace(OPENID);
      await db.collection('users').doc(OPENID).update({
        data: { spaceId: personal._id, bg: AVATAR_BGS[0] }
      });
      const bundle = await loadSpaceBundle(OPENID, personal);
      return { ok: true, data: bundle };
    }

    if (action === 'updateProfile') {
      const update = { updatedAt: Date.now() };
      if (typeof event.name === 'string' && event.name.trim()) {
        update.name = event.name.trim().slice(0, 12);
        update.short = update.name.slice(0, 2);
      }
      if (typeof event.avatar === 'string' && event.avatar.trim()) {
        update.avatar = event.avatar.trim();
      }
      // 无论此前 users 文档状态如何，确保一定写入成功
      try {
        await db.collection('users').doc(OPENID).update({ data: update });
      } catch (e) {
        await db.collection('users').doc(OPENID).set({
          data: Object.assign({
            name: update.name || 'TA',
            short: update.short || 'TA',
            avatar: update.avatar || '',
            bg: AVATAR_BGS[1],
            spaceId: space._id,
            createdAt: Date.now()
          }, update)
        });
      }
      const bundle = await loadSpaceBundle(OPENID, space);
      return { ok: true, data: bundle };
    }

    if (action === 'updateSpace') {
      const allowed = ['name', 'categories', 'countdowns', 'wishlist', 'coverConfig'];
      const patch = { updatedAt: Date.now() };
      allowed.forEach(k => {
        if (event[k] !== undefined) patch[k] = event[k];
      });
      await db.collection('spaces').doc(space._id).update({ data: patch });
      const freshSpace = Object.assign({}, space, patch);
      const bundle = await loadSpaceBundle(OPENID, freshSpace);
      return { ok: true, data: bundle };
    }

    if (action === 'addRecord') {
      const rec = event.record || {};
      const doc = {
        spaceId: space._id,
        authorOpenid: OPENID,
        date: rec.date || '2026-12-04',
        time: rec.time || '12:00',
        categoryId: rec.categoryId || 'meal',
        mealType: rec.mealType || '日常',
        title: rec.title || '今日记录',
        note: rec.note || '',
        photo: rec.photo || '',
        video: rec.video || '',
        isLive: Boolean(rec.isLive || rec.video),
        tags: Array.isArray(rec.tags) ? rec.tags : [],
        likes: [OPENID],
        comments: [],
        createdAt: Date.now()
      };
      const addRes = await db.collection('records').add({ data: doc });
      const toSign = [doc.photo];
      if (doc.video) toSign.push(doc.video);
      const urlMap = await resolveCloudUrls(toSign);
      return {
        ok: true,
        record: Object.assign({
          _id: addRes._id,
          photoFileId: doc.photo,
          photoUrl: urlMap[doc.photo] || doc.photo,
          videoFileId: doc.video,
          videoUrl: urlMap[doc.video] || doc.video
        }, doc)
      };
    }

    if (action === 'updateRecord') {
      const id = event.recordId;
      const patchIn = event.patch || {};
      if (!id) return { ok: false, message: '缺少记录ID' };
      const rRes = await db.collection('records').doc(id).get();
      const rec = rRes.data;
      if (!rec || rec.spaceId !== space._id) return { ok: false, message: '无权限' };

      const patch = { updatedAt: Date.now() };
      if (patchIn.photo !== undefined) {
        if (typeof patchIn.photo !== 'string' || !/^cloud:\/\/[^/]+\/photos\/[\w.-]+$/.test(patchIn.photo)) {
          return { ok: false, message: '请先上传新照片' };
        }
        patch.photo = patchIn.photo;
      }
      if (typeof patchIn.title === 'string' && patchIn.title.trim()) patch.title = patchIn.title.trim().slice(0, 40);
      if (typeof patchIn.note === 'string') patch.note = patchIn.note.trim().slice(0, 300);
      if (typeof patchIn.categoryId === 'string' && patchIn.categoryId) patch.categoryId = patchIn.categoryId;
      if (typeof patchIn.mealType === 'string' && patchIn.mealType) patch.mealType = patchIn.mealType;
      if (typeof patchIn.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(patchIn.date)) patch.date = patchIn.date;
      if (typeof patchIn.time === 'string' && /^\d{2}:\d{2}$/.test(patchIn.time)) patch.time = patchIn.time;
      if (Array.isArray(patchIn.tags)) patch.tags = patchIn.tags.slice(0, 8);

      await db.collection('records').doc(id).update({ data: patch });
      const merged = Object.assign({}, rec, patch);
      const toSign = [merged.photo];
      if (merged.video) toSign.push(merged.video);
      const urlMap = await resolveCloudUrls(toSign);
      return {
        ok: true,
        record: Object.assign({}, merged, {
          photoFileId: merged.photo || '',
          photoUrl: urlMap[merged.photo] || merged.photo || '',
          videoFileId: merged.video || '',
          videoUrl: urlMap[merged.video] || merged.video || '',
          isLive: Boolean(merged.isLive || merged.video)
        })
      };
    }

    if (action === 'batchAddRecords') {
      const list = Array.isArray(event.records) ? event.records : [];
      const existingRes = await db.collection('records').where({ spaceId: space._id }).limit(200).get();
      const existingSigs = new Set(
        (existingRes.data || []).map(r => `${r.date || ''}|${r.time || ''}|${r.title || ''}|${r.note || ''}`)
      );

      for (const rec of list) {
        const sig = `${rec.date || ''}|${rec.time || ''}|${rec.title || ''}|${rec.note || ''}`;
        if (existingSigs.has(sig)) continue;
        existingSigs.add(sig);
        await db.collection('records').add({
          data: {
            spaceId: space._id,
            authorOpenid: OPENID,
            date: rec.date,
            time: rec.time,
            categoryId: rec.categoryId || 'meal',
            mealType: rec.mealType || '晚餐',
            title: rec.title || '日常记录',
            note: rec.note || '',
            photo: rec.photo || '',
            tags: Array.isArray(rec.tags) ? rec.tags : [],
            likes: [OPENID],
            comments: [],
            createdAt: Date.now()
          }
        });
      }
      const bundle = await loadSpaceBundle(OPENID, space);
      return { ok: true, data: bundle };
    }

    if (action === 'toggleLike') {
      const id = event.recordId;
      const rRes = await db.collection('records').doc(id).get();
      const rec = rRes.data;
      if (!rec || rec.spaceId !== space._id) return { ok: false, message: '无权限' };
      const likes = Array.isArray(rec.likes) ? rec.likes.slice() : [];
      const idx = likes.indexOf(OPENID);
      if (idx >= 0) likes.splice(idx, 1);
      else likes.push(OPENID);
      await db.collection('records').doc(id).update({ data: { likes } });
      return { ok: true, likes };
    }

    if (action === 'addComment') {
      const id = event.recordId;
      const text = (event.text || '').trim().slice(0, 200);
      if (!text) return { ok: false, message: '内容不能为空' };
      const rRes = await db.collection('records').doc(id).get();
      const rec = rRes.data;
      if (!rec || rec.spaceId !== space._id) return { ok: false, message: '无权限' };
      const comments = Array.isArray(rec.comments) ? rec.comments.slice() : [];
      // 防止重复刷屏：若已有相同内容，改为 +1 / +2 累加计数，不新增重复条
      const existedIdx = comments.findIndex(c => c && String(c.text || '').trim() === text);
      if (existedIdx >= 0) {
        const existed = Object.assign({}, comments[existedIdx]);
        existed.count = (Number(existed.count) || 1) + 1;
        existed.updatedAt = Date.now();
        comments[existedIdx] = existed;
      } else {
        comments.push({
          authorOpenid: OPENID,
          text,
          count: 1,
          createdAt: Date.now()
        });
      }
      await db.collection('records').doc(id).update({ data: { comments } });
      return { ok: true, comments };
    }

    if (action === 'deleteRecord') {
      const id = event.recordId;
      const rRes = await db.collection('records').doc(id).get();
      const rec = rRes.data;
      if (!rec || rec.spaceId !== space._id) return { ok: false, message: '无权限' };
      await db.collection('records').doc(id).remove();
      const filesToDel = [];
      if (rec.photo && rec.photo.indexOf('cloud://') === 0) filesToDel.push(rec.photo);
      if (rec.video && rec.video.indexOf('cloud://') === 0) filesToDel.push(rec.video);
      if (filesToDel.length) {
        try { await cloud.deleteFile({ fileList: filesToDel }); } catch (e) {}
      }
      return { ok: true };
    }

    return { ok: false, message: '未知操作: ' + action };
  } catch (err) {
    console.error('[spaceApi error]', err);
    return { ok: false, message: err.message || '云端处理失败' };
  }
};
