// Presentation content only. No business rules live here.
import { Role } from './model';

export type ScenarioId = 'failed' | 'delayed' | 'outage';

export interface Step { role: Role; title: string; todo: string; observe: string; }

export interface Scenario {
  id: ScenarioId;
  delivery: string;
  icon: string;
  title: string;
  question: string;
  challenges: [string, string, string];
  summary: string;
  todo: string;
  observe: string;
  result: string;
  proves: string;
  steps: Step[];
}

const step = (role: Role, title: string, todo: string, observe: string): Step => ({ role, title, todo, observe });

export const SCENARIOS: Scenario[] = [
  {
    id: 'failed', delivery: 'SR-1001', icon: 'alert', title: 'Failed Delivery',
    question: 'Nobody was home. Now what?',
    challenges: ['Should I go back, and when?', 'Who is handling this, and is the customer aware?', 'Did anyone try to reach me? Can I get another visit?'],
    summary: 'Report, assign, inform, confirm redelivery and resolve.',
    todo: 'Report that nobody was available, then take the case through all three views.',
    observe: 'The driver is told not to return until the customer confirms.',
    result: 'The case closes as Delivered only after a current confirmation.',
    proves: 'No return trip is cleared on an old or missing confirmation.',
    steps: [
      step('driver', 'Report the failed attempt', 'Tap “Customer unavailable”.', 'The report is labelled as unverified in Operations.'),
      step('office', 'Assign an owner', 'Choose a team member and press Assign.', 'One person is now accountable.'),
      step('office', 'Save the next step', 'Keep “Confirm redelivery with customer” and press Save.', 'The next action is visible to the team.'),
      step('office', 'Inform the customer', 'Press “Publish to customer page”.', 'Published is not yet the same as seen.'),
      step('customer', 'Confirm redelivery', 'Press “Confirm redelivery”.', 'The Driver view changes to cleared.'),
      step('office', 'Record the outcome', 'Press “Record delivered”.', 'The case leaves the attention queue.'),
    ],
  },
  {
    id: 'delayed', delivery: 'SR-1002', icon: 'clock', title: 'Delayed Delivery',
    question: 'The promised time has passed. Does anyone know?',
    challenges: ['Has the office got my latest information?', 'Which delivery needs attention first, and why is it late?', 'Where is my parcel? Will I have to call?'],
    summary: 'Detect, investigate and communicate.',
    todo: 'Handle a delivery that has already missed its promised time.',
    observe: 'The delay is flagged without anyone reporting it. The reason stays Unknown.',
    result: 'The delay has an owner, a next step and a customer acknowledgement.',
    proves: 'A missed deadline is noticed without anyone reporting it.',
    steps: [
      step('office', 'See the detected delay', 'Open the delayed delivery.', 'Why is “Unknown” because nothing has been reported.'),
      step('office', 'Assign an owner', 'Choose a team member and press Assign.', 'The queue shows who owns it.'),
      step('office', 'Plan the investigation', 'Keep “Check progress with driver” and press Save.', 'The app records the plan; contact the driver outside the app.'),
      step('office', 'Send an update', 'Press “Publish to customer page”.', 'The wording makes no unverified claim.'),
      step('customer', 'Acknowledge the update', 'Press “I have seen this”.', 'Coordination time is now measured in Operations.'),
    ],
  },
  {
    id: 'outage', delivery: 'SR-1009', icon: 'wifi', title: 'Internet Outage',
    question: 'The network is gone. Is the report gone too?',
    challenges: ['Was my report saved, or must I repeat it?', 'What is still missing from my screen?', 'Will my update arrive after the signal returns?'],
    summary: 'Report offline, reconnect and verify synchronization.',
    todo: 'Disconnect the driver, report a problem and reconnect.',
    observe: 'Operations cannot see the report while the driver is disconnected.',
    result: 'After reconnecting, the report arrives once with its original time.',
    proves: 'A report made offline is kept and delivered later, without a duplicate.',
    steps: [
      step('driver', 'Disconnect the driver', 'Press “Simulate disconnection”.', 'Only the driver’s sync is switched off.'),
      step('driver', 'Report while offline', 'Tap “Vehicle or road delay”.', 'It shows “Saved on this device, not confirmed”.'),
      step('office', 'Check Operations', 'Look for the driver report.', 'It has not arrived. The counter below shows 0.'),
      step('driver', 'Reconnect', 'Press “End simulation”.', 'The pending count returns to 0.'),
      step('office', 'Verify the arrival', 'Check the case and its history.', 'Exactly one report, with the time it was made.'),
    ],
  },
];

