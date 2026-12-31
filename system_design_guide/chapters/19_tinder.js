window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "tinder",
  "group": "3. Problem Breakdowns",
  "navTitle": "Tinder (Dating App)",
  "title": "Design a Dating App Like Tinder",
  "subtitle": "Recommendation feed + swiping breakdown: <300ms pre-computed + Elasticsearch CDC feeds, atomic match consistency (sorted user_pair Redis Lua vs Cassandra batch), duplicate-swipe prevention (client cache + Bloom filter) & stale-feed TTLs.",
  "source": "Hello Interview — Design Tinder (from NotebookLM)",
  "patterns": [
    "Geo",
    "Contention",
    "Streams",
    "Resilience & Faults"
  ],
  "meta": [
    {
      "label": "Scale Estimate",
      "value": "20M DAU × ~100 swipes = ~2B/day (~200 GB/day)"
    },
    {
      "label": "Feed Latency",
      "value": "< 300 ms (Pre-computed cache + ES fallback)"
    },
    {
      "label": "Hardest NFR",
      "value": "Strong consistency: mutual 'yes' → Match!"
    },
    {
      "label": "Core Stack",
      "value": "Profile DB • ES (CDC) • Redis Lua • Cassandra"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "Requirements",
      "title": "Requirements, Entities & APIs (No Feed Pagination!)",
      "blocks": [
        {
          "type": "two_col",
          "blocks": [
            {
              "type": "callout",
              "tone": "verdict",
              "title": "Functional Requirements (Core vs. Out of Scope)",
              "items": [
                "**1.** Create profile w/ preferences (age range, interests, max distance).",
                "**2.** View a **stack of potential matches** abiding by preferences & current location radius.",
                "**3.** Swipe right (`yes`) / left (`no`) one-by-one.",
                "**4.** **Match notification** on mutual right swipe.",
                "*Below the line:* Photo uploads, post-match DM chat, super swipes/premium."
              ]
            },
            {
              "type": "callout",
              "tone": "info",
              "title": "Non-Functional Requirements",
              "items": [
                "**Strong match consistency:** Mutual right swipe MUST trigger match (even simultaneously!).",
                "**Scale:** `20M DAU × ~100 swipes/day` = **`2B/day` (~200 GB/day @ 100 B)** *(up to `4B/day` @ 200 swipes)*.",
                "**Low-latency feed:** `< 300 ms` stack load.",
                "**No repeats:** Avoid re-showing profiles already swiped on."
              ]
            }
          ]
        },
        {
          "type": "code",
          "title": "REST APIs (Recommendation Stack Needs NO Pagination!)",
          "lang": "http",
          "code": "# 1. Create / update profile & preferences (auth required)\nPOST /profile    Body: { age_min: 20, age_max: 30, distance: 10, interestedIn: \"female\" }\n\n# 2. Fetch recommendation stack (client sends live lat/long; no pagination — just re-hit!)\nGET  /feed?lat={}&long={}&distance={}   -> User[]  (server loads age/interest filters)\n\n# 3. Record swipe (JWT = swiping user; path {userId} = TARGET profile being swiped!)\nPOST /swipe/{userId}   Body: { decision: \"yes\" | \"no\" }"
        },
        {
          "type": "widget_tinder_swipe_sim"
        }
      ]
    },
    {
      "num": "2",
      "short": "HLD",
      "title": "High-Level Architecture (Why Profile & Swipe Services Split)",
      "blocks": [
        {
          "type": "mermaid",
          "title": "Tinder Final Architecture (Hybrid Feed + Atomic Redis Lua + Durable Cassandra)",
          "code": "flowchart TD\n  App[\"Mobile Client\\n(Recent Swipe Cache • Prefetch @ 150/200)\"] --> GW[\"API Gateway / LB\\n(JWT Auth)\"]\n  GW -->|\"/profile, /feed\"| PS[\"Profile & Feed Service\"]\n  GW -->|\"/swipe/{userId}\"| SS[\"Swipe Service\"]\n  PS --> PDB[(\"Profile DB\\n(Relational / Primary)\")]\n  PDB -->|\"CDC (Batched)\"| ES[(\"Elasticsearch / OpenSearch\\n(Geo + Filter Fallback)\")]\n  PS --> FC[\"Feed Cache (Redis)\\nPre-computed (TTL < 1h • Active Users)\"]\n  BG[\"Background Feed Builder\\n(+ Bloom Filter for Power Users)\"] --> ES\n  BG --> FC\n  SS -->|\"1. Atomic Lua (swipes:min:max)\"| RS[(\"Redis Cluster\\n(Consistent Hash Ring)\")]\n  SS -->|\"2. Async Durable Flush\"| SDB[(\"Swipe DB (Cassandra)\\n200 GB/day • LSM Trees\")]\n  SS -->|\"Instant UI (Person B) / Push (Person A)\"| Notif[\"APNs / FCM\"]"
        },
        {
          "type": "p",
          "text": "**Why separate `Profile Service` from `Swipe Service`:** Profile edits happen rarely, while swiping generates **`2B–4B` writes/day (~200 GB/day)**. Splitting them lets Swipe scale write-optimized storage (**Cassandra**) and atomic locking (**Redis Lua**) independently from read/search-optimized feeds (**Elasticsearch + Cache**)."
        }
      ]
    },
    {
      "num": "3",
      "short": "Atomic Swipes",
      "title": "Deep Dive 1: Consistent & Low-Latency Mutual Matching",
      "blocks": [
        {
          "type": "two_col",
          "blocks": [
            {
              "type": "code",
              "title": "Best Hybrid: Redis Atomic Lua (swipes:smaller:larger)",
              "lang": "python",
              "code": "def get_key(user_a, user_b):\n    # Sort IDs so (A->B) and (B->A) ALWAYS share 1 shard!\n    a, b = sorted([user_a, user_b])\n    return f\"swipes:{a}:{b}\"\n\n# Single-threaded atomic write + inverse check in Lua:\nscript = \"\"\"\n  redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])\n  return redis.call('HGET', KEYS[1], ARGV[3])\n\"\"\"\nother = redis.eval(script, keys=[key],\n    args=[f\"{from_u}_swipe\", direction, f\"{to_u}_swipe\"])\n\nif direction == 'right' and other == 'right':\n    create_match(from_u, to_u)  # UI (B) + APNs/FCM push (A)!"
            },
            {
              "type": "code",
              "title": "Alternative: Cassandra Single-Partition Batch",
              "lang": "cql",
              "code": "CREATE TABLE swipes (\n  user_pair text,    -- partition: smaller_id:larger_id\n  from_user uuid,    -- clustering key\n  to_user uuid,      -- clustering key\n  direction text,\n  created_at timestamp,\n  PRIMARY KEY ((user_pair), from_user, to_user)\n);\n-- BEGIN BATCH: INSERT swipe + SELECT inverse in 1 partition!\n-- Note: keep a SEPARATE matches table (or swipes_by_user)\n--       so 'list my matches' never scatter-gathers!"
            }
          ]
        },
        {
          "type": "callout",
          "tone": "lab",
          "title": "Notifying Person A vs. Person B + Cross-DC Nuance",
          "text": "**Person B** (second swiper) gets an immediate **`You Matched!`** response on the swipe call. **Person A** (who may have swiped weeks earlier) gets an async **APNs / FCM push notification**. *Senior caveat:* If users swipe across *different regions* under Cassandra `LOCAL_QUORUM`, async cross-DC lag can still drop matches unless feeds stay region-scoped or you route pair keys to one owning region/Redis shard! *(DynamoDB's B-tree + `ConsistentRead=true` is another strong alternative to Cassandra here.)*"
        }
      ]
    },
    {
      "num": "4",
      "short": "Feed & No Repeats",
      "title": "Deep Dive 2 & 3: <300ms Feed, Stale TTLs & Zero Duplicate Profiles",
      "blocks": [
        {
          "type": "stepper",
          "stages": [
            {
              "stage": "V1 Naive",
              "title": "Live SQL Query on Every `/feed` Request",
              "change": "`SELECT * FROM users WHERE age BETWEEN 18 AND 35 AND interestedIn='female' AND lat BETWEEN ... AND long BETWEEN ...` + DB `contains` check against swipe history.",
              "solved": "Always fresh, minimal components.",
              "tradeoff": "Painfully slow 2D lat/lon scan (`>>300ms`), and eventual consistency + huge swipe histories cause **re-shown profiles**!",
              "why": "20M DAU opening the app expects instant swipe cards.",
              "mermaid": "flowchart LR\n  U[\"Open App\"] --> SQL[(\"SQL Users DB\\nSlow 2D Lat/Lon Scan!\")]"
            },
            {
              "stage": "V2 ES + CDC",
              "title": "Elasticsearch / OpenSearch Geo + Filter Index",
              "change": "Syncs Profile DB → **Elasticsearch** via **CDC** (batched writes since ES is read-heavy!). Queries multi-faceted age + interest + geo filters in real time.",
              "solved": "Fast 2D geo + attribute filtering with zero SQL table scans.",
              "tradeoff": "Still hits search cluster on every single app open; CDC sync lag briefly shows slightly outdated profiles.",
              "why": "Good enough alone for small apps, even better combined with pre-computed caches.",
              "mermaid": "flowchart LR\n  PDB[(\"Profile DB\")] -->|\"CDC (Batched)\"| ES[(\"Elasticsearch\\nGeo + Age + Interests\")]"
            },
            {
              "stage": "V3 Hybrid Cache",
              "title": "Pre-Computed Active-User Feed Cache (<1h TTL) + ES Fallback",
              "change": "Background jobs pre-compute feeds **only for active users** (tunable: TTL `<1h`, stack size `~200`). App loads cache instantly; if exhausted (or user changes filters / moves city), triggers background refresh + falls back seamlessly to **ES**.",
              "solved": "`<300ms` instant load while giving heavy swipers an *\"infinite\"* stack without stale data lingering.",
              "tradeoff": "Stale profiles possible if a *candidate* moves or edits bio mid-TTL (accepted & mitigated by short `<1h` TTL). *Critique:* pre-compute loses value if user moves constantly → refresh triggers matter!",
              "why": "Expose tunable knobs (**TTL, stack size, active window**) in interviews!",
              "mermaid": "flowchart LR\n  App[\"Open App\"] --> FC[\"Feed Cache (TTL < 1h)\\nActive Users Only\"]\n  FC -.->|\"Exhausted / Refresh\"| ES[(\"Elasticsearch\")]"
            },
            {
              "stage": "V4 Zero Repeats",
              "title": "Client-Side Recent Swipe Cache (150/200) + Bloom Filter",
              "change": "Mobile client caches its **K most recent swipes** (assuming 1 device!) to filter duplicates before DB replicas converge; at profile **~150 of 200**, client triggers backend prefetch! For extreme power swipers, cache a per-user **Bloom filter** (0 false negatives = never repeats!).",
              "solved": "Eliminates replica-lag re-shows without expensive backend session caching; caps contains-check cost for 50k+ swipe histories.",
              "tradeoff": "Bloom filter false positives may *rarely* hide an unseen profile (tunable!), and rebuilding filters after a cache node outage is heavy.",
              "why": "Always flag the Bloom filter as *\"optional / borderline over-engineered for extreme histories\"*!",
              "mermaid": "flowchart LR\n  App[\"Client Stack (200)\"] -->|\"At #150: Prefetch\"| FB[\"Feed Builder\"]\n  FB --> BF[\"Bloom Filter (Power Users)\\n0 False Negatives!\"]\n  BF --> App[\"Client Filters Recent K Swipes\"]"
            }
          ]
        }
      ]
    },
    {
      "num": "5",
      "short": "Level Bar",
      "title": "Level Expectations (E4 → E5) & Tinder vs. Uber Cheat Sheet",
      "blocks": [
        {
          "type": "table",
          "headers": [
            "Dimension",
            "Uber (Ride-Sharing)",
            "Tinder (Dating App)"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Geo Churn**",
              "**Extreme** (10M moving drivers / 5s = 2M/s)",
              "**Low–Moderate** (users shift neighborhoods occasionally)"
            ],
            [
              "**Geo Engine**",
              "**Redis Geo** (RAM, 5s overwrite)",
              "**Elasticsearch** (geo + age/interest filters) + Feed Cache"
            ],
            [
              "**Consistency Target**",
              "1 ride offer/driver (`10s` efficiency lock) + ACID `accept`",
              "**Mutual right-swipe match** (`swipes:min:max` atomic Lua / batch)"
            ],
            [
              "**Client Smarts**",
              "Adaptive GPS ping frequency",
              "Recent-swipe dedupe cache + prefetch @ `150/200`"
            ],
            [
              "**E5 Interview Bar**",
              "Spatial index + Locking + Peak queue / Temporal",
              "Feed trade-offs + stale-feed invalidation + atomic matching"
            ]
          ]
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "In Tinder's API `POST /swipe/{userId}`, why should the **swiping user's ID** NOT be passed inside the body or query parameters?",
      "options": [
        "REST forbids two IDs in the same request",
        "Security: clients can forge bodies/headers — identify the swiper via JWT/session; `{userId}` names the target profile",
        "JSON payloads cannot contain UUID strings",
        "Swiping is an unauthenticated public endpoint"
      ],
      "correct": 1,
      "answer": "**`{userId}` is the target profile being swiped on.** Identify the caller strictly via the authenticated **JWT / session token** so attackers cannot forge swipes on someone else's behalf."
    },
    {
      "type": "open",
      "question": "Why does **Tinder**'s `GET /feed` NOT need traditional **pagination** (`page=2` / cursors)?",
      "answer": "Because `/feed` serves a dynamically generated **recommendation stack** (not a static list). Once the client filters/swipes near the end (e.g., **~150 of 200** cards), it simply re-hits `GET /feed` for a fresh batch of unseen profiles."
    },
    {
      "type": "open",
      "question": "Why does **sorting user IDs (`smaller:larger`)** solve the simultaneous A↔B swipe race in **Redis Lua** — and what happens if you do the same in **Cassandra**?",
      "answer": "Sorting IDs guarantees `(A→B)` and `(B→A)` hash to the **exact same Redis shard / key (`swipes:123:456`)**, where a single-threaded **Lua script** atomically runs `HSET` + `HGET`. In **Cassandra**, `PRIMARY KEY ((user_pair), from_user, to_user)` keeps both in 1 partition for atomic batching — **trade-off:** querying *\"all matches of user X\"* requires a separate denormalized `matches` table!"
    },
    {
      "type": "open",
      "question": "How does **Tinder** deliver match notifications to **Person A** vs. **Person B**?",
      "answer": "**Person B** (the second swiper) gets an immediate **`You Matched!`** response returned directly from the `POST /swipe` call. **Person A** (who swiped earlier, possibly weeks ago) receives an asynchronous push notification via **APNs / FCM**."
    },
    {
      "type": "open",
      "question": "Why does a **Bloom filter** fit power-user swipe deduplication nicely — and what is its exact error direction?",
      "answer": "A Bloom filter has **zero false negatives** (it will *never* claim a user didn't swipe on someone they already swiped on → **no repeat profiles!**). Its tunable **false positive** rate only occasionally hides a rare unseen profile, saving huge `contains` checks for massive swipe histories (*though costly to rebuild on cache outage*)."
    },
    {
      "type": "twist",
      "question": "You store Tinder swipes in Cassandra partitioned by `swiping_user_id` (`W=1, R=1`), run the raw SQL lat/lon query on every `/feed` open, AND pre-compute infinite feeds for all inactive accounts with no TTL. List all 3 failures and your fixes.",
      "answer": "You face **lost mutual matches on replica lag**, **slow `>>300 ms` feed loads**, and **wasted compute serving stale/dead feeds**.",
      "bullets": [
        "**Fix Lost Matches:** Route both sides of a pair to **one atomic key** (`swipes:smaller:larger` in **Redis Lua**, flushed asynchronously to durable **Cassandra** for `~200 GB/day` history) — or use **single-partition Cassandra batch / DynamoDB strong read** + separate `matches` table.",
        "**Fix Slow Feed Loads:** Sync Profile DB → **Elasticsearch** via **batched CDC** for multi-faceted geo + preference queries, backed by a warm **feed cache**.",
        "**Fix Stale / Wasted Pre-Compute:** Pre-compute feeds **only for active users**, enforce **`TTL < 1 hr`**, trigger background refresh on **filter/location changes** (or at card `~150/200`), and deduplicate recent swipes client-side."
      ]
    }
  ]
});
