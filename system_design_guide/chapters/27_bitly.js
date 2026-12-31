window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "bitly",
  "group": "3. Problem Breakdowns",
  "navTitle": "Bitly (URL Shortener)",
  "title": "Design a URL Shortener Like Bitly",
  "subtitle": "Read-heavy redirect scale: 1B URLs & 100M DAU (~1000:1 reads), Base62 capacity math (62^6 vs 62^7), counter batching vs salted hashes, Redis redirect caching & 302 vs 301 trade-offs.",
  "source": "Hello Interview — Design Bitly (from NotebookLM)",
  "patterns": [
    "Load Balancing",
    "Resilience & Faults"
  ],
  "meta": [
    {
      "label": "Scale Target",
      "value": "1B short URLs • 100M DAU (~1000:1 reads)"
    },
    {
      "label": "Redirect Latency",
      "value": "< 100 ms • 99.99% availability (AP)"
    },
    {
      "label": "Code Space",
      "value": "Base62: 62^6 ≈ 56.8B • 62^7 ≈ 3.5T"
    },
    {
      "label": "Default Redirect",
      "value": "HTTP 302 (analytics + expiry control)"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "Requirements",
      "title": "Requirements, Entities, APIs & Base62 Lab",
      "blocks": [
        {
          "type": "two_col",
          "blocks": [
            {
              "type": "callout",
              "tone": "verdict",
              "title": "Functional Requirements",
              "items": [
                "**1.** Shorten a long URL (optional custom alias & expiration).",
                "**2.** Redirect from short code to original URL.",
                "*Below the line:* Real-time analytics consistency, spam/malware scanning."
              ]
            },
            {
              "type": "callout",
              "tone": "info",
              "title": "Non-Functional Requirements",
              "items": [
                "**Uniqueness:** 1 short code → 1 target URL.",
                "**Speed & AP:** `< 100 ms` redirect, `99.99%` availability.",
                "**Scale:** `1B` URLs, `100M` DAU (`~1000:1` read-heavy)."
              ]
            }
          ]
        },
        {
          "type": "p",
          "text": "**Core Entities:** `Original URL`, `Short URL`, `User`."
        },
        {
          "type": "code",
          "title": "REST APIs",
          "lang": "http",
          "code": "POST /urls          Body: { long_url, custom_alias?, expiration_date? } -> { short_url }\nGET  /{short_code}  -> HTTP 302 Redirect (or 410 Gone if expired)"
        },
        {
          "type": "widget_bitly_sim"
        }
      ]
    },
    {
      "num": "2",
      "short": "HLD & Codes",
      "title": "Architecture, Base62 Encoding & Collision Handling",
      "blocks": [
        {
          "type": "mermaid",
          "title": "Bitly Architecture (Cache-Aside Redirects + Counter/Namespace Writes)",
          "code": "flowchart TD\n  U[\"Client\"] -->|\"POST /urls\"| WS[\"Write Service\"] --> RC[(\"Redis Counter Ranges\")]\n  WS --> DB[(\"URL DB (UNIQUE short_code)\")]\n  U -->|\"GET /{code}\"| RS[\"Read Service\"] --> Cache[(\"Redis / Memcached\")]\n  Cache -.->|\"Miss\"| DB"
        },
        {
          "type": "table",
          "headers": [
            "Approach",
            "Pros",
            "Cons / Mitigation"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Hash + Base62 Slice**",
              "Deterministic dedup (canonicalize URL first).",
              "Collisions need DB `UNIQUE` constraint + bounded retries/salts."
            ],
            [
              "**Atomic Counter + Base62**",
              "Zero collisions; 1B fits in 6 chars (`15ftgG`).",
              "Predictable IDs (optional XOR/hash); batch ranges per region/node."
            ]
          ]
        },
        {
          "type": "ul",
          "items": [
            "**302 vs 301:** Prefer **302** when you need click tracking, edits, or expiration (`410 Gone`); **301** caches in browsers and lowers origin load.",
            "**Custom aliases:** Namespace or prefix generated codes so vanity aliases never collide with counters."
          ]
        }
      ]
    },
    {
      "num": "3",
      "short": "Level Bar",
      "title": "Scaling Notes & Level Expectations (E4 → Staff+)",
      "blocks": [
        {
          "type": "ul",
          "items": [
            "**Storage math:** ~200 B raw per row (~500 B w/ metadata) → **~0.5 TB** for 1B links.",
            "**Multi-region counters:** Assign disjoint ranges per region (e.g., `0–1B`, `1B–2B`); gaps on Redis failover are fine because uniqueness beats continuity."
          ]
        },
        {
          "type": "table",
          "headers": [
            "Level",
            "Depth",
            "Bar to Pass Bitly"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Mid-Level (E4)**",
              "80/20",
              "POST/GET APIs, uniqueness strategy, 302 redirect, basic cache."
            ],
            [
              "**Senior (E5)**",
              "60/40",
              "Hash vs. counter trade-offs, expiry/cache invalidation, read/write split."
            ],
            [
              "**Staff+**",
              "40/60",
              "Disjoint regional counter ranges, alias namespace separation, enumeration risks."
            ]
          ]
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "Why is **Base62** preferred over Base64 for short URLs?",
      "options": [
        "Base62 supports encryption out of the box",
        "It omits URL-awkward characters like `/` (path separator) and `+` (query space)",
        "Base62 encodes 16 bits per character",
        "Browsers reject Base64 redirects"
      ],
      "correct": 1,
      "answer": "Base62 (`0-9`, `a-z`, `A-Z`) avoids `/` and `+` collisions in URLs while staying compact."
    },
    {
      "type": "open",
      "question": "Why do most URL shorteners pick **302** over **301** by default?",
      "answer": "302 keeps requests hitting the service for analytics, updates, and expirations; 301 lets browsers cache redirects permanently."
    },
    {
      "type": "open",
      "question": "Why might a URL shortener *avoid* deduplicating identical long URLs?",
      "answer": "Different users or campaigns often want separate expiration dates, custom aliases, or independent click tracking."
    },
    {
      "type": "open",
      "question": "How do you prevent **custom aliases** from colliding with counter-generated codes?",
      "answer": "Enforce validation plus separate namespaces or character/prefix rules so generated IDs and vanity aliases cannot overlap."
    },
    {
      "type": "open",
      "question": "How do you scale a counter across **multiple regions** without cross-region locks?",
      "answer": "Pre-allocate disjoint numeric ranges per region (e.g., `0–1B`, `1B–2B`) and rely on DB `UNIQUE` constraints as a backstop."
    },
    {
      "type": "twist",
      "question": "A Redis counter node restarts mid-campaign and drops its last few increments — does it corrupt redirects?",
      "answer": "No: uniqueness matters, not strict continuity; the DB `UNIQUE` constraint prevents duplicates and skipped numbers are harmless."
    }
  ]
});
