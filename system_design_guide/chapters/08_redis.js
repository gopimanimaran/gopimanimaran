window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "redis",
  "group": "2. Key Technologies",
  "navTitle": "Redis",
  "title": "Redis Deep Dive for System Design Interviews",
  "subtitle": "In-memory single-threaded data structure store: 16,384 slots, hash tags, RDB/AOF durability limits, Lua locks vs fencing tokens, leaderboards, rate limiters, geo, streams & sharded Pub/Sub.",
  "source": "Hello Interview — Redis Deep Dive (from NotebookLM)",
  "patterns": [
    "Real-Time",
    "Contention",
    "Geo",
    "Streams",
    "Resilience & Faults"
  ],
  "meta": [
    {
      "label": "Single-Node Speed",
      "value": "~100k writes/sec • sub-ms reads"
    },
    {
      "label": "Cluster Sharding",
      "value": "16,384 hash slots + {hash_tags}"
    },
    {
      "label": "Durability Reality",
      "value": "NOT a system of record (RDB / AOF ~1s loss)"
    },
    {
      "label": "Wire Protocol",
      "value": "RESP • Lua scripts run atomically"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "TL;DR",
      "title": "TL;DR & Interactive Swiss-Army Knife Explorer",
      "blocks": [
        {
          "type": "ul",
          "items": [
            "**Highest ROI tool in interviews:** Written in C, keeps everything in RAM, and executes commands **one at a time on a single thread** (newer versions offload I/O/background work, while preserving the single-threaded execution model — zero lock overhead!).",
            "**Mastering 1 tool unlocks 7 problems:** Cache, Distributed Lock, Leaderboard, Rate Limiter, Proximity Search, Streams Work Queue, and Ephemeral Pub/Sub.",
            "**The #1 boundary — durability:** Between **RDB** snapshots, **AOF** (`fsync` every **1s** default), and **asynchronous replication**, acknowledged writes *can vanish* on crash. Never make vanilla Redis your **system of record** (consider **AWS MemoryDB** if you need Redis API + strong disk-backed consistency).",
            "**Key design IS your sharding strategy:** Cluster mode splits keys across **16,384 hash slots** with **no cross-node query router**. Use **`{hash_tags}`** when two keys must co-locate for `MULTI` transactions."
          ]
        },
        {
          "type": "kpis",
          "items": [
            {
              "value": "~100k writes/s",
              "label": "Single Redis node throughput (microsec exec)"
            },
            {
              "value": "16,384 slots",
              "label": "Redis Cluster fixed-slot sharding (not ring)"
            },
            {
              "value": "~1 sec loss",
              "label": "Default AOF fsync window on primary crash"
            },
            {
              "value": "Redis 7 / 8",
              "label": "Sharded Pub/Sub (v7) • Core Bloom/JSON/TS (v8)"
            }
          ]
        },
        {
          "type": "widget_redis_picker"
        }
      ]
    },
    {
      "num": "2",
      "short": "Evolution",
      "title": "Basics-to-Advanced Evolution (Single Node → Sharded Resilient Cluster)",
      "blocks": [
        {
          "type": "p",
          "text": "Watch how Redis grows from a single dev instance into a production cluster with hot-key defenses and proper durability boundaries. Click **V1 → V4** or toggle **Raw Table**."
        },
        {
          "type": "stepper",
          "stages": [
            {
              "stage": "V1 Naive",
              "title": "Single Standalone Redis Node (Default Memory Settings)",
              "change": "Runs 1 Redis server speaking **RESP** (`SET`/`GET`/`INCR`). Stores cache, locks, and sessions directly in RAM with no eviction policy configured.",
              "solved": "Blazing fast (~100k writes/sec, sub-ms reads), atomic single-threaded execution, zero setup complexity.",
              "tradeoff": "Single point of failure (SPOF); out of the box Redis **rejects writes when RAM fills**; RDB/AOF defaults lose recent writes on crash.",
              "why": "TTL handles staleness — it does **not** manage memory pressure on its own!",
              "mermaid": "flowchart LR\n  App[\"App Servers\"] -->|\"RESP (~sub-ms)\"| R[\"1 Redis Node\\n(SPOF • Rejects writes when full!)\"]"
            },
            {
              "stage": "V2 HA + Eviction",
              "title": "Primary + Async Replica + allkeys-lru + Atomic Lua",
              "change": "Adds an HA replica, configures **`allkeys-lru`** (approximated via sampling) + TTLs, pipelines batch calls (`MGET`), and wraps multi-step logic (lock release, rate-limit `INCR` + `EXPIRE`) in **atomic Lua scripts**.",
              "solved": "Automatic failover on node crash, bounded RAM usage, single round-trip batching, and zero race conditions between commands.",
              "tradeoff": "Replication is **asynchronous** — promoted replica can drop the last moments of acknowledged writes (breaks naive distributed locks!).",
              "why": "Even cluster clients still read from the primary by default unless explicitly configured with `READONLY`.",
              "mermaid": "flowchart LR\n  App[\"App Servers\"] -->|\"Lua / Pipeline / MGET\"| P[\"Primary Redis\\n(allkeys-lru + TTL)\"]\n  P -.->|\"Async Replication (Lag!)\"| Rep[\"HA Replica\\n(READONLY optional)\"]"
            },
            {
              "stage": "V3 Cluster",
              "title": "Redis Cluster (16,384 Hash Slots + Gossip + Hash Tags)",
              "change": "Distributes keys across shards via **16,384 hash slots**. Clients cache the slot map ('phone book') and connect directly to the owner (`MOVED` + `CLUSTER SHARDS` refresh on rebalance). Uses **`{user:123}:posts`** hash tags to co-locate related keys and **Redis 7 `SPUBLISH`/`SSUBSCRIBE`** for sharded Pub/Sub.",
              "solved": "Horizontal RAM & write scaling across many nodes without a central proxy bottleneck; Pub/Sub stops broadcasting globally across every node.",
              "tradeoff": "**No cross-node query router!** Multi-key ops fail if keys sit in different slots. Single hot key still melts 1 owning shard.",
              "why": "Wrong-node requests return `MOVED` (the node does NOT forward the request for you).",
              "mermaid": "flowchart TD\n  C[\"Smart Client\\n(Cached Slot Map)\"] -->|\"CRC16({user:123}) -> Slot 9182\"| N1[\"Shard A (Slots 0..5460)\"]\n  C -->|\"Direct Hit\"| N2[\"Shard B (Slots 5461..10922)\\n{user:123}:posts + :likes\"]\n  N1 -.->|\"MOVED if slot shifted\"| C\n  N1 <-->|\"Gossip\"| N2\n  N2 <-->|\"Gossip\"| N3[\"Shard C (Slots 10923..16383)\"]"
            },
            {
              "stage": "V4 Hardened",
              "title": "Hot-Key Defenses + Proper Boundaries (DB / ZK / Kafka)",
              "change": "Mitigates hot keys via **client-side L1 cache** (short TTL), **key copies** (`product:123:1..10` w/ write fan-out), and `READONLY` replicas. Moves durable source-of-truth writes to **Postgres/DynamoDB** (or **AWS MemoryDB**), strict lock correctness to **DB row locks / ZooKeeper / etcd**, and long replayable logs to **Kafka**.",
              "solved": "Survives 100× viral keys, prevents silent lock corruption on failover, and eliminates Redis-as-DB data-loss outages.",
              "tradeoff": "More moving parts (L1 coherence, key-copy fan-out, pairing Redis with durable stores).",
              "why": "Right tool per guarantee: Redis for speed & simple atomic structures, durable engines for correctness & history.",
              "mermaid": "flowchart LR\n  App[\"App + L1 Cache\"] -->|\"Hot Reads (product:123:1..10)\"| RC[\"Redis Cluster + READONLY Replicas\"]\n  App -->|\"Authoritative Data / Locks\"| DB[(\"Postgres / MemoryDB / etcd\")]\n  App -->|\"Replayable Logs\"| K[[\"Kafka\"]]"
            }
          ]
        }
      ]
    },
    {
      "num": "3",
      "short": "Structures & Cluster",
      "title": "Core Data Structures, Persistence & Cluster Internals",
      "blocks": [
        {
          "type": "table",
          "headers": [
            "Data Structure",
            "Classic Analog / Use Case",
            "Key Commands"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Strings**",
              "Caches, counters, simple distributed locks",
              "`SET`, `GET`, `INCR`, `MGET`, `NX`, `EX`"
            ],
            [
              "**Hashes**",
              "Structured objects / user sessions (`product:123`)",
              "`HSET`, `HGET`, `HGETALL`"
            ],
            [
              "**Lists**",
              "Recent timelines, simple queues",
              "`LPUSH`, `RPOP`, `LRANGE`"
            ],
            [
              "**Sets**",
              "Unique memberships, tags, dedupe",
              "`SADD`, `SCARD`, `SMEMBERS`, `SISMEMBER`"
            ],
            [
              "**Sorted Sets (ZSET)**",
              "Leaderboards, priority queues, sliding-window rate limits",
              "`ZADD`, `ZRANGE`, `ZREMRANGEBYRANK`, `ZREMRANGEBYSCORE`, `ZCARD`"
            ],
            [
              "**Geospatial**",
              "Nearby drivers/places (geohash inside ZSET)",
              "`GEOADD`, `GEOSEARCH` (`O(N + log M)`)"
            ],
            [
              "**Streams**",
              "Append-only event logs & consumer-group work queues",
              "`XADD`, `XREADGROUP`, `XCLAIM`, `XAUTOCLAIM`"
            ],
            [
              "**Redis 8 Core Extras**",
              "Previously Redis Stack modules",
              "**Bloom filters**, **JSON**, **Time Series**"
            ]
          ]
        },
        {
          "type": "h3",
          "text": "Persistence Modes & Cluster Mechanics"
        },
        {
          "type": "table",
          "headers": [
            "Mode / Mechanism",
            "How It Works",
            "Crash / Failure Trade-off"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**RDB Snapshots**",
              "Periodic point-in-time dumps to disk",
              "Fast restarts, **loses everything since the last snapshot**"
            ],
            [
              "**AOF (Append-Only File)**",
              "Logs every write; **fsyncs 1×/sec by default**",
              "Loses up to **~1 second** of acked writes (`always` kills speed; rarely used)"
            ],
            [
              "**Async Replication**",
              "Primary acks client before replica receives write",
              "Promoted replica may **lose latest acked writes** (breaks locks!)"
            ],
            [
              "**`{hash_tags}`**",
              "Hashes only text inside `{braces}` (`{user:123}:posts`)",
              "Forces co-location in **1 slot** so `MULTI` transactions work"
            ],
            [
              "**`WAIT` / MemoryDB**",
              "AWS MemoryDB adds disk-backed strong consistency",
              "Use MemoryDB if you need Redis API *as* a system of record (`WAIT` has caveats)"
            ]
          ]
        }
      ]
    },
    {
      "num": "4",
      "short": "Locks & Lua",
      "title": "Distributed Locks, Redlock Critique & Atomic Rate Limiting",
      "blocks": [
        {
          "type": "mermaid",
          "title": "Safe Redis Lock Lifecycle (Unique Token + Atomic Lua Release)",
          "code": "sequenceDiagram\n  participant W1 as Worker 1 (my-token)\n  participant R as Redis (Single Thread)\n  participant W2 as Worker 2 (other-token)\n  W1->>R: SET lock:concert:343 my-token NX EX 30\n  R-->>W1: OK (Lock acquired!)\n  W2->>R: SET lock:concert:343 other-token NX EX 30\n  R-->>W2: NIL (Busy — retry later)\n  Note over W1,R: If W1 pauses >30s, lock expires & W2 acquires!\n  W1->>R: EVAL Lua (GET==my-token -> DEL)\n  R-->>W1: 0 (Does NOT delete W2's lock!)"
        },
        {
          "type": "two_col",
          "blocks": [
            {
              "type": "callout",
              "tone": "security",
              "title": "Pessimistic vs Optimistic & Redlock Critique",
              "text": "`SET ... NX EX` is **pessimistic** locking (Redis *also* offers optimistic concurrency via `WATCH` + `MULTI`/`EXEC`, aborting if watched key changes). **Redlock** grabs locks across a majority of independent nodes to survive async failover, **but is controversial**: per **Martin Kleppmann's critique**, a GC-paused client can still write after expiry. Real defense = **fencing tokens** (monotonically increasing number rejected if stale by storage) — **Redis has no built-in fencing token!**"
            },
            {
              "type": "callout",
              "tone": "verdict",
              "title": "Interview Rule for Redis Locks",
              "text": "Treat a Redis lock as an **efficiency tool that can occasionally fail**, NOT a hard correctness guarantee. For strict seat/money invariants, enforce the constraint **where data lives** (`SELECT ... FOR UPDATE` or conditional `UPDATE ... WHERE version = X`) or use **ZooKeeper / etcd**."
            }
          ]
        },
        {
          "type": "code",
          "title": "Two Atomic Rate-Limiter Patterns (Always Wrap in ONE Lua Script!)",
          "lang": "lua",
          "code": "-- 1. Fixed Window: ONLY set EXPIRE when INCR returns 1!\n--    Calling EXPIRE every request pushes reset forward forever.\nlocal count = redis.call(\"INCR\", KEYS[1])\nif count == 1 then\n  redis.call(\"EXPIRE\", KEYS[1], ARGV[1])  -- window seconds\nend\nreturn count\n\n-- 2. Sliding Window (Sorted Set per user, score = timestamp):\n--    ZREMRANGEBYSCORE key 0 (now - window)\n--    ZCARD key  -> if < N, ZADD key now request_id  (atomic in Lua!)"
        }
      ]
    },
    {
      "num": "5",
      "short": "Streams & Pub/Sub",
      "title": "Redis Streams vs. Pub/Sub vs. Apache Kafka",
      "blocks": [
        {
          "type": "table",
          "headers": [
            "Dimension",
            "Redis Pub/Sub",
            "Redis Streams",
            "Apache Kafka"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Delivery Guarantee**",
              "**At-most-once** (ephemeral)",
              "Consumer groups w/ ack + `XCLAIM` (at-least-once → **idempotent!**)",
              "Durable, replayable log for many independent groups"
            ],
            [
              "**Offline Subscribers**",
              "**Miss messages completely**",
              "Catch up from stream ID",
              "Full long-term retention & replay"
            ],
            [
              "**Durability**",
              "None (in-memory only)",
              "Bounded by RDB / AOF defaults",
              "Disk-replicated durable commit log"
            ],
            [
              "**Cluster Scaling**",
              "Pre-7 broadcast; **Redis 7+ `SPUBLISH`/`SSUBSCRIBE`** shards by slot!",
              "Single stream lives on 1 shard",
              "Multi-broker partitioned topics"
            ],
            [
              "**Connections**",
              "**Per node, NOT per channel** (millions of channels OK!)",
              "Standard client pools",
              "Broker connections per client"
            ],
            [
              "**Pick When**",
              "Live ephemeral chat/events where miss is OK",
              "Modest job queue / notifications when Redis is already in stack",
              "Long retention, many replay consumers, zero-loss scale"
            ]
          ]
        },
        {
          "type": "callout",
          "tone": "trap",
          "title": "Don't Roll Your Own Pub/Sub With Redis Sets!",
          "text": "Candidates avoid Redis Pub/Sub thinking it needs 1 connection per channel (false — it's **1 connection per node**!). Homegrown subscriber maps stored in Redis keys add **extra network hops** plus **resident memory & heartbeat/TTL cleanup chatter** for dead servers. Native Pub/Sub drops empty channels automatically."
        }
      ]
    },
    {
      "num": "6",
      "short": "Hot Keys & Limits",
      "title": "Hot-Key Fixes & When NOT to Use Redis",
      "blocks": [
        {
          "type": "table",
          "headers": [
            "Hot-Key Fix",
            "How It Works",
            "Key Caveat"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Client-Side L1 Cache**",
              "Tiny in-process cache in each app server",
              "Coherence lag up to L1 TTL (best w/ short TTLs on few hot keys)"
            ],
            [
              "**Key Copies**",
              "Duplicate under `product:123:1..10`; readers pick random suffix",
              "App must track which keys are hot + **writes fan out to all copies**"
            ],
            [
              "**Read Replicas**",
              "Set `READONLY` on cluster clients to read replicas",
              "Default client reads **primary only**; **zero help for write-hot keys!**"
            ]
          ]
        },
        {
          "type": "callout",
          "tone": "security",
          "title": "4 Clear 'Do NOT Use Redis' Boundaries",
          "items": [
            "**System of record:** Async replication + RDB/AOF loss windows can drop acked writes.",
            "**Dataset won't fit economically in RAM:** Memory is the most expensive storage tier.",
            "**Complex queries / joins:** No joins, no cross-key SQL; cluster multi-key ops must share 1 slot (via `{hash_tags}`).",
            "**Long-retention durable streams:** Reach for **Kafka** instead."
          ]
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "What are the key architectural characteristics that make Redis particularly fast? (Hello Interview Quiz #1)",
      "options": [
        "Disk-based B-trees with multi-threaded write locks",
        "In-memory storage + single-threaded command execution (no lock overhead)",
        "SQL query optimizer with columnar compression",
        "Synchronous consensus replication across all shards"
      ],
      "correct": 1,
      "answer": "**In-memory storage** + **single-threaded command execution** (written in C, no lock contention on commands, newer versions offload I/O/background work). Single node handles ~100k writes/sec with sub-ms network reads."
    },
    {
      "type": "open",
      "question": "Why does releasing a Redis distributed lock with a plain `DEL lock:concert:343` introduce a nasty race condition—and how do you fix it?",
      "answer": "If your process paused past the **30s TTL**, Redis expired your lock and **another worker** may now hold it. A blind `DEL` wipes out *their* lock! Fix it by setting a unique random `my-token` and releasing via an **atomic Lua script** that checks `GET == my-token` before calling `DEL`."
    },
    {
      "type": "open",
      "question": "In a Redis fixed-window rate limiter, why must `EXPIRE` run (a) inside a Lua script and (b) ONLY when `INCR` returns `1`?",
      "answer": "**(a)** A crash between `INCR` and `EXPIRE` leaves a counter key with **no TTL that never resets**, permanently locking the user out. **(b)** Calling `EXPIRE` on *every* request keeps pushing the expiry forward—so steady traffic never gets a fresh window."
    },
    {
      "type": "open",
      "question": "How did **Redis 7** change cluster Pub/Sub, and why is \"1 connection per channel\" a myth?",
      "answer": "Classic cluster Pub/Sub broadcast every message to *every* node (no horizontal scaling). **Redis 7 sharded Pub/Sub (`SPUBLISH`/`SSUBSCRIBE`)** routes each channel only to the shard owning its hash slot. Connection overhead is **per node, NOT per channel** — millions of channels share one socket per node."
    },
    {
      "type": "open",
      "question": "If you use `Redis Cluster`, why might a `MULTI` transaction across `user:123:posts` and `user:123:likes` fail—and how do you fix it?",
      "answer": "Because Redis Cluster has **no cross-node query router**: those two keys hash to different slots on different nodes. Wrap the shared part in **hash tags `{...}`** — `{user:123}:posts` and `{user:123}:likes` — so only `user:123` is hashed and both land in the **exact same slot**."
    },
    {
      "type": "twist",
      "question": "You used Redis `SET lock:seat:6A token NX EX 30` to prevent Ticketmaster double-bookings. During a spike, (1) your primary dies milliseconds after granting the lock to Worker A, AND (2) Worker B also buys `product:hot` at 1M reads/s. What goes wrong and how do you fix both?",
      "answer": "Async failover **loses the un-replicated lock**, letting the promoted replica grant `seat:6A` to a second buyer (even Redlock isn't immune to GC-paused clients without **fencing tokens**). Meanwhile, `product:hot` saturates one owning Redis shard.",
      "bullets": [
        "**Fix Seat 6A Correctness:** Do **not** rely on Redis locks as your correctness guarantee! Move the invariant to your **authoritative DB** (`SELECT ... FOR UPDATE` or conditional `UPDATE ... WHERE version = X` / unique constraint) — or use **ZooKeeper / etcd** with fencing tokens.",
        "**Fix `product:hot` (1M reads/s):** Add a tiny **client-side L1 cache** (short TTL), replicate under **key copies** (`product:hot:1..10`) for random-suffix reads, and enable **`READONLY` replica reads** (remembering replicas don't help write-hot keys!)."
      ]
    }
  ]
});
