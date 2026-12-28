"""The check-in contract for the local server. Keep in sync with abendlog-backend/api in iac-aws-cloud."""

import json
import re
from datetime import date


class Problem(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def calendar_day(value):
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        raise Problem(400, "Choose a calendar date.")
    try:
        return date.fromisoformat(value)
    except ValueError as exc:
        raise Problem(400, "Choose a valid calendar date.") from exc


def date_range(params):
    start = calendar_day(params.get("from"))
    end = calendar_day(params.get("to"))
    if not 0 <= (end - start).days <= 365:
        raise Problem(400, "Choose a range of up to 366 days.")
    return start.isoformat(), end.isoformat()


YES_NO = ("meat", "sweets", "alcohol", "sport", "memes", "adult", "fluoride")


def check_entry(day, body):
    """Return the habits to save. Left out, a habit keeps its saved value. None removes the value."""
    calendar_day(day)
    if not isinstance(body, dict):
        raise Problem(400, "Enter at least one habit.")
    entry = {}
    for field in YES_NO:
        if field in body:
            if body[field] is not None and type(body[field]) is not bool:
                raise Problem(400, f"Choose yes or no for {field}.")
            entry[field] = body[field]
    for field, maximum, message in (
        ("sleepMinutes", 1440, "Enter between 0 and 24 hours of sleep."),
        ("waterBand", 4, "Choose a water range."),
        ("coffeeCups", 30, "Enter between 0 and 30 cups of coffee."),
    ):
        if field in body:
            entry[field] = None if body[field] is None else whole_number(body[field], maximum, message)
    if not entry:
        raise Problem(400, "Enter at least one habit.")
    return entry, whole_number(body.get("version"), 2**31 - 1, "Reload the entry before saving.")


def whole_number(value, maximum, message):
    if type(value) is not int or not 0 <= value <= maximum:
        raise Problem(400, message)
    return value


def read_json(raw):
    if len(raw) > 8192:
        raise Problem(413, "This request is too large.")
    try:
        value = json.loads(raw)
    except (ValueError, UnicodeError, RecursionError) as exc:
        raise Problem(400, "Send a JSON object.") from exc
    if not isinstance(value, dict):
        raise Problem(400, "Send a JSON object.")
    return value


def conflict():
    return Problem(409, "This date was saved in another session. Reload the entry before editing it again.")
