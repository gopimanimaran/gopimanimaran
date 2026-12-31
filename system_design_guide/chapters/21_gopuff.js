window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "gopuff",
  "group": "3. Problem Breakdowns",
  "navTitle": "Gopuff (Local Delivery)",
  "title": "Design a Local Delivery Service Like Gopuff",
  "subtitle": "Read-heavy local inventory breakdown: Item vs Inventory modeling, 10k DCs + 60-mile pruning before external Travel Time API, 20k QPS Redis caching (1m TTL) + zip-prefix sharded Postgres replicas, SERIALIZABLE orders vs Ticketmaster locks.",
  "source": "Hello Interview — Design Local Delivery Service / Gopuff (from NotebookLM)",
  "patterns": [
    "Contention",
    "Geo",
    "Resilience & Faults"
  ],
  "meta": [
    {
      "label": "Scale Estimate",
      "value": "10k DCs • 100k items • O(10M orders/day)"
    },
    {
      "label": "Read QPS Math",
      "value": "10M/100k × 10 / 0.05 = 20k QPS (<100 ms)"
    },
    {
      "label": "Ordering Consistency",
      "value": "Strong (Postgres SERIALIZABLE txn)"
    },
    {
      "label": "Core Stack",
      "value": "Postgres (Zip-Sharded) • Redis (1m) • Nearby Svc"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "Requirements",
      "title": "Requirements, Class-vs-Instance Entities & APIs",
      "blocks": [
        {
          "type": "two_col",
          "blocks": [
            {
              "type": "callout",
              "tone": "verdict",
              "title": "Functional Requirements (Strict Scope!)",
              "items": [
                "**1.** Query **availability of items deliverable within 1 hour** by user location (*union across nearby DCs*).",
                "**2.** Order **multiple items at the same time**.",
                "*Below the line:* Payments, driver routing/delivery, catalog search APIs, cancellations & returns."
              ]
            },
            {
              "type": "callout",
              "tone": "info",
              "title": "Non-Functional Requirements",
              "items": [
                "**Low-latency reads:** **`< 100 ms`** availability checks (supports search).",
                "**Strong ordering consistency:** Two buyers cannot purchase the same physical item.",
                "**Scale:** **`10k DCs`** (real Gopuff: 500+), **`100k catalog items`**, **`O(10M orders/day)`** → **`~20k read QPS`**."
              ]
            }
          ]
        },
        {
          "type": "p",
          "text": "**Crucial Entity Distinction (Class vs. Instance!):** **`Item`** = catalog SKU type (e.g., *Cheetos*), **`Inventory`** = physical stock instance located at a specific DC (summed across nearby DCs!), **`DistributionCenter`** = physical micro-warehouse location, **`Order`** = collection of ordered Inventory + shipping/billing. *(Note: in full e-commerce, Catalog & Search/Elasticsearch usually live in separate DBs — kept inside Postgres here for simplicity.)*"
        },
        {
          "type": "code",
          "title": "2 Simple APIs (Pass Location to BOTH Availability AND Order!)",
          "lang": "http",
          "code": "# 1. Paginated availability lookup (union across all DCs within 1-hr drive!)\nGET  /availability?lat=18.50&long=73.92&keyword=cheetos&page=1   -> { items: [...], qty }\n\n# 2. Place multi-item order (re-verify location & stock within 1 hr server-side!)\nPOST /orders   Body: { lat: 18.50, long: 73.92, items: [ { itemId, qty } ] }   -> Order"
        },
        {
          "type": "widget_gp_sim"
        }
      ]
    },
    {
      "num": "2",
      "short": "HLD",
      "title": "Final Scaled Architecture (3 Services + Sharded Postgres + Redis)",
      "blocks": [
        {
          "type": "mermaid",
          "title": "Gopuff Final Architecture (In-Mem DC Pruning + Redis 1m Cache + Zip-Sharded Postgres)",
          "code": "flowchart TD\n  C[\"Customer App\"] --> GW[\"API Gateway / LB\"]\n  GW -->|\"GET /availability (<100ms)\"| AvS[\"Availability Service\"]\n  GW -->|\"POST /orders\"| OrdS[\"Orders Service\"]\n  AvS --> NS[\"Nearby Service\\n(5-min DC RAM Sync + 60mi Prune)\"]\n  OrdS --> NS\n  NS -->|\"~8 Surviving DCs Only\"| TT[\"External Travel Time API\\n(Traffic + Rivers + Bridges)\"]\n  AvS <-->|\"TTL = 1 min\"| R[(\"Redis Inventory Cache\\n(Invalidated on Order Write)\")]\n  AvS -->|\"Read Replicas\\n(Zip 3-Digit Region Shard)\"| PGR[(\"Postgres Replicas\")]\n  OrdS -->|\"SERIALIZABLE Txn\\n(Leader + Invalidate Cache)\"| PGL[(\"Postgres Leaders\\nInventory • Items • Orders\")]\n  PGL -.->|\"Replication\"| PGR"
        },
        {
          "type": "p",
          "text": "**Read-Scaling Math:** `10M orders/day ÷ 100k sec/day × 10 pages viewed ÷ 0.05 conversion rate` = **`20,000 availability queries/sec`**! Caching hot lookups (`TTL = 1m` + invalidation on order write) plus read replicas sharded by **first 3 digits of zipcode** handles this cleanly under **`100 ms`**."
        }
      ]
    },
    {
      "num": "3",
      "short": "Consistency & Orders",
      "title": "Atomic Multi-Item Ordering: Single Postgres Txn vs. Distributed Locks",
      "blocks": [
        {
          "type": "table",
          "headers": [
            "Approach",
            "How It Works",
            "Failure Modes / Trade-offs",
            "Verdict"
          ],
          "rows": [
            [
              "**Two Stores + Distributed Lock**",
              "Separate Orders DB & Inventory KV store; lock each item → create order → decrement → unlock",
              "**Crash after order insert** before decrement leaves stock oversold; **overlapping carts (`A+B`) deadlock** (U1 holds A, U2 holds B)!",
              "Needs recovery sweeper + lock ordering"
            ],
            [
              "**Single Postgres `SERIALIZABLE` Txn**",
              "Keep `Inventory` & `Orders` together; 1 txn checks `A,B,C > 0`, marks ordered, inserts `Orders`/`OrderItems`, commits",
              "All-or-nothing (avoids shipping device w/o battery — give clear error if 1 item fails); slight write contention on leader",
              "Best interview default!"
            ],
            [
              "**Async Saga / Soft-Confirm (Staff+ Pushback)**",
              "Real grocery apps (e.g., Whole Foods) accept orders, skip cache on review, reserve asynchronously & allow **substitutions / skip item**",
              "Warehouse miscounts/damage break \"perfect\" locks anyway! Requires **compensation** (`InProgress` + `expires` sweeper / CDC Kafka worker)",
              "Great Staff+ nuance"
            ]
          ]
        },
        {
          "type": "callout",
          "tone": "lab",
          "title": "Why Does Ticketmaster Recommend Redis TTL Locks While Gopuff Uses Postgres Txns?",
          "text": "Compare the **resource shape**: **Ticketmaster** locks **scarce unique seats** (binary `1/0`, high price & abandonment during 10m checkout → fast Redis TTL lock + OCC backstop). **Gopuff** orders **mass-quantity SKUs** (low abandon rate, instant checkout with no long hold window, warehouse shrinkage happens anyway) — so keeping `Inventory` + `Orders` inside **one ACID Postgres DB** avoids distributed-lock complexity, deadlocks, and crash gaps!"
        }
      ]
    },
    {
      "num": "4",
      "short": "Drive Time & Reads",
      "title": "Deep Dive 1 & 2: Traffic-Aware Drive Time & 20k QPS Scaling",
      "blocks": [
        {
          "type": "stepper",
          "stages": [
            {
              "stage": "V1 Naive",
              "title": "SQL Euclidean / Haversine Distance + Single DB",
              "change": "Queries all 10k DCs with straight-line math (`Haversine`) and runs live `SUM()` joins directly on 1 Postgres leader.",
              "solved": "Zero external API cost; simple SQL setup.",
              "tradeoff": "**Wrong delivery radius!** A DC across a river or jammed bridge might be 5 miles away yet **90 min drive time**. Single DB chokes at **20k QPS**.",
              "why": "Straight-line distance ≠ 1-hour drive time SLA!",
              "mermaid": "flowchart LR\n  Q[\"20k QPS + Lat/Lon\"] --> DB[(\"1 Postgres Leader\\nHaversine ignores rivers/traffic!\")]"
            },
            {
              "stage": "V2 External API",
              "title": "Call External Travel Time API on Every DC",
              "change": "Replaces Haversine with an external traffic-aware **Travel Time Service** across all 10,000 DCs per query.",
              "solved": "Accurate real-world drive times including rivers, borders & traffic.",
              "tradeoff": "**Massive waste & latency:** `10,000` DC evaluations per request destroys `< 100 ms` budget and external API bills!",
              "why": "99.9% of DCs are hundreds or thousands of miles away — no need to ask traffic APIs about them.",
              "mermaid": "flowchart LR\n  Q[\"User (lat, lon)\"] --> TT[\"Travel API × 10,000 DCs!\\n(Budget + Latency Blown)\"]"
            },
            {
              "stage": "V3 Pruned Nearby",
              "title": "5-Min In-Mem DC Sync + 60-Mile Pre-Filter → Travel Time API",
              "change": "`Nearby Service` caches all 10k DC coordinates in memory (syncs DB every **~5 min**). First prunes candidates within **60 miles** (optimistic max 1-hr drive), then queries the external Travel Time API **only on those few survivors**!",
              "solved": "Real traffic accuracy at tiny fraction of API cost & latency!",
              "why": "Classic funnel pattern: cheap coarse filter in RAM → expensive accurate check on handful of candidates.",
              "mermaid": "flowchart LR\n  RAM[\"10k DCs in RAM\\n(5m DB sync)\"] -->|\"60-mi Radius Prune\"| Few[\"~8 Candidate DCs\"]\n  Few --> TT[\"Travel Time API\\n(<= 1 hr w/ traffic)\"]"
            },
            {
              "stage": "V4 Cached + Zip-Sharded",
              "title": "Redis Availability Cache (1m TTL) + Zip-Prefix Sharded Replicas",
              "change": "Caches availability responses in **Redis (`TTL = 1 min`)**, invalidated by `Orders Service` on purchase. Groups nearby DCs by **first 3 digits of zipcode** (`~1,000` prefixes hashed into shards) with **Postgres Read Replicas** for availability and **Leader** for `SERIALIZABLE` orders.",
              "solved": "Sustains **20k QPS `< 100 ms`** while keeping reads localized to **1–2 partitions** and writes strictly atomic.",
              "tradeoff": "Invalidation coordination on writes; replica lag (briefly shows sold-out item until leader rejects order cleanly — skip cache on final review!).",
              "why": "Pairs **AP/cached read replicas** with **CP/leader atomic writes**!",
              "mermaid": "flowchart LR\n  Av[\"Availability (20k QPS)\"] --> R[\"Redis (1m TTL)\"]\n  R -.->|\"Miss\"| Rep[(\"Postgres Read Replicas\\nZip 3-Digit Shard\")]\n  Ord[\"Orders Service\"] --> Lead[(\"Postgres Leader\\nSERIALIZABLE + Invalidate R\")]"
            }
          ]
        }
      ]
    },
    {
      "num": "5",
      "short": "Level Bar",
      "title": "Open Clarifications & Level Expectations (E4 → Staff+)",
      "blocks": [
        {
          "type": "ul",
          "items": [
            "**Clarify early with your interviewer:** Must all items in a cart come from **1 single DC** or can an order split across **multiple DCs**? (Changes query & fulfillment dramatically!)",
            "**Row-per-item vs. `quantity` column:** Track `quantity` per `(dc_id, item_id)` at scale rather than 1 DB row per physical bag of Cheetos (or reserve rows lazily).",
            "**Sync vs. Async order UX:** Users expect confirmation within ~5s — either synchronous `POST /orders`, or return `order_id` immediately + poll `GET /orders/:id/status` (~1s)."
          ]
        },
        {
          "type": "table",
          "headers": [
            "Level",
            "Focus",
            "Bar to Pass Gopuff"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Mid-Level (E4)**",
              "80% breadth / 20% depth",
              "Clean `Item` vs `Inventory` entities, both APIs, working availability + ordering routes."
            ],
            [
              "**Senior (E5)**",
              "60% breadth / 40% depth",
              "Speeds through HLD → atomic **`SERIALIZABLE` Postgres** ordering + **Redis/replica read scaling**."
            ],
            [
              "**Staff+**",
              "40% breadth / 60% depth",
              "**60-mile DC pruning**, **zip-prefix sharding**, cache invalidation, plus **pushback/Saga substitutions** nuance."
            ]
          ]
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "Using Hello Interview's estimate (`10M orders/day`, `100k sec/day`, `10 pages viewed/order`, `5%` conversion rate), what is the expected availability **read QPS**?",
      "options": [
        "100 queries/sec",
        "1,000 queries/sec",
        "20,000 queries/sec",
        "200,000 queries/sec"
      ],
      "correct": 2,
      "answer": "**20,000 queries/sec!** Math: `(10M / 100k) × 10 / 0.05 = 100 × 200 = 20,000 QPS` — making caching + read replicas essential to stay under `<100 ms`."
    },
    {
      "type": "open",
      "question": "Why is the distinction between **`Item`** and **`Inventory`** so important in Gopuff's data model?",
      "answer": "Like **Class vs. Instance** in OOP: **`Item`** is the catalog SKU type (e.g., *Cheetos*), whereas **`Inventory`** tracks physical stock located at a specific **`DistributionCenter`**. User availability sums `Inventory` across all nearby DCs deliverable in 1 hour."
    },
    {
      "type": "open",
      "question": "Why does **`Nearby Service`** filter 10k DCs by a **60-mile radius in memory** before calling the external **Travel Time API**?",
      "answer": "Straight-line Haversine distance ignores **rivers, borders, and rush-hour traffic** (violating the 1-hr drive-time SLA), yet calling an external traffic API on all **10,000 DCs** destroys `<100 ms` latency and API cost. Syncing DCs into RAM every ~5 min and pruning to **60 miles** (max plausible 1-hr drive) cuts API calls down to just the handful of plausible DCs!"
    },
    {
      "type": "open",
      "question": "Explain the **two nasty failure modes** of using *two separate data stores + distributed lock* for Gopuff orders, and how a **single Postgres `SERIALIZABLE` txn** avoids both.",
      "answer": "**(1) Partial crash:** crashing after creating the order but before decrementing inventory risks overselling (needs sweepers). **(2) Deadlocks:** User 1 locks item A and User 2 locks item B while both need `A + B`. Putting `Orders` and `Inventory` inside **one Postgres DB** under a `SERIALIZABLE` transaction makes multi-item check + decrement + insert **atomic** (all-or-nothing!)."
    },
    {
      "type": "open",
      "question": "Why might a Staff+ engineer **push back on strict synchronous locking** in a real grocery app like Whole Foods / Gopuff?",
      "answer": "Warehouse inventory suffers **physical shrinkage, miscounts, damaged goods, and wrong pallets** — so even 100% locked DB counts still hit occasional stock-outs! Real grocery apps often skip cache on final review, **soft-confirm**, reserve asynchronously (**Saga**), and support **substitutions / skip-item** preferences rather than paying massive locking contention."
    },
    {
      "type": "twist",
      "question": "Gopuff scales to 10k DCs & 20k QPS: your system hits the Google Traffic API for all 10k DCs, splits `Orders` and `Inventory` across two DBs with naive Redis locks (users buy overlapping carts `A+B`), and serves `GET /availability` straight from 1 Postgres leader. Fix all 3 issues.",
      "answer": "You face **massive latency/API spend**, **multi-item deadlocks & crash oversells**, and **leader read saturation**.",
      "bullets": [
        "**Fix 10k DC Lookups:** Sync DC coords to **in-memory RAM (~5 min)**, prune candidates by **60-mile fixed radius**, and call the Travel Time API **only on the surviving ~8 DCs**.",
        "**Fix Deadlocks & Partial Crashes:** Co-locate `Inventory` & `Orders` in **Postgres** using a single **`SERIALIZABLE` transaction** (all-or-nothing atomic multi-item decrement) — or refactor to an ordered-lock / **Saga** w/ `InProgress` + `expires` compensation sweeper if split across shards.",
        "**Fix 20k Read QPS `<100 ms`:** Put **Redis (`TTL = 1 min`, invalidated on order writes)** in front of **Postgres Read Replicas** partitioned by hashing the **first 3 digits of zipcode** (`1–2` shards per lookup)."
      ]
    }
  ]
});
