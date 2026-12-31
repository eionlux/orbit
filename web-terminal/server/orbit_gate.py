#!/usr/bin/env python3
"""
Orbit single-superadmin login gate (Python stdlib only).

- Binds ONLY to 127.0.0.1:8765; reachable externally exclusively via nginx auth_request.
- Exactly ONE account (super admin). No registration, NO HTTP endpoint to change credentials.
- Password stored ONLY as PBKDF2-HMAC-SHA256 (600,000 iterations, random 16-byte salt) in
  /etc/nginx/orbit-gate/config.json (0600 root:root). Username also stored in that 0600 file.
- Constant-time username + password comparison; uniform error messages.
- Session token: "<exp>.<nonce>.<hmac-sha256(secret, exp.nonce)>" in HttpOnly/Secure/SameSite=Strict
  cookie with 30-day Max-Age (survives browser close) + sliding renewal on /status.
- Anti-bruteforce: per-IP 5 failures within 5 min -> 15 min lockout; nginx limit_req on top.
- Logout revokes the specific token server-side (in-memory revocation set).
- Changing password via CLI rotates hmac_secret -> instantly invalidates ALL existing sessions.

CLI (requires root SSH access to server, never exposed over HTTP):
    python3 orbit_gate.py setpass                 # interactive prompt (no shell history)
    python3 orbit_gate.py setcred-stdin           # JSON {username, password} on stdin (no args/history)
    python3 orbit_gate.py serve                   # run internal HTTP service
"""
import getpass
import hashlib
import hmac
import json
import os
import secrets
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

CONF_DIR = "/etc/nginx/orbit-gate"
CONF_PATH = os.path.join(CONF_DIR, "config.json")
HOST = "127.0.0.1"
PORT = 8765
COOKIE_NAME = "orbit_gate"
DEFAULT_ITERATIONS = 600000
SESSION_DAYS = 30
MAX_FAILURES = 5
FAIL_WINDOW = 300
LOCK_SECONDS = 900


def pbkdf2_hex(password: str, salt_hex: str, iterations: int) -> str:
    return hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), bytes.fromhex(salt_hex), iterations
    ).hex()


def validate_username(username: str):
    if not isinstance(username, str) or not (6 <= len(username) <= 64):
        raise SystemExit("错误：用户名长度须为 6–64 个字符")


def validate_password(password: str):
    if not isinstance(password, str) or len(password) < 16 or len(password) > 128:
        raise SystemExit("错误：密码长度须为 16–128 个字符（高强度要求）")


