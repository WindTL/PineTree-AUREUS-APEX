# Private daily data

此目录仅用于本机每日账户输入、冻结快照和阶段产物。除本说明与 `.gitignore` 外，所有内容默认不进入 Git。

- `inbox/YYYY-MM-DD/`：当日原始导出，只新增，不覆盖。
- `runs/YYYYMMDD_HHMMSS/`：不可变运行目录。
- `current_run.json`：仅为最近一次运行的指针，不是事实来源。

不要在这里保存券商密码、API 密钥、一次性验证码或身份证明文件。
