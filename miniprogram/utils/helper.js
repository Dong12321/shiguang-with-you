function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatDateObj(dt) {
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

function getTodayStr() {
  return formatDateObj(new Date());
}

function getNowTimeStr() {
  const now = new Date();
  return `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
}

function shiftDateDays(baseDateStr, deltaDays) {
  const parts = (baseDateStr || getTodayStr()).split('-').map(Number);
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  dt.setDate(dt.getDate() + deltaDays);
  return formatDateObj(dt);
}

function cnNumToInt(token) {
  if (!token) return NaN;
  if (/^\d+$/.test(token)) return parseInt(token, 10);
  const map = { 零: 0, 一: 1, 二: 2, 两: 2, 俩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
  if (token === '十') return 10;
  if (token.length === 1 && map[token] !== undefined) return map[token];
  if (token.length === 2 && token[0] === '十' && map[token[1]] !== undefined) return 10 + map[token[1]];
  if (token.length === 2 && token[1] === '十' && map[token[0]] !== undefined) return map[token[0]] * 10;
  if (token.length === 3 && token[1] === '十' && map[token[0]] !== undefined && map[token[2]] !== undefined) {
    return map[token[0]] * 10 + map[token[2]];
  }
  return NaN;
}

function guessCategoryIcon(name) {
  const s = String(name || '');
  if (/猫|狗|宠|动物|萌|汪|喵|小鸟|兔/.test(s)) return '🐾';
  if (/旅|游|出游|机票|风景|看海|山|露营/.test(s)) return '✈️';
  if (/花|植|公园|自然|树|草/.test(s)) return '🌿';
  if (/影|剧|演出|音乐|展|书/.test(s)) return '🎬';
  if (/甜|奶|咖|茶|酒|饮/.test(s)) return '🧋';
  if (/运动|健身|跑|球|骑行/.test(s)) return '🏃';
  if (/穿搭|ootd|逛街|买|礼物/.test(s)) return '🛍️';
  if (/家|日常|生活|随手/.test(s)) return '🏡';
  if (/学习|工作|打卡|笔记/.test(s)) return '📚';
  return '✨';
}

/**
 * 解析用户自然语言中的高频操作指令（规则引擎前置层，超出规则由大模型智能兜底）：
 * 1) 明确指定的已有分类（如「添加到瞬间分类」「放到探店」）
 * 2) 明确要求新建的分类（如「新建一个类别 小动物」「新分类 宠物」）
 * 3) 相对日期与时段（支持「四天前 / 3天前 / 一周前 / 昨天晚上 / 前天中午 / 11月28日」）
 * 4) 用户明确指定的标题，以及剥离指令后的内容文本
 */
function parseUserDirectives(rawText, categories, defaultDate, defaultTime, referenceDate) {
  const text = (rawText || '').trim();
  const today = referenceDate || getTodayStr();
  let explicitCategoryId = null;
  let requestedNewCategory = null;
  let explicitDate = null;
  let explicitTime = null;
  const titleInfo = extractExplicitTitle(text);
  const explicitTitle = titleInfo ? titleInfo.title : null;
  // 后续分类/时间规则只在「去掉标题片段」后的文本上运行，避免标题里的「早午餐」被误判成 12:30
  const ruleText = titleInfo ? (text.slice(0, titleInfo.start) + ' ' + text.slice(titleInfo.end)).trim() : text;

  // 1. 识别用户显式要求新建的分类（例如：「新建一个类别 小动物」「加个新分类叫宠物」）
  const newCatRe = /(?:新建|新增|创建|加|添加|建)(?:一个|个)?(?:新的)?(?:类别|分类|栏目|标签)(?:叫|为|是|：|:|\s)*([\u4e00-\u9fa5A-Za-z0-9]{1,8})/;
  const newCatMatch = ruleText.match(newCatRe);
  const cats = Array.isArray(categories) ? categories : [];
  if (newCatMatch && newCatMatch[1]) {
    let rawName = newCatMatch[1]
      .replace(/(然后|并且|这是|这个|这张|照片|时间|昨天|前天|今天|的)$/g, '')
      .trim();
    if (rawName) {
      const existed = cats.find(c => c && c.name === rawName);
      if (existed) {
        explicitCategoryId = existed.id;
      } else {
        requestedNewCategory = { name: rawName, icon: guessCategoryIcon(rawName) };
      }
    }
  }

  // 2. 识别用户显式指定的已有分类
  if (!explicitCategoryId) {
    for (let i = 0; i < cats.length; i++) {
      const c = cats[i];
      if (!c || !c.name) continue;
      const esc = c.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const explicitRe = new RegExp(`(添加到|放到|归到|归类到|存到|属于|分类为|类别为|放在|加到|放入|改成|改为|切到|换成)\\s*${esc}|${esc}\\s*(分类|类别|栏)`);
      if (explicitRe.test(ruleText)) {
        explicitCategoryId = c.id;
        break;
      }
    }
  }

  // 3. 识别中文相对日期（含「N天前 / N周前 / 大前天 / 前天 / 昨天 / M月D日」）
  const nDaysAgo = ruleText.match(/([一二两俩三四五六七八九十\d]{1,3})\s*天前/);
  const nWeeksAgo = ruleText.match(/([一二两俩三四\d]{1,2})\s*(?:周|星期|礼拜)前/);
  if (nDaysAgo) {
    const n = cnNumToInt(nDaysAgo[1]);
    if (!isNaN(n) && n >= 0 && n <= 365) {
      explicitDate = shiftDateDays(today, -n);
    }
  } else if (nWeeksAgo) {
    const w = cnNumToInt(nWeeksAgo[1]);
    if (!isNaN(w) && w >= 1 && w <= 52) {
      explicitDate = shiftDateDays(today, -w * 7);
    }
  } else if (/大前天/.test(ruleText)) {
    explicitDate = shiftDateDays(today, -3);
  } else if (/前天|前晚/.test(ruleText)) {
    explicitDate = shiftDateDays(today, -2);
  } else if (/昨天|昨日|昨晚/.test(ruleText)) {
    explicitDate = shiftDateDays(today, -1);
  } else if (/今天|今日|今晚|刚才|刚刚/.test(ruleText)) {
    explicitDate = today;
  } else {
    const mdMatch = ruleText.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/);
    if (mdMatch) {
      const year = today.slice(0, 4);
      explicitDate = `${year}-${pad2(Number(mdMatch[1]))}-${pad2(Number(mdMatch[2]))}`;
    }
  }

  // 4. 识别具体时间点或时段
  const exactClock = ruleText.match(/(早上|上午|中午|下午|傍晚|晚上|昨晚|今晚|深夜)?\s*(\d{1,2})\s*[点时:：]\s*(半|\d{1,2})?/);
  if (exactClock) {
    const period = exactClock[1] || '';
    let h = Number(exactClock[2]);
    let min = 0;
    if (exactClock[3] === '半') min = 30;
    else if (exactClock[3]) min = Number(exactClock[3]);
    if ((period === '下午' || period === '傍晚' || period === '晚上' || period === '昨晚' || period === '今晚') && h < 12) {
      h += 12;
    }
    if (h >= 0 && h <= 23 && min >= 0 && min <= 59) {
      explicitTime = `${pad2(h)}:${pad2(min)}`;
    }
  } else if (/凌晨/.test(ruleText)) {
    explicitTime = '01:00';
  } else if (/早上|早晨|清晨|早餐/.test(ruleText)) {
    explicitTime = '08:30';
  } else if (/上午/.test(ruleText)) {
    explicitTime = '10:30';
  } else if (/中午|午饭|午餐/.test(ruleText)) {
    explicitTime = '12:30';
  } else if (/下午/.test(ruleText)) {
    explicitTime = '15:30';
  } else if (/傍晚|黄昏/.test(ruleText)) {
    explicitTime = '17:30';
  } else if (/晚上|昨晚|今晚|晚饭|晚餐|夜晚|夜里|前晚/.test(ruleText)) {
    explicitTime = '20:00';
  } else if (/深夜|夜宵|半夜/.test(ruleText)) {
    explicitTime = '22:30';
  }

  // 5. 彻底剥离所有操作指令/模糊元语句，确保绝不误把指令语句塞进 title！
  let cleanContent = ruleText;
  if (newCatMatch) {
    cleanContent = cleanContent.replace(newCatRe, ' ');
  }
  cats.forEach(c => {
    if (!c || !c.name) return;
    const esc = c.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    cleanContent = cleanContent.replace(
      new RegExp(`(请|帮我)?(添加到|放到|归到|归类到|存到|属于|分类为|类别为|放在|加到|放入)\\s*${esc}\\s*(分类|类别|栏)?`, 'g'),
      ' '
    );
  });
  cleanContent = cleanContent
    .replace(/^(?:(?:请|麻烦|帮我|给|这张|这个|照片|图片|图)\s*)*(?:[起取](?:一个|个)?名(?:字)?|命名)\s*(?:一下|吧|呢)?[。！!？?]*$/, ' ')
    .replace(/(然后|并且|另外|顺便|还有)?\s*(这是|这个是|这张是)?\s*([一二两俩三四五六七八九十\d]{1,3}\s*天前|[一二两俩三四\d]{1,2}\s*(?:周|星期|礼拜)前|大前天|前天|前晚|昨天|昨日|昨晚|今天|今日|今晚|\d{1,2}月\d{1,2}[日号])\s*(凌晨|早上|早晨|清晨|上午|中午|下午|傍晚|晚上|深夜|夜里)?\s*(拍的|拍摄的|的)?\s*(照片|图|图片|视频)?/g, ' ')
    .replace(/(然后|并且|另外|顺便|还有)?\s*(这张)?(照片|拍摄)?(的)?时间(是|为|改成|改为|设成)?\s*(大前天|前天|前晚|昨天|昨日|昨晚|今天|今日|今晚|\d{1,2}月\d{1,2}[日号])?\s*(凌晨|早上|早晨|清晨|上午|中午|下午|傍晚|晚上|深夜|夜里)?\s*(\d{1,2}[点时:：](半|\d{1,2})?)?/g, ' ')
    .replace(/(请|帮我|麻烦)?(存入|存一下|存起来|保存一下|保存|上传|放进去|留档|记一下|记录一下|记录|建档|添加一下|添加|整理一下|归档一下|归档|识别一下|识别|看看|发一下|来一张)/g, ' ')
    .replace(/(这个|这张)?(照片|图片|图)?(是|在)?\s*(\d{1,2}\s*[点时:：]\s*(半|\d{1,2})?(分)?)\s*(拍的|拍摄的|拍)?/g, ' ')
    .replace(/^(这个|这张)?(照片|图片|图)?(是|在)?\s*$/g, ' ')
    .replace(/[，。！？、,\.\s]+/g, ' ')
    .trim();

  return {
    explicitTitle,
    explicitCategoryId,
    requestedNewCategory,
    explicitDate,
    explicitTime,
    resolvedDate: explicitDate || defaultDate || today,
    resolvedTime: explicitTime || defaultTime || getNowTimeStr(),
    cleanContent,
    isPureDirective: text.length > 0 && cleanContent.length < 2
  };
}

/**
 * 从用户原话中提取「明确指代」的标题：
 *  - 触发词：标题叫/标题是/标题改成/起名(叫)/取名(叫)/命名为/名字叫/名字是/就叫/叫它/题目是
 *  - 优先取引号内容；否则一直取到标点或下一条指令（放到/存入/这是/昨天…）为止，保留英文空格
 * 返回 { title, start, end }，start/end 为整段「触发词+标题」在原文中的位置，便于从规则文本中剪掉
 */
function extractExplicitTitle(text) {
  const src = String(text || '');
  const trig = /(?:(?:标题|题目)\s*(?:就\s*)?(?:叫做|叫|为|是|改成|改为|换成|设为|写成|写|(?=[:：]))|(?:照片|图片|名字)\s*(?:就\s*)?叫(?:做)?|名字是|[起取](?:一个|个)?名(?:字)?(?:叫做|叫|为)?|命名(?:为|成)?|就叫(?:做)?|叫它)\s*[:：]?\s*/;
  const m = trig.exec(src);
  if (!m) return null;
  const start = m.index;
  const pos = m.index + m[0].length;

  const quoteMap = { '「': '」', '“': '”', '"': '"', '『': '』', "'": "'", '《': '》' };
  const open = src.charAt(pos);
  if (quoteMap[open]) {
    const close = src.indexOf(quoteMap[open], pos + 1);
    if (close !== -1) {
      const title = src.slice(pos + 1, close).trim();
      return title ? { title, start, end: close + 1 } : null;
    }
  }

  const rest = src.slice(pos);
  // 裸露的日期和「时间」可能就是标题的一部分，仅在有后续指令时截断。
  const nextField = /[，,。！!？?；;\n]|\s*(?:然后|并且|顺便|另外)?\s*(?:放到|放在|放入|归到|归类到|加到|添加到|存入|存到|(?:分类|类别|(?:照片|拍摄)?时间|描述)\s*(?:是|为|改成|改为|换成|设为|[:：]))/.exec(rest);
  const captureTime = /\s*(?:然后|并且|顺便|另外)?\s*(?:(?:(?:这张|这个)?(?:照片|图片|图)(?:是|在)|这是)\s*)?(?:大前天|前天|昨天|昨晚|今天|今晚|[一二两俩三四五六七八九十\d]{1,3}\s*天前|\d{1,2}月\d{1,2}[日号])\s*(?:早上|上午|中午|下午|傍晚|晚上|深夜)?\s*(?:\d{1,2}\s*[点时](?:半|\d{1,2}分?)?)?\s*(?=拍的|拍摄的)/.exec(rest);
  const end = pos + Math.min(nextField ? nextField.index : rest.length, captureTime ? captureTime.index : rest.length);
  const title = src.slice(pos, end).trim();
  if (!title || /^(?:(?:什么|啥|哪一个|哪个|一下|一个|想一个)(?:比较)?(?:好|合适)?\s*)?(?:[吧吗呢呀啊嘛呗]+)?$/.test(title)) return null;
  return { title, start, end };
}

/**
 * 自动根据时间与分类推断餐次或时段
 */
function inferMealType(timeStr, categoryId, categories) {
  if (categoryId !== 'meal') {
    const found = (categories || []).find(c => c.id === categoryId);
    return found ? found.name : '日常';
  }
  const hour = parseInt((timeStr || '12:00').split(':')[0], 10);
  if (hour >= 5 && hour < 10) return '早餐';
  if (hour >= 10 && hour < 14) return '午餐';
  if (hour >= 14 && hour < 17) return '下午茶';
  if (hour >= 17 && hour < 21) return '晚餐';
  return '夜宵';
}

function formatDateMeta(dateStr) {
  const parts = (dateStr || getTodayStr()).split('-').map(Number);
  const y = parts[0];
  const m = parts[1];
  const d = parts[2];
  const dt = new Date(y, m - 1, d);
  const weeks = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const week = weeks[dt.getDay()];
  return {
    short: `${m}月${d}日`,
    dot: `${m}.${pad2(d)}`,
    week,
    day: pad2(d),
    full: `${y}年${m}月${d}日 ${week}`
  };
}

function calcDaysMatter(item) {
  const todayStr = getTodayStr();
  const today = new Date(`${todayStr}T00:00:00`);
  let target = new Date(`${item.date}T00:00:00`);
  if (item.repeatYearly && target < today) {
    target.setFullYear(today.getFullYear());
    if (target < today) target.setFullYear(today.getFullYear() + 1);
  }
  const diff = Math.round((target - today) / 86400000);
  const abs = Math.abs(diff);
  const weeks = Math.floor(abs / 7);
  const months = (abs / 30.4).toFixed(1);

  if (diff === 0) {
    return { mode: 'today', label: '就是今天', prefix: '就在今天', days: 0, extra: '祝这一天闪闪发光 ✨' };
  }
  if (diff > 0) {
    return { mode: 'countdown', label: '还有', prefix: `距离 ${item.title} 还有`, days: diff, extra: `约 ${weeks} 周 · ${months} 个月` };
  }
  return { mode: 'countup', label: '已经', prefix: `${item.title} 已经`, days: abs, extra: `共走过 ${weeks} 周 · 约 ${months} 个月` };
}

function _isValidDateParts(y, m, d, h, min) {
  return y >= 2000 && y <= 2099 && m >= 1 && m <= 12 && d >= 1 && d <= 31 && h >= 0 && h <= 23 && min >= 0 && min <= 59;
}

function _extractDateFromAscii(ascii) {
  const matches = [];
  // 1) 标准 EXIF 格式：YYYY:MM:DD HH:MM:SS
  const reExif = /(\d{4}):(\d{2}):(\d{2})\s+(\d{2}):(\d{2}):(\d{2})/g;
  let m;
  while ((m = reExif.exec(ascii)) !== null) {
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]), h = Number(m[4]), mi = Number(m[5]);
    if (_isValidDateParts(y, mo, d, h, mi)) {
      matches.push({ date: `${m[1]}-${m[2]}-${m[3]}`, time: `${m[4]}:${m[5]}`, key: `${m[1]}${m[2]}${m[3]}${m[4]}${m[5]}`, prio: 1 });
    }
  }
  // 2) XMP / ISO-8601 格式（如 exif:DateTimeOriginal / xmp:CreateDate / photoshop:DateCreated）
  const reIso = /(?:DateTimeOriginal|CreateDate|DateCreated)[^0-9]{0,20}(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})/gi;
  while ((m = reIso.exec(ascii)) !== null) {
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]), h = Number(m[4]), mi = Number(m[5]);
    if (_isValidDateParts(y, mo, d, h, mi)) {
      matches.push({ date: `${m[1]}-${m[2]}-${m[3]}`, time: `${m[4]}:${m[5]}`, key: `${m[1]}${m[2]}${m[3]}${m[4]}${m[5]}`, prio: 0 });
    }
  }
  if (!matches.length) return null;
  matches.sort((a, b) => a.prio - b.prio || a.key.localeCompare(b.key));
  return { date: matches[0].date, time: matches[0].time };
}

/**
 * 增强版照片拍摄时间解析：
 * 1) 遍历 JPEG 所有 APP1 (0xFFE1) 段（同时支持 Exif 段与 XMP 段）
 * 2) 若同时存在 ModifyDate 和 DateTimeOriginal，优先取最早的真实快门拍摄时间
 * 3) 对 HEIC / PNG eXIf / 非标准容器，兜底扫描整个传入缓冲区（最高 512KB）
 */
function parseJpegExifDate(arrayBuffer) {
  try {
    const view = new DataView(arrayBuffer);
    const len = view.byteLength;
    if (len < 16) return null;

    const bytesToAscii = (start, end) => {
      const parts = [];
      const chunkSize = 8192;
      for (let i = start; i < end; i += chunkSize) {
        const stop = Math.min(i + chunkSize, end);
        let s = '';
        for (let j = i; j < stop; j++) {
          const c = view.getUint8(j);
          s += (c >= 32 && c <= 126) ? String.fromCharCode(c) : ' ';
        }
        parts.push(s);
      }
      return parts.join('');
    };

    if (view.getUint16(0, false) === 0xFFD8) {
      let offset = 2;
      while (offset < len - 4) {
        if (view.getUint8(offset) !== 0xFF) break;
        const marker = view.getUint8(offset + 1);
        if (marker === 0xDA || marker === 0xD9) break;
        const segLen = view.getUint16(offset + 2, false);
        if (segLen < 2) break;

        if (marker === 0xE1) {
          const start = offset + 4;
          const end = Math.min(start + segLen - 2, len);
          const found = _extractDateFromAscii(bytesToAscii(start, end));
          if (found) return found;
        }
        offset += 2 + segLen;
      }
    }

    // 兜底：全量扫描传入缓冲区（兼容 HEIC / PNG eXIf / 非标准 JPEG）
    return _extractDateFromAscii(bytesToAscii(0, Math.min(len, 524288)));
  } catch (e) {
    return null;
  }
}

/**
 * 兜底：从相机/微信导出的文件名中提取拍摄时间戳（如 IMG_20261128_191530 / mmexport1764328530000）
 */
function parseFilenameDate(filePath) {
  const name = String(filePath || '').split(/[\\/]/).pop() || '';
  const ymd = name.match(/(20\d{2})(\d{2})(\d{2})[_-](\d{2})(\d{2})(\d{2})/);
  if (ymd) {
    const y = Number(ymd[1]), mo = Number(ymd[2]), d = Number(ymd[3]), h = Number(ymd[4]), mi = Number(ymd[5]);
    if (_isValidDateParts(y, mo, d, h, mi)) {
      return { date: `${ymd[1]}-${ymd[2]}-${ymd[3]}`, time: `${ymd[4]}:${ymd[5]}` };
    }
  }
  const ts13 = name.match(/(?:mmexport|wx_camera_|IMG_|VID_)(1[6-9]\d{11})/i);
  if (ts13) {
    const dt = new Date(Number(ts13[1]));
    const y = dt.getFullYear();
    if (y >= 2020 && y <= 2099) {
      return { date: formatDateObj(dt), time: `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}` };
    }
  }
  return null;
}

/**
 * 解析 MP4 / MOV（实况导出视频 / 短视频）中的 mvhd 原子 creation_time
 * 苹果/安卓相册视频均在 mvhd 中以 1904-01-01 UTC 秒数记录原始拍摄时间
 */
function parseVideoCreationDate(arrayBuffer) {
  try {
    const view = new DataView(arrayBuffer);
    const len = view.byteLength;
    if (len < 32) return null;

    const EPOCH_1904_OFFSET = 2082844800; // 1904-01-01 到 1970-01-01 的秒数
    for (let i = 0; i < len - 24; i++) {
      // 寻找 'mvhd' (0x6D 0x76 0x68 0x64)
      if (
        view.getUint8(i) === 0x6D &&
        view.getUint8(i + 1) === 0x76 &&
        view.getUint8(i + 2) === 0x68 &&
        view.getUint8(i + 3) === 0x64
      ) {
        const version = view.getUint8(i + 4);
        let macSec = 0;
        if (version === 0 && i + 12 <= len) {
          macSec = view.getUint32(i + 8, false);
        } else if (version === 1 && i + 16 <= len) {
          const hi = view.getUint32(i + 8, false);
          const lo = view.getUint32(i + 12, false);
          macSec = hi * 4294967296 + lo;
        }
        if (macSec > EPOCH_1904_OFFSET + 946684800) { // > 2000-01-01
          const unixMs = (macSec - EPOCH_1904_OFFSET) * 1000;
          const dt = new Date(unixMs);
          const y = dt.getFullYear();
          if (y >= 2000 && y <= 2099) {
            return {
              date: formatDateObj(dt),
              time: `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`
            };
          }
        }
      }
    }
  } catch (e) {
    return null;
  }
  return null;
}

function buildCalendarCells(year, month, byDate, selectedDate, carouselEnabled, carouselTick) {
  const firstDay = new Date(year, month - 1, 1).getDay();
  const daysInMonth = new Date(year, month, 0).getDate();
  const cells = [];

  for (let i = 0; i < firstDay; i++) {
    cells.push({ empty: true, key: `e-${i}` });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const ds = `${year}-${pad2(month)}-${pad2(d)}`;
    const items = byDate[ds] || [];
    const isMulti = items.length > 1;
    const activeIndex = (isMulti && carouselEnabled) ? (carouselTick % items.length) : 0;
    cells.push({
      empty: false,
      key: ds,
      date: ds,
      day: d,
      hasPhoto: items.length > 0,
      isMulti,
      count: items.length,
      selected: ds === selectedDate,
      activeIndex,
      photos: items.map(it => it.photo)
    });
  }
  return cells;
}

function extractJson(text) {
  if (!text) return null;
  const cleaned = String(text).replace(/```json\s*/gi, '').replace(/```/g, '').trim();
  const a = cleaned.indexOf('{');
  const b = cleaned.lastIndexOf('}');
  if (a !== -1 && b !== -1) {
    try { return JSON.parse(cleaned.slice(a, b + 1)); } catch (e) { return null; }
  }
  return null;
}

module.exports = {
  pad2,
  getTodayStr,
  getNowTimeStr,
  shiftDateDays,
  guessCategoryIcon,
  parseUserDirectives,
  extractExplicitTitle,
  inferMealType,
  formatDateMeta,
  calcDaysMatter,
  parseJpegExifDate,
  parseFilenameDate,
  parseVideoCreationDate,
  buildCalendarCells,
  extractJson
};
