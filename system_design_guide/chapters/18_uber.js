window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "uber",
  "group": "3. Problem Breakdowns",
  "navTitle": "Uber (Ride-Sharing)",
  "title": "Design a Ride-Sharing Service Like Uber",
  "subtitle": "End-to-end breakdown: fare estimates & ride APIs (JWT security rules), 2M writes/sec Redis Geo + TTL nuance, adaptive GPS pings, 10s Redis lock vs DB correctness, Kafka peak buffering & Temporal durable dispatch.",
  "source": "Hello Interview — Design Uber (from NotebookLM)",
  "patterns": [
    "Geo",
    "Contention",
    "Async Jobs",
    "Real-Time",
    "Resilience & Faults"
  ],
  "meta": [
    {
      "label": "Location Writes",
      "value": "10M drivers / 5s = ~2M writes/sec"
    },
    {
      "label": "Peak Demand",
      "value": "100k ride reqs from same venue • <1 min match"
    },
    {
      "label": "Core Stack",
      "value": "Redis Geo • Kafka • Temporal • ACID DB"
    },
    {
      "label": "Interview Focus",
      "value": "Spatial index + Locking + Timeout workflow"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "Requirements",
      "title": "Requirements, Entities & API Security Rules",
      "blocks": [
        {
          "type": "two_col",
          "blocks": [
            {
              "type": "callout",
              "tone": "verdict",
              "title": "Functional Requirements (Core vs. Out of Scope)",
              "items": [
                "**1.** Rider inputs pickup + destination → gets **fare estimate**.",
                "**2.** Rider requests a ride using that fare ID.",
                "**3.** System matches rider with a **nearby available driver**.",
                "**4.** Driver accepts/declines & navigates via pickup/drop-off coords.",
                "*Below the line:* Ratings, advance scheduling, ride tiers (X / XL / Comfort)."
              ]
            },
            {
              "type": "callout",
              "tone": "info",
              "title": "Non-Functional Requirements",
              "items": [
                "**Low-latency matching:** `< 1 min` to match or report failure.",
                "**Strong consistency in matching:** 1 driver offered per ride at a time; **1 ride offer at a time** per driver (10s window).",
                "**High throughput / peaks:** `~10M drivers` pinging every ~5s (`2M/s`); **100k concurrent requests** from a single stadium/airport."
              ]
            }
          ]
        },
        {
          "type": "p",
          "text": "**Core Entities (5):** `Rider`, `Driver` (vehicle, availability), `Fare` (pickup, dest, estimate, ETA — persisted so abandoned quotes remain queryable for pricing analytics!), `Ride` (state, route, actual fare, timestamps), and `Location` (driver lat/lon + last updated ts)."
        },
        {
          "type": "code",
          "title": "Core REST APIs (Never Trust Client Identity or Fare Amounts!)",
          "lang": "http",
          "code": "# 1. Fare estimate (persisted for analytics/pricing audit, not just ephemeral cache!)\nPOST /fare                 Body: { pickupLocation, destination }  -> Fare\n\n# 2. Request ride (pass fareId ONLY — retrieve fareEstimate server-side from DB!)\nPOST /rides                Body: { fareId }                       -> Ride\n\n# 3. Driver real-time location ping (driverId comes from JWT/session, NEVER body!)\nPOST /drivers/location     Body: { lat, long }                    -> Success/Error\n\n# 4. Driver accept/deny offer (timestamps generated server-side!)\nPATCH /rides/:rideId       Body: { accept | deny }                -> Ride (w/ pickup coords)"
        },
        {
          "type": "widget_uber_sim"
        }
      ]
    },
    {
      "num": "2",
      "short": "HLD",
      "title": "High-Level Architecture & Final Scaled Design",
      "blocks": [
        {
          "type": "mermaid",
          "title": "Uber End-to-End Architecture (Geo-Sharded + Redis Geo + Kafka + Temporal)",
          "code": "flowchart TD\n  RC[\"Rider Client (iOS/Android)\"] --> GW[\"API Gateway / LB\\n(JWT Auth + Rate Limit)\"]\n  DC[\"Driver Client\\n(Adaptive GPS Sensors)\"] --> GW\n  GW -->|\"/fare, /rides, PATCH\"| RS[\"Ride Service\"]\n  GW -->|\"/drivers/location\"| LS[\"Location Service\"]\n  RS --> Maps[\"3rd-Party Mapping API\\n(Distance / ETA)\"]\n  RS --> DB[(\"Primary ACID DB\\n(Geo-Sharded + Replicas)\\nFare • Ride • Driver\")]\n  RS -->|\"Enqueue Match\"| K[[\"Kafka (Geo-Partitioned)\\n+ Priority / Dynamic Scale\"]]\n  K --> RMS[\"Ride Matching Service\\n(Temporal Workflow • 10s Timer)\"]\n  LS -->|\"GEOADD (2M/s max)\"| RGeo[(\"Redis Geo Cluster\\n(52-bit Geohash ZSET)\")]\n  RMS -->|\"GEOSEARCH\"| RGeo\n  RMS <-->|\"SET lock:driver:id NX EX 10\"| RLock[(\"Redis Locks\")]\n  RMS -->|\"APNs / FCM\"| Notif[\"Notification Service\"] --> DC"
        },
        {
          "type": "p",
          "text": "**Why APNs / FCM (+ Real-Time Option):** Matching pushes offers to drivers via **APNs / FCM** (`PATCH /rides/:rideId` responds with pickup coordinates for on-device GPS). If the interviewer asks for live in-app car-pin movement, layer **WebSockets / SSE** on top of the Location pipeline."
        }
      ]
    },
    {
      "num": "3",
      "short": "Location & Geo",
      "title": "Deep Dive 1 & 2: 2M Writes/sec Location Index, TTL Gotcha & Adaptive Pings",
      "blocks": [
        {
          "type": "stepper",
          "stages": [
            {
              "stage": "V1 Bad",
              "title": "Direct Writes to Postgres / DynamoDB + Lat/Lon B-Tree",
              "change": "Writes every 5s ping straight to Postgres or DynamoDB (`2M writes/sec`) and queries nearby drivers via `WHERE lat BETWEEN ... AND lon BETWEEN ...`.",
              "solved": "Simplest HLD starting point on a whiteboard.",
              "tradeoff": "**2M/s @ ~100 B** on DynamoDB on-demand (`~$1.25/M WRUs`) burns **~$200k+/day**! B-tree scans a giant latitude strip of millions of unranked drivers.",
              "why": "Durable disk DBs + 1D B-trees fail both cost/throughput AND 2D spatial lookup.",
              "mermaid": "flowchart LR\n  D[\"10M Drivers / 5s\\n(2M writes/sec)\"] --> DB[(\"Postgres / DynamoDB\\n~$200k+/day + Slow B-Tree!\")]"
            },
            {
              "stage": "V2 Good",
              "title": "Short-Interval Batching + PostGIS (R-Tree GiST)",
              "change": "Buffers location pings briefly and bulk-writes into PostgreSQL with **PostGIS** (which uses balanced **R-tree / GiST** indexes — *note: NOT quadtrees!*).",
              "solved": "Cuts DB transaction overhead and lock contention; removes full table scans.",
              "tradeoff": "Batch intervals introduce staleness (drivers moved blocks since last flush!), and frequent R-tree rebalancing isn't ideal for hyper-churning moving points.",
              "why": "Great intermediate stepping stone before moving ephemeral GPS pings to RAM.",
              "mermaid": "flowchart LR\n  D[\"Driver Pings\"] --> Buf[\"Batch Buffer\"] -->|\"Periodic Bulk\"| PG[(\"Postgres + PostGIS\\n(R-Tree • Stale Lag)\")]"
            },
            {
              "stage": "V3 Great",
              "title": "Redis In-Memory Geospatial (`GEOADD` / `GEOSEARCH`)",
              "change": "Streams live GPS straight into **Redis Geo** (52-bit geohash score inside a Sorted Set — `GEOADD` overwrites old position cleanly; `GEOSEARCH` replaces legacy `GEORADIUS` since Redis 6.2). Total RAM for 10M × ~1 KB ≈ **~10 GB**!",
              "solved": "Handles 2M/s in RAM without batching! Crash recovery takes **~5 seconds** because fresh pings immediately repopulate state.",
              "tradeoff": "**Gotcha:** Redis Sorted Sets **cannot put TTLs on individual members**! Handle offline drivers via (a) time-bucketed keys w/ TTL, (b) companion timestamp ZSET + cron cleanup, or (c) per-driver KV TTL + expiry notifications.",
              "why": "Also filter out `ASSIGNED` / `ON_TRIP` drivers so busy cars aren't offered.",
              "mermaid": "flowchart LR\n  D[\"Driver GPS\"] --> LS[\"Location Service\"] -->|\"GEOADD / ZSET\"| R[(\"Redis Geo (~10 GB RAM)\\n+ Time-Bucket / Cleanup\")]\n  M[\"Matcher\"] -->|\"GEOSEARCH 5km\"| R"
            },
            {
              "stage": "V4 Client-Opt",
              "title": "Adaptive On-Device Location Intervals",
              "change": "Driver app uses **on-device sensors** (speed, heading changes, proximity to active demand, availability status) to slow pings when stationary/parked and speed them up when moving fast or turning.",
              "solved": "Slashes total backend QPS, mobile battery drain, and network bandwidth while preserving ETA/match accuracy where it matters.",
              "why": "Staff+ habit: never treat the mobile client as a dumb box — offload smarts to the edge!",
              "mermaid": "flowchart LR\n  Idle[\"Parked / Idle\"] -->|\"Every 15-30s\"| LS[\"Location Service\"]\n  Fast[\"Moving / Turning / Near Surge\"] -->|\"Every 3-5s\"| LS"
            }
          ]
        }
      ]
    },
    {
      "num": "4",
      "short": "Locking & Dispatch",
      "title": "Deep Dive 3, 4 & 5: Double-Offer Locks, Peak Queues & 10s Timeout Workflows",
      "blocks": [
        {
          "type": "table",
          "headers": [
            "Problem",
            "Bad → Good → Great Progression",
            "Senior / Staff+ Nuance"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**1 Driver = 1 Offer at a Time (10s)**",
              "**Bad:** In-memory app lock (uncoordinated across pods; leaked on crash) → **Good:** DB `status='outstanding_request'` + in-memory timer (crashes leak locks!) → **Great:** **Redis TTL lock** (`SET lock:driver:id token NX EX 10`)",
              "**Kleppmann nuance!** Redis TTL lock here is **efficiency / rate-limit locking** (rare failover = annoying duplicate offer, ~100k ops/s cheap!). Final **`PATCH accept`** MUST still enforce correctness in the **ACID DB** (unlike Ticketmaster seat booking!)."
            ],
            [
              "**Peak Demand (100k reqs / stadium)**",
              "**Bad:** Direct sync processing (drops requests when pods saturate or crash) → **Great:** **Geo-partitioned Kafka / SQS queue** + dynamic worker autoscaling",
              "Commit offset **ONLY after match**. Use **priority queue** so slow/hard-to-match rides don't block easy nearby rides (FIFO head-of-line blocking!)."
            ],
            [
              "**Unresponsive Driver (10s timeout)**",
              "**Good:** **SQS Delay Queue** (10s delayed message checks if ride still unassigned — messy cancellation!) → **Great:** **Temporal Durable Execution** (offer → 10s timer → next driver loop)",
              "**Uber literally created Cadence**, which spawned **Temporal**! Survives worker crashes mid-offer without losing ride state."
            ]
          ]
        },
        {
          "type": "callout",
          "tone": "trap",
          "title": "Deep Dive 6: Geo-Sharding Everything (Services, Queues, DBs)",
          "text": "Shard services, Kafka topics, Redis clusters, and primary DBs **geographically by city/region** (plus read replicas) so Pune riders talk to Pune shards with minimal RTT. Only cross-shard **scatter-gather** happens when a rider searches right across a shard boundary!"
        }
      ]
    },
    {
      "num": "5",
      "short": "Level Bar",
      "title": "What Interviewers Expect (E4 → E5 → Staff+)",
      "blocks": [
        {
          "type": "table",
          "headers": [
            "Level",
            "Depth / Breadth",
            "Bar to Pass Uber"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Mid-Level (E4)**",
              "80% breadth / 20% depth",
              "Clean APIs/entities, working HLD, knows a spatial index is needed + at least the *good* locking approach."
            ],
            [
              "**Senior (E5)**",
              "60% breadth / 40% depth",
              "Speeds through HLD; goes deep on **≥2 of**: Redis Geo/location updates, TTL locking, or peak queueing + clear trade-offs."
            ],
            [
              "**Staff+**",
              "40% breadth / 60% depth",
              "Proactively catches **Redis ZSET member-TTL limit**, **efficiency vs correctness locking**, **adaptive client pings**, **FIFO HOL blocking**, & geo-sharding."
            ]
          ]
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "Why should `POST /drivers/location` NOT accept `driverId` inside the JSON body, and why should `POST /rides` NOT accept `fareEstimate` from the client?",
      "options": [
        "JSON bodies cannot hold integer IDs or floating-point prices",
        "Security: clients can forge request bodies/params — derive driverId from JWT/session and load fareEstimate from the DB",
        "HTTP POST only allows coordinates in query strings",
        "API Gateways strip all string fields from POST bodies"
      ],
      "correct": 1,
      "answer": "**Never trust client-supplied identity, timestamps, or pricing.** Derive `driverId` from the verified **session cookie / JWT**, generate timestamps **server-side**, and look up `fareEstimate` from the DB via `fareId`."
    },
    {
      "type": "open",
      "question": "Why is **Redis Geo** (`GEOADD`/`GEOSEARCH`) a subtle trap when someone says *\"just set a 30s TTL on each driver inside the geo index\"*?",
      "answer": "Redis Geo stores drivers inside a single **Sorted Set (ZSET)** — Redis **cannot expire individual members of a ZSET**, only the entire key! Fix it using **(1) time-bucketed ZSET keys** with whole-key TTLs, **(2) a companion last-updated timestamp ZSET** swept periodically, or **(3) separate per-driver KV keys with TTL** + expiry notifications."
    },
    {
      "type": "open",
      "question": "Contrast **Redis 10s TTL locking** in **Uber** vs. seat reservation locking in **Ticketmaster** (efficiency vs. correctness locking).",
      "answer": "In **Uber**, the 10s lock acts like a **low-consequence efficiency / rate-limit lock** (a rare Redis failover only sends an annoying duplicate offer within 10s — trading ~0.05% edge risk for ~100k ops/s speed). Final **ride acceptance** MUST still check/update the **ACID DB**. In **Ticketmaster**, a stale lock double-books a real seat — **correctness locking** requires ACID DB transactions / row locks."
    },
    {
      "type": "open",
      "question": "How do **adaptive client-side intervals** cut Uber's `2M writes/sec` load without hurting matching accuracy?",
      "answer": "Instead of blindly pinging every 5 seconds, the Driver app reads **on-device sensors** (speed, heading changes, idle vs. active trip, distance to pending demand) — slowing updates when stationary/parked and tightening intervals when moving fast or turning."
    },
    {
      "type": "open",
      "question": "Why is **Temporal** cleaner than an **SQS Delay Queue** for Uber's 10-second driver-offer timeout loop?",
      "answer": "With an SQS delay queue, if Driver 1 accepts at second 4, you still have to track and safely ignore/cancel the stale delayed message firing at second 10. **Temporal** (descended from Uber's Cadence!) expresses offer → 10s durable timer → fallback loop as clean code that survives server crashes."
    },
    {
      "type": "twist",
      "question": "A stadium concert ends: **100k riders** tap Request Ride at once. Your system writes raw GPS pings directly to DynamoDB on-demand, processes ride requests synchronously in a FIFO loop, and uses in-memory timers to unlock drivers after 10s. Name all 3 failures and your fixes.",
      "answer": "You face **DynamoDB cost/write melt (`~$200k+/day`)**, **dropped/stalled requests under burst + crash**, and **permanently leaked driver locks**.",
      "bullets": [
        "**Fix 2M/s GPS Writes:** Move ephemeral live locations to **Redis Geo** (`GEOADD`/`GEOSEARCH`, ~10 GB RAM for 10M × 1 KB) + **adaptive client intervals** + time-bucketed expiry (keep `Fare`/`Ride` in ACID DB).",
        "**Fix 100k Stadium Burst:** Buffer match requests in **geo-partitioned Kafka / SQS** with dynamic worker autoscaling, commit offsets *only after matching*, and use **priority queues** to avoid FIFO head-of-line blocking.",
        "**Fix Leaked 10s Timers:** Replace in-memory timers with **Redis TTL locks** (`NX EX 10`) + **Temporal durable workflows** (keeping final `PATCH accept` ACID in the primary DB)."
      ]
    }
  ]
});
