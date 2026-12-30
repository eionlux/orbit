#!/usr/bin/env python3
"""
Orbit numeric passcode gate (stdlib only).

- Binds ONLY to 127.0.0.1:8765; reachable externally exclusively via nginx locations.
- Passcode is stored ONLY as PBKDF2-HMAC-SHA256 (200,000 iterations, random 16B salt).
- Session token: "<exp>.<nonce>.<hmac-sha256(secret, exp.nonce)>" in an HttpOnly/Secure/SameSite=Strict cookie.
- Anti-bruteforce: per-IP 5 failures within 5 min -> 15 min lockout; nginx limit_req on top.
- Logout revokes the specific token server-side (in-memory revocation set).
- CLI:
    python3 orbit_gate.py setpass          # interactive prompt (no shell history)
    python3 orbit_gate.py setpass 123456   # direct argument
    python3 orbit_gate.py serve            # run HTTP service
"""
import getpass
import hashlib
import hmac
import json
import os
import re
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
DEFAULT_ITERATIONS = 200000
SESSION_DAYS = 7
MAX_FAILURES = 5
FAIL_WINDOW = 300
LOCK_SECONDS = 900
PIN_RE = re.compile(r"^\d{4,16}$")


def pbkdf2_hex(pin: str, salt_hex: str, iterations: int) -> str:
    return hashlib.pbkdf2_hmac(
        "sha256", pin.encode("utf-8"), bytes.fromhex(salt_hex), iterations
    ).hex()


class GateState:
    def __init__(self):
        self.lock = threading.Lock()
        self.verify_sem = threading.BoundedSemaphore(4)
        self.cfg = None
        self.cfg_mtime = -1
        self.secret = b""
        self.failures = {}   # ip -> list[float]
        self.locked_until = {}  # ip -> float
        self.revoked = {}    # token -> exp_ts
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
        # Passcode changed: clear stale IP lockouts so owner isn't locked out after reset
        self.failures.clear()
        self.locked_until.clear()

    def make_token(self) -> tuple[str, int]:
        exp = int(time.time()) + SESSION_DAYS * 86400
        nonce = secrets.token_hex(16)
        body = f"{exp}.{nonce}"
        sig = hmac.new(self.secret, body.encode(), hashlib.sha256).hexdigest()
        return f"{body}.{sig}", exp

    def check_token(self, token: str | None) -> tuple[bool, int]:
        self.load_cfg()
        if not token:
            return False, 0
        parts = token.split(".")
        if len(parts) != 3:
            return False, 0
        exp_s, nonce, sig = parts
        if not exp_s.isdigit():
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

    def verify_pin(self, ip: str, pin: str) -> tuple[int, dict]:
        self.load_cfg()
        now = time.time()

        if not self.verify_sem.acquire(blocking=False):
            return 429, {"ok": False, "busy": True, "retryAfter": 3, "msg": "验证请求繁忙，请 3 秒后再试"}
        try:
            with self.lock:
                until = self.locked_until.get(ip, 0)
                if until > now:
                    rem = int(until - now) + 1
                    return 429, {"ok": False, "locked": True, "retryAfter": rem, "msg": f"输错次数过多，已临时锁定，请 {max(1, rem // 60)} 分钟后再试"}

            if not isinstance(pin, str) or not PIN_RE.match(pin):
                return 400, {"ok": False, "msg": "口令须为 4–16 位纯数字"}

            expected = self.cfg["pin_hash"]
            salt = self.cfg["salt"]
            iters = int(self.cfg.get("iterations", DEFAULT_ITERATIONS))
            ok = hmac.compare_digest(pbkdf2_hex(pin, salt, iters), expected)
            if ok:
                with self.lock:
                    self.failures.pop(ip, None)
                    self.locked_until.pop(ip, None)
                token, exp = self.make_token()
                cookie = f"{COOKIE_NAME}={token}; Path=/; Max-Age={SESSION_DAYS * 86400}; HttpOnly; Secure; SameSite=Strict"
                return 200, {"ok": True, "expiresAt": exp, "_set_cookie": cookie}

            # Failure path
            time.sleep(0.35)
            with self.lock:
                arr = [t for t in self.failures.get(ip, []) if now - t < FAIL_WINDOW]
                arr.append(now)
                self.failures[ip] = arr
                remaining = MAX_FAILURES - len(arr)
                if remaining <= 0:
                    self.locked_until[ip] = now + LOCK_SECONDS
                    self.failures[ip] = []
                    return 429, {"ok": False, "locked": True, "retryAfter": LOCK_SECONDS, "msg": f"连续输错 {MAX_FAILURES} 次，已锁定 15 分钟"}
                return 401, {"ok": False, "remaining": remaining, "msg": f"口令错误，还可尝试 {remaining} 次"}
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
    server_version = "OrbitGate/1.0"
    sys_version = ""

    def log_message(self, fmt, *args):
        # Never write access logs from this internal service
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

    def do_GET(self):
        path = urlparse(self.path).path
        token = extract_cookie(self.headers.get("Cookie"), COOKIE_NAME)
        if path == "/health":
            self._send_json(200, {"ok": True})
            return
        if path in ("/check", "/status"):
            ok, exp = STATE.check_token(token)
            if path == "/check":
                # Subrequest for nginx auth_request: status code only
                body = b""
                self.send_response(200 if ok else 401)
                self.send_header("Content-Length", "0")
                if ok:
                    # Sliding renewal header consumed by auth_request_set if needed
                    self.send_header("X-Gate-Expires", str(exp))
                self.end_headers()
            else:
                if ok:
                    fresh, _ = STATE.make_token()
                    # Renew session cookie on status check (sliding session)
                    cookie = f"{COOKIE_NAME}={fresh}; Path=/; Max-Age={SESSION_DAYS * 86400}; HttpOnly; Secure; SameSite=Strict"
                    self._send_json(200, {"ok": True, "unlocked": True, "expiresAt": exp}, extra_cookie=cookie)
                else:
                    self._send_json(200, {"ok": True, "unlocked": False})
            return
        self._send_json(404, {"ok": False, "msg": "not found"})

    def do_POST(self):
        path = urlparse(self.path).path
        token = extract_cookie(self.headers.get("Cookie"), COOKIE_NAME)
        if path == "/logout":
            STATE.revoke(token)
            cookie = f"{COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict"
            self._send_json(200, {"ok": True}, extra_cookie=cookie)
            return
        if path == "/verify":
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
            ip = self.headers.get("X-Real-IP") or self.client_address[0]
            status, res = STATE.verify_pin(ip, payload.get("pin"))
            self._send_json(status, res)
            return
        self._send_json(404, {"ok": False, "msg": "not found"})


