#!/usr/bin/env python3
"""Loopback-only AbendLog server with a single local account and SQLite storage."""

import argparse
import getpass
import hashlib
import hmac
import json
import mimetypes
import os
import secrets
import sqlite3
import time
from contextlib import closing
from http.cookies import CookieError, SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qsl, unquote, urlsplit

from model import YES_NO, Problem, check_entry, conflict, date_range, read_json

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT / "web"
ACCOUNT = "seblum"
SESSION_SECONDS = 30 * 24 * 3600
COOKIE = "abendlog_session"
SCHEMA = """
CREATE TABLE IF NOT EXISTS account (
    username TEXT PRIMARY KEY, salt BLOB NOT NULL, digest BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
    digest TEXT PRIMARY KEY, username TEXT NOT NULL, expires INTEGER NOT NULL
);
"""
HABITS = ("sleepMinutes", "waterBand", "coffeeCups", "meat", "sweets", "alcohol", "sport", "memes", "adult", "fluoride")
ENTRIES = f"""
CREATE TABLE entries (
    username TEXT NOT NULL, date TEXT NOT NULL, {", ".join(name + " INTEGER" for name in HABITS)},
    version INTEGER NOT NULL, PRIMARY KEY (username, date)
)
"""


def prepare(db):
    db.executescript(SCHEMA)
    columns = {row[1]: row[3] for row in db.execute("PRAGMA table_info(entries)")}
    if not columns:
        db.execute(ENTRIES)
    elif any(columns.get(name, 1) for name in HABITS):
        # Older journals lack some habits or require all of them. Copy them into the current table.
        shared = ",".join(["username", "date", *(name for name in HABITS if name in columns), "version"])
        db.execute("ALTER TABLE entries RENAME TO entries_before")
        db.execute(ENTRIES)
        db.execute(f"INSERT INTO entries ({shared}) SELECT {shared} FROM entries_before")
        db.execute("DROP TABLE entries_before")
    db.commit()


def password_digest(password, salt):
    return hashlib.scrypt(password.encode(), salt=salt, n=32768, r=8, p=1, maxmem=64*1024*1024, dklen=32)


def new_credentials(password):
    if not isinstance(password, str) or not 12 <= len(password) <= 256:
        raise Problem(400, "Use a password of 12 to 256 characters.")
    salt = secrets.token_bytes(16)
    return salt, password_digest(password, salt)


def session_digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def session_cookie(token, lifetime):
    return f"{COOKIE}={token}; Path=/; HttpOnly; SameSite=Strict; Max-Age={lifetime}"


def session_user(db, digest):
    row = db.execute("SELECT username FROM sessions WHERE digest=? AND expires>?", (digest, int(time.time()))).fetchone()
    return row["username"] if row else None


def authenticate(db, path, body):
    db.execute("BEGIN IMMEDIATE")
    row = db.execute("SELECT * FROM account WHERE username=?", (ACCOUNT,)).fetchone()
    password = body.get("password")
    if body.get("username") != ACCOUNT:
        raise Problem(401, "Check your username and password.")
    if path == "/auth/setup":
        if row:
            raise Problem(409, "Your journal already has a password. Sign in to open it.")
        salt, digest = new_credentials(password)
        db.execute("INSERT INTO account VALUES (?,?,?)", (ACCOUNT, salt, digest))
    elif not row or not isinstance(password, str) or len(password) > 256 or not hmac.compare_digest(
        row["digest"], password_digest(password, row["salt"])
    ):
        raise Problem(401, "Check your username and password.")
    token = secrets.token_urlsafe(32)
    now = int(time.time())
    db.execute("DELETE FROM sessions WHERE expires<=?", (now,))
    db.execute("INSERT INTO sessions VALUES (?,?,?)", (session_digest(token), ACCOUNT, now + SESSION_SECONDS))
    return {"username": ACCOUNT}, {"Set-Cookie": session_cookie(token, SESSION_SECONDS)}


def public_entry(row):
    entry = {"date": row["date"], "version": row["version"]}
    for name in HABITS:
        if row[name] is not None:
            entry[name] = bool(row[name]) if name in YES_NO else row[name]
    return entry


def list_entries(db, user, params):
    start, end = date_range(params)
    rows = db.execute("SELECT * FROM entries WHERE username=? AND date BETWEEN ? AND ? ORDER BY date", (user, start, end))
    return {"entries": [public_entry(row) for row in rows]}


def save_entry(db, user, day, body):
    habits, expected = check_entry(day, body)
    names = list(habits)  # Checked names only, so they are safe to use in SQL.
    if expected == 0:
        result = db.execute(
            f"INSERT INTO entries (username,date,version,{','.join(names)}) VALUES (?,?,1{',?' * len(names)}) ON CONFLICT DO NOTHING",
            (user, day, *habits.values()))
    else:
        result = db.execute(
            f"UPDATE entries SET version=version+1,{','.join(name + '=?' for name in names)} WHERE username=? AND date=? AND version=?",
            (*habits.values(), user, day, expected))
    if result.rowcount != 1:
        raise conflict()
    return public_entry(db.execute("SELECT * FROM entries WHERE username=? AND date=?", (user, day)).fetchone())


