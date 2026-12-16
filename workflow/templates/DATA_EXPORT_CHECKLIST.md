# 每日数据导出清单

## 每日必需（三份文件）

- `holdings-report-YYYY-MM-DD.csv`，保留 `As of` 尾行与原币字段。
- `activities-export-YYYY-MM-DD.csv`，覆盖本周期 `cycle_start` 到当前。
- `AUREUS_APEX_Market_Prices_YYYY-MM-DD_HHMMSS_ET.json`，由用户从本地行情网站手工下载并放入 inbox；工作流不主动访问localhost。

## Karen（纳入家庭视图时）

- `karen-portfolio-YYYY-MM-DD.png`：同一画面尽量包含总值、全部余额、成本、现价、币种和 Open Orders 状态。

## 运行时确认

- 所有账户确实无活跃挂单：预检命令使用 `-ConfirmNoOpenOrders`。
- 有任何挂单：不要使用该参数，另放 Open Orders/GTC 导出。
- settled buying power 仅在 S3/S4 准备订单前确认。

## 按变化更新

- Karen/其他 owner 的独立账户与归属。
- BTC/TAO/USDC 等 Crypto 数量、成本、市值、平台、币种和时点。
- RESP 首次预计用款日期。
- 家庭紧急备用金、房产、负债、养老金及未来重大现金需求。

## 禁止放入

- 券商密码、API 密钥、验证码、身份证件。
- 手工改写过且没有保留原始导出的账户表。
- 没有时点或币种的截图，除非同时注明其限制。
