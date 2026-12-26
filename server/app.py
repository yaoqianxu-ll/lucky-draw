"""
好运抽奖 · 后端服务
纯标准库实现（http.server + sqlite3），零第三方依赖。

接口：
  GET  /api/pool               奖池概览（剩余数量，前端不必展示金额明细）
  POST /api/draw               抽奖 {name} -> {ok, blessing, amount, ...}
  GET  /api/result?name=xxx    查询自己抽到了什么（刷新页面用）
  --- 后台（需要 admin token）---
  POST /api/admin/login        {password} -> {token}
  GET  /api/admin/state        奖池 + 抽奖记录
  POST /api/admin/pool         设置奖池 [{amount, qty}]
  POST /api/admin/reset        清空抽奖记录并把奖池恢复成设定值
  DELETE /api/admin/record/{id} 删除单条记录并退回库存
  GET  /api/admin/export       导出 CSV
"""
import csv
import io
import json
import os
import random
import re
import secrets
import sqlite3
import threading
import time
import unicodedata
from datetime import datetime, timezone, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs, unquote

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.environ.get("DATA_DIR", os.path.join(BASE_DIR, "data"))
DB_PATH = os.path.join(DATA_DIR, "lucky.db")
STATIC_DIR = os.environ.get("STATIC_DIR", os.path.join(BASE_DIR, "static"))

ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "").strip()
if not ADMIN_PASSWORD:
    # 没配环境变量时生成随机口令并打印，避免用弱默认口令直接上公网
    ADMIN_PASSWORD = secrets.token_urlsafe(9)
    print(f"[warn] ADMIN_PASSWORD 未设置，本次启动使用随机口令: {ADMIN_PASSWORD}", flush=True)
ADMIN_TOKEN_TTL = 12 * 3600
TZ = timezone(timedelta(hours=8))

# 转盘上的新年祝福语（9 个扇区）
BLESSINGS = [
    "岁岁平安",
    "万事顺意",
    "年年有余",
    "步步高升",
    "诸事顺遂",
    "心想事成",
    "鸿运当头",
    "开年大吉",
    "恭喜发财",
]

# 默认奖池：先到先得，抽完即止
DEFAULT_POOL = [
    {"amount": 6.66, "qty": 6},
    {"amount": 8.88, "qty": 5},
    {"amount": 9.99, "qty": 4},
    {"amount": 12.80, "qty": 4},
    {"amount": 14.90, "qty": 3},
    {"amount": 18.88, "qty": 3},
    {"amount": 28.88, "qty": 2},
    {"amount": 38.88, "qty": 1},
    {"amount": 66.66, "qty": 1},
]

_db_lock = threading.Lock()


def now_str():
    return datetime.now(TZ).strftime("%Y-%m-%d %H:%M:%S")


