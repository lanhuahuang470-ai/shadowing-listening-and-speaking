# Shadowing Listening & Speaking

一个极简的英文视频跟读网页：上传视频后自动生成带时间轴的英文字幕和中文翻译，在同一页面完成观看、逐句回放与查词。

## 功能

- 上传本地英文视频
- 使用阿里云百炼自动生成英文字幕与句级时间轴
- 使用 Qwen-MT 自动生成中文翻译
- 左侧固定视频，右侧独立滚动双语字幕
- 点击字幕跳转到对应播放时间
- 双击英文单词查看音标、发音、英文释义和中文解释
- 自动保存处理完成的视频，可从首页历史记录切换学习
- 已处理视频直接读取本地字幕，不会重复调用模型或产生费用

## 技术栈

- Next.js 16
- React 19
- TypeScript
- Tailwind CSS 4
- Alibaba Cloud Model Studio
  - `qwen3-asr-flash-filetrans`
  - `qwen-mt-flash`

## 环境要求

- Node.js 20+
- pnpm
- 阿里云百炼 API Key

在项目根目录创建 `.env.local`：

```env
DASHSCOPE_API_KEY=你的阿里云百炼_API_Key
```

可选配置：

```env
DASHSCOPE_API_BASE_URL=https://dashscope.aliyuncs.com
# 访问密码：设置后所有页面和 API 都需要登录才能访问
# 不设置则不启用登录（适合本地开发）
ACCESS_PASSWORD=你想设置的访问密码
```

## 本地运行

```powershell
pnpm install
pnpm.cmd dev
```

浏览器打开 [http://localhost:3000](http://localhost:3000)。

开发服务器设置了 2GB Node.js 堆内存，以降低处理较大视频时发生内存不足的概率。

## 使用流程

1. 点击“上传英文视频”。
2. 等待阿里云完成转写和翻译。
3. 在左侧播放视频，右侧查看双语字幕。
4. 点击字幕重新播放对应句子。
5. 双击英文单词查看释义。
6. 返回首页，从“学习记录”切换到其他已处理视频。

## 数据与费用

- 视频和材料索引保存在本地 `data/materials/`。
- 上传新视频会调用一次转写与翻译服务。
- 再次打开历史视频不会重新调用阿里云。
- DashScope 临时上传地址有效期不影响本地保存的最终字幕。

## 验证

```powershell
node node_modules/.pnpm/typescript@5.9.3/node_modules/typescript/bin/tsc --noEmit
pnpm.cmd lint
node --experimental-strip-types --test tests/aliyun-media.test.mts tests/materials.test.mts
```

## 项目结构

```text
src/
├─ app/
│  ├─ api/materials/       # 上传、保存和读取视频材料
│  ├─ practice/[id]/       # 视频与字幕跟读页面
│  └─ page.tsx             # 上传入口与学习记录
├─ components/
│  ├─ home/                # 极简首页
│  └─ practice/            # 视频、字幕和词典组件
└─ lib/
   ├─ aliyun-media.ts      # 阿里云转写与翻译
   ├─ server-materials.ts  # 本地历史记录
   └─ types.ts             # 核心数据类型
```
