const { localImageToDataUrl, callXiaowerModel } = require('./xiaowerApi');

/**
 * 上传本地图片到微信云存储（压缩上传 + 原图降级 + 路径归一化自动重试，返回永久 cloud:// fileID）
 */
function uploadPhotoToCloud(filePath, folder) {
  if (!filePath || filePath.indexOf('cloud://') === 0) {
    return Promise.resolve(filePath);
  }
  const doUpload = actualPath => {
    const extMatch = String(actualPath || '').match(/\.(jpg|jpeg|png|webp)$/i);
    const ext = extMatch ? extMatch[0].toLowerCase() : '.jpg';
    const cloudPath = `${folder || 'photos'}/${Date.now()}_${Math.floor(Math.random() * 100000)}${ext}`;
    return new Promise((resolve, reject) => {
      wx.cloud.uploadFile({
        cloudPath,
        filePath: actualPath,
        success: res => resolve(res.fileID),
        fail: reject
      });
    });
  };

  const uploadViaImageInfo = srcPath => new Promise((resolve, reject) => {
    wx.getImageInfo({
      src: srcPath,
      success: info => doUpload((info && info.path) || srcPath).then(resolve).catch(reject),
      fail: () => doUpload(srcPath).then(resolve).catch(reject)
    });
  });

  if (filePath.indexOf('/assets/') === 0) {
    return uploadViaImageInfo(filePath);
  }

  // 先尝试压缩后上传；若压缩文件上传失败（iOS 常见临时路径异常/偶发 COS 抖动），自动降级用原图或 getImageInfo 路径重试
  return new Promise((resolve, reject) => {
    const fallbackUpload = () => {
      doUpload(filePath)
        .then(resolve)
        .catch(() => {
          setTimeout(() => {
            uploadViaImageInfo(filePath).then(resolve).catch(reject);
          }, 350);
        });
    };

    if (wx.compressImage) {
      wx.compressImage({
        src: filePath,
        quality: 58,
        success: cRes => {
          const compressed = cRes && cRes.tempFilePath;
          if (!compressed) {
            fallbackUpload();
            return;
          }
          doUpload(compressed).then(resolve).catch(() => fallbackUpload());
        },
        fail: () => fallbackUpload()
      });
    } else {
      fallbackUpload();
    }
  });
}

/**
 * 上传短视频 / 实况视频到微信云存储（支持 ◎ LIVE 实况卡片）
 */
function uploadVideoToCloud(filePath, folder) {
  if (!filePath || filePath.indexOf('cloud://') === 0) {
    return Promise.resolve(filePath);
  }
  const extMatch = String(filePath || '').match(/\.(mp4|mov|m4v)$/i);
  const ext = extMatch ? extMatch[0].toLowerCase() : '.mp4';
  const cloudPath = `${folder || 'videos'}/${Date.now()}_${Math.floor(Math.random() * 100000)}${ext}`;
  return new Promise((resolve, reject) => {
    wx.cloud.uploadFile({
      cloudPath,
      filePath,
      success: res => resolve(res.fileID),
      fail: reject
    });
  });
}

function callSpaceApi(action, payload) {
  if (!wx.cloud) {
    return Promise.resolve({ ok: false, notReady: true });
  }
  return new Promise(resolve => {
    wx.cloud.callFunction({
      name: 'spaceApi',
      data: Object.assign({ action }, payload || {}),
      success: res => resolve((res && res.result) || { ok: false }),
      fail: err => {
        console.warn('[spaceApi unavailable]', err);
        resolve({ ok: false, notReady: true, error: err && err.errMsg });
      }
    });
  });
}

/**
 * 调用小wer视觉识别（支持多轮记忆 history + systemPrompt）
 */
async function callXiaowerVision(photoPathOrFileId, prompt, options) {
  const opts = options || {};
  let cloudErr = '';
  if (wx.cloud && photoPathOrFileId && photoPathOrFileId.indexOf('cloud://') === 0) {
    const res = await new Promise(resolve => {
      wx.cloud.callFunction({
        name: 'xiaowerAi',
        data: {
          action: 'vision',
          fileID: photoPathOrFileId,
          prompt,
          systemPrompt: opts.systemPrompt || '',
          history: opts.history || []
        },
        success: r => resolve(r && r.result),
        fail: err => {
          const msg = (err && err.errMsg) || '';
          const friendly = /504003|timed out|timeout/i.test(msg)
            ? '云函数超时，请更新xiaowerAi配置'
            : (msg || '云函数调用失败');
          resolve({ ok: false, error: friendly });
        }
      });
    });
    if (res && res.ok) return res;
    cloudErr = (res && res.error) || '云函数识图失败';
    // 真机上 cloud:// 无法直接走本地直连，直接返回真实错误信息方便诊断
    return { ok: false, error: cloudErr };
  }

  try {
    const dataUrl = await localImageToDataUrl(photoPathOrFileId);
    const msgs = [];
    if (opts.systemPrompt) msgs.push({ role: 'system', content: opts.systemPrompt });
    (opts.history || []).slice(-6).forEach(h => msgs.push(h));
    msgs.push({
      role: 'user',
      content: [
        { type: 'image_url', image_url: { url: dataUrl } },
        { type: 'text', text: prompt }
      ]
    });
    return await callXiaowerModel(msgs, 'vision');
  } catch (e) {
    return { ok: false, error: cloudErr || '图片读取失败' };
  }
}

/**
 * 调用小wer多轮对话（支持多轮记忆 history）
 */
async function callXiaowerChat(systemPrompt, userText, options) {
  const opts = options || {};
  if (wx.cloud) {
    const res = await new Promise(resolve => {
      wx.cloud.callFunction({
        name: 'xiaowerAi',
        data: {
          action: 'chat',
          systemPrompt,
          history: opts.history || [],
          userText
        },
        success: r => resolve(r && r.result),
        fail: err => {
          const msg = (err && err.errMsg) || '';
          const friendly = /504003|timed out|timeout/i.test(msg)
            ? '云函数超时，请更新xiaowerAi配置'
            : (msg || '云函数调用失败');
          resolve({ ok: false, error: friendly });
        }
      });
    });
    // 云端模型池已经处理过的错误无需在客户端对同一列表再请求一轮。
    if (res && (res.ok || res.reason)) return res;
  }

  const msgs = [{ role: 'system', content: systemPrompt }];
  (opts.history || []).slice(-8).forEach(h => msgs.push(h));
  msgs.push({ role: 'user', content: userText });
  return await callXiaowerModel(msgs, 'chat');
}

module.exports = {
  uploadPhotoToCloud,
  uploadVideoToCloud,
  callSpaceApi,
  callXiaowerVision,
  callXiaowerChat
};
