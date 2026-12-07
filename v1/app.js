"use strict";

const rooms = [
  { id: "Α1", capacity: 4 },
  { id: "Β1", capacity: 8 },
  { id: "C1", capacity: 6 }
];

const sampleBookings = [
  { room: "Β1", start: "12:00", end: "13:00", people: 3 }
];

const storageKey = "library-bookings-v1";

function availableSeats(room, period, bookings) {
  const events = new Map([[period.start, 0]]);
  for (const booking of bookings) {
    if (booking.room !== room.id || (booking.date && booking.date !== period.date)) {
      continue;
    }

    const start = booking.start > period.start ? booking.start : period.start;
    const end = booking.end < period.end ? booking.end : period.end;
    if (start >= end) continue;

    events.set(start, (events.get(start) ?? 0) + booking.people);
    events.set(end, (events.get(end) ?? 0) - booking.people);
  }

  let occupied = 0;
  let peak = 0;
  for (const [time, change] of [...events].sort()) {
    if (time >= period.end) break;
    occupied += change;
    peak = Math.max(peak, occupied);
  }
  return room.capacity - peak;
}

function savedBookings() {
  return JSON.parse(sessionStorage.getItem(storageKey) ?? "[]");
}

function periodFrom(params) {
  const date = params.get("date") ?? "";
  const start = params.get("start") ?? "";
  const end = params.get("end") ?? "";
  const people = params.get("people") ?? "";
  const parsedDate = new Date(date);
  const validTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith("0000") ||
      Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date ||
      !validTime.test(start) || !validTime.test(end) || end <= start ||
      !/^[1-8]$/.test(people)) {
    return null;
  }
  return { date, start, end, people: Number(people) };
}

function showError(field, message) {
  const id = field.id + "-error";
  let error = document.getElementById(id);
  if (!error) {
    error = document.createElement("p");
    error.id = id;
    error.className = "error";
    error.setAttribute("aria-live", "polite");
    field.after(error);
  }
  error.textContent = message;
  if (message) {
    field.setAttribute("aria-invalid", "true");
    field.setAttribute("aria-describedby", id);
  } else {
    field.removeAttribute("aria-invalid");
    field.removeAttribute("aria-describedby");
  }
}

function fieldError(field) {
  if (field.validity.badInput) return "Εισαγάγετε έγκυρη τιμή.";
  if (!field.value.trim()) return "Συμπληρώστε αυτό το πεδίο.";
  if (!field.validity.valid) return "Εισαγάγετε ακέραιο αριθμό από 1 έως 8.";
  return "";
}

function validate(form, extraError) {
  let firstInvalid;
  for (const field of form.querySelectorAll("input")) {
    const message = fieldError(field) || extraError(field);
    showError(field, message);
    if (message && !firstInvalid) firstInvalid = field;
  }
  firstInvalid?.focus();
  return !firstInvalid;
}

