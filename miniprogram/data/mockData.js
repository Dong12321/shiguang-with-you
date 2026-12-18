const DEFAULT_USERS = {
  me: {
    id: 'me',
    name: '我',
    short: '我',
    avatar: '',
    bg: 'linear-gradient(135deg, #E18A77, #C9604D)'
  },
  ta: {
    id: 'ta',
    name: 'TA',
    short: 'TA',
    avatar: '',
    bg: 'linear-gradient(135deg, #7FA38D, #5A7F69)'
  }
};

const PALETTES = [
  { id: 'cream', name: '奶油暖白', swatch: 'linear-gradient(135deg, #FAF7F3, #D46B58)' },
  { id: 'blush', name: '初恋樱雾', swatch: 'linear-gradient(135deg, #FDF7F8, #D46C84)' },
  { id: 'sage', name: '森系薄荷', swatch: 'linear-gradient(135deg, #F5F8F6, #5C856C)' },
  { id: 'sky', name: '海盐晴空', swatch: 'linear-gradient(135deg, #F5F8FC, #537FA8)' },
  { id: 'caramel', name: '燕麦焦糖', swatch: 'linear-gradient(135deg, #F9F5EE, #B88041)' }
];

const DM_THEMES = [
  { id: 'sunset', name: '落日玫瑰', bg: 'linear-gradient(155deg, #E4846E 0%, #B85042 100%)', head: '#C95A49' },
  { id: 'night', name: '暮夜星蓝', bg: 'linear-gradient(155deg, #354C6C 0%, #1E2B40 100%)', head: '#2B3F5C' },
  { id: 'forest', name: '森系鼠尾', bg: 'linear-gradient(155deg, #6E9A7F 0%, #3E644D 100%)', head: '#507A60' },
  { id: 'latte', name: '焦糖拿铁', bg: 'linear-gradient(155deg, #C49562 0%, #8B5E34 100%)', head: '#A67545' },
  { id: 'lavender', name: '紫雾梦境', bg: 'linear-gradient(155deg, #8F7CA8 0%, #5B4A73 100%)', head: '#73608C' },
  { id: 'obsidian', name: '极简曜黑', bg: 'linear-gradient(155deg, #3B3634 0%, #1A1817 100%)', head: '#2B2725' }
];

const DEFAULT_CATEGORIES = [
  { id: 'meal', name: '餐桌', icon: '🍽️', color: '#D46B58' },
  { id: 'moment', name: '瞬间', icon: '✨', color: '#C28F47' },
  { id: 'date', name: '探店', icon: '☕', color: '#5E846C' }
];

const ALL_DOCK_MODULES = [
  { id: 'home', name: '首页', ico: '🏡' },
  { id: 'days', name: '纪念日', ico: '⏳' },
  { id: 'spin', name: '吃什么', ico: '🎲' },
  { id: 'settings', name: '设置', ico: '⚙️' },
  { id: 'wishlist', name: '心愿单', ico: '💌' },
  { id: 'stats', name: '统计', ico: '📊' },
  { id: 'blindbox', name: '盲盒', ico: '🎁' }
];

const DEFAULT_DOCK_SLOTS = ['home', 'days', 'spin', 'settings'];

const DEFAULT_COUNTDOWNS = [
  { id: 'dm1', title: '我们在一起', date: '2025-07-02', repeatYearly: false, pinned: true, theme: 'sunset' },
  { id: 'dm2', title: '跨年烛光晚餐', date: '2026-12-31', repeatYearly: true, pinned: false, theme: 'night' },
  { id: 'dm3', title: 'TA 的生日', date: '2027-02-14', repeatYearly: true, pinned: false, theme: 'lavender' },
  { id: 'dm4', title: '第一次一起做饭', date: '2026-11-18', repeatYearly: false, pinned: false, theme: 'forest' }
];

const DEFAULT_WISHLIST = [
  { id: 'w1', text: '周末一起炖一锅番茄牛腩煲', done: false },
  { id: 'w2', text: '复刻 11/18 封神的红烧鸡腿', done: false },
  { id: 'w3', text: '买一套好看的日式陶瓷碗', done: true }
];

const DEFAULT_COVER_CONFIG = {
  mode: 'slideshow',
  slideshowCats: ['moment', 'meal'],
  fixedPhoto: '/assets/photos/IMG_9749.jpg'
};

