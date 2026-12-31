window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "top-k",
  "group": "3. Problem Breakdowns",
  "navTitle": "YouTube Top K",
  "title": "Design YouTube's Top K Videos Feature",
  "subtitle": "Heavy-hitter stream analytics: 70B+ Shorts views/day, tumbling vs sliding windows (why 1m/30d explodes 43,200×), Flink watermarks (<1m delay) + Redis ZSET cache, Count-Min Sketch (CMS) & why high-cardinality TSDBs fail.",
  "source": "Hello Interview — Design YouTube Top K (from NotebookLM)",
  "patterns": [
    "Streams",
    "Async Jobs"
  ],
  "meta": [
    {
      "label": "Query API",
      "value": "GET /views/top-k?window={W}&k={K≤1000}"
    },
    {
      "label": "Read Latency",
      "value": "10s of ms (precomputed + cached)"
    },
    {
      "label": "Late-Event SLA",
      "value": "≤ 1 min (Flink ~30s watermark)"
    },
    {
      "label": "Window Trick",
      "value": "Tumbling 1h/1d/1mo or hybrid 1h slide"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "Requirements & Lab",
      "title": "Requirements, API Contract & Interactive Window/Sketch Lab",
      "blocks": [
        {
          "type": "two_col",
          "blocks": [
            {
              "type": "callout",
              "tone": "verdict",
              "title": "Functional Requirements (Clarify Early!)",
              "items": [
                "**1.** Query Top K videos (`max K = 1,000`) for **all-time**.",
                "**2.** Query **tumbling windows** of `1 hour`, `1 day`, `1 month`.",
                "*Below the line:* Arbitrary start/end ranges."
              ]
            },
            {
              "type": "callout",
              "tone": "info",
              "title": "Non-Functional Requirements",
              "items": [
                "**10s of ms** read latency → requires **precomputation**.",
                "**≤ 1 min** tabulation delay (watermark ~30s).",
                "**Exact precision** (unless interviewer relaxes to **CMS approx**)."
              ]
            }
          ]
        },
        {
          "type": "code",
          "title": "Simple API (Bounded K ≤ 1,000, No Pagination Needed)",
          "lang": "http",
          "code": "GET /views/top-k?window=last_hour&k=100  -> [ { videoId, views }, ... ]"
        },
        {
          "type": "widget_topk_sim"
        }
      ]
    },
    {
      "num": "2",
      "short": "Architecture",
      "title": "Pipeline: Kafka → Flink Watermarks → Window Aggregates → Redis ZSET",
      "blocks": [
        {
          "type": "mermaid",
          "title": "YouTube Top-K Architecture (Kafka → Flink KeyedProcessFunction → Redis ZSET)",
          "code": "flowchart TD\n  V[\"View Firehose\\n(videoId, eventTime)\"] --> K[[\"Kafka Topic\"]]\n  K --> F1[\"Flink: keyBy(videoId)\\nWatermark 30s • Rolling Agg\"]\n  F1 --> F2[\"Flink: keyBy(window)\\nTop-K Heap (K ≤ 1000)\"]\n  F2 --> RZ[(\"Redis Sorted Set\\ntop-k:{window}\")]\n  F1 -.-> OLAP[(\"OLAP (Druid/Pinot/ClickHouse)\")]\n  API[\"GET /views/top-k\"] --> RZ"
        },
        {
          "type": "table",
          "headers": [
            "Option",
            "Works Well For",
            "Gotcha / Why It Fails"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Flink + Redis ZSET (Exact)**",
              "Tumbling/hybrid windows, `<1m` watermarks, `10s of ms` reads",
              "Checkpoints + Kafka rewind handle worker crashes."
            ],
            [
              "**Redis CMS + ZSET (Approx)**",
              "Huge scale when slight fuzziness is acceptable",
              "No `CMS.DECRBY` in Redis → tumbling windows only!"
            ],
            [
              "**InfluxDB / Prometheus**",
              "Bounded infrastructure metrics",
              "**FAILS:** billions of `videoId` tags blow up cardinality!"
            ]
          ]
        }
      ]
    },
    {
      "num": "3",
      "short": "Level Bar",
      "title": "Level Expectations (Mid → Staff+)",
      "blocks": [
        {
          "type": "ul",
          "items": [
            "**Sliding window math:** 1-minute slide over 30 days = `60 × 24 × 30 = 43,200×` memory — propose **hybrid** (sliding 1h + tumbling 1d/1mo) or lagged Kafka consumer groups (add on head, subtract on 1mo lag).",
            "**Cache stampede:** Coalesce concurrent cache misses when `top-k:{window}:{ts}` expires, or push straight from Flink."
          ]
        },
        {
          "type": "table",
          "headers": [
            "Level",
            "Depth",
            "Bar to Pass YouTube Top K"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Mid-Level**",
              "80/20",
              "Clarify window & K bounds, precompute counters, cache reads."
            ],
            [
              "**Senior / Staff+**",
              "40–60% depth",
              "Flink watermarks, sliding vs tumbling memory math, **CMS trade-offs** & TSDB cardinality trap."
            ]
          ]
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "Why does **InfluxDB or Prometheus** fail for YouTube Top-K?",
      "options": [
        "They cannot store integer counters",
        "Billions of distinct `videoId` tags cause a cardinality explosion and scan-heavy `top()` queries",
        "They do not support HTTPS",
        "They only allow K ≤ 10"
      ],
      "correct": 1,
      "answer": "Time-series engines index tag combinations in memory — billions of unique `videoId` series break both RAM and `top()` query performance."
    },
    {
      "type": "open",
      "question": "Why is a **1-minute native sliding window over 30 days** impractical in Flink?",
      "answer": "It multiplies state by `60 × 24 × 30 = 43,200×`. Prefer **hybrid windows** (sliding 1h, tumbling 1d/1mo) or a lagged Kafka consumer group that decrements expired events."
    },
    {
      "type": "open",
      "question": "What is the limitation of **Redis Count-Min Sketch (`CMS`)** for sliding windows?",
      "answer": "Redis lacks a `CMS.DECRBY` / remove operation, so it works for **tumbling windows** (add-only) but not sliding windows without custom code/Flink."
    },
    {
      "type": "open",
      "question": "How does Flink tolerate **late-arriving view events** while staying under a 1-minute SLA?",
      "answer": "Using `BoundedOutOfOrderness` **watermarks** (e.g., 30 seconds) keyed on `eventTime` rather than processing time."
    },
    {
      "type": "open",
      "question": "Why do we cap **`K ≤ 1,000`** on `GET /views/top-k`?",
      "answer": "Bounding `K` keeps in-memory heaps and Redis Sorted Sets compact, avoids pagination complexity, and hits `10s of ms` reads easily."
    },
    {
      "type": "twist",
      "question": "A popular `top-k:last_hour` cache key expires and triggers a thundering herd of slow `GROUP BY` scans. Fix it.",
      "answer": "Push precomputed Top-K results directly from **Flink** into **Redis Sorted Sets** (`ZSET`), and coalesce any fallback origin reads."
    }
  ]
});
