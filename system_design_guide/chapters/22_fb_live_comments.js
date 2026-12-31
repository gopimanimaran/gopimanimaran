window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "fb-live-comments",
  "group": "3. Problem Breakdowns",
  "navTitle": "FB Live Comments",
  "title": "Design Facebook's Live Comments System",
  "subtitle": "Real-time broadcast at massive scale: <200ms end-to-end latency, why SSE beats WebSockets for read-heavy live streams, partitioned Redis Pub/Sub vs Dispatcher Service, mega-stream CDN 1s snapshots (w/ hysteresis) & Last-Event-ID catch-up.",
  "source": "Hello Interview — Design FB Live Comments (from NotebookLM)",
  "patterns": [
    "Real-Time",
    "Streams",
    "Resilience & Faults"
  ],
  "meta": [
    {
      "label": "Scale Target",
      "value": "Millions of live videos • thousands c/s per video"
    },
    {
      "label": "Latency Goal",
      "value": "< 200 ms end-to-end (perceived instant!)"
    },
    {
      "label": "CAP Choice",
      "value": "AP (Availability > Consistency; eventual OK)"
    },
    {
      "label": "Core Stack",
      "value": "SSE • Redis Pub/Sub • DynamoDB • CDN Snapshots"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "Requirements",
      "title": "Requirements, Entities, APIs & Interactive Fan-Out Lab",
      "blocks": [
        {
          "type": "two_col",
          "blocks": [
            {
              "type": "callout",
              "tone": "verdict",
              "title": "Functional Requirements (Core vs. Out of Scope)",
              "items": [
                "**1.** Viewers can **post comments** on a Live video feed.",
                "**2.** Viewers see **new comments in real time** while watching.",
                "**3.** Viewers see **comments made before they joined**.",
                "*Below the line:* Replies to comments, reactions/likes."
              ]
            },
            {
              "type": "callout",
              "tone": "info",
              "title": "Non-Functional Requirements",
              "items": [
                "**Scale:** Millions of concurrent videos; **thousands of comments/sec** per hot video.",
                "**AP over CP:** Eventual consistency is completely fine.",
                "**Latency:** **`< 200 ms`** end-to-end *(human perception threshold for \"instant\"!)*."
              ]
            }
          ]
        },
        {
          "type": "p",
          "text": "**Core Entities (3):** `User` (viewer or broadcaster), `Live Video` (owned by another team — we integrate by `liveVideoId`), `Comment` (message, author, `liveVideoId`, timestamp)."
        },
        {
          "type": "code",
          "title": "Core APIs (Use Cursor Pagination — Never Offset!)",
          "lang": "http",
          "code": "# 1. Post comment (author derived from JWT/session, NEVER body!)\nPOST /comments/:liveVideoId   Body: { message }\n\n# 2. Fetch history before joining (cursor pagination = stable as new comments arrive!)\nGET  /comments/:liveVideoId?cursor={last_comment_id}&pageSize=10&sort=desc\n\n# 3. Reconnect catch-up (paired with SSE Last-Event-ID header!)\nGET  /comments/:liveVideoId?since={last_comment_id}&limit=100"
        },
        {
          "type": "widget_fblive_sim"
        }
      ]
    },
    {
      "num": "2",
      "short": "HLD & Transport",
      "title": "Final Architecture & Transport Evolution (Polling → WS → SSE → CDN)",
      "blocks": [
        {
          "type": "mermaid",
          "title": "FB Live Comments Final Architecture (Partitioned Redis Pub/Sub + CDN Mega-Stream)",
          "code": "flowchart TD\n  C[\"Viewer / Commenter Client\"] -->|\"POST /comments/:videoId\"| CMS[\"Comment Management Service\\n(Writes)\"]\n  CMS --> DDB[(\"DynamoDB\\n(Comments History)\")]\n  CMS -->|\"PUBLISH hash(videoId)%N\"| RPS[(\"Redis Pub/Sub\\n(Low-Latency, Dynamic Subs)\")]\n  RPS --> RMS[\"Realtime Messaging Servers\\n(SSE • ~100k conns/server)\"]\n  RMS -->|\"SSE Stream + Last-Event-ID\"| C\n  CMS -.->|\"Ring Buffer 100-200 msgs\\n(1s Snapshot @ >100k v / 500 c/s)\"| CDN[\"CDN Edge Cache\"]\n  CDN -.->|\"1s Poll + Smooth Animate\"| C"
        },
        {
          "type": "stepper",
          "stages": [
            {
              "stage": "V1 Polling",
              "title": "Naive HTTP Polling (`?since=last_id`)",
              "change": "Clients poll `GET /comments/:liveVideoId?since=id` every few seconds.",
              "solved": "Simplest baseline; easy through any HTTP proxy.",
              "tradeoff": "**Wastes massive DB/server load** (most polls return empty). To hit `<200 ms`, clients would hammer the DB continuously.",
              "why": "Starting point only — never stop here in an interview.",
              "mermaid": "flowchart LR\n  V[\"1M Viewers\"] -->|\"Poll every 1s\"| DB[(\"DynamoDB\\nCrushed by empty reads!\")]"
            },
            {
              "stage": "V2 WebSockets",
              "title": "Full-Duplex Persistent WebSockets",
              "change": "Every viewer upgrades to a 2-way WebSocket connection for instant push.",
              "solved": "Eliminates empty polling; true `<200 ms` delivery.",
              "tradeoff": "**Overkill for read-heavy skew!** Most viewers *never* post a comment — maintaining bidirectional WebSocket framing adds unnecessary overhead compared to SSE.",
              "why": "Best for balanced 2-way chat (WhatsApp / Slack); SSE fits 1-way live comment feeds better.",
              "mermaid": "flowchart LR\n  V[\"Read-Heavy Viewers\"] <-->|\"2-Way WS (Overhead)\"| S[\"Messaging Server\"]"
            },
            {
              "stage": "V3 SSE + Pub/Sub",
              "title": "Server-Sent Events (SSE) + Partitioned Redis Pub/Sub",
              "change": "Rare comment writes use normal **HTTP `POST`**; reads stream 1-way over **SSE** (HTTP!). Separates `Comment Management` from `Realtime Messaging Servers` (~100k conns/box; *no 65,535 port limit!*). Uses **`hash(liveVideoId) % N`** channels in **Redis Pub/Sub** (or a **Dispatcher Service** backed by ZooKeeper/etcd).",
              "solved": "Matches asymmetric read/write ratio; avoids naive *every-server-gets-every-comment* waste; dynamic video switches work cleanly.",
              "tradeoff": "Proxy buffering quirks + browser per-domain SSE connection caps (use HTTP/2!). **Redis Pub/Sub is fire-and-forget** — harmless because DB + `Last-Event-ID` handle disconnects.",
              "why": "Why **Redis Pub/Sub > Kafka** here: Kafka struggles with millions of dynamic per-video subscribe/unsubscribe patterns.",
              "mermaid": "flowchart LR\n  W[\"POST /comments\"] --> CMS[\"Comment Svc\"] --> RP[(\"Redis Pub/Sub\\nhash(videoId)%N\")]\n  RP --> S1[\"SSE Server 1\"]\n  RP --> S2[\"SSE Server 2\"]"
            },
            {
              "stage": "V4 Mega-Stream CDN",
              "title": "Dynamic Flip to CDN 1-Second Snapshots (w/ Hysteresis)",
              "change": "When a video crosses **`100k viewers` or `500 c/s`** (e.g., World Cup: `5,000 c/s` = *War & Peace in 30s*, `4 ms`/msg unreadable!), origin snapshots a **ring buffer of the last 100–200 comments every 1s** onto **CDN**. Clients poll CDN every 1s and **smoothly animate** arrivals.",
              "solved": "Uses existing edge CDN built for 10M+ identical reads; **zero persistent SSE connections** for viral mega-streams!",
              "tradeoff": "Adds ~1s latency (invisible vs. human reading speed). **Add hysteresis** so streams hovering near 100k viewers don't flap back and forth between SSE and CDN!",
              "why": "Staff+ hallmark: recognize when the *requirements themselves* change at viral scale!",
              "mermaid": "flowchart LR\n  Buf[\"Ring Buffer\\n(100-200 latest)\"] -->|\"Snapshot / 1s\"| CDN[\"CDN Edge\"]\n  CDN -->|\"1s Poll + Animate\"| M[\"10M Viewers\"]"
            }
          ]
        }
      ]
    },
    {
      "num": "3",
      "short": "Deep Dives",
      "title": "Server Coordination, 65,535 Myth & Reconnection Catch-Up",
      "blocks": [
        {
          "type": "table",
          "headers": [
            "Topic",
            "Key Mechanism / Fact",
            "Senior / Staff+ Gotcha"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**65,535 Port Myth**",
              "A single listening port is **NOT** capped at 65,535 connections! TCP uses the 4-tuple `(src_ip, src_port, dst_ip, dst_port)`.",
              "Real bottlenecks are **CPU, RAM & file descriptors** (~100k concurrent SSE conns/server commonly)."
            ],
            [
              "**Redis Pub/Sub vs. Dispatcher**",
              "**Pub/Sub:** `hash(videoId) % N` bounds channels. **Dispatcher:** dynamic video→server map via heartbeats + ZooKeeper/etcd.",
              "Pub/Sub is simpler w/ fewer corner cases — **default to Redis Pub/Sub** in interviews."
            ],
            [
              "**Client Disconnect / Catch-Up**",
              "SSE auto-sends **`Last-Event-ID`** on reconnect! Server replays missed comments from a **shared Redis recent-comments cache** (works across different LB-routed SSE servers!).",
              "Or explicit `GET ?since={id}&limit=100` — **client must deduplicate by `commentId`** to avoid gaps/duplicates during handoff!"
            ],
            [
              "**History Pagination**",
              "**Cursor pagination** (`?cursor={last_comment_id}&sort=desc`) instead of `OFFSET`.",
              "Stable when new comments stream in; maps cleanly to DynamoDB key queries."
            ]
          ]
        }
      ]
    },
    {
      "num": "4",
      "short": "Level Bar",
      "title": "Level Expectations (E4 → E5 → Staff+)",
      "blocks": [
        {
          "type": "table",
          "headers": [
            "Level",
            "Focus",
            "Bar to Pass FB Live Comments"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Mid-Level (E4)**",
              "80% breadth / 20% depth",
              "Recognizes polling limits → proposes push model + basic pub/sub with minor hints."
            ],
            [
              "**Senior (E5)**",
              "60% breadth / 40% depth",
              "Fast HLD → lands on **SSE + partitioned pub/sub**, handles disconnects (`Last-Event-ID`), clear trade-offs."
            ],
            [
              "**Staff+**",
              "40% breadth / 60% depth",
              "Proactively calls out **Redis Pub/Sub vs Kafka**, **65,535 myth**, **CDN 1s snapshots w/ hysteresis** for mega-streams, & client dedupe."
            ]
          ]
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "Why does Hello Interview prefer **Server-Sent Events (SSE)** over **WebSockets** for Facebook Live Comments?",
      "options": [
        "SSE uses UDP while WebSockets use TCP",
        "Read/write asymmetry: viewers mostly read (1-way push) and rarely post — HTTP POST + 1-way SSE avoids 2-way WebSocket overhead",
        "WebSockets cannot run over HTTPS",
        "SSE guarantees zero proxy buffering issues"
      ],
      "correct": 1,
      "answer": "**Read/write asymmetry!** Most viewers never post a comment. Pairing rare **HTTP `POST`** writes with lightweight 1-way **SSE** reads avoids the overhead of persistent bidirectional WebSockets."
    },
    {
      "type": "open",
      "question": "Debunk the **`65,535` concurrent connections per server** myth.",
      "answer": "`65,535` is only the port-number range. Every TCP connection is uniquely identified by the **4-tuple `(src_ip, src_port, dst_ip, dst_port)`**. With OS tuning, a single listening port easily handles **100k+** (up to millions) of connections — **CPU, RAM, and file descriptors** are the real limits."
    },
    {
      "type": "open",
      "question": "Why is **Redis Pub/Sub** usually better than **Kafka** for coordinating live-video SSE servers?",
      "answer": "Kafka excels at durable logs & static consumer groups, **not millions of dynamic subscribe/unsubscribe patterns** as viewers hop between live videos. **Redis Pub/Sub** (`hash(liveVideoId) % N`) delivers ultra-low latency with cheap dynamic subscriptions — and its fire-and-forget nature is safe because comments are persisted in **DynamoDB** + caught up via `Last-Event-ID`."
    },
    {
      "type": "open",
      "question": "Why does **SSE push** break down for a **World Cup mega-stream (5,000 comments/sec)** — and what replaces it?",
      "answer": "At 5,000 c/s, each message stays on screen for **~4 ms** (unreadable!) while crushing SSE fan-out. Dynamically flip past **`100k viewers` or `500 c/s`** (with **hysteresis**!) to **CDN 1-second snapshots** of a **100–200 comment ring buffer**. Viewers poll the CDN edge every 1s and smoothly animate comments out over the interval."
    },
    {
      "type": "open",
      "question": "How does a viewer recover missed comments after briefly disconnecting and reconnecting to a **different** SSE server?",
      "answer": "The browser/client sends **`Last-Event-ID`** (or calls `GET ?since={last_comment_id}&limit=100`). Because any SSE server can read a **shared Redis recent-comments cache**, it replays missed comments immediately — while the **client deduplicates by `commentId`** while merging live SSE frames."
    },
    {
      "type": "twist",
      "question": "Your live comments service polls DynamoDB every 500ms, uses a single naive pub/sub channel where every SSE server receives every video's comments, and tries to push 5,000 c/s over SSE to 10M World Cup viewers. Fix all 3 issues.",
      "answer": "You face **empty-read DB collapse**, **wasted fan-out compute on every SSE server**, and **unreadable mega-stream fan-out explosion**.",
      "bullets": [
        "**Fix Polling:** Move normal streams to **HTTP `POST` writes + 1-way SSE reads** (`Last-Event-ID` catch-up from shared Redis cache) with **cursor pagination** for history.",
        "**Fix Naive Broadcast:** Partition **Redis Pub/Sub** via **`hash(liveVideoId) % N`** (or use a **Dispatcher Service** backed by ZooKeeper/etcd) so servers only receive channels for videos their viewers watch.",
        "**Fix World Cup Mega-Stream:** Automatically switch (with **hysteresis**) past `100k viewers / 500 c/s` to **CDN 1-second snapshots** of a 100–200 comment ring buffer, smoothly animated on the client."
      ]
    }
  ]
});
