export type Role = 'office' | 'driver' | 'customer';
export type EventType = 'reported' | 'owned' | 'planned' | 'informed' | 'seen' | 'confirmed' | 'checked' | 'flagged' | 'resolved';

export interface AppEvent {
  id: string;
  type: EventType;
  deliveryId: string;
  role: Role;
  at: string;               // when it happened on the device
  data: Record<string, string>;
  receivedAt?: string;      // when it reached the shared database
  pending?: boolean;        // saved on this device, not yet synced
}

export interface Delivery {
  id: string;
  customer: string;
  city: string;
  driver: string;
  dueAt: number;
  lastUpdateAt: number;
  delivered: boolean;
}

export const DRIVERS = ['Arjun', 'Meera', 'Sameer', 'Divya', 'Rahul', 'Fatima', 'Kiran', 'Joseph', 'Anita', 'Vikram', 'Sana', 'Thomas'];
export const STAFF = ['Priya (Operations)', 'Omar (Operations)', 'Neha (Operations)'];
const CITIES = ['North City', 'Harbour City', 'Lake City'];
const FIRST = ['Aarav', 'Zoya', 'Ravi', 'Sara', 'Imran', 'Leela', 'Dev', 'Maya', 'Nikhil', 'Hana'];
const LAST = ['Rao', 'Khan', 'Iyer', 'Das', 'Mathew', 'Shah', 'Nair', 'Ali', 'Bose', 'Reddy'];
const HOUR = 3_600_000;
const SILENT_AFTER = 3 * HOUR;

export const ACTIONS = ['Confirm redelivery with customer', 'Verify address with customer', 'Check progress with driver',
  'Arrange return to sender', 'Inspect package and contact customer', 'Review manually'];

export const REASONS: Record<string, { priority: string; action: string; message: string }> = {
  'Customer unavailable': { priority: 'Medium', action: ACTIONS[0],
    message: 'Our driver reported that nobody was available. Please confirm whether we should try again.' },
  'Address problem': { priority: 'High', action: ACTIONS[1],
    message: 'We could not complete delivery because of a reported address problem. We will check the details with you.' },
  'Customer refused': { priority: 'Medium', action: ACTIONS[3],
    message: 'The delivery was reported as refused. Please contact us if this is not correct.' },
  'Vehicle or road delay': { priority: 'High', action: ACTIONS[2],
    message: 'Your delivery is delayed by a reported vehicle or road problem. We will update you.' },
  'Package damaged': { priority: 'High', action: ACTIONS[4],
    message: 'A problem with your package has been reported. We are checking it.' },
  'Other': { priority: 'Review', action: ACTIONS[5],
    message: 'There is a problem with your delivery. We are checking the details.' },
};

export const REDELIVERY_ACTION = ACTIONS[0];
export const RETURN_ACTION = ACTIONS[3];

const DELAY_MESSAGE = 'Your delivery has missed its promised time. We are checking and will update you.';

/** 500 synthetic deliveries, identical on every load of the same demo session. */
export function makeDeliveries(start: number): Delivery[] {
  return Array.from({ length: 500 }, (_, i) => {
    const delayed = i >= 1 && i <= 3;
    const silent = i === 4 || i === 5;
    const delivered = i > 5 && i % 10 < 6;
    const dueAt = delayed ? start - (i * HOUR) / 2
      : i === 6 ? start + 2 * 60_000 // falls due during the demo, so flagging can be measured
      : delivered ? start - (1 + (i % 5)) * HOUR
      : start + (14 + (i % 20)) * HOUR;
    return {
      id: `SR-${1001 + i}`,
      customer: `${FIRST[i % 10]} ${LAST[(i * 7 + Math.floor(i / 10)) % 10]}`,
      city: CITIES[i % 3],
      driver: DRIVERS[i % DRIVERS.length],
      dueAt,
      lastUpdateAt: silent ? start - 5 * HOUR : start,
      delivered,
    };
  });
}

export interface Case {
  delivery: Delivery;
  kind: 'ok' | 'delivered' | 'failed' | 'delayed' | 'silent' | 'closed';
  reason: string;
  note: string;
  priority: string;
  recommended: string;
  draft: string;
  owner: string;
  attemptId: string;        // the report or delay flag now being handled
  action: string;
  planId: string;           // the current next step for that attempt
  message: string;
  messageId: string;        // the customer update for that next step
  seen: boolean;
  confirmed: boolean;
  outcome: string;
  startedAt: number;        // original report, or the moment the delay was flagged
  coordinatedAt: number;
  detectionMs: number | null;
  travelMs: number | null;
  updatedAt: number;
  pending: boolean;
  history: AppEvent[];
}

