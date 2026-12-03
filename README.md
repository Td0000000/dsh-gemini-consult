# `@local/dsh-gemini-consult`

DeepSeek Harness (DSH) 插件：通过浏览器中已登录的 **Gemini 网页版**作为外部技术顾问，供 DSH 在做重大决策或排查卡住时提问参考。

> [!IMPORTANT]
> **浏览器支持与限制 / Browser Support & Limitations**
> - **当前仅支持**：**Ego Browser（`ego-lite` / `ego-browser`）**。使用前需安装 `ego-browser`（可在系统 `PATH` 中调用），并在 Ego 中登录 [https://gemini.google.com](https://gemini.google.com)。
> - **暂不支持**：原生 **Chrome、Microsoft Edge、Firefox、Brave、Safari** 等其他浏览器（代码已通过 `lib/adapters/registry.js` 预留多浏览器适配器注册层，Chrome/Edge 扩展桥计划在后续版本支持）。

---

## 核心特性 / Features

- **只当问答参谋，不逆向、不反代、不接管**：不逆向 Gemini 内部接口，不提供 OpenAI 兼容代理；通过 `ego-browser` 模拟真实点击与输入，Gemini 回复仅作为参考文本返回给 DSH。
- **参数实时从 Gemini 网页读取**：模型列表与思考等级均由插件在 `gemini.google.com` 页面实时读取，不在代码里写死；支持在设置页随时点击刷新。
- **工具接口（`consult_gemini`）**：
  - `action: "ask"`：支持动态专家身份 `role`（填充 `{role}`，不传则回退 `defaultRole`）、纯客观事实约束 `context`（`{context}`）、已踩过的坑/已确认结论 `tried`（`{tried}`，防重复建议）、1~4 个独立工程判断问题 `question`（`{question}`）、最多 5 个本地文件附件 `attachments`，以及覆盖对话策略（`default` / `new` / `continue` / 指定 URL）与模型/思考等级。
  - `action: "list_options"`：返回当前网页实时可用的模型、思考等级及锁定对话状态。
- **多种对话策略**：支持**按 DSH 会话自动映射独立 Gemini 对话**（`session`）、**每次新建**（`new`）或**锁定指定对话**（`locked`，支持一键抓取当前 Ego 标签页 URL）。
- **“问判断、不问操作”提问配方与防拒答规范**：
  - 支持在设置页自定义 **默认顾问身份**（`defaultRole`）、**提问方式**（`askStyle`，支持 `{role}` / `{context}` / `{tried}` / `{question}` 占位符，默认采用含“退路声明 + 机制级四节输出：核心结论 / 关键理由与权衡 / 潜在风险与盲点 / 备选方案或验证步骤”的配方模板；`context` 或 `tried` 留空时自动剔除对应空章节）和 **何时调用**（`whenToAsk`）。
  - 默认 `whenToAsk` 注入“问判断，不问操作”核心原则、3 条调用时机以及 6 条防拒答硬规则（要判断不要步骤、列出已试失败路径、只写具体约束不写动机、主动给退路、拆成不超过 4 个独立小问题、去掉“对抗谁”叙事）。
- **双入口设置页面**：在 DSH 的 **设置 > Gemini 顾问**（`settings.section`）与 **Plugins** 插件详情页（`plugins.bundle.config`）均可直接配置与保存（热更新生效）。

---

## 防封号与安全策略 / Anti-Ban & Safety Guardrails

- **严格串行**：并发硬编码为 `1`（FIFO 队列），不允许调大，避免并发触发风控。
- **可调限流默认值**：
  - 最小请求间隔：`30 秒 ± 15 秒` 随机抖动
  - 每小时上限：`20` 次
  - 每天上限：`100` 次
- **遇阻立即暂停并交由人工处理**：检测到未登录、人机验证（CAPTCHA）或官方配额/限流提示时，**不尝试绕过、不自动重试**，立即触发安全冷却（默认 `30` 分钟）并通过 Ego `handOff()` 交由你手动处理。

---

## 前置条件 / Prerequisites

1. 安装 **DeepSeek Harness (DSH)**。
2. 安装 **Ego Browser (`ego-browser` / `ego-lite`)** 并确保终端可执行 `ego-browser --version`。
3. 在 Ego Browser 中打开 [https://gemini.google.com](https://gemini.google.com) 并完成账号登录。

---

## 安装方法 / Installation

在 DSH 界面中：

1. 打开 **Plugins > Add plugin**。
2. 输入本仓库地址：`https://github.com/Td0000000/dsh-gemini-consult`（或将仓库克隆到本地后选择该目录）。
3. 启用插件后，进入 **设置 > Gemini 顾问**，点击 **从网页刷新模型列表** 即可开始使用。

---

## 风险与免责说明 / Caveats

自动化操作网页版 Gemini 可能涉及 Google 服务条款限制。串行队列、拟人停顿与频率限制仅用于降低风控概率，无法保证账号绝对安全。若出现人机验证或账号限制提示，请直接在 Ego 浏览器中手动处理，待解除限制后再解除插件冷却。
