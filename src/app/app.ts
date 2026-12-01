import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { Component, computed, OnInit, signal } from '@angular/core';
import {
  ACTIONS, AppEvent, buildCase, Case, closeBlocker, DRIVERS, EventType, isOverdue, makeDeliveries,
  REASONS, REDELIVERY_ACTION, Role, STAFF,
} from './model';
import { Intro } from './intro';
import { createStores, driverIsOffline, loadSession, localMode, newSession, Store } from './store';
import { GUIDES, ICONS, ROLES, ScenarioId, SCENARIOS } from './ui';

interface UiState {
  session: string;
  screen: 'intro' | 'choose' | 'guide' | 'app';
  phase: 'brief' | 'steps' | 'done';
  step: number;
  tab: Role;
  scenario: ScenarioId;
  disconnected: boolean;
  sawAbsent: boolean;
  sawArrival: boolean;
}

const UI_KEY = 'sr-ui';

@Component({
  selector: 'app-root',
  imports: [DatePipe, NgTemplateOutlet, Intro],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App implements OnInit {
  readonly roles = ROLES;
  readonly scenarios = SCENARIOS;
  readonly icons = ICONS;
  readonly guides = GUIDES;
  readonly askers = ['Driver', 'Operations', 'Customer'];
  readonly drivers = DRIVERS;
  readonly staff = STAFF;
  readonly actions = ACTIONS;
  readonly reasons = Object.keys(REASONS);
  readonly reasonRules = Object.entries(REASONS);
  readonly localMode = localMode;
  readonly redelivery = REDELIVERY_ACTION;
  readonly blocker = closeBlocker;
  private readonly flagged = new Set<string>();
  private officeLoaded = false;

  private readonly session = loadSession();
  private readonly deliveries = makeDeliveries(this.session.start);
  private stores?: Record<Role, Store>;

  readonly ready = signal(false);
  /** True once every role has received its first snapshot, so progress is never shown half-loaded. */
  readonly loaded = signal(false);
  readonly detailOpen = signal(false);
  readonly roleView = signal<'driver' | 'customer'>('driver');
  readonly error = signal('');
  readonly tab = signal<Role>('office');
  readonly offline = signal(driverIsOffline());
  readonly browserOnline = signal(navigator.onLine);
  readonly now = signal(Date.now());
  readonly search = signal('');
  readonly selected = signal('SR-1002');
  readonly driver = signal(DRIVERS[0]);
  readonly driverPick = signal('SR-1001');
  readonly customerPick = signal('SR-1001');
  private readonly events = signal<Record<Role, AppEvent[]>>({ office: [], driver: [], customer: [] });

  private casesFor(role: Role) {
    return computed(() => {
      const byId = new Map<string, AppEvent[]>();
      for (const e of this.events()[role]) byId.set(e.deliveryId, [...(byId.get(e.deliveryId) ?? []), e]);
      return this.deliveries.map((d) => buildCase(d, byId.get(d.id) ?? [], this.now()));
    });
  }
  readonly office = this.casesFor('office');
  private readonly driverCases = this.casesFor('driver');
  private readonly customerCases = this.casesFor('customer');

  readonly queue = computed(() => this.office()
    .filter((c) => ['failed', 'delayed', 'silent'].includes(c.kind))
    .sort((a, b) => this.rank(a) - this.rank(b) || b.updatedAt - a.updatedAt));
  readonly results = computed(() => {
    const q = this.search().trim().toLowerCase();
    if (!q) return [];
    return this.office().filter((c) =>
      `${c.delivery.id} ${c.delivery.customer} ${c.delivery.city} ${c.delivery.driver}`.toLowerCase().includes(q)).slice(0, 10);
  });
  readonly current = computed(() => this.office().find((c) => c.delivery.id === this.selected())!);
  readonly stats = computed(() => {
    const all = this.office();
    const present = (list: (number | null)[]) => list.filter((n): n is number => n !== null);
    return {
      open: this.queue().filter((c) => c.kind !== 'silent').length,
      checks: this.queue().filter((c) => c.kind === 'silent').length,
      unowned: this.queue().filter((c) => c.kind !== 'silent' && !c.owner).length,
      coordination: this.average(all.filter((c) => c.coordinatedAt).map((c) => c.coordinatedAt - c.startedAt)),
      detection: this.average(present(all.map((c) => c.detectionMs))),
      travel: this.average(present(all.map((c) => c.travelMs))),
    };
  });

  readonly waiting = computed(() => this.events().driver.filter((e) => e.pending && e.role === 'driver').length);

  readonly driverList = computed(() => this.driverCases()
    .filter((c) => c.delivery.driver === this.driver() && c.kind !== 'delivered')
    .sort((a, b) => a.delivery.id.localeCompare(b.delivery.id)).slice(0, 12));
  readonly driverCase = computed(() => this.driverCases().find((c) => c.delivery.id === this.driverPick())!);
  readonly customerList = computed(() => this.customerCases()
    .filter((c) => c.history.length || c.kind === 'delayed' || c.delivery.id === this.customerPick()));
  readonly customerCase = computed(() => this.customerCases().find((c) => c.delivery.id === this.customerPick())!);

  // ---- Presentation state: which screen, view and guided scenario are showing. ----
  readonly ui = signal<UiState>(this.restoreUi());
  readonly toast = signal('');
  private toastTimer?: ReturnType<typeof setTimeout>;

  readonly scenario = computed(() => this.scenarios.find((s) => s.id === this.ui().scenario)!);
  readonly progress = computed(() => {
    const s = this.scenario();
    const find = (list: Case[]) => list.find((c) => c.delivery.id === s.delivery)!;
    const office = find(this.office()), driver = find(this.driverCases()), customer = find(this.customerCases());
    const reported = driver.history.some((e) => e.type === 'reported');
    const closed = office.kind === 'closed';
    const ui = this.ui();
    const done: Record<ScenarioId, boolean[]> = {
      failed: [reported, !!office.reason && !!office.owner, !!office.reason && !!office.action,
        !!office.reason && !!office.message, customer.confirmed || closed, closed],
      delayed: [office.history.some((e) => e.type === 'flagged'), !!office.owner, !!office.action, !!office.message,
        customer.seen || closed],
      outage: [ui.disconnected, ui.disconnected && reported, ui.sawAbsent,
        ui.sawAbsent && !this.offline() && !this.reportPending(driver), ui.sawArrival],
    };
    const steps = done[s.id];
    const next = steps.indexOf(false);
    return {
      steps, next, count: steps.filter(Boolean).length, complete: next === -1,
      onDriver: driver.history.filter((e) => e.type === 'reported').length,
      atOffice: office.history.filter((e) => e.type === 'reported').length,
    };
  });
  readonly unseen = computed(() => this.customerCases().filter((c) => c.message && !c.seen && c.kind !== 'closed').length);

  // ---- Guided demo. A step is done only when the saved events say so, never because a button was clicked. ----
  private caseOf(list: Case[], id: string) { return list.find((c) => c.delivery.id === id)!; }

  guidedAction(id: ScenarioId): string {
    return id === 'failed' ? REDELIVERY_ACTION : id === 'delayed' ? ACTIONS[2] : '';
  }

  saveGuidedPlan() {
    const v = this.view();
    const c = v.cases.office;
    const action = this.guidedAction(v.s.id);
    if (this.ui().screen !== 'guide' || v.cur.kind !== 'plan' || !action ||
        !c.owner || !c.attemptId || c.kind === 'closed' || c.action === action) return;
    this.act('office', 'planned', c.delivery.id, { action, attemptId: c.attemptId }, 'Next step saved.');
  }

  private guideDone(id: ScenarioId): boolean[] {
    const delivery = this.scenarios.find((s) => s.id === id)!.delivery;
    const office = this.caseOf(this.office(), delivery);
    const driver = this.caseOf(this.driverCases(), delivery);
    const customer = this.caseOf(this.customerCases(), delivery);
    const ui = this.ui();
    const has = (c: Case, t: EventType) => c.history.some((e) => e.type === t);
    const planMatches = office.action === this.guidedAction(id);
    if (id === 'failed') {
      const reason = office.reason === 'Customer unavailable';
      const assigned = reason && !!office.owner;
      const planned = assigned && planMatches;
      const published = planned && !!office.message;
      const confirmed = published && customer.confirmed && customer.attemptId === office.attemptId && customer.planId === office.planId;
      const cleared = confirmed && driver.confirmed && driver.attemptId === office.attemptId && driver.planId === office.planId;
      return [has(office, 'reported') && reason, assigned, planned, published, confirmed, cleared,
        cleared && office.kind === 'closed' && office.outcome === 'Delivered'];
    }
    if (id === 'delayed') {
      const flagged = has(office, 'flagged');
      const assigned = flagged && !!office.owner;
      const planned = assigned && planMatches;
      const published = planned && !!office.message;
      return [flagged, assigned, planned, published, published && office.seen];
    }
    return [ui.disconnected, ui.disconnected && has(driver, 'reported'), ui.sawAbsent,
      ui.sawAbsent && !this.offline() && !this.reportPending(driver), ui.sawArrival];
  }

  /** The delay flag happens by itself, so for Delayed only a later step counts as the evaluator having started. */
  private started(id: ScenarioId, done: boolean[]) { return (id === 'delayed' ? done.slice(1) : done).some(Boolean); }

  readonly status = computed(() => {
    const r = {} as Record<ScenarioId, 'new' | 'progress' | 'complete'>;
    for (const s of SCENARIOS) {
      const d = this.guideDone(s.id);
      r[s.id] = d.every(Boolean) ? 'complete' : this.started(s.id, d) ? 'progress' : 'new';
    }
    return r;
  });

  readonly view = computed(() => {
    const s = this.scenario();
    const g = GUIDES[s.id];
    const done = this.guideDone(s.id);
    const cases: Record<Role, Case> = {
      office: this.caseOf(this.office(), s.delivery),
      driver: this.caseOf(this.driverCases(), s.delivery),
      customer: this.caseOf(this.customerCases(), s.delivery),
    };
    let step = Math.max(0, Math.min(this.ui().step, g.steps.length - 1));
    // Recover older sessions that advanced with an incompatible saved plan.
    const planStep = g.steps.findIndex((st) => st.kind === 'plan');
    if (planStep >= 0 && !done[planStep] && step > planStep) step = planStep;
    const reports = (c: Case) => c.history.filter((e) => e.type === 'reported');
    return { s, g, done, cases, step, cur: g.steps[step], ok: done[step], last: step === g.steps.length - 1,
      onDriver: reports(cases.driver).length, atOffice: reports(cases.office).length, reports: reports(cases.office) };
  });

  /** Which links in the Driver - Operations - Customer strip carry information right now. */
  readonly flowing = computed((): [boolean, boolean] => {
    const v = this.view();
    if (!v.ok) return [false, false];
    const k = v.cur.kind;
    return [['report', 'reconnect', 'verify', 'cleared'].includes(k), ['publish', 'confirm', 'ack', 'cleared'].includes(k)];
  });

  readonly doneCount = computed(() => SCENARIOS.filter((s) => this.status()[s.id] === 'complete').length);
  readonly allDone = computed(() => this.doneCount() === SCENARIOS.length);

  /** One representative case per scenario for the compact dashboard. */
  readonly showcase = computed(() => SCENARIOS.map((s) => ({ id: s.id, title: s.title, case: this.caseOf(this.office(), s.delivery) })));

  /** Real measurements only. Anything that was not measured says so. */
  readonly measured = computed((): [string, string][] => {
    const v = this.view();
    const o = v.cases.office;
    const out: [string, string][] = [];
    if (v.s.id === 'failed') {
      out.push(['Report to customer confirmation', o.coordinatedAt && o.startedAt ? this.duration(o.coordinatedAt - o.startedAt) : 'Not available']);
    }
    if (v.s.id === 'delayed') {
      out.push(['Delay flag to customer acknowledgement', o.coordinatedAt && o.startedAt ? this.duration(o.coordinatedAt - o.startedAt) : 'Not available']);
      out.push(['Deadline to flag', o.detectionMs !== null ? this.duration(o.detectionMs)
        : 'Not measured: this delivery was already late when the demo opened']);
    }
    if (v.s.id !== 'delayed') {
      out.push(['Report made to report received', o.travelMs !== null ? this.duration(o.travelMs) : 'Not available']);
    }
    if (v.s.id === 'outage') out.push(['Reports received by Operations', String(v.atOffice)]);
    return out;
  });

  show(role: Role) {
    this.tab.set(role);
    this.patch({ tab: role });
    this.observe();
    scrollTo({ top: 0 });
  }

  showScreen(screen: 'intro' | 'choose') {
    this.patch({ screen });
    scrollTo({ top: 0 });
  }

  /** The optional full dashboard. Nothing about it changed. */
  openDashboard() {
    if (!this.allDone()) {
      this.notify('Complete all three scenarios to unlock the full dashboard.');
      this.showScreen('choose');
      return;
    }
    this.patch({ screen: 'app' });
    scrollTo({ top: 0 });
  }

  /** Opens a guided scenario, resuming where the saved events say the evaluator stopped. */
  begin(id: ScenarioId) {
    const done = this.guideDone(id);
    if (done.every(Boolean)) {
      // A finished case is never reused as a new run: show its outcome instead.
      this.focus(this.scenarios.find((s) => s.id === id)!.delivery);
      this.patch({ scenario: id, screen: 'guide', phase: 'done', step: done.length - 1 });
      scrollTo({ top: 0 });
      return;
    }
    const first = this.started(id, done) ? Math.max(0, done.indexOf(false)) : 0;
    this.focus(this.scenarios.find((s) => s.id === id)!.delivery);
    this.patch({ scenario: id, screen: 'guide', phase: first > 0 ? 'steps' : 'brief', step: first });
    this.show(GUIDES[id].steps[first].role);
  }

  enter(step: number) {
    const g = GUIDES[this.ui().scenario];
    const i = Math.max(0, Math.min(step, g.steps.length - 1));
    this.patch({ phase: 'steps', step: i });
    this.show(g.steps[i].role);
  }

  advance() {
    const v = this.view();
    if (!v.ok) return;
    if (v.last) { this.patch({ phase: 'done' }); scrollTo({ top: 0 }); } else this.enter(v.step + 1);
  }

  role(id: Role) { return ROLES.find((r) => r.id === id)!; }

  hasEvent(c: Case, type: EventType) { return c.history.some((e) => e.type === type); }

  reportsOf(c: Case) { return c.history.filter((e) => e.type === 'reported'); }

  act(role: Role, type: EventType, deliveryId: string, data: Record<string, string>, message: string) {
    this.send(role, type, deliveryId, data);
    this.notify(message);
  }

  submitReport(reason: string, note?: HTMLInputElement) {
    const offline = this.offline() || !this.browserOnline();
    this.report(reason, note);
    this.notify(offline ? 'Saved on this device. It will send when the connection returns.' : 'Report recorded.');
  }

  async switchConnection() {
    const disconnecting = !this.offline();
    await this.toggleOffline();
    if (disconnecting) this.patch({ disconnected: true });
    this.notify(disconnecting ? 'Driver disconnected (simulated).' : 'Simulation ended. Pending reports can now send.');
  }

  /** Marks what the evaluator has actually had on screen during the outage scenario. */
  private observe() {
    if (this.ui().scenario !== 'outage' || this.tab() !== 'office') return;
    const p = this.progress();
    if (this.offline() && p.onDriver && !p.atOffice) this.patch({ sawAbsent: true });
    if (this.ui().sawAbsent && !this.offline() && p.atOffice) this.patch({ sawArrival: true });
  }

  private focus(id: string) {
    const driver = this.deliveries.find((d) => d.id === id)!.driver;
    this.search.set('');
    this.selected.set(id);
    this.driver.set(driver);
    this.driverPick.set(id);
    this.customerPick.set(id);
  }

  private notify(message: string) {
    clearTimeout(this.toastTimer);
    this.toast.set(message);
    this.toastTimer = setTimeout(() => this.toast.set(''), 3500);
  }

  private patch(change: Partial<UiState>) {
    this.ui.update((ui) => ({ ...ui, ...change }));
    try { localStorage.setItem(UI_KEY, JSON.stringify(this.ui())); } catch { /* preference only */ }
  }

  private restoreUi(): UiState {
    const fresh: UiState = { session: this.session.id, screen: 'intro', phase: 'brief', step: 0, tab: 'office', scenario: 'failed',
      disconnected: false, sawAbsent: false, sawArrival: false };
    try {
      const saved = JSON.parse(localStorage.getItem(UI_KEY) ?? '') as Partial<UiState>;
      return saved.session === this.session.id ? { ...fresh, ...saved } : fresh;
    } catch { return fresh; }
  }

  nextAction(c: Case) {
    if (c.kind === 'silent') return 'Contact the driver';
    if (c.kind === 'closed') return `Recorded: ${c.outcome}`;
    if (c.kind !== 'failed' && c.kind !== 'delayed') return 'No action needed';
    if (!c.owner) return 'Assign an owner';
    if (!c.action) return 'Choose the next step';
    if (!c.message) return 'Publish an update';
    if (!c.seen) return 'Awaiting customer';
    if (c.action === this.redelivery && !c.confirmed) return 'Awaiting confirmation';
    return 'Follow through and close';
  }

  whyItMatters(c: Case) {
    if (c.kind === 'silent') return 'Nobody can say where this delivery stands.';
    if (c.kind === 'delayed') return c.seen ? 'The promised time has passed. Follow through.'
      : 'Promised time passed; no customer acknowledgement yet.';
    if (c.kind !== 'failed') return '';
    if (c.reason === 'Customer unavailable') {
      return c.confirmed ? 'Customer confirmed. The redelivery still has to happen.'
        : 'A return trip without confirmation may be wasted.';
    }
    const risks: Record<string, string> = {
      'Address problem': 'Another attempt may fail until the address is checked.',
      'Customer refused': 'The parcel needs a decision: return or follow-up.',
      'Vehicle or road delay': 'The customer may be waiting; progress needs checking.',
      'Package damaged': 'Possible loss or complaint; inspect before acting.',
    };
    return risks[c.reason] ?? 'The reason is unclear and needs a person to review it.';
  }

  ruleBasis(c: Case) {
    return c.reason ? `driver reported “${c.reason}”` : 'promised time passed and no reason is known';
  }

  eventLabel(e: AppEvent) {
    const labels: Record<EventType, string> = { reported: 'Driver reported', owned: 'Owner assigned',
      planned: 'Next step saved', informed: 'Customer update published', seen: 'Customer saw the update',
      confirmed: 'Customer confirmed redelivery', checked: 'Driver contacted', flagged: 'Delay flagged', resolved: 'Outcome recorded' };
    const detail = e.data['reason'] || e.data['owner'] || e.data['action'] || e.data['outcome'] || '';
    return detail ? `${labels[e.type]}: ${detail}` : labels[e.type];
  }

  async ngOnInit() {
    this.focus(['app', 'guide'].includes(this.ui().screen) ? this.scenario().delivery : this.selected());
    this.tab.set(this.ui().tab);
    setInterval(() => {
      this.now.set(Date.now());
      this.flagDelays();
    }, 5000);
    const connectivity = () => this.browserOnline.set(navigator.onLine);
    window.addEventListener('online', connectivity);
    window.addEventListener('offline', connectivity);
    try {
      this.stores = await createStores(this.session);
      const first = new Set<Role>();
      const arrived = (id: Role) => { first.add(id); if (first.size === this.roles.length) this.loaded.set(true); };
      for (const { id } of this.roles) {
        this.stores[id].watch((list) => {
          arrived(id);
          this.events.update((all) => ({ ...all, [id]: list }));
          this.now.set(Date.now());
          queueMicrotask(() => this.observe());
          if (id === 'office') {
            this.officeLoaded = true;
            queueMicrotask(() => this.flagDelays());
          }
        }, (e) => { arrived(id); this.error.set(e.message); });
      }
      this.ready.set(true);
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  send(role: Role, type: EventType, deliveryId: string, data: Record<string, string> = {},
    id: string = crypto.randomUUID()) {
    const event: AppEvent = { id, type, deliveryId, role, at: new Date().toISOString(), data };
    this.stores![role].add(event).catch((e: Error) => this.error.set(e.message));
  }

  /** Records, once, the moment the app actually noticed each missed deadline. */
  private flagDelays() {
    if (!this.stores || !this.officeLoaded) return;
    const now = Date.now();
    for (const c of this.office()) {
      const d = c.delivery;
      if (c.kind === 'closed' || !isOverdue(d, now) || this.flagged.has(d.id)
        || c.history.some((e) => e.type === 'flagged' || e.type === 'reported')) continue;
      this.flagged.add(d.id);
      this.send('office', 'flagged', d.id, { measured: d.dueAt >= this.session.start ? 'yes' : 'no' }, `flag-${d.id}`);
    }
  }

  report(reason: string, note?: HTMLInputElement) {
    const id = this.driverPick();
    this.send('driver', 'reported', id, { reason, note: (note?.value ?? '').trim().slice(0, 300) });
    this.customerPick.set(id);
    this.selected.set(id);
    if (note) note.value = '';
  }

  pickDriver(name: string) {
    this.driver.set(name);
    this.driverPick.set(this.driverList()[0]?.delivery.id ?? this.driverPick());
  }

  open(id: string) {
    this.selected.set(id);
    this.search.set('');
    this.detailOpen.set(true);
    setTimeout(() => document.querySelector('.dash-detail')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }), 60);
  }

  inspect(id: string) {
    if (this.detailOpen() && this.selected() === id) { this.detailOpen.set(false); return; }
    this.selected.set(id);
    this.detailOpen.set(true);
  }

  comm(c: Case) {
    if (c.confirmed) return 'Customer confirmed the redelivery';
    if (c.seen) return 'Update seen by the customer';
    if (c.message) return 'Update published, not yet seen';
    return 'Customer not informed yet';
  }

  outcomeText(c: Case) {
    return c.kind === 'closed' ? `Recorded: ${c.outcome}` : this.nextAction(c);
  }

  async toggleOffline() {
    const next = !this.offline();
    this.offline.set(next);
    await this.stores!.driver.setOffline(next);
  }

  reset() {
    const n = this.waiting();
    const warn = n > 0
      ? `${n} driver report${n > 1 ? 's are' : ' is'} still waiting to send from this device. A new demo will not show ${n > 1 ? 'them' : 'it'}. `
      : '';
    if (!confirm(`${warn}Reset the demo? Scenario progress will be cleared and the full dashboard locked again.`)) return;
    newSession();
    location.reload();
  }

  label(c: Case) {
    return { ok: 'On schedule', delivered: 'Recorded delivered', failed: 'Failed attempt', delayed: 'Delayed',
      silent: 'No recent update', closed: `Recorded ${c.outcome.toLowerCase()}` }[c.kind];
  }

  ago(time: number) {
    return `${this.duration(Math.max(0, this.now() - time))} ago`;
  }

  duration(ms: number) {
    const s = Math.round(ms / 1000);
    if (s < 60) return `${s}s`;
    if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`;
    return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  }

  reportPending(c: Case) {
    return c.history.some((e) => e.id === c.attemptId && e.pending);
  }

  clearance(c: Case) {
    if (c.kind === 'closed') return `Office recorded: ${c.outcome}. No further trip.`;
    if (c.confirmed) {
      return this.offline() || !this.browserOnline()
        ? 'Last known: customer confirmed. Reconnect to verify before travelling.'
        : 'Customer confirmed. Cleared for redelivery.';
    }
    if (c.kind === 'failed') return 'Do not reattempt yet. Waiting for the office and customer.';
    return '';
  }

  private rank(c: Case) {
    if (c.kind === 'silent') return 3;
    return !c.owner ? 0 : !c.seen ? 1 : 2;
  }

  private average(list: number[]) {
    return list.length ? this.duration(list.reduce((a, b) => a + b, 0) / list.length) : 'No data yet';
  }
}
