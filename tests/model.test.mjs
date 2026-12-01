import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildCase, closeBlocker, DRIVERS, isOverdue, makeDeliveries, REDELIVERY_ACTION, STAFF,
} from '../out-tsc/test/model.js';

const start = Date.parse('2026-01-01T09:00:00Z');
const deliveries = makeDeliveries(start);
const pending = deliveries[0];
const minute = 60_000;

let n = 0;
const event = (type, min, data = {}, extra = {}) => ({
  id: `e${++n}`, type, deliveryId: pending.id, role: 'office',
  at: new Date(start + min * minute).toISOString(), data, ...extra,
});
const at = (events, min = 60) => buildCase(pending, events, start + min * minute);

/** A failed "customer unavailable" attempt, planned and published. */
function planned(min = 1) {
  const report = event('reported', min, { reason: 'Customer unavailable' });
  const owned = event('owned', min + 1, { owner: STAFF[0] });
  const plan = event('planned', min + 2, { action: REDELIVERY_ACTION, attemptId: report.id });
  const update = event('informed', min + 3, { message: 'Hi', attemptId: report.id, planId: plan.id });
  const confirm = event('confirmed', min + 4, { attemptId: report.id, planId: plan.id });
  return { report, owned, plan, update, confirm, base: [report, owned, plan, update] };
}

test('team is 12 drivers and 3 operations employees, with 500 deliveries', () => {
  assert.equal(DRIVERS.length, 12);
  assert.equal(STAFF.length, 3);
  assert.equal(deliveries.length, 500);
});

test('a delay is detected only after the deadline', () => {
  assert.equal(isOverdue(pending, pending.dueAt), false);
  assert.equal(buildCase(pending, [], pending.dueAt + 1).kind, 'delayed');
});

test('detection delay is measured from deadline to flag', () => {
  const flag = { ...event('flagged', 0, { measured: 'yes' }), at: new Date(pending.dueAt + 4000).toISOString() };
  const c = buildCase(pending, [flag], pending.dueAt + 5000);
  assert.equal(c.detectionMs, 4000);
  assert.equal(c.startedAt, pending.dueAt + 4000);
  assert.equal(buildCase(pending, [{ ...flag, data: { measured: 'no' } }], pending.dueAt + 5000).detectionMs, null);
});

test('a missing update is a warning, not a delay, and a check clears it', () => {
  const quiet = deliveries[4];
  assert.equal(buildCase(quiet, [], start).kind, 'silent');
  assert.equal(buildCase(quiet, [event('checked', 1)], start + 2 * minute).kind, 'ok');
});

test('coordination starts at the original report; transmission is separate', () => {
  const p = planned(1);
  p.report.receivedAt = new Date(start + 11 * minute).toISOString();
  const seen = event('seen', 20, { messageId: p.update.id });
  assert.equal(at([...p.base]).coordinatedAt, 0);
  const c = at([...p.base, seen]);
  assert.equal(c.coordinatedAt - c.startedAt, 19 * minute);
  assert.equal(c.travelMs, 10 * minute);
});

test('redelivery needs a current confirmation before delivery can be recorded', () => {
  const p = planned();
  assert.notEqual(closeBlocker(at(p.base), 'Delivered'), '');
  const early = event('resolved', 10, { outcome: 'Delivered', attemptId: p.report.id });
  assert.equal(at([...p.base, early]).kind, 'failed');
  const c = at([...p.base, p.confirm]);
  assert.equal(c.confirmed, true);
  assert.equal(closeBlocker(c, 'Delivered'), '');
});

test('an old confirmation cannot clear a new attempt', () => {
  const p = planned();
  const again = event('reported', 10, { reason: 'Customer unavailable' });
  const stale = event('confirmed', 11, p.confirm.data);
  const c = at([...p.base, p.confirm, again, stale]);
  assert.equal(c.attemptId, again.id);
  assert.equal(c.confirmed, false);
});

test('changing the plan cancels the earlier confirmation', () => {
  const p = planned();
  const newPlan = event('planned', 10, { action: REDELIVERY_ACTION, attemptId: p.report.id });
  const c = at([...p.base, p.confirm, newPlan, event('confirmed', 11, p.confirm.data)]);
  assert.equal(c.confirmed, false);
});

test('valid closure works and a closed case stays closed', () => {
  const p = planned();
  const done = event('resolved', 10, { outcome: 'Delivered', attemptId: p.report.id });
  const late = event('reported', 12, { reason: 'Other' });
  const c = at([...p.base, p.confirm, done, late]);
  assert.equal(c.kind, 'closed');
  assert.equal(c.outcome, 'Delivered');
});

test('return needs a return plan and a published update', () => {
  const p = planned();
  assert.notEqual(closeBlocker(at(p.base), 'Returned'), '');
  assert.notEqual(closeBlocker(at([p.report, p.owned]), 'Cancelled'), '');
  assert.equal(closeBlocker(at(p.base), 'Cancelled'), '');
});

test('a planned return cannot be recorded as delivered', () => {
  const report = event('reported', 1, { reason: 'Customer refused' });
  const owned = event('owned', 2, { owner: STAFF[0] });
  const plan = event('planned', 3, { action: 'Arrange return to sender', attemptId: report.id });
  const c = at([report, owned, plan]);
  assert.notEqual(closeBlocker(c, 'Delivered'), '');
  const done = event('resolved', 4, { outcome: 'Delivered', attemptId: report.id });
  assert.equal(at([report, owned, plan, done]).kind, 'failed');
});
