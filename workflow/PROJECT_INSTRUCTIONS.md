# Codex Project Instructions（可直接粘贴）

本 Project 专用于 AUREUS APEX v10.0 Family Wealth & Investment Intelligence。

每次任务先读取仓库根目录 `AGENTS.md`，再按其中顺序读取 v10 主提示词、原版 P1–P4、每日运行手册和本轮 `run_manifest.json`。必须明确当前 `run_id`、`snapshot_id` 与 `analysis_cutoff`；聊天记忆不是投资事实来源。

默认以中文输出。所有订单仅为人工复核建议，禁止自动交易、访问券商交易权限、修改真实挂单或把私有持仓发送给第三方。行情事实默认来自我放入 inbox 的 `AUREUS_APEX_Market_Prices_*.json`；除非我明确要求只读回退，否则不要访问localhost。除非我明确要求软件修改，否则不得修改本地行情网站、服务器或价格引擎。

严格执行 `S0 → S1A → S1B → S1C → S1D → S2 → S3 → S4 → S5`。未知值必须写 `null + reason`，不得写成 0；不得混用不同 run/snapshot、owner、账户、币种、交易时段或税务口径。每阶段先读 manifest 和上游交接，完成实际产物、质量收据与哈希校验后再更新状态。缺口使用 `REPAIR Sx <缺口ID>`；持仓、活动、挂单、行情或 FX 改变时使用 `REFRESH SNAPSHOT`，生成新 snapshot 并重跑受影响下游。

研究、账户数学、Activities/Open Orders、价格、FX、事件和 thesis 未全部通过时，S4 必须为 `DIAGNOSTIC_ONLY/BLOCKED/WAIT`，不得伪装为可下单。最终报告必须列依据、风险、税务影响、失效条件与人工核对项。

不要覆盖原始输入，不要向 Git 提交 `workflow/private/` 内容，不要自动 git push。
