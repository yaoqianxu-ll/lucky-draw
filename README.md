# 新春好运大转盘 · Lucky Draw Wheel

一个给朋友抽新年红包的小转盘：朋友输名字、转盘转一圈，金额在抽中那一刻才揭晓，钱由你自己发。

零第三方依赖 —— 后端只用 Python 标准库（`http.server` + `sqlite3`），前端是纯 HTML/CSS/JS，没有构建步骤。

![screenshot](docs/screenshot.jpg)

## 特点

- **金额藏在抽中之后**：转盘九个扇区只写祝福语，转的时候金额锁住，停下才揭晓，惊喜感拉满
- **你完全掌控奖池**：每一档写「金额 + 份数」，谁抽到多少由剩余份数决定，预算不会失控
- **防重复抽奖**：同一个名字只能抽一次，且做了名字归一化 ——「李乐」「李乐、」「李 乐」「李乐🙂」「Ｌｉ乐x」都算同一个人
- **有后台**：口令登录，改奖池、看记录、删记录（自动退回份数）、导出 CSV、一键重置
- **新年氛围**：红金配色、灯笼、飘落金屑、彩纸、抽奖音效，以及一段 Web Audio 实时合成的五声音阶贺岁 BGM（可关，无音频文件依赖）
- **手机友好**：单列布局，390px 宽度下也完整可用
- **纯静态可跑**：不接后端也能当演示页看（见下方「不部署后端」）

## 快速开始

### Docker（推荐）

```bash
cp .env.example .env
# 编辑 .env，把 ADMIN_PASSWORD 换成你自己的强口令
docker compose up -d --build
```

打开 <http://127.0.0.1:8091>，后台在 <http://127.0.0.1:8091/admin>。

### 不用 Docker

只要有 Python 3.9+：

```bash
export ADMIN_PASSWORD='your-strong-password'
export STATIC_DIR="$PWD/static"
export DATA_DIR="$PWD/data"
python server/app.py
```

### 反向代理（HTTPS）

服务默认只监听 `127.0.0.1`，用 Nginx 或 Caddy 暴露到公网。Nginx 最小配置：

```nginx
server {
    listen 443 ssl;
    http2 on;
    server_name lucky.example.com;

    ssl_certificate     /path/fullchain.pem;
    ssl_certificate_key /path/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:8091;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

## 玩法与规则

1. 你把链接发到群里，朋友打开输入自己的名字
2. 点「抽奖」，转盘停下 → 金额揭晓 → 截图找你领钱
3. 每个名字只能抽一次，刷新页面看到的还是他自己的那份结果
4. 奖池按剩余份数加权抽取，某一档抽完就不会再出现
5. 抽光了页面会提示「红包已经被抽完啦」

默认奖池（29 份，可在后台改）：

| 金额 | 份数 |
|---:|--:|
| 6.66 | 6 |
| 8.88 | 5 |
| 9.99 | 4 |
| 12.80 | 4 |
| 14.90 | 3 |
| 18.88 | 3 |
| 28.88 | 2 |
| 38.88 | 1 |
| 66.66 | 1 |

## 后台

访问 `/admin`，输入 `.env` 里的 `ADMIN_PASSWORD`。

![admin](docs/admin.jpg)

| 功能 | 说明 |
|---|---|
| 修改奖池 | 每档「金额 + 份数」，最多 9 档（对应转盘 9 个扇区）；保存后剩余 = 份数 − 已抽出 |
| 抽奖记录 | 名字、金额、祝福语、时间，按时间倒序 |
| 删除单条 | 记录删除后份数退回奖池，该名字可以重新抽 |
| 导出 CSV | 带 BOM，Excel 直接打开不乱码，末行有合计 |
| 清空重置 | 删除所有记录并把剩余恢复成设定份数（不可撤销） |

登录 token 有效期 12 小时，存在 sessionStorage；同一 IP 10 分钟内密码错 10 次会被暂时拒绝。

## 接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/pool` | 奖池概览：总数、剩余、已抽、祝福语列表（**不返回金额明细**） |
| POST | `/api/draw` | `{"name":"小明"}` → 抽奖结果；同名重复请求返回原有结果（`repeat: true`） |
| GET | `/api/result?name=小明` | 查询某人已抽到的结果 |
| POST | `/api/admin/login` | `{"password":"..."}` → `{"token":"..."}` |
| GET | `/api/admin/state` | 奖池 + 全部记录（需 `X-Admin-Token`） |
| POST | `/api/admin/pool` | `{"items":[{"amount":8.88,"qty":5}]}` 设置奖池 |
| POST | `/api/admin/reset` | 清空记录并恢复奖池 |
| DELETE | `/api/admin/record/{id}` | 删除一条记录并退回份数 |
| GET | `/api/admin/export` | 导出 CSV |

`GET /api/pool` 刻意不返回每档金额，避免有人打开控制台就把奖池看光。

## 自定义

大部分东西都在两个地方：

**祝福语** — `server/app.py` 顶部的 `BLESSINGS` 列表，9 条，顺序即转盘顺序（最后一条显示为金色扇区）。前端会从 `/api/pool` 读取，改后端就够了。

**默认奖池** — `server/app.py` 的 `DEFAULT_POOL`，只在数据库第一次初始化时生效；之后请在后台改。

**配色** — `static/style.css` 顶部的 CSS 变量（`--red`、`--gold`、`--cream` 等）。

**背景音乐** — `static/app.js` 里的 `MELODY`（MIDI 音名数组，每个元素半拍）、`BG_ROOTS`（每小节低音）、`BGM_BPM`。想换曲子只改这几个常量。

**转盘停留时长** — `static/app.js` 的 `DURATION`（毫秒）。

## 不部署后端

想纯静态当演示页，直接用任意静态服务器托管 `static/` 即可，页面会退回内置的 9 条祝福语和演示行为。注意这时没有真实的奖池与记录。

## 数据

所有状态都存在 `data/lucky.db`（SQLite，WAL 模式）。表结构：

- `pool(amount, qty, remaining)` — 奖池档位
- `draws(id, name, name_key, amount, blessing, created, ip)` — 抽奖记录，`name_key` 唯一索引
- `settings(key, value)` — 初始化标记、更新时间

备份就是拷这个文件（或 `docker exec lucky-draw cp /app/data/lucky.db /app/data/backup.db` 先做在线备份）。

## 安全说明

这是一个**信任环境**的小工具，不是支付系统：

- 没有账号体系，谁输入同一个名字就拿到同一份结果 —— 朋友之间图个乐，不要拿它做真实资金结算凭证
- 抽奖结果以 `data/lucky.db` 为准，后台记录就是你发钱的依据
- 上线前务必修改 `ADMIN_PASSWORD`，不要把 `.env` 提交进仓库
- 建议放在 HTTPS 后面，因为口令是明文 POST 的

## License

MIT
