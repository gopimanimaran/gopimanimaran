window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "temporal",
  "group": "2. Key Technologies",
  "navTitle": "Temporal",
  "title": "Temporal Deep Dive for System Design Interviews",
  "subtitle": "Durable execution in code: Workflows vs Activities, deterministic replay, durable timers & Signals, History Shards + transactional outbox Transfer Tasks, Sticky Execution, and when NOT to use it.",
  "source": "Hello Interview — Temporal Deep Dive (from NotebookLM)",
  "patterns": [
    "Async Jobs",
    "Resilience & Faults"
  ],
  "meta": [
    {
      "label": "Core Abstraction",
      "value": "Workflow (replayable) + Activity (external I/O)"
    },
    {
      "label": "Key Rule",
      "value": "Workflow code MUST be deterministic!"
    },
    {
      "label": "Waiting Cost",
      "value": "Durable Timers & Signals (0 idle workers!)"
    },
    {
      "label": "Interview Warning",
      "value": "Ask before dropping in — may hide the problem"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "TL;DR",
      "title": "TL;DR & Interactive Durable Replay Simulator",
      "blocks": [
        {
          "type": "ul",
          "items": [
            "**What it is:** A **durable execution** workflow orchestrator. Write multi-step processes like normal sequential code (`chargeCustomer` → `reserveInventory` → `waitUntilDelivered` → `sendReviewEmail`) that survive server crashes, retries, and **days/months of waiting**.",
            "**Two code types:** **Workflows** hold replayable *orchestration logic* (must be **deterministic** — no raw wall clocks, DB calls, or HTTP calls!). **Activities** execute *external side effects* (Stripe, DB writes, shipping APIs) and have their results saved in **Event History**.",
            "**Durable waits with zero idle processes:** **Durable Timers** (`sleep(5 days)`) and **Signals** (external webhooks like `PackageDelivered`) park execution in storage and wake a Worker only when due.",
            "**Still need idempotency:** If Stripe succeeds and the Worker crashes *before* reporting completion, Temporal retries the Activity — make external side effects idempotent!"
          ]
        },
        {
          "type": "kpis",
          "items": [
            {
              "value": "4 Services",
              "label": "Frontend • History • Matching • Your Workers"
            },
            {
              "value": "0 Idle Workers",
              "label": "Sleeping Workflows consume storage, not threads"
            },
            {
              "value": "Sticky Queue",
              "label": "In-memory Workflow Cache avoids full replay"
            },
            {
              "value": "PG / MySQL / C*",
              "label": "Self-hosted durable persistence options"
            }
          ]
        },
        {
          "type": "widget_temporal_replay"
        }
      ]
    },
    {
      "num": "2",
      "short": "Evolution",
      "title": "Basics-to-Advanced Evolution (Plain Function → Distributed Temporal)",
      "blocks": [
        {
          "type": "p",
          "text": "Watch how building durable execution from scratch on `processOrder(order)` naturally invents every core Temporal concept. Click **V1 → V4** or toggle **Raw Table**."
        },
        {
          "type": "stepper",
          "stages": [
            {
              "stage": "V1 Naive",
              "title": "Single Function with Polling `sleep(5 days)`",
              "change": "Runs `chargeCustomer`, `reserveInventory`, `requestShipment`, then loops `while not isDelivered: sleep(5 days)` before `sendReviewEmail` inside one server process.",
              "solved": "Super readable sequential business logic — zero orchestration plumbing.",
              "tradeoff": "Server crash after Stripe charge loses track (risks **double-charging** on restart!); holding a process alive polling for 5 days wastes servers.",
              "why": "Every multi-step app eventually tries to bolt DB state flags + crons + queues onto this function.",
              "mermaid": "flowchart LR\n  Fn[\"processOrder()\"] --> S[\"Stripe Charge\"]\n  S -.->|\"CRASH!\"| Lost[\"Did we charge? No record!\"]\n  Fn --> Sl[\"while (!delivered): sleep(5d)\\n(Pins server RAM!)\"]"
            },
            {
              "stage": "V2 Replay History",
              "title": "Workflow + Activities + Durable Event History",
              "change": "Splits code into **Workflow** (orchestration) and **Activities** (external calls). Persists every completed result (`ChargeCustomerCompleted { paymentId_123 }`) so a replacement Worker **replays** from line 1, returning saved results instead of re-calling Stripe.",
              "solved": "Survives mid-function crashes automatically without re-running completed steps.",
              "tradeoff": "Non-deterministic code (`currentTime() < 5:00 PM` jumping from 4:59 → 5:03 PM during replay!) breaks history matching!",
              "why": "External side effects still need **idempotency keys** for the tiny crash-before-record window.",
              "mermaid": "flowchart LR\n  WB[\"Worker B (Replay)\"] --> H[(\"Event History\\nCharge=paymentId_123\\nReserve=res_456\")]\n  H -.->|\"Skip completed!\"| WB\n  WB -->|\"Run unfinished only\"| Sh[\"Activity: requestShipment\"]"
            },
            {
              "stage": "V3 Deterministic + Waits",
              "title": "SDK Logical Clock + Durable Timers + Signals",
              "change": "Routes time/randomness through Temporal's **deterministic SDK** (returns recorded 4:59 PM on replay). Replaces `sleep(5 days)` with durable **Timer Tasks** (`TimerStarted` / `TimerFired`) and carrier polling with **Signals** (`PackageDelivered` webhook appended to history).",
              "solved": "Consistent replay across machines + Workflows can sleep for **days or months** consuming zero live Worker threads.",
              "tradeoff": "Replaying very long histories from scratch on every single step gets expensive if done naively.",
              "why": "Timer outages delay firing slightly — they never erase persisted timers.",
              "mermaid": "flowchart LR\n  WH[\"Carrier Webhook\"] -->|\"Signal: PackageDelivered\"| Hist[(\"History Service\")]\n  T[\"Durable Timer Task\\n(fireAt: May 15)\"] --> Hist\n  Hist -->|\"Wakes Workflow\"| W[\"Available Worker\"]"
            },
            {
              "stage": "V4 Scaled Cluster",
              "title": "Sharded History + Outbox + Matching + Sticky Cache",
              "change": "Shards Workflows across **History Service** shards (persisting **Event History + Mutable State + Transfer Task** atomically — a built-in transactional outbox!). **Matching Service** partitions **Task Queues** for specialized Worker fleets (payments, GPU, email). Workers keep an in-memory **Workflow Cache** via **Sticky Queues**.",
              "solved": "Scales orchestration & Activity fleets independently (more email backlog → add email Workers; more state updates → add History/DB). Avoids replaying long histories on the happy path!",
              "tradeoff": "Operational complexity of running Temporal (or using managed Temporal Cloud); Workflow code still obeys strict determinism constraints.",
              "why": "Event History guarantees **correctness**; Sticky Execution + cache deliver **performance**.",
              "mermaid": "flowchart TD\n  C[\"Clients / Webhooks\"] --> FE[\"Frontend (Stateless)\"]\n  W[\"Worker Fleets\\n(Workflow + Sticky Cache / GPU / Pay)\"] <-->|\"Poll Task Queues\"| FE\n  FE --> Hist[\"History Service\\n(Shards • Mutable State + Outbox)\"]\n  FE --> Match[\"Matching Service\\n(Partitioned Task Queues)\"]\n  Hist -->|\"Transfer / Timer Tasks\"| Match\n  Hist --> DB[(\"PG / MySQL / Cassandra\")]"
            }
          ]
        }
      ]
    },
    {
      "num": "3",
      "short": "Model & Code",
      "title": "Core Programming Model: Code, Timers & Signals",
      "blocks": [
        {
          "type": "two_col",
          "blocks": [
            {
              "type": "code",
              "title": "Temporal Workflow (Readable Sequential Orchestration)",
              "lang": "js",
              "code": "workflow processOrder(order):\n    // Each step is an Activity (result saved in Event History):\n    chargeCustomer(order)      // -> Stripe (idempotent!)\n    reserveInventory(order)    // -> Inventory DB\n    requestShipment(order)     // -> Shipping API\n\n    // Durable wait: 0 live workers until Signal or Timer!\n    waitUntilDelivered(order)  // woken by PackageDelivered Signal\n\n    sendReviewEmail(order)"
            },
            {
              "type": "code",
              "title": "Event History Replay Log (Concept)",
              "lang": "text",
              "code": "ChargeCustomerCompleted   { result: paymentId_123 }\nReserveInventoryCompleted { result: reservationId_456 }\nRequestShipmentCompleted  { result: shipmentId_789 }\nTimerStarted              { fireAt: May 15, 10:00 AM }\nPackageDelivered          { carrier: 'UPS' }  // Signal!\nTimerFired                // (or skipped if delivered early)\nSendReviewEmailCompleted"
            }
          ]
        },
        {
          "type": "mermaid",
          "title": "Sticky Execution + Fallback Replay (Performance Meets Correctness)",
          "code": "sequenceDiagram\n  participant M as Matching Service\n  participant WA as Worker A (Sticky Cache)\n  participant WB as Worker B (Cold)\n  participant H as History Service\n  M->>WA: Task 1 via Sticky Queue (Warm Cache Hit!)\n  Note over WA: Fast! No full history replay needed\n  WA--xM: Worker A CRASHES (cache evicted!)\n  M->>WB: Next task routed via Normal Task Queue\n  WB->>H: Fetch Event History\n  WB->>WB: Replay history -> reconstruct state -> continue!"
        },
        {
          "type": "table",
          "headers": [
            "Temporal Component",
            "Owns What?",
            "How It Scales"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Frontend Service**",
              "Stateless API gateway for clients & Workers",
              "Add stateless Frontend instances"
            ],
            [
              "**History Service**",
              "Fixed **History Shards**, **Event History**, **Mutable State** (materialized current view), internal **Transfer & Timer Tasks** (transactional outbox!)",
              "Add History instances (reassign shards) & scale DB (PG / MySQL / Cassandra)"
            ],
            [
              "**Matching Service**",
              "Named **Task Queues** (`payments`, `shipping`, `email`) + Worker polling delivery",
              "Partition hot Task Queues across Matching nodes"
            ],
            [
              "**Workers**",
              "Your actual Workflow & Activity code *(Temporal server never runs user code!)*",
              "Scale specialized Worker fleets per queue (CPU, GPU, isolated payments)"
            ]
          ]
        }
      ]
    },
    {
      "num": "4",
      "short": "When to Use",
      "title": "Where Hello Interview Uses Temporal (and When NOT to Use It)",
      "blocks": [
        {
          "type": "table",
          "headers": [
            "System / Scenario",
            "Fit?",
            "Why / Better Alternative"
          ],
          "rows": [
            [
              "**Uber** (offer ride → wait 10s → next driver)",
              "**YES**",
              "Stateful wait + timeout + sequential fallback loop cleanly modeled as a Workflow"
            ],
            [
              "**YouTube** (split → parallel transcode → join DAG)",
              "**YES**",
              "Recovers partial DAG progress automatically if a worker crashes mid-transcode"
            ],
            [
              "**Flash Sale** (durable hold expiry timer)",
              "**YES**",
              "Durable timer expires inventory reservations outside the Sale Service"
            ],
            [
              "**Notification System** (single async job)",
              "**NO — use SQS**",
              "Exposing queue delivery & retry mechanics *is* the core design; SQS is simpler"
            ],
            [
              "**High-volume continuous streams**",
              "**NO — use Kafka**",
              "Temporal is NOT a replacement for Kafka/event streaming platforms"
            ]
          ]
        },
        {
          "type": "callout",
          "tone": "trap",
          "title": "Big Interview Warning: Ask Before Dropping the 'Temporal' Box!",
          "text": "Not every interviewer allows Temporal — if **durable workflow orchestration** *is* the hard part of the interview, dropping Temporal solves the whole prompt in one box. The upside: knowing **History Shards + Mutable State + Outbox Transfer Tasks + Timer Tasks + Sticky Workers** lets you **design Temporal yourself** if asked!"
        }
      ]
    },
    {
      "num": "5",
      "short": "Limitations & Traps",
      "title": "4 Key Limitations & Top Senior Traps",
      "blocks": [
        {
          "type": "ol",
          "items": [
            "**Don't call Stripe/DBs/wall-clock directly inside a Workflow:** Replay re-executes Workflow lines — external calls and nondeterministic reads (`currentTime()`, random UUIDs) belong in **Activities** or Temporal's deterministic SDK helpers.",
            "**Don't skip idempotency on Activities:** If Stripe charges the card and the Worker crashes *before* reporting `ActivityCompleted`, Temporal **retries the Activity** — use idempotency keys!",
            "**Don't confuse Worker scaling with History scaling:** An email backlog needs more **email Workers**; a bottleneck in Workflow state transitions needs more **History / DB capacity**, NOT more Workers.",
            "**Don't treat Mutable State as the source of truth:** **Mutable State** is a materialized view for fast *\"what's pending right now?\"* lookups; **Event History** is the authoritative durable log."
          ]
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "Which part of a Temporal application should perform an external operation such as charging a card? (Hello Interview Quiz #1)",
      "options": [
        "An Activity",
        "Mutable State",
        "A Signal",
        "A Workflow's replay loop"
      ],
      "correct": 0,
      "answer": "**An Activity.** Workflows contain deterministic, replayable orchestration logic; **Activities** execute external side effects (Stripe, DB writes, shipping APIs) and have their results recorded durably in Event History so replays never re-run them."
    },
    {
      "type": "open",
      "question": "Explain why **non-deterministic code** (like `if currentTime() < 5:00 PM`) breaks Temporal replay — and how Temporal solves it.",
      "answer": "If the first run executes at **4:59 PM** (`requestSameDayPickup`) and a crashed Worker replays at **5:03 PM** (`requestNextDayPickup`), the new execution diverges from the recorded `RequestSameDayPickupCompleted` event in Event History. Temporal fixes this via **deterministic SDK APIs** that record and return the original logical time on replay."
    },
    {
      "type": "open",
      "question": "How does Temporal guarantee that updating Workflow state and scheduling the next task never get split by a crash?",
      "answer": "The **History Service** uses an internal **transactional outbox**: it commits the updated **Event History**, **Mutable State**, and a durable **Transfer Task** (or **Timer Task**) together in one DB transaction. Even if History crashes right after commit, a background processor reads the persisted task and dispatches it to **Matching**."
    },
    {
      "type": "open",
      "question": "What is **Sticky Execution**, and why doesn't losing a Worker's cache corrupt a Workflow?",
      "answer": "Workers keep reconstructed Workflow state in an in-memory **Workflow Cache** and poll a worker-specific **Sticky Queue** so subsequent tasks skip full replay (**performance**). If that Worker crashes or evicts the entry, the next task routes via the **normal Task Queue** to another Worker, which replays **Event History** (**correctness**)."
    },
    {
      "type": "open",
      "question": "Why does Temporal STILL require external calls like Stripe to be **idempotent**?",
      "answer": "Because replay only skips steps whose completion is already recorded in Event History. If the `chargeCustomer` Activity successfully charges Stripe and the Worker crashes **before reporting completion** back to Temporal, Temporal will retry that Activity — without an idempotency key, the customer gets double-charged."
    },
    {
      "type": "twist",
      "question": "Your `processOrder` Workflow reads the machine clock (`if Date.now() < 5 PM`), calls Stripe directly inside the Workflow body, AND your Temporal email Task Queue falls 500k jobs behind. What goes wrong and how do you fix all three?",
      "answer": "Direct Stripe calls get **re-executed on every replay**, raw `Date.now()` causes **non-determinism mismatch crashes**, and scaling History won't drain an Activity backlog.",
      "bullets": [
        "**Move Stripe to an Activity + Idempotency Key:** Wrap `chargeCustomer` as an **Activity** so results save to Event History, and pass an idempotency key to Stripe for crash-before-ack retries.",
        "**Fix Non-Determinism:** Replace raw `Date.now()` with Temporal's **Workflow-safe SDK clock** (replays return the exact recorded `4:59 PM` timestamp).",
        "**Scale the Right Fleet:** Add more **email Worker** instances polling the `email` Task Queue (separate from payment/GPU queues); only scale **History/DB** if Workflow *state updates* themselves saturate."
      ]
    }
  ]
});