const INITIAL_RECORDS = [
  {
    id: 'r10',
    date: '2026-11-30',
    time: '17:30',
    categoryId: 'moment',
    mealType: '傍晚',
    title: '抱着手机睡着的小可爱',
    note: '傍晚五点半悄悄拍下这一幕，软乎乎的小熊被窝，手机还攥在手里舍不得放。',
    photo: '/assets/photos/IMG_9778.jpg',
    tags: ['#心动瞬间', '#宅家日常'],
    author: 'me',
    likes: ['me', 'ta'],
    comments: [
      { author: 'ta', text: '哈哈哈居然偷拍我！不过这张还挺温馨的 🧸' }
    ]
  },
  {
    id: 'r9',
    date: '2026-11-29',
    time: '19:15',
    categoryId: 'meal',
    mealType: '晚餐',
    title: '浓郁番茄肉末鸡蛋卤',
    note: '熬出沙的番茄配肉末鸡蛋，拌米饭拌面都绝绝子。',
    photo: '/assets/photos/IMG_9777.jpg',
    tags: ['#下饭神器', '#家常菜'],
    author: 'ta',
    likes: ['me'],
    comments: []
  },
  {
    id: 'r8',
    date: '2026-11-28',
    time: '12:23',
    categoryId: 'meal',
    mealType: '午餐',
    title: '双人份番茄鸡蛋拌面',
    note: '周末睡到自然醒的午餐！两碗白面条配红花筷子，一人一半刚好光盘。',
    photo: '/assets/photos/IMG_9749.jpg',
    tags: ['#面食控', '#一起吃'],
    author: 'me',
    likes: ['me', 'ta'],
    comments: [
      { author: 'ta', text: '这个番茄卤炒得超浓，下次还要吃！' }
    ]
  },
  {
    id: 'r7',
    date: '2026-11-25',
    time: '18:58',
    categoryId: 'meal',
    mealType: '晚餐',
    title: '白菜腐竹虫草花一锅烩',
    note: '冷天就适合满满一锅暖胃大乱炖，有菜有肉有腐竹，配杯果汁超解腻。',
    photo: '/assets/photos/IMG_9690.jpg',
    tags: ['#暖胃一锅炖', '#家常硬菜'],
    author: 'me',
    likes: ['ta'],
    comments: []
  },
  {
    id: 'r6',
    date: '2026-11-24',
    time: '20:25',
    categoryId: 'meal',
    mealType: '晚餐',
    title: '酸辣土豆丝炒面配凉拌豆皮',
    note: '晚上八点多的加餐级丰盛晚饭，一边辣豆皮一边土豆丝炒面，碳水快乐加倍！',
    photo: '/assets/photos/IMG_9661.jpg',
    tags: ['#碳水快乐', '#香辣', '#面食控'],
    author: 'ta',
    likes: ['me', 'ta'],
    comments: [
      { author: 'me', text: '豆皮辣度刚刚好，香迷糊了 🤤' }
    ]
  },
  {
    id: 'r5',
    date: '2026-11-22',
    time: '18:31',
    categoryId: 'meal',
    mealType: '晚餐',
    title: '香菇青菜鸡蛋炒面',
    note: '今天太勤快啦，午晚连做两顿！晚上这锅炒面锅气十足。',
    photo: '/assets/photos/IMG_9623.jpg',
    tags: ['#面食控', '#锅气满满'],
    author: 'me',
    likes: ['ta'],
    comments: []
  },
  {
    id: 'r4',
    date: '2026-11-22',
    time: '13:31',
    categoryId: 'meal',
    mealType: '午餐',
    title: '酸辣土豆丝配葱花大花卷',
    note: '软乎乎的大花卷直接卧在土豆丝上吸满汤汁，简单又治愈。',
    photo: '/assets/photos/IMG_9616.jpg',
    tags: ['#快手午餐', '#家常菜'],
    author: 'ta',
    likes: ['me', 'ta'],
    comments: []
  },
  {
    id: 'r3',
    date: '2026-11-19',
    time: '20:20',
    categoryId: 'meal',
    mealType: '晚餐',
    title: '香菇白菜肉末卤拌面',
    note: '摆好两只小白碗和牛肉酱，热腾腾的肉末卤往面条上一浇，瞬间治愈一整天。',
    photo: '/assets/photos/IMG_9524.jpg',
    tags: ['#面食控', '#一起吃'],
    author: 'me',
    likes: ['me', 'ta'],
    comments: []
  },
  {
    id: 'r2',
    date: '2026-11-18',
    time: '19:34',
    categoryId: 'meal',
    mealType: '晚餐',
    title: '红烧鸡腿配小青菜',
    note: '今晚加菜！鸡腿划刀焖得超入味，油亮诱人，配两棵脆嫩小青菜。',
    photo: '/assets/photos/IMG_9488.jpg',
    tags: ['#家常硬菜', '#鸡腿', '#招牌菜'],
    author: 'me',
    likes: ['me', 'ta'],
    comments: [
      { author: 'ta', text: '这个鸡腿封神了！记入我们的招牌菜谱 👏' }
    ]
  },
  {
    id: 'r1',
    date: '2026-11-18',
    time: '18:49',
    categoryId: 'meal',
    mealType: '晚餐',
    title: '土豆腐竹青椒焖肉片',
    note: '土豆炖得沙沙绵绵的，腐竹吸饱了肉汁，和红烧鸡腿凑成超级满足的一桌晚饭！',
    photo: '/assets/photos/IMG_9486.jpg',
    tags: ['#家常硬菜', '#一起吃'],
    author: 'ta',
    likes: ['me'],
    comments: []
  }
];

module.exports = {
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
};