class GateState:
    def __init__(self):
        self.lock = threading.Lock()
        self.verify_sem = threading.BoundedSemaphore(4)
        self.cfg = None
        self.cfg_mtime = -1
        self.secret = b""
        self.failures = {}      # ip -> list[float]
        self.locked_until = {}  # ip -> float
        self.revoked = {}       # token -> expire_ts
        self.load_cfg(force=True)

    def load_cfg(self, force=False):
        try:
            st = os.stat(CONF_PATH)
        except OSError:
            return
        if not force and st.st_mtime_ns == self.cfg_mtime:
            return
        with open(CONF_PATH, "r", encoding="utf-8") as f:
            cfg = json.load(f)
        self.cfg = cfg
        self.cfg_mtime = st.st_mtime_ns
        self.secret = bytes.fromhex(cfg["hmac_secret"])
        with self.lock:
            self.failures.clear()
            self.locked_until.clear()

    def make_token(self) -> tuple[str, int]:
        exp = int(time.time()) + SESSION_DAYS * 86400
        nonce = secrets.token_hex(16)
        body = f"{exp}.{nonce}"
        sig = hmac.new(self.secret, body.encode(), hashlib.sha256).hexdigest()
        return f"{body}.{sig}", exp

    def cookie_str(self, token: str, max_age: int) -> str:
        return f"{COOKIE_NAME}={token}; Path=/; Max-Age={max_age}; HttpOnly; Secure; SameSite=Strict"

    def check_token(self, token: str | None) -> tuple[bool, int]:
        self.load_cfg()
        if not token:
            return False, 0
        parts = token.split(".")
        if len(parts) != 3:
            return False, 0
        exp_s, nonce, sig = parts
        if not exp_s.isdigit() or len(nonce) != 32:
            return False, 0
        exp = int(exp_s)
        now = int(time.time())
        if exp <= now or exp > now + SESSION_DAYS * 86400 + 120:
            return False, 0
        expected = hmac.new(self.secret, f"{exp_s}.{nonce}".encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(sig, expected):
            return False, 0
        with self.lock:
            if token in self.revoked:
                return False, 0
        return True, exp

    def revoke(self, token: str | None):
        if not token:
            return
        with self.lock:
            now = time.time()
            self.revoked = {t: e for t, e in self.revoked.items() if e > now}
            self.revoked[token] = now + SESSION_DAYS * 86400

    def verify_login(self, ip: str, username, password) -> tuple[int, dict]:
        self.load_cfg()
        now = time.time()

        if not self.verify_sem.acquire(blocking=False):
            return 429, {"ok": False, "busy": True, "retryAfter": 3, "msg": "登录验证繁忙，请 3 秒后再试"}
        try:
            with self.lock:
                until = self.locked_until.get(ip, 0)
                if until > now:
                    rem = int(until - now) + 1
                    return 429, {"ok": False, "locked": True, "retryAfter": rem, "msg": f"失败次数过多，已临时锁定，请约 {max(1, (rem + 59) // 60)} 分钟后再试"}

            # Always run full PBKDF2 before returning to avoid timing side channels
            u = username if isinstance(username, str) else ""
            p = password if isinstance(password, str) else ""
            u_ok = hmac.compare_digest(u.encode("utf-8"), str(self.cfg["username"]).encode("utf-8"))
            expected = self.cfg["pass_hash"]
            salt = self.cfg["salt"]
            iters = int(self.cfg.get("iterations", DEFAULT_ITERATIONS))
            computed = pbkdf2_hex(p, salt, iters)
            p_ok = hmac.compare_digest(computed, expected)
            shape_ok = (6 <= len(u) <= 64) and (1 <= len(p) <= 128)
            ok = u_ok and p_ok and shape_ok

            if ok:
                with self.lock:
                    self.failures.pop(ip, None)
                    self.locked_until.pop(ip, None)
                token, exp = self.make_token()
                return 200, {
                    "ok": True, "unlocked": True, "expiresAt": exp,
                    "_set_cookie": self.cookie_str(token, SESSION_DAYS * 86400),
                }

            time.sleep(0.4)
            with self.lock:
                arr = [t for t in self.failures.get(ip, []) if now - t < FAIL_WINDOW]
                arr.append(now)
                self.failures[ip] = arr
                remaining = MAX_FAILURES - len(arr)
                if remaining <= 0:
                    self.locked_until[ip] = now + LOCK_SECONDS
                    self.failures[ip] = []
                    return 429, {"ok": False, "locked": True, "retryAfter": LOCK_SECONDS, "msg": f"连续输错 {MAX_FAILURES} 次，已锁定 15 分钟"}
                return 401, {"ok": False, "remaining": remaining, "msg": f"账号或密码错误，还可尝试 {remaining} 次"}
        finally:
            self.verify_sem.release()


STATE = GateState()


def extract_cookie(header: str | None, name: str) -> str | None:
    if not header:
        return None
    for part in header.split(";"):
        k, _, v = part.strip().partition("=")
        if k == name and v:
            return v
    return None


class Handler(BaseHTTPRequestHandler):
    server_version = "OrbitAuth/1.0"
    sys_version = ""

    def log_message(self, fmt, *args):
        pass

    def _send_json(self, status: int, obj: dict, extra_cookie: str | None = None):
        body = json.dumps({k: v for k, v in obj.items() if not k.startswith("_")}, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        cookie = extra_cookie or obj.get("_set_cookie")
        if cookie:
            self.send_header("Set-Cookie", cookie)
        self.end_headers()
        self.wfile.write(body)

    def _method_not_allowed(self):
        self._send_json(405, {"ok": False, "msg": "method not allowed"})

    do_PUT = _method_not_allowed
    do_PATCH = _method_not_allowed
    do_DELETE = _method_not_allowed

    def do_GET(self):
        path = urlparse(self.path).path
        token = extract_cookie(self.headers.get("Cookie"), COOKIE_NAME)
        if path == "/health":
            self._send_json(200, {"ok": True})
            return
        if path in ("/check", "/status"):
            ok, exp = STATE.check_token(token)
            if path == "/check":
                self.send_response(200 if ok else 401)
                self.send_header("Content-Length", "0")
                self.end_headers()
            else:
                if ok:
                    fresh, fresh_exp = STATE.make_token()
                    self._send_json(
                        200, {"ok": True, "unlocked": True, "expiresAt": fresh_exp},
                        extra_cookie=STATE.cookie_str(fresh, SESSION_DAYS * 86400),
                    )
                else:
                    self._send_json(200, {"ok": True, "unlocked": False})
            return
        self._send_json(404, {"ok": False, "msg": "not found"})

    def do_POST(self):
        path = urlparse(self.path).path
        token = extract_cookie(self.headers.get("Cookie"), COOKIE_NAME)
        if path == "/logout":
            STATE.revoke(token)
            self._send_json(200, {"ok": True}, extra_cookie=STATE.cookie_str("", 0))
            return
        if path == "/login":
            # Require JSON content type (prevents cross-site form CSRF)
            ctype = (self.headers.get("Content-Type") or "").lower()
            if not ctype.startswith("application/json"):
                self._send_json(415, {"ok": False, "msg": "仅接受 application/json 登录请求"})
                return
            try:
                length = int(self.headers.get("Content-Length") or "0")
            except ValueError:
                length = 0
            if length <= 0 or length > 2048:
                self._send_json(400, {"ok": False, "msg": "请求格式错误"})
                return
            try:
                payload = json.loads(self.rfile.read(length).decode("utf-8"))
            except Exception:
                self._send_json(400, {"ok": False, "msg": "请求格式错误"})
                return
            if not isinstance(payload, dict):
                self._send_json(400, {"ok": False, "msg": "请求格式错误"})
                return
            ip = self.headers.get("X-Real-IP") or self.client_address[0]
            status, res = STATE.verify_login(ip, payload.get("username"), payload.get("password"))
            self._send_json(status, res)
            return
        # Explicitly NO /setpass or user-management HTTP route exists
        self._send_json(404, {"ok": False, "msg": "not found"})


def write_credentials(username: str, password: str):
    validate_username(username)
    validate_password(password)
    os.makedirs(CONF_DIR, mode=0o700, exist_ok=True)
    os.chmod(CONF_DIR, 0o700)
    salt = secrets.token_hex(16)
    iterations = DEFAULT_ITERATIONS
    cfg = {
        "username": username,
        "salt": salt,
        "pass_hash": pbkdf2_hex(password, salt, iterations),
        "iterations": iterations,
        # Rotate HMAC secret on credential change -> invalidates all previously issued cookies
        "hmac_secret": secrets.token_hex(32),
    }
    tmp = CONF_PATH + ".tmp"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(cfg, f, indent=2)
            f.flush()
            os.fsync(f.fileno())
        os.chmod(tmp, 0o600)
        os.replace(tmp, CONF_PATH)
        os.chmod(CONF_PATH, 0o600)
        os.chown(CONF_PATH, 0, 0)
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)
    print("已更新超级管理员账号凭据（PBKDF2-SHA256 60万次哈希存储，所有旧会话已失效）。")


def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 else "serve"
    if cmd == "serve":
        server = ThreadingHTTPServer((HOST, PORT), Handler)
        server.daemon_threads = True
        print(f"orbit-gate auth service listening on {HOST}:{PORT}", flush=True)
        server.serve_forever()
    elif cmd == "setpass":
        print("当前账号的用户名保持不变，只重置密码（也可用 setcred-stdin 同时改用户名）。")
        with open(CONF_PATH, "r", encoding="utf-8") as f:
            cur_user = json.load(f)["username"]
        pwd = getpass.getpass("请输入新的超管密码（至少16位，不显示输入）: ")
        pwd2 = getpass.getpass("再次输入确认: ")
        if pwd != pwd2:
            raise SystemExit("两次输入不一致，未修改")
        write_credentials(cur_user, pwd)
    elif cmd == "setcred-stdin":
        raw = sys.stdin.read(4096)
        payload = json.loads(raw)
        write_credentials(str(payload.get("username") or ""), str(payload.get("password") or ""))
    else:
        raise SystemExit("用法: orbit_gate.py [serve|setpass|setcred-stdin]")


if __name__ == "__main__":
    main()
