window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "ticketmaster",
  "group": "3. Problem Breakdowns",
  "navTitle": "Ticketmaster",
  "title": "Design a Ticket Booking Site Like Ticketmaster",
  "subtitle": "High-contention booking breakdown: 10M users / 1 event, 100:1 read-heavy caching, Elasticsearch CDC fuzzy search, Redis 10-min TTL locks + ZSET ghost-entry fix, Stripe.js idempotent webhooks, min-11 OCC refund race & virtual waiting room.",
  "source": "Hello Interview — Design Ticketmaster (from NotebookLM)",
  "patterns": [
    "Contention",
    "Real-Time",
    "Resilience & Faults"
  ],
  "meta": [
    {
      "label": "Peak Event Scale",
      "value": "10M users, 1 event • 100:1 read-heavy"
    },
    {
      "label": "Search Latency",
      "value": "< 500 ms (Elasticsearch CDC + query cache/CDN)"
    },
    {
      "label": "Consistency Split",
      "value": "AP for view/search • CP for booking (0 doubles!)"
    },
    {
      "label": "Core Stack",
      "value": "PostgreSQL • Redis Locks/ZSET • ES • Stripe"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "Requirements",
      "title": "Requirements, Core Entities & Evolving APIs",
      "blocks": [
        {
          "type": "two_col",
          "blocks": [
            {
              "type": "callout",
              "tone": "verdict",
              "title": "Functional Requirements (Top 3 vs. Out of Scope)",
              "items": [
                "**1.** Users can **view events** (incl. interactive seat map).",
                "**2.** Users can **search for events** (keyword, date, artist, venue).",
                "**3.** Users can **book tickets** to events (multi-ticket order!).",
                "*Below the line:* View booked events, admin add events, dynamic pricing."
              ]
            },
            {
              "type": "callout",
              "tone": "info",
              "title": "Non-Functional Requirements",
              "items": [
                "**CAP split:** Prioritize **availability** for search/view, **strong consistency** for booking (**no double bookings!**).",
                "**Scale:** Popular events (**10M users, 1 event** — \"Taylor Swift Problem\").",
                "**Read-heavy:** **`100:1`** read:write ratio; search latency **`< 500 ms`**."
              ]
            }
          ]
        },
        {
          "type": "p",
          "text": "**Core Entities (6):** `Event`, `User`, `Performer` (artist/team/group), `Venue` (address, capacity, **seat map JSON/table** w/ coordinates), `Ticket` (1 row per seat generated from venue seat map: section, row, seat, price, status), and `Booking` (groups multiple `ticketIds[]`, total price, shared payment status)."
        },
        {
          "type": "code",
          "title": "REST APIs (Booking Evolves Into Reserve + Confirm!)",
          "lang": "http",
          "code": "# 1. View event + venue + performer + seat availability\nGET  /events/:eventId                                  -> Event & Venue & Performer & Ticket[]\n\n# 2. Search events (paginated, < 500ms)\nGET  /events/search?keyword=Taylor&start=...&end=...&pageSize=20&page=1   -> Event[]\n\n# 3. Initial simple booking API (evolves to 10m Reserve -> Stripe.js Webhook Confirm!)\nPOST /bookings/:eventId   Body: { ticketIds: string[], paymentDetails }   -> bookingId"
        },
        {
          "type": "widget_tm_queue_sim"
        }
      ]
    },
    {
      "num": "2",
      "short": "HLD & Booking Flow",
      "title": "Final Architecture & 8-Step Stripe.js Reservation Flow",
      "blocks": [
        {
          "type": "mermaid",
          "title": "Ticketmaster Final Architecture (Virtual Queue + ES CDC + Redis TTL + Postgres ACID)",
          "code": "flowchart TD\n  C[\"Browser / Mobile\\n(Stripe.js Card Tokenization)\"] --> CDN[\"CDN (CloudFront)\\nNon-personalized Search/Static\"]\n  C --> GW[\"API Gateway / LB\\n(Least Conn • Auth • RL)\"]\n  GW -->|\"1. Search\"| SS[\"Search Service\"]\n  SS --> QCache[\"Redis / ES Query Cache\"]\n  SS --> ES[(\"Elasticsearch\\n(Inverted Idx + Fuzzy)\")]\n  GW -->|\"2. View Event\"| VQ[\"Virtual Waiting Queue\\n(Redis ZSET + SSE Updates)\"]\n  VQ -->|\"In admitted:{eventId}\"| EvS[\"Event Service\\n(Stateless + Event Cache)\"]\n  GW -->|\"3. Reserve / Book\"| BS[\"Booking Service\\n(Checks admitted Set!)\"]\n  BS <-->|\"SET lock:ticket:id NX EX 600\\n+ ZADD event:id:reserved\"| RL[(\"Redis Locks & ZSET\")]\n  BS --> PG[(\"PostgreSQL (ACID + OCC)\\nEvents • Tickets • Bookings\")]\n  PG -->|\"CDC\"| ES\n  C -->|\"Tokenized Card\"| Stripe[\"Stripe PaymentIntent\"]\n  Stripe -.->|\"Idempotent Webhook (bookingId)\"| BS"
        },
        {
          "type": "ol",
          "items": [
            "User selects seat(s) → `POST /bookings` hits **Booking Service** (must pass `admitted:{eventId}` gate during huge drops).",
            "Booking Service acquires **10-min Redis TTL lock** (`SET lock:ticket:id userId NX EX 600`) + adds expiry score to `event:{eventId}:reserved` ZSET.",
            "Writes **`Booking`** row in Postgres with status **`in-progress`**; responds with `bookingId` and sends client to checkout. *(Abandon here → TTL auto-releases at min 10!)*",
            "Client uses **Stripe.js** to tokenize card details (**PCI compliance** — our server never touches raw card numbers!) and creates a Stripe **`PaymentIntent`**.",
            "Stripe processes payment and fires a **webhook** with `bookingId` metadata (**idempotent handler**: check status before updating so retried webhooks are safe!).",
            "Postgres transaction flips `Ticket.status → 'sold'` and `Booking.status → 'confirmed'` atomically using **OCC** (if min-10 lock expired & someone else won → **auto-refund via Stripe**!)."
          ]
        }
      ]
    },
    {
      "num": "3",
      "short": "No Double Booking",
      "title": "Deep Dive 1: Ticket Reservation & Locking Evolution",
      "blocks": [
        {
          "type": "stepper",
          "stages": [
            {
              "stage": "V1 Bad",
              "title": "Long-Running Interactive DB Locks (`SELECT FOR UPDATE`)",
              "change": "Opens a Postgres transaction on seat click, holds row lock for 5–10 min until payment succeeds or times out.",
              "solved": "Technically serializes two buyers touching the same row.",
              "tradeoff": "**Exhausts DB connection pool**, causes deadlocks/lock waits, leaves uncertain locks if an app server crashes mid-checkout (`lock_timeout` shows ugly errors).",
              "why": "DB row locks belong around millisecond commits — never multi-minute human checkouts!",
              "mermaid": "flowchart LR\n  U1[\"User 1 (Typing card 8m)\"] -->|\"Holds DB Row Lock!\"| PG[(\"Postgres Row\\nPool Starved!\")]\n  U2[\"User 2\"] -.->|\"Blocked / Timeout\"| PG"
            },
            {
              "stage": "V2 Good",
              "title": "3-State `status` + `expires_at` + Periodic Cron Sweep",
              "change": "Short txn flips Ticket to `reserved` with `expires_at = now + 10m`. A background cron job flips expired `reserved` rows back to `available`.",
              "solved": "Eliminates long-lived DB locks and handles abandoned checkouts.",
              "tradeoff": "**Cron lag:** If cron runs every 1 min (or stalls), hot seats stay falsely unavailable past minute 10!",
              "why": "Meets the **E4 bar** cleanly, but senior/staff designs remove cron fragility.",
              "mermaid": "flowchart LR\n  Txn[\"Short Txn: status='reserved'\"] --> PG[(\"Postgres Ticket\")]\n  Cron[\"Cron Sweep\"] -.->|\"Lag / SPOF!\"| PG"
            },
            {
              "stage": "V3 Great (SQL)",
              "title": "Implicit Expiration Status (Short Atomic SQL Txn)",
              "change": "Treats availability as **two columns**: `status == 'available' OR (status == 'reserved' AND expires_at < NOW())`. Short txn claims expired rows immediately without waiting for cron! Optional cron only cleans up readability.",
              "solved": "Zero Redis dependency, ACID single-DB simplicity, **exact instant expiry** even if background sweep lags!",
              "tradeoff": "Slightly slower reads (filtering 2 columns → add **compound index** / materialized view); table looks messier with un-swept expired rows.",
              "why": "Cleanest pure-Postgres approach — also used effectively in **Gopuff / Shopify-style** inventory.",
              "mermaid": "flowchart LR\n  U2[\"User 2 Claims @ 10:01\"] --> SQL[\"UPDATE ... WHERE status='available'\\nOR (status='reserved' AND exp < NOW())\"]\n  SQL --> PG[(\"Postgres (Exact!)\")]"
            },
            {
              "stage": "V4 Great (Redis)",
              "title": "Redis TTL Lock + Expiry-Scored ZSET + Postgres OCC Backstop",
              "change": "Postgres `Ticket` holds only 2 states (`available`/`booked`). **Redis** holds `SET lock:ticket:id userId NX EX 600` (multi-seat: acquire sequentially w/ rollback, or Lua w/ `{hash_tag}`) + **`ZADD event:{id}:reserved <expiry_ts> ticketId`** for ghost-free seat map reads (`ZREMRANGEBYSCORE` trims lazily). Postgres **OCC** guards final confirm.",
              "solved": "Sub-ms lock throughput under massive contention, native auto-expiry, zero ghost holds, and **Redis crash NEVER causes double-booking** (OCC backstop catches it!).",
              "tradeoff": "Extra Redis hop on seat-map read; **minute-11 payment race** needs auto-refund via Stripe (or extend lock when payment starts). *Note:* Redis is AP — don't rely on Redlock without DB backstop!",
              "why": "Classic E5 / Staff+ answer — know **both** V3 and V4 trade-offs cold!",
              "mermaid": "flowchart LR\n  BS[\"Booking Service\"] -->|\"SET NX EX 600\"| R[(\"Redis Lock + ZSET Map\")]\n  BS -->|\"Final Webhook (OCC)\"| PG[(\"Postgres: 2-state only\")]"
            }
          ]
        }
      ]
    },
    {
      "num": "4",
      "short": "Scale, Queue & Search",
      "title": "Deep Dive 2–5: 10M Views, Virtual Waiting Room & Fuzzy Search",
      "blocks": [
        {
          "type": "table",
          "headers": [
            "Challenge",
            "Good Solution",
            "Great Solution (Senior / Staff+)"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**10M Viewers Refreshing Event Page (`100:1`)**",
              "Stateless Event Service + LB (Round Robin / Least Conn)",
              "**Aggressive Redis/Memcached read-through caching** (`eventId:eventObj`) — long TTL for static venue/artist, short TTL for availability, DB-trigger invalidation!"
            ],
            [
              "**Real-Time Seat Map / Taylor Swift Surge**",
              "**SSE** pushing live seat updates (great for *moderate* events — flickers crazily during Taylor Swift!)",
              "**Admin-enabled Virtual Waiting Queue** backed by **Redis ZSET** (timestamp-scored) + **SSE position updates**. Gate **`GET /events/:eventId` live seat map AND `POST /bookings`** behind **`admitted:{eventId}`** Redis Set w/ TTL!"
            ],
            [
              "**Search `< 500 ms` (vs `LIKE '%Taylor%'`)**",
              "SQL indexes + `EXPLAIN` + `UNION` over `OR` (fails on leading wildcards!)",
              "Postgres **`tsvector` + GIN** (no Lucene) — OR **Elasticsearch** synced via **CDC** from Postgres (supports **fuzzy search** for *\"Tayler Swift\"* typos!)"
            ],
            [
              "**Repeated Hot Search Queries**",
              "Redis cache keyed by all params (`search:keyword=...&start=...`, `24h` TTL)",
              "**ES shard-level filter + request caches** + **CloudFront CDN** *(only for non-personalized queries!)*"
            ]
          ]
        },
        {
          "type": "callout",
          "tone": "trap",
          "title": "Sharp Senior Catch: Where Should the Virtual Waiting Queue Sit?",
          "text": "Put the queue **in front of the live Event seat-map view (`GET /events/:eventId`) AND Booking Service**, not just `POST /bookings`! Otherwise 10M fans still hammer the live seat map simultaneously and see seats vanish instantly."
        }
      ]
    },
    {
      "num": "5",
      "short": "Level Bar",
      "title": "Expected Bar (E4 → E5 → Staff+) & Multi-DB Tip",
      "blocks": [
        {
          "type": "table",
          "headers": [
            "Level",
            "Focus",
            "Bar to Pass Ticketmaster"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Mid-Level (E4)**",
              "80% breadth / 20% depth",
              "Clean APIs/entities, working view + book HLD, **good** DB `status + cron` double-booking fix."
            ],
            [
              "**Senior (E5)**",
              "60% breadth / 40% depth",
              "Fast HLD → deep dive on **ES search**, **Redis TTL lock** (or implicit SQL expiry), & **popular-event scaling**."
            ],
            [
              "**Staff+**",
              "40% breadth / 60% depth",
              "Proactively nails **ZSET ghost-entry fix**, **min-11 OCC + Stripe refund**, **idempotent webhooks**, **Stripe.js PCI**, & **virtual queue placement**."
            ]
          ]
        },
        {
          "type": "p",
          "text": "**Bonus Real-World Tip (Splitting DBs):** Real ticketing systems often separate **event metadata** (read-heavy, eventually consistent doc/search store) from **event seating** (ACID/SQL per-seat status & locking) because access patterns and sharding keys differ completely."
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "If Ticketmaster puts 10-minute reservation locks in Redis, what goes wrong if you track *held seats for the seat map* inside a **plain Redis Set** (`SADD event:{id}:reserved ticketId`)?",
      "options": [
        "Redis Sets cannot store string ticket IDs",
        "Redis Set members cannot have individual TTLs — abandoned checkouts leave ghost 'reserved' seats forever",
        "SADD requires a full Postgres table scan",
        "Redis Sets only work with Stripe webhooks"
      ],
      "correct": 1,
      "answer": "**Plain Redis Set members have NO per-member TTL**, leaving ghost entries forever when a user abandons checkout! Use a **Sorted Set (`ZADD event:{id}:reserved <expiry_ts> ticketId`)** scored by lock expiration: read only `score > now()`, and lazily trim with `ZREMRANGEBYSCORE`."
    },
    {
      "type": "open",
      "question": "Why is holding a Postgres **`SELECT FOR UPDATE`** lock for 10 minutes during checkout a bad idea — and how does **implicit expiration status** fix the cron-lag issue without Redis?",
      "answer": "Long-lived interactive DB locks starve the **connection pool**, invite deadlocks, and leave stuck locks on pod crash. With **implicit status**, a short atomic txn checks **`status = 'available' OR (status = 'reserved' AND expires_at < NOW())`** — releasing expired holds instantly even if a cleanup cron is delayed!"
    },
    {
      "type": "open",
      "question": "What happens if User A's **10-minute Redis lock expires** right while Stripe is charging their card, and User B grabs the same seat before the webhook lands at minute 11?",
      "answer": "Two safeguards prevent double booking: **(1)** The **Postgres webhook transaction uses OCC** — only ONE write transitions `Ticket` to `'sold'`. **(2)** The loser (User A) gets an **automatic Stripe refund**. *(Also extend the lock TTL when payment begins to make this race rare, and keep webhooks **idempotent** keyed by `bookingId`!)*"
    },
    {
      "type": "open",
      "question": "Why does **SSE live seat maps** break down for a **Taylor Swift** drop — and how does the **Virtual Waiting Queue** enforce fairness?",
      "answer": "For 10M simultaneous buyers, SSE flickers wildly as seats vanish in milliseconds and overwhelms booking servers. An admin-enabled **Virtual Waiting Queue** (Redis ZSET ordered by timestamp + SSE position updates) gates access **before viewing the live seat map & booking**, adding admitted session IDs to **`admitted:{eventId}`** (with TTL) checked by the Booking Service."
    },
    {
      "type": "open",
      "question": "How does **Ticketmaster** stay **PCI compliant** during checkout, and when can **CloudFront CDN** safely cache event search results?",
      "answer": "Clients use **Stripe.js** to tokenize credit cards directly with Stripe so raw card numbers never touch our servers. **CloudFront CDN** can safely cache `/events/search` responses **only when search results are non-personalized** (same query parameters return identical results for every user)."
    },
    {
      "type": "twist",
      "question": "Tickets go on sale for 10M fans: your app runs `SELECT ... WHERE name LIKE '%Taylor%'`, holds `SELECT FOR UPDATE` for 10 min on checkout, stores raw card numbers on POST, and puts zero gate in front of `GET /events/:eventId`. Name all 4 disasters and fixes.",
      "answer": "You face **full-table search meltdown**, **DB connection-pool collapse/deadlocks**, **PCI security liability**, and **10M-user stampede onto live seat maps**.",
      "bullets": [
        "**Fix Search:** Sync Postgres → **Elasticsearch** via **CDC** for inverted-index + fuzzy typo search (`\"Tayler Swift\"`), layered with ES query cache + **CloudFront CDN** (non-personalized).",
        "**Fix Checkout Locking:** Replace 10m `SELECT FOR UPDATE` with **Redis TTL locks (`NX EX 600`) + expiry-scored ZSET** (or implicit SQL expiry) + **Postgres OCC** backstop + **Stripe auto-refund** on minute-11 race.",
        "**Fix PCI & Webhook Retries:** Tokenize cards client-side via **Stripe.js** and confirm bookings via an **idempotent webhook** keyed by `bookingId`.",
        "**Fix 10M Stampede:** Cache static event/venue metadata aggressively (`100:1`) and enable a **Redis ZSET Virtual Waiting Queue + SSE** gating **both** the live seat map and `Booking Service` via `admitted:{eventId}`."
      ]
    }
  ]
});
