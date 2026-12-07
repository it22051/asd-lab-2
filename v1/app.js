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

function validate(form, extraError = () => "") {
  let firstInvalid;
  for (const field of form.querySelectorAll("input, select")) {
    const message = fieldError(field) || extraError(field);
    showError(field, message);
    if (message && !firstInvalid) firstInvalid = field;
  }
  firstInvalid?.focus();
  return !firstInvalid;
}

const demoLabel = "Λειτουργία επίδειξης";

async function fetchRooms(period) {
  const response = await fetch("/api/rooms?" + new URLSearchParams(period), { cache: "no-store" });
  if (response.status === 400) {
    return { error: (await response.json()).error };
  }
  if (!response.ok) throw new Error();
  const options = await response.json();
  if (!Array.isArray(options)) throw new Error();
  return { options };
}

function initSearch(form, params) {
  const { date, start, end, people } = form.elements;
  const title = document.getElementById("results-title");
  const status = document.getElementById("search-status");
  const results = document.getElementById("results");
  let searchVersion = 0;

  async function search() {
    const version = ++searchVersion;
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
    status.textContent = "Αναζήτηση αιθουσών…";
    let options;
    let demo = false;
    try {
      const response = await fetchRooms(period);
      if (version !== searchVersion) return;
      if (response.error) {
        status.textContent = response.error;
        return;
      }
      options = response.options;
    } catch {
      if (version !== searchVersion) return;
      demo = true;
      try {
        const bookings = [...sampleBookings, ...savedBookings()];
        options = rooms.map(room => {
          const seats = availableSeats(room, period, bookings);
          return { ...room, available_seats: seats, free: seats >= period.people };
        });
      } catch {
        status.textContent = demoLabel + " · Η τοπική αποθήκευση κρατήσεων δεν είναι διαθέσιμη.";
        return;
      }
    }

    let count = 0;
    for (const room of options) {
      const item = document.createElement("li");
      const label = document.createElement("p");
      label.textContent = `${room.id} · ${room.available_seats} από ${room.capacity} θέσεις διαθέσιμες`;
      item.append(label);
      if (room.free) {
        count++;
        const link = document.createElement("a");
        link.className = "booking-link";
        link.textContent = "Κράτηση";
        link.setAttribute("aria-label", `Κράτηση στην αίθουσα ${room.id}`);
        link.href = "kratisi.html?" + new URLSearchParams({ ...period, room: room.id });
        item.append(link);
      } else {
        const unavailable = document.createElement("p");
        unavailable.textContent = "Μη διαθέσιμη για την ομάδα σας";
        item.append(unavailable);
      }
      results.append(item);
    }

    title.hidden = false;
    results.hidden = !options.length;
    const message = count
      ? (count === 1 ? "Βρέθηκε 1 διαθέσιμη αίθουσα." : `Βρέθηκαν ${count} διαθέσιμες αίθουσες.`)
      : "Καμία αίθουσα δεν χωρά την ομάδα σε όλο το διάστημα. Αλλάξτε τα κριτήρια και δοκιμάστε ξανά.";
    status.textContent = demo ? demoLabel + " · " + message : message;
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    search();
  });
  form.addEventListener("input", event => {
    searchVersion++;
    showError(event.target, "");
    if (event.target === start) showError(end, "");
    title.hidden = true;
    results.hidden = true;
    status.textContent = "";
  });

  form.hidden = false;
  const period = periodFrom(params);
  if (period) {
    for (const field of [date, start, end, people]) field.value = String(period[field.id]);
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

  const { people, purpose } = form.elements;
  const submit = form.querySelector('button[type="submit"]');
  const mode = document.createElement("p");
  mode.setAttribute("role", "status");
  selection.after(mode);
  const date = period.date.split("-").reverse().join("/");
  const summary = `Αίθουσα ${room.id} · ${date} · ${period.start}–${period.end}`;
  selection.textContent = summary;
  people.value = String(period.people);
  document.getElementById("back").href = "index.html?" + new URLSearchParams(period);
  let submitting = false;
  let demo = false;
  let seats = room.capacity;

  function setDemo(active) {
    demo = active;
    mode.textContent = active ? demoLabel : "";
  }

  function demoSeats(bookings) {
    return availableSeats(room, period, [...sampleBookings, ...bookings]);
  }

  function capacityError(available) {
    return people.valueAsNumber > available
      ? `Διαθέσιμες θέσεις για όλο το διάστημα: ${available}. Αλλάξτε τον αριθμό ατόμων ή επιστρέψτε στην αναζήτηση.`
      : "";
  }

  function showStorageError() {
    error.textContent = "Η τοπική αποθήκευση κρατήσεων δεν είναι διαθέσιμη. Η κράτηση δεν ολοκληρώθηκε.";
  }

  function confirmBooking(booking, code) {
    const heading = document.createElement("h2");
    heading.tabIndex = -1;
    heading.textContent = code ? "Η κράτηση επιβεβαιώθηκε" : "Η δοκιμαστική κράτηση επιβεβαιώθηκε";
    const details = document.createElement("p");
    const group = booking.people === 1 ? "1 άτομο" : `${booking.people} άτομα`;
    details.textContent = `${summary} · ${group}`;
    confirmation.append(heading, details);
    if (code) {
      const reference = document.createElement("p");
      reference.textContent = "Κωδικός κράτησης: " + code;
      confirmation.append(reference);
    }
    form.reset();
    form.hidden = true;
    heading.focus();
  }

  const initialAvailability = fetchRooms(period).then(response => {
    seats = response.options?.find(option => option.id === room.id)?.available_seats ?? seats;
  }).catch(() => setDemo(true));

  form.addEventListener("input", event => {
    error.textContent = "";
    if (event.target !== people) {
      showError(event.target, "");
      return;
    }
    try {
      showError(people, fieldError(people) || capacityError(demo ? demoSeats(savedBookings()) : seats));
    } catch {
      showStorageError();
    }
  });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (submitting) return;
    error.textContent = "";
    if (!validate(form)) return;

    const booking = { ...period, room: room.id, people: people.valueAsNumber };
    const payload = {
      ...booking,
      first_name: form.elements["first-name"].value.trim(),
      last_name: form.elements["last-name"].value.trim(),
      student_id: form.elements["student-id"].value.trim(),
      purpose: purpose.value,
    };

    submitting = true;
    form.setAttribute("aria-busy", "true");
    submit.setAttribute("aria-disabled", "true");
    try {
      await initialAvailability;
      let availability;
      try {
        availability = await fetchRooms({ ...period, people: booking.people });
      } catch {
        setDemo(true);
        try {
          const bookings = savedBookings();
          seats = demoSeats(bookings);
          if (booking.people > seats) {
            error.textContent = `Διαθέσιμες θέσεις για όλο το διάστημα: ${seats}.`;
            return;
          }
          sessionStorage.setItem(storageKey, JSON.stringify([...bookings, booking]));
          confirmBooking(booking);
        } catch {
          showStorageError();
        }
        return;
      }

      setDemo(false);
      if (availability.error) {
        error.textContent = availability.error;
        return;
      }
      seats = availability.options.find(option => option.id === room.id)?.available_seats ?? seats;
      const response = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (response.status === 201 && result?.code) {
        confirmBooking(booking, result.code);
      } else if ((response.status === 400 || response.status === 409) && result?.error) {
        error.textContent = result.error;
      } else {
        throw new Error();
      }
    } catch {
      error.textContent = "Δεν ήταν δυνατή η επιβεβαίωση της κράτησης από τον διακομιστή.";
    } finally {
      submitting = false;
      form.removeAttribute("aria-busy");
      submit.removeAttribute("aria-disabled");
    }
  });

  form.hidden = false;
}

const params = new URLSearchParams(location.search);
const searchForm = document.getElementById("search");
const bookingForm = document.getElementById("booking");
if (searchForm) initSearch(searchForm, params);
if (bookingForm) initBooking(bookingForm, params);
