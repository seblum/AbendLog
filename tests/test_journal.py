import http.client
import json
import secrets
import sqlite3
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
from http.server import ThreadingHTTPServer

from server import JournalHandler, list_entries, prepare, save_entry

ENTRY = {"meat": False, "sweets": True, "memes": False, "adult": False, "fluoride": True, "alcohol": False, "sport": True, "sleepMinutes": 445, "waterBand": 2, "coffeeCups": 3, "version": 0}
WINDOW = "/entries?from=2024-02-01&to=2024-03-01"


class SilentHandler(JournalHandler):
    def log_message(self, *args):
        pass


class LocalJournalTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        database = Path(folder.name) / "journal.sqlite3"
        with closing(sqlite3.connect(database)) as db:
            prepare(db)
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), SilentHandler)
        self.server.database = database
        worker = threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": .025}, daemon=True)
        worker.start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(worker.join)
        self.addCleanup(self.server.shutdown)
        self.credentials = {"username": "seblum", "password": secrets.token_urlsafe(24)}
        self.cookie = ""

    def request(self, method, path, body=None, headers=None):
        request_headers = {"Content-Type": "application/json", "Cookie": self.cookie, **(headers or {})}
        with closing(http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=5)) as client:
            client.request(method, path, json.dumps(body) if body is not None else None, request_headers)
            response = client.getresponse()
            return response.status, json.loads(response.read()), response.getheader("Set-Cookie")

    def setup_login(self):
        status, _, cookie = self.request("POST", "/auth/setup", self.credentials)
        self.assertEqual(status, 200)
        self.assertIn("HttpOnly", cookie)
        self.cookie = cookie.split(";", 1)[0]

    def test_owner_setup_session_logout_and_sign_in_again(self):
        self.assertTrue(self.request("GET", "/auth/session")[1]["needsSetup"])
        self.assertEqual(self.request("GET", WINDOW)[0], 401)
        self.assertEqual(self.request("PUT", "/entries/2024-02-29", ENTRY)[0], 401)
        self.setup_login()
        self.assertEqual(self.request("POST", "/auth/setup", self.credentials)[0], 409)
        self.assertEqual(self.request("GET", "/auth/session")[1], {"username": "seblum", "needsSetup": False})
        self.assertEqual(self.request("POST", "/auth/logout", {})[0], 200)
        self.assertEqual(self.request("GET", WINDOW)[0], 401)
        self.assertEqual(self.request("POST", "/auth/login", {**self.credentials, "password": "incorrect"})[0], 401)
        self.assertEqual(self.request("POST", "/auth/login", self.credentials)[0], 200)

    def test_one_entry_per_calendar_day_with_atomic_edits_and_date_ranges(self):
        self.setup_login()
        day = "/entries/2024-02-29"
        with ThreadPoolExecutor(max_workers=2) as pool:
            statuses = sorted(pool.map(lambda _: self.request("PUT", day, ENTRY)[0], range(2)))
        self.assertEqual(statuses, [200, 409])
        self.assertEqual(self.request("PUT", day, {**ENTRY, "sleepMinutes": 0, "waterBand": 0, "version": 1})[1]["version"], 2)
        self.assertEqual(self.request("PUT", day, {**ENTRY, "version": 1})[0], 409)
        self.request("PUT", "/entries/2024-02-05", ENTRY)
        self.request("PUT", "/entries/2024-03-02", ENTRY)
        history = self.request("GET", WINDOW)[1]["entries"]
        self.assertEqual([e["date"] for e in history], ["2024-02-05", "2024-02-29"])
        self.assertEqual(history[-1], {**ENTRY, "date": "2024-02-29", "version": 2, "sleepMinutes": 0, "waterBand": 0})

    def test_calendar_boundaries_values_and_origin(self):
        self.setup_login()
        self.assertEqual(self.request("PUT", "/entries/2025-02-29", ENTRY)[0], 400)
        for field, value in (("alcohol", 0), ("sport", 1), ("waterBand", True), ("waterBand", 5), ("coffeeCups", 31), ("sleepMinutes", 1441)):
            self.assertEqual(self.request("PUT", "/entries/2024-02-29", {**ENTRY, field: value})[0], 400)
        self.assertEqual(self.request("GET", "/entries?from=2023-01-01&to=2025-01-01")[0], 400)
        self.assertEqual(self.request("PUT", "/entries/2024-02-29", ENTRY, {"Origin": "https://another.example"})[0], 403)
        self.assertEqual(self.request("GET", WINDOW)[1]["entries"], [])

    def test_single_habits_are_saved_without_touching_the_others(self):
        self.setup_login()
        day = "/entries/2024-02-29"
        first = {"date": "2024-02-29", "coffeeCups": 1, "version": 1}
        self.assertEqual(self.request("PUT", day, {"coffeeCups": 1, "version": 0})[:2], (200, first))
        self.assertEqual(self.request("PUT", day, {"sweets": False, "version": 1})[:2], (200, {**first, "sweets": False, "version": 2}))
        self.assertEqual(self.request("PUT", day, {"coffeeCups": 0, "version": 2})[:2], (200, {**first, "coffeeCups": 0, "sweets": False, "version": 3}))
        self.assertEqual(self.request("PUT", day, {"coffeeCups": 4, "version": 2})[0], 409)
        self.assertEqual(self.request("PUT", day, {"coffeeCups": None, "version": 3})[:2], (200, {"date": "2024-02-29", "sweets": False, "version": 4}))
        self.assertEqual(self.request("PUT", day, {"version": 3})[0], 400)

    def test_older_journal_keeps_its_entries_and_accepts_single_habits(self):
        with closing(sqlite3.connect(":memory:")) as db:
            db.row_factory = sqlite3.Row
            db.execute("""CREATE TABLE entries (username TEXT NOT NULL, date TEXT NOT NULL, sleepMinutes INTEGER NOT NULL,
                waterBand INTEGER NOT NULL, meat INTEGER NOT NULL, alcohol INTEGER NOT NULL, sport INTEGER NOT NULL,
                version INTEGER NOT NULL, PRIMARY KEY (username, date))""")
            db.execute("INSERT INTO entries VALUES ('seblum','2024-02-28',400,1,0,0,1,1)")
            prepare(db)
            prepare(db)
            window = {"from": "2024-02-01", "to": "2024-02-29"}
            old = {"date": "2024-02-28", "sleepMinutes": 400, "waterBand": 1, "meat": False, "alcohol": False, "sport": True, "version": 1}
            self.assertEqual(list_entries(db, "seblum", window)["entries"], [old])
            save_entry(db, "seblum", "2024-02-28", {"coffeeCups": 2, "version": 1})
            save_entry(db, "seblum", "2024-02-29", {"sweets": True, "version": 0})
            self.assertEqual(list_entries(db, "seblum", window)["entries"],
                             [{**old, "coffeeCups": 2, "version": 2}, {"date": "2024-02-29", "sweets": True, "version": 1}])