function initSearch(form, params) {
  const { date, start, end, people } = form.elements;
  const title = document.getElementById("results-title");
  const status = document.getElementById("search-status");
  const results = document.getElementById("results");

  function search() {
    title.hidden = true;
    results.hidden = true;
    results.replaceChildren();
    status.textContent = "";
    if (!validate(form, field => {
      if (field === end && start.value && end.value <= start.value) {
        return "Η ώρα λήξης πρέπει να είναι μετά την ώρα έναρξης.";
      }
      return "";
    })) return;

    const period = { date: date.value, start: start.value, end: end.value, people: people.valueAsNumber };
    let bookings;
    try {
      bookings = [...sampleBookings, ...savedBookings()];
    } catch {
      status.textContent = "Η τοπική αποθήκευση κρατήσεων δεν είναι διαθέσιμη.";
      return;
    }

    for (const room of rooms) {
      const seats = availableSeats(room, period, bookings);
      if (seats < period.people) continue;

      const item = document.createElement("li");
      const label = document.createElement("p");
      label.textContent = `${room.id} · ${seats} από ${room.capacity} θέσεις διαθέσιμες`;
      const link = document.createElement("a");
      link.className = "booking-link";
      link.textContent = "Κράτηση";
      link.setAttribute("aria-label", `Κράτηση στην αίθουσα ${room.id}`);
      link.href = "kratisi.html?" + new URLSearchParams({ ...period, room: room.id });
      item.append(label, link);
      results.append(item);
    }

    const count = results.childElementCount;
    title.hidden = false;
    results.hidden = !count;
    status.textContent = count
      ? (count === 1 ? "Βρέθηκε 1 αίθουσα." : `Βρέθηκαν ${count} αίθουσες.`)
      : "Καμία αίθουσα δεν χωρά την ομάδα σε όλο το διάστημα. Αλλάξτε τα κριτήρια και δοκιμάστε ξανά.";
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    search();
  });
  form.addEventListener("input", event => {
    showError(event.target, "");
    if (event.target === start) showError(end, "");
    title.hidden = true;
    results.hidden = true;
    status.textContent = "";
  });

  form.hidden = false;
  const period = periodFrom(params);
  if (period) {
    for (const field of [date, start, end, people]) field.value = period[field.id];
    search();
  }

  window.addEventListener("pageshow", event => {
    if (event.persisted && !title.hidden) search();
  });
}

function initBooking(form, params) {
  const room = rooms.find(option => option.id === params.get("room"));
  const period = periodFrom(params);
  const selection = document.getElementById("selection");
  const error = document.getElementById("booking-error");
  const confirmation = document.getElementById("confirmation");

  if (!room || !period) {
    error.textContent = "Επιστρέψτε στην αναζήτηση και επιλέξτε διαθέσιμη αίθουσα.";
    return;
  }

  const { people } = form.elements;
  const date = period.date.split("-").reverse().join("/");
  const summary = `Αίθουσα ${room.id} · ${date} · ${period.start}–${period.end}`;
  selection.textContent = summary;
  people.value = period.people;
  document.getElementById("back").href = "index.html?" + new URLSearchParams(period);

  function capacityError(bookings) {
    const seats = availableSeats(room, period, [...sampleBookings, ...bookings]);
    return people.valueAsNumber > seats
      ? `Διαθέσιμες θέσεις για όλο το διάστημα: ${seats}. Αλλάξτε τον αριθμό ατόμων ή επιστρέψτε στην αναζήτηση.`
      : "";
  }

  function showStorageError() {
    error.textContent = "Η τοπική αποθήκευση κρατήσεων δεν είναι διαθέσιμη. Η κράτηση δεν ολοκληρώθηκε.";
  }

  form.addEventListener("input", event => {
    error.textContent = "";
    if (event.target !== people) {
      showError(event.target, "");
      return;
    }
    try {
      showError(people, fieldError(people) || capacityError(savedBookings()));
    } catch {
      showStorageError();
    }
  });

  form.addEventListener("submit", event => {
    event.preventDefault();
    error.textContent = "";
    try {
      const bookings = savedBookings();
      if (!validate(form, field => field === people ? capacityError(bookings) : "")) return;
      const booking = { ...period, room: room.id, people: people.valueAsNumber };
      sessionStorage.setItem(storageKey, JSON.stringify([...bookings, booking]));

      const heading = document.createElement("h2");
      heading.tabIndex = -1;
      heading.textContent = "Η δοκιμαστική κράτηση επιβεβαιώθηκε";
      const details = document.createElement("p");
      const group = booking.people === 1 ? "1 άτομο" : `${booking.people} άτομα`;
      details.textContent = `${summary} · ${group}`;
      form.reset();
      form.hidden = true;
      confirmation.append(heading, details);
      heading.focus();
    } catch {
      showStorageError();
    }
  });

  form.hidden = false;
}

const params = new URLSearchParams(location.search);
const searchForm = document.getElementById("search");
const bookingForm = document.getElementById("booking");
if (searchForm) initSearch(searchForm, params);
if (bookingForm) initBooking(bookingForm, params);
