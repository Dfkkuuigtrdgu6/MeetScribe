# 🎙️ MeetScribe - 智能录音纪要工具

基于语音识别的会议录音转纪要工具。提取会议录音内容，自动转写为文字并进行智能总结，提高会议记录效率。

## ✨ 核心功能
- 🎧 **音频上传/录制**：支持上传本地会议录音或直接在线录制。
- 📝 **语音转文字**：基于阿里云 Paraformer-v2 转写会议内容。
- 📑 **智能摘要**：基于 DeepSeek 生成会议核心要点和待办事项。
- 📂 **历史记录**：保存并管理过往的会议纪要。

## 🛠️ 技术栈
- **前端框架**：Vue 3 + TypeScript + Vite
- **路由管理**：Vue Router
- **图标库**：lucide-vue-next
- **后端 / 数据库**：Supabase（认证鉴权、数据存储、Storage 音频桶、Edge Functions 云函数）

## 🚀 快速开始

### 环境要求
- Node.js >= 20.0
- npm / pnpm / yarn

### 环境变量
复制 `.env.example` 为 `.env`，至少配置：

```bash
VITE_SUPABASE_URL=你的 Supabase 项目 URL
VITE_SUPABASE_ANON_KEY=你的 anon key
```

Edge Functions 还需要在 Supabase 控制台配置 `DASHSCOPE_API_KEY`、`DEEPSEEK_API_KEY` 与 `SUPABASE_SERVICE_ROLE_KEY`（或平台默认注入的 service role）。

### 安装依赖
```bash
npm install
# 或者 pnpm install
```

### 启动开发服务器
```bash
npm run dev
```

### 打包构建
```bash
npm run build
```