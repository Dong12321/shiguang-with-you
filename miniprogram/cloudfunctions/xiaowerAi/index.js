const cloud = require('wx-server-sdk');
const https = require('https');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const DASHSCOPE = {
  host: 'dashscope.aliyuncs.com',
  path: '/compatible-mode/v1/chat/completions',
  apiKey: process.env.DASHSCOPE_API_KEY || ''
};

const { createRouter } = require('./modelRouter');
const callWithFailover = createRouter(postDashScope);

function postDashScope(bodyObj, timeoutMs) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(bodyObj);
    const req = https.request(
      {
        hostname: DASHSCOPE.host,
        path: DASHSCOPE.path,
        method: 'POST',
        timeout: timeoutMs || 12000,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${DASHSCOPE.apiKey}`,
          'Content-Length': Buffer.byteLength(payload)
        }
      },
      res => {
        const chunks = [];
        res.on('error', err => { clearTimeout(timer); reject(err); });
        res.on('data', d => chunks.push(d));
        res.on('end', () => {
          clearTimeout(timer);
          const raw = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try { json = JSON.parse(raw); } catch (e) {}
          resolve({ statusCode: res.statusCode, data: json, raw });
        });
      }
    );
    // 额外限制连接建立与响应读取的总时间，避免占满云函数的 30 秒。
    const timer = setTimeout(() => req.destroy(new Error('request_timeout')), timeoutMs);
    req.on('error', err => { clearTimeout(timer); reject(err); });
    req.on('timeout', () => {
      req.destroy(new Error('request_timeout'));
    });
    req.write(payload);
    req.end();
  });
}

function sanitizeHistory(history) {
  if (!Array.isArray(history)) return [];
  return history
    .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-8)
    .map(m => ({ role: m.role, content: m.content.slice(0, 400) }));
}

function guessMime(fileID) {
  const lower = String(fileID || '').toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

exports.main = async (event) => {
  const deadline = Date.now() + 26000;
  const action = event && event.action;

  try {
    if (action === 'vision') {
      const { fileID, prompt, systemPrompt, history } = event;
      if (!fileID) return { ok: false, error: '缺少 fileID' };

      let imageUrl = '';
      try {
        const dl = await cloud.downloadFile({ fileID });
        if (dl && dl.fileContent && dl.fileContent.length > 0 && dl.fileContent.length <= 4 * 1024 * 1024) {
          imageUrl = `data:${guessMime(fileID)};base64,${dl.fileContent.toString('base64')}`;
        }
      } catch (e) {
        console.warn('[xiaowerAi downloadFile fallback]', e && e.message);
      }

      if (!imageUrl) {
        const tmp = await cloud.getTempFileURL({ fileList: [fileID] });
        if (tmp && tmp.fileList && tmp.fileList[0] && tmp.fileList[0].tempFileURL) {
          imageUrl = tmp.fileList[0].tempFileURL;
        }
      }

      if (!imageUrl) {
        return { ok: false, error: '图片读取失败' };
      }

      const msgs = [];
      if (systemPrompt) msgs.push({ role: 'system', content: systemPrompt });
      sanitizeHistory(history).forEach(h => msgs.push(h));
      msgs.push({
        role: 'user',
        content: [
          { type: 'image_url', image_url: { url: imageUrl } },
          { type: 'text', text: prompt || '请识别照片内容并输出JSON' }
        ]
      });

      return await callWithFailover('vision', msgs, deadline);
    }

    if (action === 'chat') {
      const { systemPrompt, history, userText } = event;
      const msgs = [{ role: 'system', content: systemPrompt || '你是生活助手小wer' }];
      sanitizeHistory(history).forEach(h => msgs.push(h));
      msgs.push({ role: 'user', content: userText || '' });
      return await callWithFailover('chat', msgs, deadline);
    }

    return { ok: false, error: '未知 action' };
  } catch (err) {
    console.error('[xiaowerAi error]', err);
    return { ok: false, error: err.message || '调用失败' };
  }
};
