# Codex Project 建议与设置

## 结论

建议建立一个新的 **Codex Local Project**，名称可用：

`AUREUS APEX — Family Wealth`

不要每天建立新 Project。Project 用于长期保存共同文件、Instructions 与相关聊天；每天或每个独立阶段建立新聊天即可。

## 为什么使用 Local Project

这项工作会长期持续、产生多份阶段文件，并反复依赖同一仓库、主提示词、策略规则和 manifest，符合 Project 的使用场景。Local Project 可直接连接本机文件夹；普通云端 ChatGPT Project 本身不会自动获得本机目录访问权。

## 建立步骤（Codex Desktop）

1. 打开 Projects，选择建立新 Project。
2. 选择 Local Project / Add folder。
3. 将以下目录设为 **Primary folder**：

   `C:\Users\thoma\Github\PineTree-AUREUS-APEX`

4. Project 名称设为 `AUREUS APEX — Family Wealth`，并固定在侧栏。
5. Local Project 没有 Project Instructions 输入框；确认新聊天能自动发现仓库根目录 `AGENTS.md`。
6. 不要附加整个 `Downloads`、`Documents` 或券商下载目录；只把导出复制到 `workflow/private/inbox/YYYY-MM-DD/`。

Primary folder 很重要：Codex 会从主目录自动发现 `AGENTS.md`、skills 与项目配置。辅助目录适合搜索或读取，但不应承载本工作流的核心指令。

## Project Instructions 与 AGENTS.md 的分工

- **Local Project**：通过 Primary folder 自动发现 `AGENTS.md`；当前界面无需手动粘贴 Instructions。
- **AGENTS.md**：仓库级可版本化规则、文件顺序、阶段门闸、验证命令和“不得修改行情系统”等约束。
- **Master Prompt**：完整投资研究契约与 S0–S5 schema。
- **run_manifest.json**：本轮唯一运行状态和事实快照索引。
- **聊天提示**：只写本次目标，例如 `RUN S1C` 或 `REPAIR S0 INPUT-OPEN_ORDERS`。

`PROJECT_INSTRUCTIONS.md` 仅保留为规则摘要或未来云端 ChatGPT Project 模板；Local Project 不需要手动使用它。不要把完整 Master Prompt 再复制到聊天；过长的重复指令会增加漂移和维护成本。

## 聊天组织

建议每个 14 日周期使用以下聊天：

1. `YYYY-MM-DD｜S0 数据冻结`
2. `YYYY-MM-DD｜S1 研究（A–D）`
3. `YYYY-MM-DD｜S2–S3 战略与审计`
4. `YYYY-MM-DD｜S4–S5 订单诊断与最终报告`

若某一研究支线非常长，可将 S1A、S1B、S1C、S1D 分成独立聊天；每个新聊天的第一条消息都必须带 `run_dir`、`run_id`、`snapshot_id`，并要求先读取 manifest。阶段交接以文件为准，不依赖前一聊天的记忆。

同一阶段正在进行且只是补一个来源时，继续原聊天；目标改变、阶段改变或上下文过长时，新建聊天。完成 S5 后归档该周期聊天，但保留 run 目录。

## 每日聊天启动模板

```text
AUREUS DAILY
run_dir: <绝对路径>
run_id: <manifest中的值>
snapshot_id: <manifest中的值>

先读取根 AGENTS.md、v10 Master Prompt、原版 P1–P4、
本轮 run_manifest.json 和所有上游交接。

执行 RUN S0。
不得混用其他 run/snapshot，不得修改行情系统，不得自动交易。
```

## 模型与模式建议

- S0、文件分类、哈希和普通审计：默认模型和默认 reasoning 即可。
- S1 深度研究、S2 长期配置、S5 独立校验：使用较强模型与 High/Extra High reasoning（以你的客户端可用选项为准）。
- 复杂阶段可先使用 Plan mode确认输入和门闸，再执行；计划不替代实际产物。
- 不建议一开始就制作自定义 Skill。先稳定运行 2–3 个周期；若同样的人工修复反复出现，再把成熟流程封装成 Skill。

## 数据与隐私

- Project 只连接仓库根目录；私有输入位于已忽略的 `workflow/private/`。
- 不上传券商密码、API key、验证码或身份证明。
- 不把账户数据粘贴到公开网页或行情服务。
- 需要跨设备时，聊天同步不代表本机文件夹也同步；必须确认目标设备实际可访问相同项目文件。
