window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "fb-news-feed",
  "group": "3. Problem Breakdowns",
  "navTitle": "FB News Feed",
  "title": "Design Facebook's News Feed",
  "subtitle": "Fan-out & timeline scale: 2B users, <500ms feed reads, timestamp cursor pagination, compact precomputed feeds (~2 KB/user, ~4 TB @ 2B), async queue workers & hybrid push/pull for celebrity accounts.",
  "source": "Hello Interview — Design FB News Feed (from NotebookLM)",
  "patterns": [
    "Streams",
    "Async Jobs",
    "Resilience & Faults"
  ],
  "meta": [
    {
      "label": "Scale Target",
      "value": "2B users • < 500 ms post & feed latency"
    },
    {
      "label": "Consistency",
      "value": "AP (eventual; up to ~1 min staleness OK)"
    },
    {
      "label": "Storage Rule",
      "value": "~200 post IDs × 10 B = 2 KB/user (~4 TB/2B)"
    },
    {
      "label": "Core Stack",
      "value": "Post/Follow DBs • SQS/Workers • Precomputed Feed"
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
                "**1.** Create posts.",
                "**2.** Friend / follow people (uni-directional follow model).",
                "**3.** View reverse-chronological feed of followed users.",
                "**4.** Page through feed (infinite scroll).",
                "*Below the line:* Likes/comments, private/restricted post visibility."
              ]
            },
            {
              "type": "callout",
              "tone": "info",
              "title": "Non-Functional Requirements",
              "items": [
                "**AP over CP:** Up to **~1 min** post staleness is acceptable.",
                "**Latency:** **`< 500 ms`** for posting and viewing feeds.",
                "**Scale:** **`2B` users**; unbounded follows & followers."
              ]
            }
          ]
        },
        {
          "type": "p",
          "text": "**Core Entities (3):** `User`, `Follow` (uni-directional link), `Post` (authored content shown to followers)."
        },
        {
          "type": "code",
          "title": "APIs (Idempotent Follow + Timestamp Cursor Feed)",
          "lang": "http",
          "code": "POST /posts          Body: { content }          -> Post\nPUT  /users/[id]/follow                        -> 200 OK   # idempotent (DELETE to unfollow)\nGET  /feed?pageSize={size}&cursor={timestamp?} -> { items: Post[], nextCursor }"
        },
        {
          "type": "widget_newsfeed_sim"
        }
      ]
    },
    {
      "num": "2",
      "short": "HLD & Fan-Out",
      "title": "Fan-Out Evolution (Pull → Push → Hybrid Celebrity Merge)",
      "blocks": [
        {
          "type": "mermaid",
          "title": "FB News Feed Hybrid Architecture (Async Fan-Out + VIP Read Merge)",
          "code": "flowchart TD\n  U[\"Client\"] -->|\"POST /posts\"| PS[\"Post Service\"] --> PDB[(\"Posts DB\")]\n  PS -->|\"Enqueue postId\"| Q[[\"Queue (SQS / Kafka)\"]] --> W[\"Async Feed Workers\"]\n  W -->|\"Prepend (skip VIP)\"| FT[(\"PrecomputedFeed\\nuserId -> [postIds]\")]\n  U -->|\"GET /feed\"| FS[\"Feed Service\"]\n  FS --> FT\n  FS -.->|\"Merge recent VIP posts\"| PDB"
        },
        {
          "type": "stepper",
          "stages": [
            {
              "stage": "V1 Fan-Out Read",
              "title": "Query Follows + All Followed Posts + Sort",
              "change": "At read time, fetch followees, query Posts GSI, sort by timestamp.",
              "solved": "Simple MVP with zero precomputation.",
              "tradeoff": "Fans out into 100s–1,000s of queries for heavy follow accounts; hot `userId` partitions.",
              "why": "Breaks `<500 ms` at 2B scale.",
              "mermaid": "flowchart LR\n  R[\"GET /feed\"] --> F[\"Follows\"] --> P[\"Posts GSI\"] --> S[\"Sort\"]"
            },
            {
              "stage": "V2 Push Workers",
              "title": "Fan-Out on Write via Async Workers",
              "change": "Prepend `postId` to follower timelines (~200 IDs, ~2 KB/user) via queue workers.",
              "solved": "Fast `O(1)`-style timeline reads.",
              "tradeoff": "Celebrity posts (90M+ followers) trigger massive write amplification & uneven queue jobs.",
              "why": "Add VIP skip flag next.",
              "mermaid": "flowchart LR\n  P[\"Post\"] --> Q[\"Queue\"] --> W[\"Workers\"] --> T[(\"Feeds\")]"
            },
            {
              "stage": "V3 Hybrid Merge",
              "title": "Per-Account Push/Pull + Active-User Tuning",
              "change": "Mark mega-accounts as non-precomputed; merge their recent posts at read time. Focus precompute on active users (product caps like 5k friends help too).",
              "solved": "Balances write amplification and read latency.",
              "tradeoff": "Read-time merge adds complexity; concurrent feed updates need sharding/batching.",
              "why": "Standard Staff+ feed answer.",
              "mermaid": "flowchart LR\n  FT[\"Precomputed\"] & VIP[\"VIP Recent\"] --> M[\"Merge @ Read\"] --> Out[\"Feed\"]"
            }
          ]
        }
      ]
    },
    {
      "num": "3",
      "short": "Deep Dives",
      "title": "Storage Math, Uneven Reads & Level Expectations",
      "blocks": [
        {
          "type": "ul",
          "items": [
            "**Compact storage math:** `200 post IDs × 10 B ≈ 2 KB/user`; across `2B` users, that's **~4 TB** of timeline pointers (hydrate post bodies separately & cache hot viral posts).",
            "**Cursor pagination:** Pass the oldest seen timestamp as `cursor` so infinite scroll stays stable as new posts arrive.",
            "**Uneven reads & concurrency:** Cache viral posts aggressively; shard feed workers/caches by `userId` and batch CDC/queue updates."
          ]
        },
        {
          "type": "table",
          "headers": [
            "Level",
            "Depth",
            "Bar to Pass News Feed"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Mid-Level (E4)**",
              "80/20",
              "Entities, cursor APIs, working HLD, basic fan-out awareness."
            ],
            [
              "**Senior (E5)**",
              "60/40",
              "Fan-out on read vs. write trade-offs, storage math, async workers."
            ],
            [
              "**Staff+**",
              "40/60",
              "**Hybrid celebrity merge**, active-user gating, hot-post caching & concurrency."
            ]
          ]
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "Why is `PUT /users/[id]/follow` a good fit for following a user?",
      "options": [
        "PUT compresses JSON payloads automatically",
        "PUT is idempotent — double-tapping Follow won't create duplicate edges or fail",
        "GET is forbidden with path parameters",
        "PUT bypasses authentication"
      ],
      "correct": 1,
      "answer": "**Idempotency:** Repeating `PUT /users/[id]/follow` keeps the state at 'following' without duplicate-record errors."
    },
    {
      "type": "open",
      "question": "Why does **fan-out on write** alone struggle with a **90M-follower celebrity**?",
      "answer": "One post triggers tens of millions of timeline writes and huge, uneven queue tasks — so hybrid designs skip precomputation for celebrities and merge them at read time."
    },
    {
      "type": "open",
      "question": "How do you estimate storage for a **200-post precomputed feed** across **2B users**?",
      "answer": "At ~10 bytes/postId, 200 posts ≈ 2 KB/user, or roughly **4 TB** total before replication/overhead."
    },
    {
      "type": "open",
      "question": "Why use a **timestamp cursor** instead of `OFFSET` for `GET /feed`?",
      "answer": "New posts prepended to the top shift offsets and cause duplicates/skips; an oldest-seen timestamp cursor stays stable."
    },
    {
      "type": "open",
      "question": "How can you protect **viral post reads** and **concurrent timeline writes**?",
      "answer": "Cache hot posts separately from ID lists, shard feed caches/workers by `userId`, and gate/batch precompute for active users."
    },
    {
      "type": "twist",
      "question": "A celebrity posts and `GET /feed` times out from fan-out-on-read while workers stall on 90M writes. Fix it.",
      "answer": "Adopt **hybrid fan-out**: keep precomputed feeds for normal follows via async workers, flag VIPs to skip push, and merge recent VIP posts at read time with hot-post caching."
    }
  ]
});
