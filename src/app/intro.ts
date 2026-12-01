import { NgTemplateOutlet } from '@angular/common';
import { AfterViewInit, Component, computed, ElementRef, inject, input, OnDestroy, output, signal } from '@angular/core';
import { ICONS, ROLES, ScenarioId } from './ui';

type Link = 'idle' | 'broken' | 'flow';
interface Scene { title: string; says: [string, string, string]; links: [Link, Link, Link]; on: number[]; }

// Order: driver, operations, customer. Links: driver–operations, operations–customer, driver–customer.
const STORIES: { label: string; scenes: Scene[] }[] = [
  { label: 'The gap', scenes: [
    { title: 'The door doesn’t open. The signal drops.', says: ['No signal!', '', ''], links: ['broken', 'idle', 'idle'], on: [0] },
    { title: 'The office doesn’t know.', says: ['Did they get it?', 'Any news?', ''], links: ['broken', 'broken', 'idle'], on: [0, 1] },
    { title: 'The customer is left guessing.', says: ['Go again?', 'Who has this?', 'Where is it?'], links: ['broken', 'broken', 'broken'], on: [0, 1, 2] },
  ] },
  { label: 'With SwiftRoute', scenes: [
    { title: 'One tap saves it, then sends when back online.', says: ['Reported ✓', 'Received', ''], links: ['flow', 'idle', 'idle'], on: [0, 1] },
    { title: 'One owner informs the customer.', says: ['', 'I’ve got this', 'Now I know'], links: ['idle', 'flow', 'idle'], on: [1, 2] },
    { title: 'Customer confirms. Driver is cleared.', says: ['Cleared ✓', 'On track', 'Yes, try again'], links: ['flow', 'flow', 'idle'], on: [0, 1, 2] },
  ] },
];

@Component({
  selector: 'app-intro',
  imports: [NgTemplateOutlet],
  templateUrl: './intro.html',
})
export class Intro implements AfterViewInit, OnDestroy {
  readonly localMode = input.required<boolean>();
  readonly ready = input.required<boolean>();
  readonly scenario = output<ScenarioId>();
  readonly explore = output<void>();
  readonly dashboard = output<void>();
  readonly status = input.required<Record<ScenarioId, string>>();
  readonly unlocked = input.required<boolean>();
  readonly count = computed(() => Object.values(this.status()).filter((v) => v === 'complete').length);

  readonly icons = ICONS;
  readonly stories = STORIES;
  readonly roles = [ROLES[1], ROLES[0], ROLES[2]];
  readonly nodes = [{ x: 100, y: 272 }, { x: 300, y: 112 }, { x: 500, y: 272 }];
  readonly paths = ['M118 232 Q150 128 256 112', 'M344 112 Q450 128 482 232', 'M148 276 L452 276'];
  readonly mids = [{ x: 168, y: 150 }, { x: 432, y: 150 }, { x: 300, y: 276 }];
  readonly bubbles = [{ x: 82, y: 138 }, { x: 300, y: 30 }, { x: 518, y: 138 }];

  readonly scenarios: { id: ScenarioId; icon: string; title: string; line: string }[] = [
    { id: 'failed', icon: 'alert', title: 'Failed Delivery', line: 'Nobody home? Agree the next visit first.' },
    { id: 'delayed', icon: 'clock', title: 'Delayed Delivery', line: 'Spot it. Own it. Tell the customer.' },
    { id: 'outage', icon: 'wifi', title: 'Internet Outage', line: 'Report offline. Send when back.' },
  ];
  readonly strengths = [
    ['clock', 'Delays flagged automatically'], ['shield', 'Reports kept apart from facts'],
    ['check', 'Customer-confirmed redelivery'], ['wifi', 'Offline-ready reporting'],
    ['grid', 'Full event history'], ['coin', 'Near-zero-cost design'],
  ];
  readonly decisions = [
    ['Rules, not a paid LLM', 'Known disruptions need predictable, explainable, free decisions. This is not machine learning and does not interpret free text.'],
    ['Firebase, not a dedicated server', 'Managed sign-in, database and hosting. Trade-off: free-tier quotas and workflow rules enforced in the app.'],
    ['500 synthetic records, made locally', 'Only actions are stored, which saves database writes. Real records would need importing.'],
    ['Event-based synchronization', 'Each action is a new event with a unique ID, so updates don’t overwrite each other. Ordering relies on device clocks.'],
  ];

  readonly story = signal(0);
  readonly scene = signal(0);
  readonly motion = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  readonly playing = signal(this.motion);

  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
  private observer?: IntersectionObserver;
  private readonly timer = setInterval(() => {
    if (!this.playing()) return;
    const next = (this.scene() + 1) % this.stories[this.story()].scenes.length;
    if (next === 0) this.story.update((s) => 1 - s);
    this.scene.set(next);
  }, 2800);

  /** Choosing a side by hand stops autoplay on the screen that shows its outcome. */
  pick(story: number, scene = 0) {
    this.story.set(story);
    this.scene.set(scene);
    this.playing.set(false);
  }

  ngAfterViewInit() {
    if (!this.motion || !('IntersectionObserver' in window)) return;
    this.observer = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add('in');
        this.observer!.unobserve(e.target);
      }
    }, { threshold: 0.08 });
    this.host.nativeElement.querySelectorAll('[data-reveal]').forEach((el) => {
      el.classList.add('reveal');
      this.observer!.observe(el);
    });
  }

  ngOnDestroy() {
    clearInterval(this.timer);
    this.observer?.disconnect();
  }
}
