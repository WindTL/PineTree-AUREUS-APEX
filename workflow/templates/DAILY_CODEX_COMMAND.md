# 每日 Codex 启动命令

将以下内容连同脚本生成的 run 目录路径交给 Codex：

```text
立即启动 AUREUS APEX v10.0。

项目：C:\Users\thoma\Github\PineTree-AUREUS-APEX
本轮运行目录：<RUN_DIR>

先读取 research/AUREUS_APEX_v10_Master_Prompt.md、原版 P1–P4、
本轮 run_manifest.json、00_preflight_receipt.md 及 inbox 中全部输入。

执行 RUN S0。严格使用本轮 run_id/snapshot_id/policy_version；
不得混用其他 runs，不得将 UNKNOWN 写成 0，不得修改行情系统，不得自动交易。
若输入缺失，生成 issues.json 与 repair_manifest，不得伪造 READY。
```

后续命令按顺序使用：

```text
RUN S1A
RUN S1B
RUN S1C
RUN S1D
RUN S2
RUN S3
RUN S4
RUN S5
```

修复与刷新：

```text
REPAIR S0 <缺口ID>
REPAIR S1C <缺口ID>
REFRESH SNAPSHOT
RUN NEXT
```
