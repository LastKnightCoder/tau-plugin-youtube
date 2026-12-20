# 兼容性与开发验证

插件使用公开发布的 SDK 0.80.0 和 UI 0.10.0。仅支持桌面，最低版本见 [manifest.json](./manifest.json)。

## 平台边界

播放、下载与字幕依赖桌面端提供的视频解析服务。移动端暂不支持 `extract` 播放源。

跨端能力以[官方 API 支持矩阵](https://github.com/LastKnightCoder/tau-plugin-template/blob/main/docs/portability.md)为准。未来适配仍使用同一插件 ID 与更高版本，节点 type 和历史数据保持兼容；不生成另一个 Android 专用插件。

## 验证与发布

1. 使用正式 npm 依赖与仓库锁文件执行 `pnpm install --frozen-lockfile`，不注入本地 SDK。
2. 执行 `pnpm test`，再执行 `pnpm build`。
3. 正式用户通过插件中心安装。作者客户端行为验收覆盖启用、原有功能、保存重开与停用；构建或单测通过不等于已完成这些验收。
4. 发布时提高 package.json 与 manifest.json 版本，使用新 tag；不覆盖旧版本。推送 tag 会触发发布工作流，提交源码不等于已经上架。
