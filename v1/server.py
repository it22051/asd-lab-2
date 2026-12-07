import re
import sqlite3
from collections import defaultdict
from contextlib import closing
from datetime import date
from pathlib import Path
from uuid import uuid4

from flask import Flask, jsonify, request, send_from_directory

DIRECTORY = Path(__file__).resolve().parent
DATABASE = DIRECTORY / "bookings.db"
ROOMS = {"Α1": 4, "Β1": 8, "C1": 6}
REQUIRED_TEXT = {
    "first_name": "όνομα",
    "last_name": "επώνυμο",
    "student_id": "αριθμός μητρώου",
    "purpose": "σκοπός",
}

app = Flask(__name__, static_folder=None)


def connect():
    db = sqlite3.connect(DATABASE)
    db.row_factory = sqlite3.Row
    return db


def init_db():
    with closing(connect()) as db, db:
        db.execute("""
            CREATE TABLE IF NOT EXISTS bookings (
                code TEXT PRIMARY KEY NOT NULL,
                room TEXT NOT NULL,
                date TEXT NOT NULL,
                start TEXT NOT NULL,
                end TEXT NOT NULL,
                people INTEGER NOT NULL CHECK (people > 0),
                first_name TEXT NOT NULL,
                last_name TEXT NOT NULL,
                student_id TEXT NOT NULL,
                purpose TEXT NOT NULL
            )
        """)


def parse_period(data):
    day, start, end = (data.get(key) for key in ("date", "start", "end"))
    if not isinstance(day, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", day):
        raise ValueError("Η ημερομηνία πρέπει να έχει μορφή YYYY-MM-DD.")
    try:
        date.fromisoformat(day)
    except ValueError:
        raise ValueError("Η ημερομηνία δεν είναι έγκυρη.") from None

    for time in (start, end):
        if not isinstance(time, str) or not re.fullmatch(r"(?:[01][0-9]|2[0-3]):[0-5][0-9]", time):
            raise ValueError("Οι ώρες πρέπει να είναι έγκυρες και να έχουν μορφή HH:MM.")
    if end <= start:
        raise ValueError("Η ώρα λήξης πρέπει να είναι μετά την ώρα έναρξης.")
    return day, start, end


def available_seats(db, day, start, end):
    rows = db.execute("""
        SELECT room, start, end, people
        FROM bookings
        WHERE date = ? AND start < ? AND end > ?
    """, (day, end, start))

    events = defaultdict(lambda: defaultdict(int))
    for booking in rows:
        room_events = events[booking["room"]]
        room_events[max(start, booking["start"])] += booking["people"]
        room_events[min(end, booking["end"])] -= booking["people"]

    seats = {}
    for room, capacity in ROOMS.items():
        occupied = peak = 0
        for time in sorted(events[room]):
            occupied += events[room][time]
            peak = max(peak, occupied)
        seats[room] = capacity - peak
    return seats


@app.get("/")
@app.get("/index.html")
def index():
    return send_from_directory(DIRECTORY, "index.html")


@app.get("/kratisi.html")
def booking_page():
    return send_from_directory(DIRECTORY, "kratisi.html")


@app.get("/style.css")
def stylesheet():
    return send_from_directory(DIRECTORY, "style.css")


@app.get("/app.js")
def javascript():
    return send_from_directory(DIRECTORY, "app.js")


@app.get("/api/rooms")
def list_rooms():
    try:
        period = parse_period(request.args)
        people_text = request.args.get("people", "")
        if not re.fullmatch(r"[0-9]+", people_text):
            raise ValueError("Ο αριθμός ατόμων πρέπει να είναι θετικός ακέραιος.")
        people_text = people_text.lstrip("0")
        if not people_text:
            raise ValueError("Ο αριθμός ατόμων πρέπει να είναι θετικός ακέραιος.")
        max_capacity = max(ROOMS.values())
        # Groups with more digits than the largest capacity cannot fit.
        people = int(people_text) if len(people_text) <= len(str(max_capacity)) else max_capacity + 1
    except ValueError as error:
        return jsonify(error=str(error)), 400

    with closing(connect()) as db:
        seats = available_seats(db, *period)
    return jsonify([
        dict(id=room, capacity=capacity, available_seats=seats[room], free=seats[room] >= people)
        for room, capacity in ROOMS.items()
    ])


@app.get("/api/bookings")
def list_bookings():
    with closing(connect()) as db:
        rows = db.execute("""
            SELECT room, date, start, end, people
            FROM bookings
            ORDER BY date, start, end, room
        """)
        return jsonify([dict(row) for row in rows])


@app.post("/api/bookings")
def create_booking():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify(error="Τα στοιχεία της κράτησης πρέπει να είναι αντικείμενο JSON."), 400

    try:
        room = data.get("room")
        if not isinstance(room, str) or room not in ROOMS:
            raise ValueError("Η αίθουσα δεν υπάρχει.")
        period = parse_period(data)
        people = data.get("people")
        if type(people) is not int or people <= 0:
            raise ValueError("Ο αριθμός ατόμων πρέπει να είναι θετικός ακέραιος.")
        details = []
        for field, label in REQUIRED_TEXT.items():
            value = data.get(field)
            if not isinstance(value, str) or not value.strip():
                raise ValueError(f"Συμπλήρωσε το πεδίο «{label}».")
            details.append(value.strip())
    except ValueError as error:
        return jsonify(error=str(error)), 400

    with closing(connect()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        if available_seats(db, *period)[room] < people:
            return jsonify(error="Δεν επαρκούν οι θέσεις για όλο το ζητούμενο διάστημα."), 409
        code = uuid4().hex
        db.execute("""
            INSERT INTO bookings (
                code, room, date, start, end, people, first_name, last_name, student_id, purpose
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (code, room, *period, people, *details))
    return jsonify(code=code), 201


init_db()

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=8000)
