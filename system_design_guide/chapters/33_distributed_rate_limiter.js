window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "distributed-rate-limiter",
  "group": "3. Problem Breakdowns",
  "navTitle": "Distributed Rate Limiter",
  "title": "Design a Distributed Rate Limiter",
  "subtitle": "High-concurrency throttling: ~1M req/s peak, Token Bucket & Sliding Window Counter vs Fixed Window (2× spike) & Log RAM, atomic Redis Lua scripts (fixing HMGET+MULTI/EXEC races), sharding, HTTP 429 & fail-open/closed.",
  "source": "Hello Interview & Playbook — Distributed Rate Limiter (from NotebookLM)",
  "patterns": [
    "Contention",
    "Load Balancing",
    "Resilience & Faults"
  ],
  "meta": [
    {
      "label": "Scale Target",
      "value": "~1M req/s peak • sharded Redis (~100k/shard)"
    },
    {
      "label": "Top Algorithms",
      "value": "Token Bucket • Sliding Window Counter"
    },
    {
      "label": "Race Fix",
      "value": "Atomic Redis Lua (read-calc-update)"
    },
    {
      "label": "Rejection",
      "value": "HTTP 429 + Retry-After + fail-open/closed"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "Algorithms & Lab",
      "title": "Core Goals, Algorithm Matrix & Interactive Lab",
      "blocks": [
        {
          "type": "table",
          "headers": [
            "Algorithm",
            "Memory / User",
            "Boundary / Trade-Off"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Sliding Window Counter**",
              "O(1) (~16 B)",
              "Weighted prev+curr overlap; negligible boundary error."
            ],
            [
              "**Token Bucket**",
              "O(1) (~16 B)",
              "Allows controlled bursts; tune capacity & refill rate."
            ],
            [
              "**Fixed Window**",
              "O(1) (~8 B)",
              "Simple, but **2× boundary spike** at window edges."
            ],
            [
              "**Leaky Bucket**",
              "O(queue)",
              "Smooth drain rate; queued requests can age/timeout."
            ],
            [
              "**Sliding Window Log**",
              "O(req)",
              "Exact, but high RAM; **never log 429s**."
            ]
          ]
        },
        {
          "type": "widget_ratelimiter_sim"
        }
      ]
    },
    {
      "num": "2",
      "short": "Atomic Redis & Scale",
      "title": "Eliminating Race Conditions with Lua & Sharding to 1M/s",
      "blocks": [
        {
          "type": "mermaid",
          "title": "Distributed Rate Limiter (Gateway + Rules Cache + Sharded Redis Lua)",
          "code": "flowchart TD\n  C[\"Client\"] --> GW[\"API Gateway / RL Middleware\"]\n  GW -.->|\"Rules (periodic sync)\"| RDB[(\"Rules DB / Cache\")]\n  GW -->|\"EVALSHA Lua (key)\"| RS[(\"Sharded Redis Cluster\\n(~10 shards @ 100k/s)\")]\n  GW -->|\"Allowed\"| API[\"Backend APIs\"]\n  GW -->|\"Exceeded\"| R429[\"HTTP 429 + Retry-After\"]"
        },
        {
          "type": "code",
          "title": "Why HMGET + MULTI/EXEC Races — Use Atomic Lua Instead",
          "lang": "lua",
          "code": "-- KEYS[1] = prev_key, KEYS[2] = curr_key; ARGV[1] = limit, ARGV[2] = elapsed_ratio, ARGV[3] = ttl\nlocal prev = tonumber(redis.call(\"GET\", KEYS[1]) or \"0\")\nlocal curr = tonumber(redis.call(\"GET\", KEYS[2]) or \"0\")\nlocal est  = math.floor(prev * (1 - tonumber(ARGV[2])) + curr)\nif est >= tonumber(ARGV[1]) then return {0, est} end\nlocal n = redis.call(\"INCR\", KEYS[2])\nif n == 1 then redis.call(\"EXPIRE\", KEYS[2], tonumber(ARGV[3]) * 2) end\nreturn {1, est + 1}"
        }
      ]
    },
    {
      "num": "3",
      "short": "Level Bar",
      "title": "Failure Modes & Level Expectations (Mid → Staff+)",
      "blocks": [
        {
          "type": "ul",
          "items": [
            "**Fail-open vs. fail-closed:** Default to **fail-open** for general APIs; **fail-closed** for auth/login endpoints.",
            "**Sharding & hot keys:** Partition by `userId` / `apiKey` / `ip`; add edge L1 micro-caching for abusive hot keys."
          ]
        },
        {
          "type": "table",
          "headers": [
            "Level",
            "Depth",
            "Bar to Pass Rate Limiter"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Mid-Level**",
              "80/20",
              "Token bucket / window concept, Redis counters, HTTP 429."
            ],
            [
              "**Senior / Staff+**",
              "40–60% depth",
              "Atomic **Lua** race fix, sliding-counter math, sharding, hot keys & fail-open/closed."
            ]
          ]
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "Why does `HMGET` followed by `MULTI/EXEC` still have a **race condition** in a distributed Redis rate limiter?",
      "options": [
        "MULTI/EXEC disables TTL expiration",
        "Two gateways can read the same initial token count before either transaction executes, over-admitting requests",
        "Lua scripts cannot read hashes",
        "Redis clusters forbid EXPIRE"
      ],
      "correct": 1,
      "answer": "The read happens outside the transaction — use an atomic **Lua script** so read-calculate-update runs on Redis's single thread."
    },
    {
      "type": "open",
      "question": "What is the **2× boundary spike** bug in a fixed window counter?",
      "answer": "A client can burst up to the limit at the end of window `t` and again at the start of `t+1`, doubling throughput across the boundary."
    },
    {
      "type": "open",
      "question": "Why should you **never log rejected 429 timestamps** in a sliding-window log?",
      "answer": "Attackers can keep a victim locked out indefinitely and bloat Redis memory with rejected timestamps."
    },
    {
      "type": "open",
      "question": "How do you scale Redis rate limiting to **1M req/s**?",
      "answer": "Shard keys across multiple Redis nodes (e.g., ~10 shards at ~100k ops/s) by user/key/IP."
    },
    {
      "type": "open",
      "question": "When should a rate limiter **fail-open** vs. **fail-closed**?",
      "answer": "Fail-open for general availability; fail-closed for sensitive/auth endpoints."
    },
    {
      "type": "twist",
      "question": "One Redis rate-limit shard dies during a traffic spike — how do you protect both uptime and abuse control?",
      "answer": "Fail-open on non-auth routes (optionally backed by local edge/gateway caps), fail-closed on auth, and route failovers to healthy shards."
    }
  ]
});
