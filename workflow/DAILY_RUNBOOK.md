# AUREUS APEX 每日操作手册

首次使用前，按 [CODEX_PROJECT_SETUP.md](CODEX_PROJECT_SETUP.md) 建立一个长期使用的 Codex Local Project。Local Project 没有 Project Instructions 输入框；规则由根目录 `AGENTS.md` 自动提供。不要每天建立新 Project。

## 1. 放入每日资料

把以下原始文件复制到当天 inbox：

1. `holdings-report-YYYY-MM-DD.csv`。
2. `activities-export-YYYY-MM-DD.csv`。
3. 从本地行情网站手工下载的 `AUREUS_APEX_Market_Prices_YYYY-MM-DD_HHMMSS_ET.json`。
4. `karen-portfolio-YYYY-MM-DD.png`（Karen 纳入家庭视图时）。

不要删除 CSV 尾部 `As of`，不要先把 USD 与 CAD 相加，也不要放入密码或密钥。

Holdings 已包含账户、现金、币种、成本与 `As of` 时，不再要求每日填写 `ACCOUNT_CONFIRMATIONS.json`。cycle-start value 默认使用本周期第一次 Holdings 作为 `CURRENT_HOLDINGS_PROXY`；settled buying power 只在 S3/S4 准备订单前确认。

## 2. 运行每日预检

工作流默认只读取你已经下载到 inbox 的行情 JSON，不访问localhost，也不会启动或修改行情网站。导出文件必须保留原文件名、schema、时间戳和完整quotes数组。

```powershell
cd C:\Users\thoma\Github\PineTree-AUREUS-APEX
.\workflow\RUN_AUREUS_DAILY.ps1 -Action daily -ConfirmNoOpenOrders -CycleStart 2026-12-01
```

`-ConfirmNoOpenOrders` 是你在运行当下对 Holdings 中全部账户及 Karen 截图账户作出的明确零活跃挂单确认。若任何账户有挂单，删除该参数，并额外放入一份 Open Orders/GTC 导出。

只有当行情导出缺失、且你明确希望临时从本地服务读取时，才添加 `-AllowLocalMarketFallback`。正式日常流程不使用该参数。

无外网时可用 `-Offline`；不读取行情时可用 `-SkipMarket`。这两种模式会留下阻断，不会伪造通过。

## 3. 在 Codex 执行阶段

进入脚本输出的 run 目录，打开 `NEXT_CODEX_COMMAND.md`。依次执行：

```text
RUN S0
RUN S1A
RUN S1B
RUN S1C
RUN S1D
RUN S2
RUN S3
RUN S4
RUN S5
```

每阶段必须读取同一 `run_id/snapshot_id`，完成产物和质量收据后才能继续。可以分多天，但不能混用其他 run。

## 4. 数据变化时

持仓、成交、挂单、行情或 FX 发生实质变化时，不要直接改旧文件。把新导出放入新的当日 inbox，然后重新运行 preflight，并在 Codex 执行：

```text
REFRESH SNAPSHOT
```

新 snapshot 必须记录 old→new 影响范围，并重跑受影响阶段及其下游。

## 5. 缺口修复

查看 `issues.json`。补齐原始资料后新建 snapshot，再执行：

```text
REPAIR S0 <缺口ID>
```

研究缺口则使用对应阶段，例如 `REPAIR S1C DCF-ASML-01`。不得只修改 READY 状态。

## 6. 最终人工执行

只有 S5 独立校验通过，且 S4 订单状态为 `READY_FOR_MANUAL_ENTRY` 时，才可考虑在券商人工输入。输入前逐笔复核：

- ticker、交易所、币种和交易时段；
- 当前 quote、spread 与限价；
- 股数、费用、FX、settled buying power；
- 当前挂单是否重复；
- 18% 毛买入上限、Non-Reg现金底线、单股上限和事件门；
- 订单有效期与取消条件。

任何脚本或报告都不得自动下单。

## 7. 建议节奏

- 每日：新成交/挂单/现金改变时运行 preflight；否则只检查 status。
- 重大事件或准备下单前：刷新 snapshot 并重跑受影响门闸。
- 每14日：新周期，从 S0 开始完整运行。
- 长期战略：出现重大资金需求、owner变化或政策变化时重跑 S2 及下游。