export const ROLES: { id: Role; label: string; icon: string; does: string; promise: string; affects: string }[] = [
  { id: 'office', label: 'Operations', icon: 'headset', does: 'Owns and resolves disruptions',
    promise: 'See what needs you, and own it.',
    affects: 'Your next step and updates appear in the Customer view. Customer confirmation clears the Driver.' },
  { id: 'driver', label: 'Driver', icon: 'truck', does: 'Reports what happened on the road',
    promise: 'One tap to report. We keep it safe, even offline.',
    affects: 'A report creates a case in Operations once it syncs. It does not prove who was at fault.' },
  { id: 'customer', label: 'Customer', icon: 'home', does: 'Sees updates and confirms redelivery',
    promise: 'Know what is happening and what comes next.',
    affects: 'Your acknowledgement updates Operations. Confirming a redelivery clears the driver to return.' },
];

export const ICONS: Record<string, string> = {
  alert: 'M12 3 2 21h20L12 3Zm0 6v5m0 3v.5',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4v5l3 2',
  wifi: 'M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5v.5',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  truck: 'M2 6h12v10H2zM14 10h4l3 3v3h-7M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm11 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-8 9a8 8 0 0 1 16 0',
  check: 'M4 12.5 9.5 18 20 6',
  headset: 'M4 14v-2a8 8 0 0 1 16 0v2M4 13h3v6H5a1 1 0 0 1-1-1v-5Zm16 0h-3v6h2a1 1 0 0 0 1-1v-5ZM17 19c0 1.5-2 2-5 2',
  home: 'M3 11 12 4l9 7M5.5 9.5V20h13V9.5M10 20v-6h4v6',
  shield: 'M12 3 4 6v6c0 5 3.5 7.5 8 9 4.5-1.5 8-4 8-9V6l-8-3Zm-3.5 9 2.5 2.5 4.5-5',
  heart: 'M12 20S4 15 4 9a4.2 4.2 0 0 1 8-1.8A4.2 4.2 0 0 1 20 9c0 6-8 11-8 11Z',
  coin: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm3 6H10.5a1.5 1.5 0 0 0 0 3h3a1.5 1.5 0 0 1 0 3H9m3-8v10',
};

// ---- Guided demo content. Wording only: what counts as "done" is decided from real events in app.ts. ----
export type StepKind = 'report' | 'assign' | 'plan' | 'publish' | 'confirm' | 'cleared' | 'close'
  | 'detect' | 'ack' | 'disconnect' | 'offreport' | 'absent' | 'reconnect' | 'verify';

export interface GuideStep { kind: StepKind; role: Role; title: string; why: string; result: string; }

export interface Guide {
  pitch: string;                       // one line for the scenario card
  asks: [string, string, string];      // what the driver, Operations and customer are wondering
  scene: string;                       // caption under the opening animation
  steps: GuideStep[];
  problem: string;
  solved: string;                      // one line for the all-complete summary
  shows: string;
  who: string[];
  benefits: string[];                  // expectations only; never presented as measured
}

const gs = (kind: StepKind, role: Role, title: string, why: string, result: string): GuideStep =>
  ({ kind, role, title, why, result });