export const isOverdue = (d: Delivery, now: number) => !d.delivered && now > d.dueAt;
export const isSilent = (d: Delivery, now: number) => !d.delivered && now <= d.dueAt && now - d.lastUpdateAt > SILENT_AFTER;

/** Returns why a disruption cannot be closed yet, or an empty string if it can. */
export function closeBlocker(c: Case, outcome: string): string {
  if (c.kind !== 'failed' && c.kind !== 'delayed') return 'There is no open disruption.';
  if (!c.owner) return 'Assign an owner first.';
  if (!c.action) return 'Save the next step first.';
  if (outcome === 'Delivered') {
    if (c.action === RETURN_ACTION) return 'The next step is a return. Change it before recording a delivery.';
    return c.reason === 'Customer unavailable' && !c.confirmed ? 'The customer has not confirmed this redelivery.' : '';
  }
  if (outcome === 'Returned' && c.action !== RETURN_ACTION) return `Set the next step to "${RETURN_ACTION}" first.`;
  return c.message ? '' : 'Publish a customer update first.';
}

/** Current state is always rebuilt from the event history. */
export function buildCase(delivery: Delivery, events: AppEvent[], now: number): Case {
  const history = [...events].sort((a, b) => a.at.localeCompare(b.at));
  const c: Case = {
    delivery, kind: delivery.delivered ? 'delivered' : 'ok', reason: '', note: '', priority: '', recommended: '', draft: '',
    owner: '', attemptId: '', action: '', planId: '', message: '', messageId: '', seen: false, confirmed: false, outcome: '',
    startedAt: 0, coordinatedAt: 0, detectionMs: null, travelMs: null, updatedAt: delivery.lastUpdateAt,
    pending: false, history,
  };
  if (isOverdue(delivery, now)) {
    Object.assign(c, { kind: 'delayed', priority: 'High', recommended: ACTIONS[2], draft: DELAY_MESSAGE });
  } else if (isSilent(delivery, now) && !history.length) {
    Object.assign(c, { kind: 'silent', priority: 'Check', recommended: ACTIONS[2] });
  }
  const cleared = { action: '', planId: '', message: '', messageId: '', seen: false, confirmed: false, coordinatedAt: 0 };
  for (const e of history) {
    const at = Date.parse(e.at);
    const data = e.data;
    c.updatedAt = Math.max(c.updatedAt, at);
    c.pending ||= !!e.pending;
    if (c.kind === 'closed') continue;
    const current = !!c.attemptId && data['attemptId'] === c.attemptId;

    if (e.type === 'reported') {
      const rule = REASONS[data['reason']] ?? REASONS['Other'];
      Object.assign(c, cleared, { kind: 'failed', attemptId: e.id, reason: data['reason'], note: data['note'] ?? '',
        priority: rule.priority, recommended: rule.action, draft: rule.message, startedAt: at,
        travelMs: e.receivedAt ? Math.max(0, Date.parse(e.receivedAt) - at) : null });
    }
    if (e.type === 'flagged') {
      // Delays that were already overdue when the demo opened are not a fair detection measurement.
      if (data['measured'] === 'yes') c.detectionMs = Math.max(0, at - delivery.dueAt);
      if (!c.attemptId) Object.assign(c, { kind: 'delayed', attemptId: e.id, startedAt: at });
    }
    if (e.type === 'owned') c.owner = data['owner'];
    if (e.type === 'planned' && current) {
      Object.assign(c, { action: data['action'], planId: e.id, message: '', messageId: '', seen: false, confirmed: false });
    }
    if (e.type === 'informed' && current && data['planId'] === c.planId) {
      Object.assign(c, { message: data['message'], messageId: e.id, seen: false });
    }
    if (e.type === 'seen' && c.messageId && data['messageId'] === c.messageId) c.seen = true;
    if (e.type === 'confirmed' && current && data['planId'] === c.planId && c.action === REDELIVERY_ACTION && c.message) {
      c.confirmed = c.seen = true;
    }
    if (e.type === 'resolved' && current && !closeBlocker(c, data['outcome'])) {
      c.kind = 'closed';
      c.outcome = data['outcome'];
    }
    if (!c.coordinatedAt && c.startedAt && c.owner && c.action && c.seen) c.coordinatedAt = at;
  }
  return c;
}