def set_passcode(pin: str):
    if not PIN_RE.match(pin or ""):
        raise SystemExit("错误：口令必须是 4–16 位纯数字")
    os.makedirs(CONF_DIR, mode=0o700, exist_ok=True)
    os.chmod(CONF_DIR, 0o700)
    cfg = {}
    if os.path.exists(CONF_PATH):
        try:
            with open(CONF_PATH, "r", encoding="utf-8") as f:
                cfg = json.load(f)
        except Exception:
            cfg = {}
    salt = secrets.token_hex(16)  # fresh salt on every passcode change
    iterations = DEFAULT_ITERATIONS
    cfg.update({
        "salt": salt,
        "pin_hash": pbkdf2_hex(pin, salt, iterations),
        "iterations": iterations,
        "hmac_secret": cfg.get("hmac_secret") or secrets.token_hex(32),
    })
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
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)
    print("已更新访问口令（仅存储 PBKDF2-SHA256 哈希，未保存明文）。下次登录新口令立即生效。")


def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 else "serve"
    if cmd == "serve":
        server = ThreadingHTTPServer((HOST, PORT), Handler)
        server.daemon_threads = True
        print(f"orbit-gate listening on {HOST}:{PORT}", flush=True)
        server.serve_forever()
    elif cmd == "setpass":
        if len(sys.argv) >= 3:
            pin = sys.argv[2].strip()
        else:
            pin = getpass.getpass("请输入新的数字口令（4–16位，不显示输入）: ").strip()
            pin2 = getpass.getpass("再次输入确认: ").strip()
            if pin != pin2:
                raise SystemExit("两次输入不一致，未修改")
        set_passcode(pin)
    else:
        raise SystemExit("用法: orbit_gate.py [serve|setpass [数字口令]]")


if __name__ == "__main__":
    main()
