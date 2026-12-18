// 小程序本地图片及云函数连接失败时的直连入口。
const { createRouter } = require('./modelRouter');

const DASHSCOPE_CONFIG = {
  endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
  apiKey: '' // 请勿在前端硬编码 API Key，默认通过云函数 xiaowerAi 的环境变量 DASHSCOPE_API_KEY 调用
};

const route = createRouter((data, timeout) => new Promise((resolve, reject) => {
  wx.request({
    url: DASHSCOPE_CONFIG.endpoint,
    method: 'POST',
    timeout,
    header: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + DASHSCOPE_CONFIG.apiKey
    },
    data,
    success: resolve,
    fail: reject
  });
}));

/**
 * 压缩本地临时图片并读取为 Base64 DataURL，供多模态视觉模型快速识别
 */
function localImageToDataUrl(filePath) {
  return new Promise((resolve, reject) => {
    const readAsBase64 = pathToRead => {
      const fs = wx.getFileSystemManager();
      fs.readFile({
        filePath: pathToRead,
        encoding: 'base64',
        success(res) {
          resolve(`data:image/jpeg;base64,${res.data}`);
        },
        fail(err) {
          reject(err);
        }
      });
    };

    if (wx.compressImage) {
      wx.compressImage({
        src: filePath,
        quality: 68,
        success(cRes) {
          readAsBase64(cRes.tempFilePath || filePath);
        },
        fail() {
          readAsBase64(filePath);
        }
      });
    } else {
      readAsBase64(filePath);
    }
  });
}

function callXiaowerModel(messages, mode) {
  if (!mode) {
    const hasImage = messages.some(m => Array.isArray(m.content) && m.content.some(part => part.type === 'image_url'));
    mode = hasImage ? 'vision' : 'chat';
  }
  return route(mode, messages);
}

module.exports = {
  DASHSCOPE_CONFIG,
  localImageToDataUrl,
  callXiaowerModel
};