class JournalHandler(BaseHTTPRequestHandler):
    def respond(self, status, data, content_type="application/json", headers=None):
        body = json.dumps(data).encode() if content_type == "application/json" else data
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Frame-Options", "DENY")
        for key, value in (headers or {}).items():
            self.send_header(key, value)
        self.end_headers()
        self.wfile.write(body)

    def json_body(self):
        if self.headers.get_content_type() != "application/json":
            raise Problem(415, "Send JSON with this request.")
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError as exc:
            raise Problem(400, "Invalid request length.") from exc
        if not 0 <= length <= 8192:
            raise Problem(413, "This request is too large.")
        return read_json(self.rfile.read(length))

    def dispatch(self):
        host = self.headers.get("Host", "")
        port = self.server.server_port
        if host not in {f"127.0.0.1:{port}", f"localhost:{port}"}:
            raise Problem(403, "Use the local journal address.")
        if self.command != "GET" and self.headers.get("Origin", f"http://{host}") != f"http://{host}":
            raise Problem(403, "Open AbendLog to change your journal.")
        url = urlsplit(self.path)
        path = unquote(url.path)
        if self.command == "GET" and path == "/config.json":
            return self.respond(200, {"mode": "local"})
        if not path.startswith(("/auth/", "/entries")):
            asset = (PUBLIC / (path.lstrip("/") or "index.html")).resolve()
            if self.command != "GET" or PUBLIC not in asset.parents or not asset.is_file():
                raise Problem(404, "Page not found.")
            return self.respond(200, asset.read_bytes(), mimetypes.guess_type(asset.name)[0] or "application/octet-stream")
        cookie = SimpleCookie()
        try:
            cookie.load(self.headers.get("Cookie", ""))
        except CookieError:
            pass
        token = cookie[COOKIE].value if COOKIE in cookie else ""
        digest = session_digest(token)
        headers = {}
        with closing(sqlite3.connect(self.server.database, timeout=8)) as db, db:
            db.row_factory = sqlite3.Row
            user = session_user(db, digest)
            if self.command == "GET" and path == "/auth/session":
                data = {"username": user, "needsSetup": db.execute("SELECT 1 FROM account").fetchone() is None}
            elif self.command == "POST" and path in ("/auth/setup", "/auth/login"):
                data, headers = authenticate(db, path, self.json_body())
            elif self.command == "POST" and path == "/auth/logout":
                self.json_body()
                db.execute("DELETE FROM sessions WHERE digest=?", (digest,))
                data, headers = {}, {"Set-Cookie": session_cookie("", 0)}
            elif not user:
                raise Problem(401, "Sign in to open your journal.")
            elif self.command == "GET" and path == "/entries":
                data = list_entries(db, user, dict(parse_qsl(url.query)))
            elif self.command == "PUT" and path.startswith("/entries/"):
                data = save_entry(db, user, path.removeprefix("/entries/"), self.json_body())
            else:
                raise Problem(404, "Unknown route.")
        self.respond(200, data, headers=headers)

    def handle_request(self):
        try:
            self.dispatch()
        except Problem as exc:
            self.respond(exc.status, {"error": str(exc)})
        except sqlite3.Error:
            self.respond(503, {"error": "The journal database is unavailable. Try saving again."})
        except (BrokenPipeError, ConnectionResetError):
            pass

    do_GET = do_POST = do_PUT = handle_request


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8741)
    parser.add_argument("--database", type=Path, default=ROOT / ".abendlog" / "journal.sqlite3")
    parser.add_argument("--reset-password", action="store_true", help="Change the local password and sign out existing sessions.")
    args = parser.parse_args()
    os.umask(0o077)
    args.database.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(args.database)) as db, db:
        prepare(db)
        if args.reset_password:
            if not db.execute("SELECT 1 FROM account").fetchone():
                parser.exit(1, "Open the website to create your journal first.\n")
            password = getpass.getpass("New AbendLog password: ")
            if password != getpass.getpass("Confirm new password: "):
                parser.exit(1, "The passwords did not match.\n")
            try:
                salt, digest = new_credentials(password)
            except Problem as exc:
                parser.exit(1, str(exc) + "\n")
            db.execute("UPDATE account SET salt=?,digest=? WHERE username=?", (salt, digest, ACCOUNT))
            db.execute("DELETE FROM sessions")
            print("Local password updated.")
            return
    with ThreadingHTTPServer(("127.0.0.1", args.port), JournalHandler) as server:
        server.database = args.database
        print(f"AbendLog is running at http://127.0.0.1:{server.server_port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