def connect():
    conn = sqlite3.connect(DB_PATH, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA busy_timeout=8000")
    return conn


# ---------------- 名字规范化（防止加符号重复抽奖） ----------------

# 去掉的字符类别：空白、标点、符号、控制/格式字符（含零宽空格、变体选择符、emoji 等）
_STRIP_CATEGORIES = {"Zs", "Zl", "Zp", "Pc", "Pd", "Ps", "Pe", "Pi", "Pf", "Po",
                     "Sm", "Sc", "Sk", "So", "Cc", "Cf", "Cs", "Co", "Cn"}


def normalize_name(raw):
    """把名字压成唯一键：全角转半角、去符号空格 emoji、大小写统一。

    「李乐」「李乐、」「李 乐」「Ｌｉ乐」「李乐🙂」都会得到同一个 key「李乐」。
    """
    if raw is None:
        return ""
    text = unicodedata.normalize("NFKC", str(raw))
    kept = "".join(ch for ch in text if unicodedata.category(ch) not in _STRIP_CATEGORIES)
    kept = re.sub(r"\s+", "", kept)
    return kept.casefold()


def migrate_draws(conn):
    """老库补齐 name_key 列 + 唯一索引，并用现有记录回填。"""
    cols = [r[1] for r in conn.execute("PRAGMA table_info(draws)")]
    if "name_key" not in cols:
        conn.execute("ALTER TABLE draws ADD COLUMN name_key TEXT")
    rows = conn.execute("SELECT id, name, name_key FROM draws ORDER BY id").fetchall()
    seen = {}
    for row in rows:
        key = row["name_key"] or normalize_name(row["name"])
        if not key:
            key = f"__empty_{row['id']}"
        if key in seen:
            # 历史重复（加符号绕过的）：保留最早那条，其余打上后缀使其不再冲突
            key = f"{key}__dup{row['id']}"
        seen[key] = row["id"]
        if row["name_key"] != key:
            conn.execute("UPDATE draws SET name_key = ? WHERE id = ?", (key, row["id"]))
    conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_draws_name_key ON draws(name_key)")


def init_db():
    os.makedirs(DATA_DIR, exist_ok=True)
    with connect() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS settings (
                key   TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS pool (
                amount     REAL PRIMARY KEY,
                qty        INTEGER NOT NULL DEFAULT 0,   -- 设定总量
                remaining  INTEGER NOT NULL DEFAULT 0    -- 剩余数量
            );
            CREATE TABLE IF NOT EXISTS draws (
                id       INTEGER PRIMARY KEY AUTOINCREMENT,
                name     TEXT NOT NULL,                  -- 展示用原始名字
                name_key TEXT,                           -- 规范化后的唯一键（判重）
                amount   REAL NOT NULL,
                blessing TEXT NOT NULL,
                created  TEXT NOT NULL,
                ip       TEXT
            );
            """
        )
        migrate_draws(conn)
        # 首次初始化写入默认奖池
        row = conn.execute("SELECT value FROM settings WHERE key='initialized'").fetchone()
        if not row:
            for item in DEFAULT_POOL:
                conn.execute(
                    "INSERT OR REPLACE INTO pool(amount, qty, remaining) VALUES(?,?,?)",
                    (item["amount"], item["qty"], item["qty"]),
                )
            conn.execute("INSERT INTO settings(key, value) VALUES('initialized', '1')")
            conn.execute(
                "INSERT INTO settings(key, value) VALUES('updated_at', ?)", (now_str(),)
            )


def find_draw(conn, name):
    """按规范化 key 找记录（兼容老的、没写 name_key 的行）。"""
    key = normalize_name(name)
    if not key:
        return None
    row = conn.execute("SELECT * FROM draws WHERE name_key = ?", (key,)).fetchone()
    if row:
        return row
    # 兜底：逐行比较（name_key 还没回填时）
    for cand in conn.execute("SELECT * FROM draws"):
        if normalize_name(cand["name"]) == key:
            return cand
    return None


def pool_rows(conn):
    return [
        {"amount": r["amount"], "qty": r["qty"], "remaining": r["remaining"]}
        for r in conn.execute("SELECT amount, qty, remaining FROM pool ORDER BY amount")
    ]


# ---------------- 业务逻辑 ----------------

def do_draw(name, ip):
    name = (name or "").strip()
    name = re.sub(r"\s+", " ", name)
    if not name:
        return 400, {"ok": False, "error": "请输入你的名字"}
    if len(name) > 24:
        return 400, {"ok": False, "error": "名字太长了，短一点吧"}
    key = normalize_name(name)
    if not key:
        return 400, {"ok": False, "error": "名字里得有文字，不能只有符号"}
    if len(key) > 24:
        return 400, {"ok": False, "error": "名字太长了，短一点吧"}

    with _db_lock:
        with connect() as conn:
            existing = find_draw(conn, name)
            if existing:
                # 已经抽过：直接返回结果（刷新/重进不会重新抽）
                return 200, {
                    "ok": True,
                    "repeat": True,
                    "name": existing["name"] or name,
                    "amount": existing["amount"],
                    "blessing": existing["blessing"],
                    "created": existing["created"],
                }

            rows = [r for r in conn.execute(
                "SELECT amount, remaining FROM pool WHERE remaining > 0"
            )]
            if not rows:
                return 410, {"ok": False, "error": "红包已经被抽完啦，明年再来～"}

            # 按剩余数量加权随机（先到先得的感觉，同时保证概率合理）
            weights = [r["remaining"] for r in rows]
            chosen = random.choices(rows, weights=weights, k=1)[0]
            amount = chosen["amount"]
            blessing = random.choice(BLESSINGS)

            conn.execute(
                "UPDATE pool SET remaining = remaining - 1 WHERE amount = ?", (amount,)
            )
            created = now_str()
            conn.execute(
                "INSERT INTO draws(name, name_key, amount, blessing, created, ip) VALUES(?,?,?,?,?,?)",
                (name, key, amount, blessing, created, ip),
            )
            return 200, {
                "ok": True,
                "repeat": False,
                "name": name,
                "amount": amount,
                "blessing": blessing,
                "created": created,
            }


def get_result(name):
    name = (name or "").strip()
    if not name:
        return 400, {"ok": False, "error": "缺少名字"}
    with connect() as conn:
        row = find_draw(conn, name)
    if not row:
        return 404, {"ok": False, "error": "还没有抽奖记录"}
    return 200, {
        "ok": True,
        "name": row["name"] or name,
        "amount": row["amount"],
        "blessing": row["blessing"],
        "created": row["created"],
    }


def pool_summary():
    with connect() as conn:
        rows = pool_rows(conn)
        drawn = conn.execute("SELECT COUNT(*) AS c FROM draws").fetchone()["c"]
    total = sum(r["qty"] for r in rows)
    remaining = sum(r["remaining"] for r in rows)
    return {
        "ok": True,
        "total": total,
        "remaining": remaining,
        "drawn": drawn,
        "blessings": BLESSINGS,
        "levels": len(rows),
    }


def admin_state():
    with connect() as conn:
        rows = pool_rows(conn)
        records = [
            {
                "id": r["id"],
                "name": r["name"],
                "amount": r["amount"],
                "blessing": r["blessing"],
                "created": r["created"],
                "ip": r["ip"],
            }
            for r in conn.execute(
                "SELECT id, name, amount, blessing, created, ip FROM draws ORDER BY id DESC"
            )
        ]
        meta = {
            r["key"]: r["value"]
            for r in conn.execute("SELECT key, value FROM settings")
        }
    return {
        "ok": True,
        "pool": rows,
        "records": records,
        "total": sum(r["qty"] for r in rows),
        "remaining": sum(r["remaining"] for r in rows),
        "updated_at": meta.get("updated_at", ""),
    }


def set_pool(items):
    if not isinstance(items, list) or not items:
        return 400, {"ok": False, "error": "奖池不能为空"}
    cleaned = []
    for it in items:
        try:
            amount = round(float(it.get("amount")), 2)
            qty = int(it.get("qty"))
        except (TypeError, ValueError, AttributeError):
            return 400, {"ok": False, "error": "金额或份数格式不对"}
        if amount <= 0 or amount > 100000:
            return 400, {"ok": False, "error": "金额需大于 0"}
        if qty < 0 or qty > 9999:
            return 400, {"ok": False, "error": "份数需在 0-9999 之间"}
        cleaned.append((amount, qty))

    if len(cleaned) > 9:
        return 400, {"ok": False, "error": "最多 9 档（对应转盘 9 个扇区）"}

    with _db_lock:
        with connect() as conn:
            old = {r["amount"]: r for r in conn.execute("SELECT amount, qty, remaining FROM pool")}
            used = {r["amount"]: r["c"] for r in conn.execute(
                "SELECT amount, COUNT(*) AS c FROM draws GROUP BY amount"
            )}
            new_amounts = {a for a, _ in cleaned}

            # 移除的档位：已抽出的记录留着（历史不改），但不能再抽
            for amount in old:
                if amount not in new_amounts:
                    conn.execute("DELETE FROM pool WHERE amount = ?", (amount,))

            for amount, qty in cleaned:
                already = used.get(amount, 0)
                remain = max(0, qty - already)
                conn.execute(
                    """INSERT INTO pool(amount, qty, remaining) VALUES(?,?,?)
                       ON CONFLICT(amount) DO UPDATE SET qty=excluded.qty, remaining=?""",
                    (amount, qty, remain, remain),
                )
            conn.execute(
                "INSERT INTO settings(key, value) VALUES('updated_at', ?) "
                "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                (now_str(),),
            )
    return 200, {"ok": True, **admin_state()}


def reset_all():
    with _db_lock:
        with connect() as conn:
            conn.execute("DELETE FROM draws")
            # 剩余数量恢复成设定总量
            conn.execute("UPDATE pool SET remaining = qty")
            conn.execute(
                "INSERT INTO settings(key, value) VALUES('updated_at', ?) "
                "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                (now_str(),),
            )
    return 200, {"ok": True, **admin_state()}


def delete_record(rec_id):
    with _db_lock:
        with connect() as conn:
            row = conn.execute("SELECT amount FROM draws WHERE id = ?", (rec_id,)).fetchone()
            if not row:
                return 404, {"ok": False, "error": "记录不存在"}
            conn.execute("DELETE FROM draws WHERE id = ?", (rec_id,))
            conn.execute(
                "UPDATE pool SET remaining = MIN(remaining + 1, qty) WHERE amount = ?",
                (row["amount"],),
            )
    return 200, {"ok": True, **admin_state()}


def export_csv():
    with connect() as conn:
        rows = conn.execute(
            "SELECT id, name, amount, blessing, created FROM draws ORDER BY id"
        ).fetchall()
    buf = io.StringIO()
    buf.write("\ufeff")  # 让 Excel 正确识别 UTF-8
    writer = csv.writer(buf)
    writer.writerow(["序号", "名字", "金额", "祝福语", "抽奖时间"])
    total = 0.0
    for r in rows:
        writer.writerow([r["id"], r["name"], f"{r['amount']:.2f}", r["blessing"], r["created"]])
        total += r["amount"]
    writer.writerow([])
    writer.writerow(["合计", len(rows), f"{total:.2f}"])
    return buf.getvalue()


# ---------------- 会话 ----------------

_tokens = {}
_login_fail = {}


def login_blocked(ip):
    now = time.time()
    rec = _login_fail.get(ip)
    if not rec:
        return False
    count, first = rec
    if now - first > 600:
        _login_fail.pop(ip, None)
        return False
    return count >= 10


def record_login_fail(ip):
    now = time.time()
    rec = _login_fail.get(ip)
    if not rec or now - rec[1] > 600:
        _login_fail[ip] = (1, now)
    else:
        _login_fail[ip] = (rec[0] + 1, rec[1])


def new_token():
    token = secrets.token_urlsafe(24)
    _tokens[token] = time.time() + ADMIN_TOKEN_TTL
    return token


def valid_token(token):
    exp = _tokens.get(token or "")
    if not exp:
        return False
    if time.time() > exp:
        _tokens.pop(token, None)
        return False
    return True


# ---------------- HTTP ----------------

MIME = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".ico": "image/x-icon",
    ".json": "application/json; charset=utf-8",
    ".woff2": "font/woff2",
}


class Handler(BaseHTTPRequestHandler):
    server_version = "LuckyDraw/1.0"

    def log_message(self, fmt, *args):  # 安静一点
        pass

    # ---- helpers ----
    def _json(self, code, payload, headers=None):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        if headers:
            for k, v in headers.items():
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _text(self, code, text, ctype="text/plain; charset=utf-8", filename=None):
        body = text.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if filename:
            self.send_header(
                "Content-Disposition", f'attachment; filename="{filename}"'
            )
        self.end_headers()
        self.wfile.write(body)

    def _body(self):
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        if length <= 0:
            return {}
        raw = self.rfile.read(min(length, 1 << 20))
        try:
            return json.loads(raw.decode("utf-8"))
        except Exception:
            return {}

    def _client_ip(self):
        fwd = self.headers.get("X-Forwarded-For")
        if fwd:
            return fwd.split(",")[0].strip()
        return self.client_address[0]

    def _admin_ok(self):
        token = self.headers.get("X-Admin-Token") or ""
        return valid_token(token)

    def _serve_static(self, path):
        if path in ("/", ""):
            path = "/index.html"
        # 禁止路径穿越
        rel = os.path.normpath(path.lstrip("/")).replace("\\", "/")
        if rel.startswith("..") or rel.startswith("/"):
            return self._text(404, "Not Found")
        full = os.path.join(STATIC_DIR, rel)
        if not os.path.isfile(full):
            return self._text(404, "Not Found")
        ext = os.path.splitext(full)[1].lower()
        ctype = MIME.get(ext, "application/octet-stream")
        try:
            with open(full, "rb") as fh:
                body = fh.read()
        except OSError:
            return self._text(500, "Read Error")
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        # 页面和静态资源都不缓存，改完上传后普通刷新即可生效
        self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
        self.send_header("Pragma", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    # ---- routes ----
    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path
        qs = parse_qs(parsed.query)

        if path == "/api/pool":
            return self._json(200, pool_summary())

        if path == "/api/result":
            code, payload = get_result((qs.get("name") or [""])[0])
            return self._json(code, payload)

        if path == "/api/admin/state":
            if not self._admin_ok():
                return self._json(401, {"ok": False, "error": "未登录"})
            return self._json(200, admin_state())

        if path == "/api/admin/export":
            if not self._admin_ok():
                return self._json(401, {"ok": False, "error": "未登录"})
            return self._text(
                200,
                export_csv(),
                ctype="text/csv; charset=utf-8",
                filename=f"lucky-draw-{datetime.now(TZ).strftime('%Y%m%d-%H%M')}.csv",
            )

        if path.startswith("/api/"):
            return self._json(404, {"ok": False, "error": "接口不存在"})

        if path in ("/admin", "/admin/"):
            path = "/admin.html"

        return self._serve_static(path)

    def do_POST(self):
        path = urlparse(self.path).path

        if path == "/api/draw":
            data = self._body()
            code, payload = do_draw(data.get("name"), self._client_ip())
            return self._json(code, payload)

        if path == "/api/admin/login":
            ip = self._client_ip()
            if login_blocked(ip):
                return self._json(429, {"ok": False, "error": "尝试次数太多，请 10 分钟后再试"})
            data = self._body()
            if (data.get("password") or "") != ADMIN_PASSWORD:
                record_login_fail(ip)
                time.sleep(0.4)
                return self._json(401, {"ok": False, "error": "口令不对"})
            _login_fail.pop(ip, None)
            return self._json(200, {"ok": True, "token": new_token()})

        if path == "/api/admin/pool":
            if not self._admin_ok():
                return self._json(401, {"ok": False, "error": "未登录"})
            return self._json(*set_pool((self._body() or {}).get("items")))

        if path == "/api/admin/reset":
            if not self._admin_ok():
                return self._json(401, {"ok": False, "error": "未登录"})
            return self._json(*reset_all())

        if path.startswith("/api/admin/record/"):
            if not self._admin_ok():
                return self._json(401, {"ok": False, "error": "未登录"})
            try:
                rec_id = int(unquote(path.rsplit("/", 1)[-1]))
            except ValueError:
                return self._json(400, {"ok": False, "error": "记录 id 不对"})
            return self._json(*delete_record(rec_id))

        return self._json(404, {"ok": False, "error": "接口不存在"})


    def do_DELETE(self):
        path = urlparse(self.path).path
        if path.startswith("/api/admin/record/"):
            if not self._admin_ok():
                return self._json(401, {"ok": False, "error": "未登录"})
            try:
                rec_id = int(unquote(path.rsplit("/", 1)[-1]))
            except ValueError:
                return self._json(400, {"ok": False, "error": "记录 id 不对"})
            return self._json(*delete_record(rec_id))
        return self._json(404, {"ok": False, "error": "接口不存在"})


def main():
    init_db()
    port = int(os.environ.get("PORT", "8091"))
    host = os.environ.get("HOST", "0.0.0.0")
    srv = ThreadingHTTPServer((host, port), Handler)
    print(f"lucky-draw listening on {host}:{port}, static={STATIC_DIR}, db={DB_PATH}", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
