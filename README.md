# 食光与你（Shiguang With You）

一款面向情侣双人的饮食与生活记录微信小程序，支持云端双人同步画册、照片日历、枝叶时间轴、纪念日倒数、吃什么盲盒、心愿单、数据统计，以及内置多模态 AI 助手 **「小wer」**（识图建档、多轮回忆检索、语音/自然语言规则解析、多模型额度自动容灾切换）。

---

## 核心功能亮点

- **双人云端同步画册（CloudBase）**
  - 照片墙、照片日历、时间轴三种视图切换，支持自定义分类标签、评论 `+1/+2` 聚合互动、详情页二次编辑与小窝名称自定义。
  - 支持 **◎ LIVE 实况短视频卡片**（封面识图、确认后按需上传视频本体）。
  - 微信云开发 `spaceApi` 云函数负责空间成员权限校验、去重与服务端临时签名 URL 生成。
- **多模态 AI 助手「小wer」**
  - **规则前置 + 模型兜底的 Harness 编排**：前端优先确定性解析用户明确指定的标题、分类、新建分类意图、相对日期/时间与照片 EXIF/文件名时间，再交由视觉/对话模型补全描述与语义理解。
  - **可编辑建档草稿**：识图或对话后生成可交互草稿卡，用户可随时修改标题、时间、分类、感受后再一键确认存入画册。
  - **顺序发送队列与失败重试**：支持连续发图排队处理，识别失败时保留原图、附言与时间并支持一键/口头重试。
  - **多模型容灾路由（Model Router）**：区分额度耗尽（403/429）与网络超时，自动在视觉/对话候选模型池中降级切换。
  - **可拖拽/可缩放悬浮窗**：支持自由拖动位置、右下角拖拽或滑杆调节面板宽高并持久化。
- **丰富的情侣生活工具页**
  - **吃什么**：条件筛选 + 菜谱墙 + 一键加入心愿单。
  - **心愿单**：打卡进度卡、灵感预设、状态筛选与管理。
  - **盲盒回忆**：拍立得卡片随机抽选历史回忆、N 天前提示与抽选记录。
  - **统计页**：记录 KPI 卡片、双人贡献对比、时段分布柱状图与标签云。
  - **纪念日 & 个性化主题**：Days Matter 纪念日管理、多套主题色板与卡片圆角风格。

---

## 项目结构

```text
.
├── miniprogram/                    # 微信小程序源码
│   ├── pages/index/                # 主页、子视图、小wer 交互面板与发布/详情弹窗
│   ├── utils/                      # helper（本地规则/EXIF解析）、modelRouter、cloudClient、xiaowerApi
│   ├── data/                       # 本地种子数据
│   ├── assets/                     # 图标与压缩示例图片
│   └── cloudfunctions/
│       ├── xiaowerAi/              # 多模态 AI 云函数（DashScope 兼容接口 + 模型池容灾）
│       └── spaceApi/               # 双人空间读写、成员管理、媒体签名 URL 云函数
├── tests/                          # 本地单元测试与评测脚本
│   ├── xiaower-model-router.test.js
│   ├── xiaower-panel.test.js
│   └── xiaower-evaluation.js
├── 前置材料/                       # 竞品调研、交互原型 HTML 与调研素材
│   ├── 竞品调研与设计方案.html
│   └── 小程序交互原型预览.html
├── 小wer_Harness架构说明.md         # 小wer 架构设计、请求生命周期与意图分流说明
├── 小wer_本地评测报告.md            # 多轮现场回归与模型容灾实测报告
├── 小wer_Bug修复记录.md             # 联调问题排查与修复记录
└── README.md
```

---

## 快速开始

### 1. 小程序运行与云函数配置

1. 使用 **微信开发者工具** 打开 `miniprogram/` 目录，填入你自己的小程序 `AppID`（位于 `miniprogram/project.config.json`）。
2. 开通微信云开发（CloudBase），在 `miniprogram/utils/cloudClient.js` 中替换为你自己的云环境 ID。
3. 分别右键部署云函数：
   - `miniprogram/cloudfunctions/spaceApi` → 上传并部署：云端安装依赖
   - `miniprogram/cloudfunctions/xiaowerAi` → 上传并部署：云端安装依赖
4. **配置 AI 密钥（重要）**：
   - 本仓库已移除所有硬编码 API Key。
   - 请在微信云开发控制台 → 云函数 → `xiaowerAi` → 配置 → **环境变量** 中新增：
     - `DASHSCOPE_API_KEY` = 你的阿里云百炼（DashScope）API Key
   - 建议将 `xiaowerAi` 云函数的执行超时时间调整为 **20~30 秒**。

### 2. 运行本地自动化测试

需要 Node.js 18+：

```bash
# 运行模型路由与面板单元测试（离线 Mock）
node --test tests/xiaower-model-router.test.js tests/xiaower-panel.test.js

# 运行小wer 离线场景评测
node tests/xiaower-evaluation.js
```

如需运行真实模型评测，可先在终端设置环境变量 `DASHSCOPE_API_KEY` 后执行 `node tests/xiaower-evaluation.js --field --live`。

---

## 技术文档索引

- [小wer Harness 架构说明](./小wer_Harness架构说明.md)
- [小wer 本地评测报告](./小wer_本地评测报告.md)
- [小wer Bug 修复记录](./小wer_Bug修复记录.md)
- [竞品调研与设计方案（HTML）](./前置材料/竞品调研与设计方案.html)
- [小程序交互原型预览（HTML）](./前置材料/小程序交互原型预览.html)
