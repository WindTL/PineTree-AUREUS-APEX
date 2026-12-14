# AUREUS APEX Daily Workflow

这是独立于行情网站代码的每日运行层。它不会提交订单、不会读取券商密码，也不会修改 `server.mjs`、行情引擎或网站。

## 能做什么

- 创建每日私有 inbox；原始导出只新增、不覆盖。
- 每日只要求两份CSV；可额外识别 Karen 截图、Open Orders、账户控制及其他资料。
- 为每个输入和主策略文件计算 SHA-256。
- 生成独立 `run_id`、`snapshot_id`、14 日周期和 manifest。
- 优先读取用户下载并放入 inbox 的 AUREUS 行情 JSON，冻结其原文件、哈希和CSV视图。
- 获取 Bank of Canada 官方指示性 USD/CAD；失败时保持 null+reason。
- 输出 Codex 下一条命令、缺口和阶段门闸。
- 检查冻结后输入是否被改动，以及阶段是否虚假声明完成。

## 快速开始

把以下文件放入 `workflow/private/inbox/YYYY-MM-DD/`：

- `holdings-report-YYYY-MM-DD.csv`
- `activities-export-YYYY-MM-DD.csv`
- `AUREUS_APEX_Market_Prices_YYYY-MM-DD_HHMMSS_ET.json`
- `karen-portfolio-YYYY-MM-DD.png`（需要家庭视图时）

然后只运行一条命令：

```powershell
cd C:\Users\thoma\Github\PineTree-AUREUS-APEX
.\workflow\RUN_AUREUS_DAILY.ps1 -Action daily -ConfirmNoOpenOrders -CycleStart 2026-12-01
```

只有在所有已覆盖账户确实没有活跃订单时才使用 `-ConfirmNoOpenOrders`。有挂单则不加该参数，并放入 Open Orders 导出。

默认不会访问本机行情服务。只有在行情导出文件缺失且用户明确允许时，才使用 `-AllowLocalMarketFallback`。

预检完成后，打开生成的 `NEXT_CODEX_COMMAND.md`，在 Codex 中执行 `RUN S0`。

完整操作见 [DAILY_RUNBOOK.md](DAILY_RUNBOOK.md)。

Codex 项目建立、Project Instructions 与聊天组织见 [CODEX_PROJECT_SETUP.md](CODEX_PROJECT_SETUP.md)。
