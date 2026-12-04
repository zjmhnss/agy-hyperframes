# agy-hyperframes

> **面向 Antigravity 的非官方 HTML / GSAP 视频创作工作台插件（社区移植版）** — 基于 [STARDUSTLC666/dsh-hyperframes](https://github.com/STARDUSTLC666/dsh-hyperframes)（MIT）与官方 [heygen-com/hyperframes](https://github.com/heygen-com/hyperframes)（Apache-2.0）移植构建。

在 Antigravity 中集成 **OP-DSH 非线性多轨实体导演台（Sidecar UI）**、**MCP 工程与渲染控制工具** 以及 **全量 23 项官方 HyperFrames 技能**，支持实时分镜预演、Studio 浏览器预览、素材管理、工程归档与本地高清 MP4 导出。

---

## 核心架构

| 模块 | 目录 / 文件 | 核心能力 |
| :--- | :--- | :--- |
| **OP-DSH 导演台前端** | `web-src/`、`templates/`、`scripts/build-web.mjs` | 基于 React 18 离线单文件打包；包含实时监看屏（`16:9` / `9:16` / `1:1` + 时间码 `TC` + 24-LED 矩阵）、三轨可擦洗时间轴、13 套风格主题 + 8 套中英字体、辅助面板窄屏（`<= 860px`）自适应，以及一键「全宽」在系统浏览器打开 |
| **Sidecar 守护后端** | `sidecars/workbench/`、`src/media-workbench.ts`、`src/media-store.ts` | 原生 Node.js HTTP 守护服务（`127.0.0.1` + Token 鉴权），支持 20MB 素材上传、200MB MP4 `Range 206` 流式拖动回放、ZIP 工程备份导出、系统回收站与 Windows 本机 Chrome/Edge 自动回退 |
| **MCP 桥接服务** | `mcp/server.mjs`、`mcp_config.json` | 暴露 `hyperframes_project`、`hyperframes_render`、`hyperframes_health`；Sidecar 在线时自动通过本地桥接实时同步，离线时自动回退直连共享工程库 |
| **官方技能包** | `skills/` | 全量内置 23 项官方 HyperFrames 技能（固定版本 `0.9.77`，含 `hyperframes-studio`、`reverse-any-video`、`style-sampling` 等） |

---

## 环境要求

- **Node.js**：`^22.19.0 || >=24.0.0`
- **FFmpeg / FFprobe**：需安装在系统 `PATH` 或 `~/.local/bin` 中（用于本地 MP4 合成与媒体探测）
- **浏览器**：首次准备渲染环境时优先下载官方专用渲染浏览器；Windows 上若网络受限，支持通过 `HYPERFRAMES_BROWSER_PATH` 指定已有浏览器或自动回退本机 Chrome / Edge

---

## 安装与部署

```bash
git clone https://github.com/zjmhnss/agy-hyperframes.git
cd agy-hyperframes
npm install
npm run build
npm run deploy
```

`npm run deploy` 会将构建好的插件包镜像部署到：
`~/.gemini/config/plugins/agy-hyperframes`

工程与渲染运行时数据统一共享存储于：
`~/.gemini/antigravity/plugin_data/agy-hyperframes`

### 在 Antigravity 中启用

1. 打开 Antigravity 插件管理页，找到 **HyperFrames 导演台 (`agy-hyperframes`)**。
2. 开启 **Sidecar（HyperFrames 导演台）** 开关。
3. 从右侧辅助面板 `+` 菜单打开 **HyperFrames 导演台**，或在对话中直接让助手调用 `hyperframes_project` / `hyperframes_render` / `hyperframes_health`。

---

## 开发与测试

```bash
# 类型检查
npm run typecheck

# 构建后端 TS 与前端离线包
npm run build

# 运行自动化测试（核心存储、Sidecar HTTP、MCP 桥接、前端包冒烟）
npm test
```

---

## 致谢、开源许可与免责声明

- **双协议作用域**：
  - 本仓库工作台代码与移植脚本（`src/`、`sidecars/`、`mcp/`、`web-src/`、`templates/`、`scripts/`）采用 **MIT** 协议，详见 [LICENSE](LICENSE)。
  - `skills/` 目录下内置的上游 HyperFrames 技能（含模板资产与参考文档）遵循 **Apache-2.0** 协议（`Copyright 2026 HeyGen, Inc.`），详见 [skills/UPSTREAM-LICENSE.txt](skills/UPSTREAM-LICENSE.txt) 与 [skills/NOTICE.md](skills/NOTICE.md)。
- **上游致谢**：
  - 上游工作台项目：[STARDUSTLC666/dsh-hyperframes](https://github.com/STARDUSTLC666/dsh-hyperframes)（MIT License）
  - 底层视频渲染引擎：[heygen-com/hyperframes](https://github.com/heygen-com/hyperframes)（Apache-2.0 License）
- **免责声明**：本项目为独立维护的**非官方社区移植版本**，与 Google Antigravity、HeyGen（HyperFrames）、DeepSeek 之间不存在任何官方隶属、赞助或背书关系。
