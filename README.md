# SwiftRoute: delivery disruption management

When a delivery goes off plan, the team sees what happened, why (as reported), who owns it,
whether the customer knows and what happens next. All data is synthetic.

## Run on your computer (PowerShell)

Needs Node.js 24.12 or newer: the installed Firebase 13 packages declare that minimum.
Check with `node -v`.

    npm install
    npm start

Run the tests and the production build:

    npm test
    npm run build

Open http://localhost:4200

## Two experiences

- **Guided demo (default).** Landing page, scenario picker (any order, "N of 3 completed"), then one step at a time:
  one delivery, one stakeholder, one action. A step completes only when the saved events say so.
  Failed Delivery (SR-1001), Delayed Delivery (SR-1002), Internet Outage (SR-1009, real Firestore offline switch).
- **Full dashboard (unlocked after all three scenarios).** Three representative cases (SR-1001, SR-1002, SR-1009) with owner,
  customer communication and outcome. Search over all 500 records, detailed metrics and the driver and customer views are
  behind expandable sections. Completion is derived from events, so it survives a refresh.
- **Reset demo** starts a fresh workspace, clears progress and locks the dashboard again. It warns first if a driver report is still waiting to send.

## Two modes

| Mode | When | What is real |
|---|---|---|
| Local demo | `src/app/firebase-config.ts` still says `YOUR_...` | Workflow and offline saving. Sync between roles is simulated in one browser. |
| Firebase | You paste your web app config | Shared database sync |

## Switch to Firebase and deploy

1. In the Firebase console, create a project on the free Spark plan.
2. Enable Anonymous sign-in, create a Firestore database, register a Web app.
3. Paste the web app values into `src/app/firebase-config.ts`.
4. Run:

        npm run build
        npx firebase-tools login
        npx firebase-tools use --add
        npx firebase-tools deploy --only "firestore:rules,hosting"

## Test on the live URL (incognito window, one browser tab)

1. Driver: Simulate disconnection, report SR-1001, reload. The report must still be there.
2. Operations: SR-1001 must not appear as a failed attempt.
3. Driver: End the simulation. Operations must show it exactly once, as confirmed by the server on the driver view.
4. Complete owner, next step, update, customer confirmation and closure.
5. Real outage: load the page online, wait 10 seconds, then set DevTools > Network > Offline and reload.
   Report a delivery, reload again, go online and check that it arrives once.
6. Security: in the Firebase console Rules playground, a signed-in user who is not a member
   must be denied reading `workspaces/<id>/events/<eventId>`.

## Closure rules

All closures need an owner and a next step. Delivered cannot be recorded while the next step is a return.
Outcomes are recorded by the office; the app does not verify physical delivery.

| Outcome | Also needs |
|---|---|
| Delivered | Current customer confirmation, if the attempt failed because the customer was unavailable |
| Returned | "Arrange return to sender" as the next step, and a published update |
| Cancelled | A published update |

## Files

- `src/app/model.ts`  synthetic data, rules, state built from events
- `src/app/store.ts`  local and Firebase storage, workspace joining, offline switch
- `src/app/app.ts`, `app.html`  guided demo screens and the three dashboard views
- `src/app/ui.ts`  scenario wording (`SCENARIOS` for the dashboard guide, `GUIDES` for the guided demo)
- `firestore.rules`   database rules
- `tests/model.test.mjs`  business rule tests

## Known limits

- Rule-based suggestions, not machine learning. No real SMS or email.
- Workspaces are isolated by a secret join key. Roles are demo tabs in one browser, not real user accounts:
  whoever has the key can join in any role.
- Business rules such as closure are enforced by the app, not by the database rules.
- Event order and times rely on the device clock. Transmission time compares it with the server clock.
- Delays are flagged only while the app is open.
- The first visit needs internet. Keep one browser tab open per demo.
- A demo session restarts after 12 hours.
