import assert from "node:assert/strict";
import test from "node:test";
import { EventMapper, ReservationMapper } from "../model/index.mapper.js";
import { updateReservation, ReservationValidationError } from "../modules/admin/admin.services.js";

const id = "a".repeat(24);
const source = "b".repeat(24);
const destination = "c".repeat(24);
const input = { eventId: destination, name: " Alice ", seats: "3" };

function setup(t, overrides = {}) {
  const current = { _id: id, eventId: source, status: "accepted", seats: 2, ...overrides };
  const calls = [];
  t.mock.method(ReservationMapper, "findReservationById", async () => current);
  t.mock.method(EventMapper, "findEventById", async () => ({ endsAt: new Date(Date.now() + 60000), slug: "bal" }));
  const reserve = t.mock.method(EventMapper, "reserveSeats", async (...args) => calls.push(["reserve", ...args]));
  t.mock.method(EventMapper, "releaseSeats", async (...args) => calls.push(["release", ...args]));
  const save = t.mock.method(ReservationMapper, "updateReservationById", async () => calls.push(["save"]));
  return { calls, reserve, save };
}

test("transfert manuel sans coordonnées, avec conservation du statut et de la provenance", async t => {
  const { calls, save } = setup(t, { source: "admin" });
  await updateReservation(id, { ...input, status: "cancelled", source: "online" });
  assert.deepEqual(calls, [["reserve", destination, 3], ["save"], ["release", source, 2]]);
  assert.deepEqual(save.mock.calls[0].arguments[1], {
    eventId: destination, name: "Alice", seats: 3, email: null, phone: null,
  });
});

test("une demande en attente ne bloque que la place supplémentaire", async t => {
  const { calls } = setup(t, { status: "pending" });
  await updateReservation(id, { ...input, eventId: source });
  assert.deepEqual(calls, [["reserve", source, 1], ["save"]]);
});

test("un événement complet laisse la réservation initiale intacte", async t => {
  const { calls, reserve } = setup(t);
  reserve.mock.mockImplementation(async () => null);
  await assert.rejects(updateReservation(id, input), ReservationValidationError);
  assert.deepEqual(calls, []);
});

test("un conflit d’écriture restitue les places de destination", async t => {
  const { calls, save } = setup(t);
  save.mock.mockImplementation(async () => null);
  await assert.rejects(updateReservation(id, input), ReservationValidationError);
  assert.deepEqual(calls, [["reserve", destination, 3], ["release", destination, 3]]);
});

test("le pointage empêche le transfert et la réduction sous le nombre de présents", async t => {
  const { calls } = setup(t, { checkedIn: true, attendeeCount: 2 });
  await assert.rejects(updateReservation(id, input), /pointage/);
  await assert.rejects(updateReservation(id, { ...input, eventId: source, seats: 1 }), /présences/);
  assert.deepEqual(calls, []);
});

test("une réservation annulée ne modifie aucun compteur", async t => {
  const { calls } = setup(t, { status: "cancelled" });
  await updateReservation(id, input);
  assert.deepEqual(calls, [["save"]]);
});

test("annuler libère les places initiales et retire le pointage", async t => {
  const { calls, save } = setup(t, { checkedIn: true, attendeeCount: 2 });
  const result = await updateReservation(id, { ...input, eventId: source, nextStatus: "cancelled" });
  assert.equal(result.status, "cancelled");
  assert.deepEqual(calls, [["save"], ["release", source, 2]]);
  const fields = save.mock.calls[0].arguments[1];
  assert.equal(fields.status, "cancelled");
  assert.equal(fields.checkedIn, false);
  assert.equal(fields.attendeeCount, 0);
});

for (const status of ["rejected", "cancelled"]) {
  test("remise en attente avec transfert depuis " + status, async t => {
    const { calls, save } = setup(t, { status });
    await updateReservation(id, { ...input, nextStatus: "pending" });
    assert.deepEqual(calls, [["reserve", destination, 3], ["save"]]);
    assert.equal(save.mock.calls[0].arguments[1].status, "pending");
  });
}

test("le surplus après un refus exige une confirmation", async t => {
  const { reserve, calls } = setup(t, { status: "rejected" });
  reserve.mock.mockImplementation(async () => null);
  t.mock.method(EventMapper, "reserveSeatsWithOverflow", async (...args) => calls.push(["overflow", ...args]));
  const request = { ...input, nextStatus: "pending" };
  await assert.rejects(updateReservation(id, request), ReservationValidationError);
  assert.deepEqual(calls, []);
  await updateReservation(id, { ...request, allowOverflow: "true" });
  assert.deepEqual(calls, [["overflow", destination, 3], ["save"]]);
});

test("une réservation confirmée ne peut pas revenir directement en attente", async t => {
  const { calls } = setup(t);
  await assert.rejects(updateReservation(id, { ...input, nextStatus: "pending" }), ReservationValidationError);
  assert.deepEqual(calls, []);
});