export const GUIDES: Record<ScenarioId, Guide> = {
  failed: {
    pitch: 'Nobody home? Agree the next visit before anyone drives back.',
    asks: ['Should I go back, and when?', 'Who is handling this? Does the customer know?', 'Did anyone try to reach me?'],
    scene: 'A driver arrives with a parcel. Nobody answers the door.',
    steps: [
      gs('report', 'driver', 'Report the failed attempt',
        'Operations cannot see the doorstep. One tap gives them the first fact.',
        'Reached Operations as an unverified driver report. It does not establish that the customer was at fault.'),
      gs('assign', 'office', 'Take ownership',
        'With one named owner, the problem is not forgotten.',
        'One person is now accountable.'),
      gs('plan', 'office', 'Decide the next step',
        'A repeat trip to an empty house wastes time, fuel and staff. Confirm first.',
        'The next step is saved and visible to the team.'),
      gs('publish', 'office', 'Tell the customer',
        'The customer should hear it from us before they have to ask.',
        'Published. That is not the same as seen or confirmed.'),
      gs('confirm', 'customer', 'Confirm the redelivery',
        'A current yes from the customer is what makes a second trip worthwhile.',
        'Confirmation recorded.'),
      gs('cleared', 'driver', 'The driver is cleared',
        'Until now the driver was told not to return.',
        'The driver’s status changed after the confirmation arrived. This is not proof that the parcel was delivered.'),
      gs('close', 'office', 'Record the outcome',
        'Closing the case takes it off the attention list.',
        'Outcome recorded by Operations. The delivery itself is simulated.'),
    ],
    problem: 'A delivery failed because nobody answered, and nobody knew who should act next.',
    solved: 'Nobody home: the next visit was agreed with the customer before anyone drove back.',
    shows: 'Each step above was read from saved events. No return trip was cleared without the customer’s confirmation.',
    who: ['Driver: knows whether to return', 'Operations: one clear owner', 'Customer: informed and consulted'],
    benefits: ['Fewer unnecessary repeat trips', 'Less customer uncertainty', 'Clearer accountability'],
  },
  delayed: {
    pitch: 'Spot a late delivery automatically, own it, and tell the customer first.',
    asks: ['Does the office have my latest information?', 'Which delivery needs attention first?', 'Where is my parcel? Will I have to call?'],
    scene: 'The promised time passes. Nobody has said a word.',
    steps: [
      gs('detect', 'office', 'See the detected delay',
        'Nobody had to notice. SwiftRoute compared the promised time with the clock.',
        'Delay flagged automatically. The reason stays unknown until someone reports it.'),
      gs('assign', 'office', 'Take ownership',
        'An unowned delay is easy to ignore.',
        'One person is now accountable.'),
      gs('plan', 'office', 'Plan the investigation',
        'The app records the plan. Contacting the driver happens outside the app.',
        'Plan saved. Nothing has been claimed about the cause.'),
      gs('publish', 'office', 'Update the customer',
        'The customer hears about it before they need to call.',
        'Published. The wording makes no claim about why it is late.'),
      gs('ack', 'customer', 'Acknowledge the update',
        'The acknowledgement tells Operations the customer knows.',
        'Operations received it. The delivery is not resolved; it is being handled.'),
    ],
    problem: 'A delivery passed its promised time and no one had flagged it.',
    solved: 'A late delivery: found automatically, owned, and communicated to the customer.',
    shows: 'A rule found the delay, not a person. The app invented no reason and made no contact with the driver.',
    who: ['Operations: delay found without manual checking', 'Customer: told before having to ask'],
    benefits: ['Faster awareness of delays', 'Clear ownership', 'Fewer “where is my parcel?” calls'],
  },
  outage: {
    pitch: 'Keep a driver’s report safe when the signal drops, and send it when it returns.',
    asks: ['Was my report saved, or must I repeat it?', 'Why is there no news from the driver?', 'Does anyone know what is happening?'],
    scene: 'A driver loses signal while trying to report a problem.',
    steps: [
      gs('disconnect', 'driver', 'Lose the connection',
        'This switches off the driver’s real database connection. Only the driver is affected.',
        'The driver is disconnected from the shared database.'),
      gs('offreport', 'driver', 'Report anyway',
        'A driver should not have to wait for signal to report.',
        'Saved on this device. Not yet confirmed by the server.'),
      gs('absent', 'office', 'Check Operations',
        'Saving on the device is not the same as sharing. The office still cannot see it.',
        'Confirmed: the report has not reached Operations.'),
      gs('reconnect', 'driver', 'Restore the connection',
        'When the connection returns, the database sends the waiting report.',
        'The report is confirmed by the shared database.'),
      gs('verify', 'office', 'Verify the arrival',
        'The report should arrive once, carrying the time it was made.',
        'One report arrived, with its original time.'),
    ],
    problem: 'A driver reported a problem while offline. Would it be lost?',
    solved: 'No signal: the driver’s report was kept on the device and arrived exactly once.',
    shows: 'The report stayed on the device, stayed invisible to Operations while offline, then arrived exactly once.',
    who: ['Driver: no need to repeat the report', 'Operations: an honest view of what has and has not arrived'],
    benefits: ['Fewer lost reports in poor coverage', 'A clear line between saved and shared', 'Less re-reporting by phone'],
  },
};
