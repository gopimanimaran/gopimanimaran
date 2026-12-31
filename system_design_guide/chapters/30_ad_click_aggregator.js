window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "ad-click-aggregator",
  "group": "3. Problem Breakdowns",
  "navTitle": "Ad Click Aggregator",
  "title": "Design an Ad Click Aggregator",
  "subtitle": "High-throughput write analytics: 10k clicks/sec, Kafka/Kinesis buffering, Flink event-time tumbling windows + flush intervals, hot-shard salting (ad_id#0..N), pre-stream impression dedup, OLAP (ClickHouse/Snowflake) & Lambda reconciliation.",
  "source": "Hello Interview — Design Ad Click Aggregator (from NotebookLM)",
  "patterns": [
    "Streams",
    "Async Jobs",
    "Resilience & Faults"
  ],
  "meta": [
    {
      "label": "Peak Write Load",
      "value": "10k clicks/sec (write-heavy analytics)"
    },
    {
      "label": "Stream Engine",
      "value": "Kafka/Kinesis (7d) → Flink (event-time)"
    },
    {
      "label": "OLAP Sink",
      "value": "ClickHouse (AdvertiserId shard) / Snowflake"
    },
    {
      "label": "Accuracy Safety",
      "value": "Pre-stream dedup + S3/Spark Lambda recon"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "Requirements & Lab",
      "title": "Requirements, Core Flow & Interactive Hot-Shard Lab",
      "blocks": [
        {
          "type": "two_col",
          "blocks": [
            {
              "type": "callout",
              "tone": "verdict",
              "title": "Core Focus",
              "items": [
                "**1.** Ingest ad click events at **10k clicks/sec** without data loss.",
                "**2.** Aggregate click counts per **1-minute window** in near real time.",
                "**3.** Advertisers query historical & live campaign metrics at low latency."
              ]
            },
            {
              "type": "callout",
              "tone": "info",
              "title": "Why Not Raw Kafka Consumers?",
              "items": [
                "**Flink** handles **event-time semantics**, **watermarks** (late/out-of-order clicks), **exactly-once** checkpoints, and fault-tolerant window state out of the box."
              ]
            }
          ]
        },
        {
          "type": "widget_adclick_sim"
        }
      ]
    },
    {
      "num": "2",
      "short": "Architecture",
      "title": "Lambda Architecture: Speed Layer (Flink) + Batch Layer (S3 + Spark)",
      "blocks": [
        {
          "type": "mermaid",
          "title": "Ad Click Aggregator (Pre-Stream Dedup → Kafka → Flink → OLAP + S3/Spark)",
          "code": "flowchart TD\n  C[\"Click Event\"] --> P[\"Click Processor\"]\n  P <-->|\"Dedup impressionId\"| R[(\"Redis Cache\")]\n  P --> K[[\"Kafka / Kinesis\\n(7d Retention • Salt Hot Ads)\"]]\n  K --> F[\"Flink Stream Processor\\n(Event-Time • S3 Checkpoints)\"]\n  F -->|\"SUM Upsert (strip salt)\"| OLAP[(\"OLAP DB\\nClickHouse / Snowflake\")]\n  K -->|\"Firehose / Connect\"| S3[(\"S3 Data Lake (Raw)\")]\n  S3 --> Sp[\"Daily Spark Batch\\n(Lambda Reconciliation)\"] --> OLAP"
        },
        {
          "type": "table",
          "headers": [
            "Deep Dive",
            "Pattern",
            "Key Trade-off / Detail"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Hot Shards**",
              "Salt viral ads (`ad_id#0..N`)",
              "Two-stage aggregation: partial per salt, then strip suffix & `SUM` upsert."
            ],
            [
              "**No Data Loss**",
              "7d stream retention + Flink S3 checkpoints",
              "Rewind offsets & resume large windows after worker crashes."
            ],
            [
              "**Idempotency**",
              "Check `impressionId` **before** stream",
              "Catches duplicate clicks straddling a minute boundary."
            ],
            [
              "**Long Windows**",
              "Daily/weekly rollup tables in OLAP",
              "Nightly pre-aggregation keeps advertiser dashboards fast."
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
          "type": "table",
          "headers": [
            "Level",
            "Depth",
            "Bar to Pass Ad Click Aggregator"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Mid-Level**",
              "80/20",
              "Separate analytics OLAP DB, queue/stream buffer, minute pre-aggregation."
            ],
            [
              "**Senior / Staff+**",
              "40–60% depth",
              "Event-time watermarks, **hot-shard salting**, pre-stream impression dedup, **Lambda reconciliation**."
            ]
          ]
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "Where should **duplicate click (`impressionId`) deduplication** happen to avoid double-counting across a minute boundary?",
      "options": [
        "Inside the advertiser's browser only",
        "Before placing the click into the Kafka/Kinesis stream (via a cache check on impressionId)",
        "Inside the nightly Spark reconciliation job only",
        "In the OLAP read query"
      ],
      "correct": 1,
      "answer": "Deduping **before** the stream catches duplicate clicks that fall on opposite sides of a minute window boundary."
    },
    {
      "type": "open",
      "question": "Why does **Flink** beat hand-rolled Kafka consumer counters for ad clicks?",
      "answer": "Built-in **event-time windowing**, **watermarks** for late/out-of-order events, **S3 checkpoints**, and configurable flush intervals (e.g., 2–5s updates within a 1m bucket)."
    },
    {
      "type": "open",
      "question": "How do you solve a **viral Nike/LeBron ad hot shard** in Kafka/Kinesis?",
      "answer": "Append a random suffix (`ad_id#0..N`) **only for hot ads**, aggregate partially per salted key, then strip the suffix and merge via `SUM` upsert into OLAP."
    },
    {
      "type": "open",
      "question": "What role does the **Lambda batch layer** (S3 + Spark) play?",
      "answer": "Re-aggregates archived raw events hourly/daily to catch drift from transient Flink bugs or late arrivals and reconcile OLAP billing totals."
    },
    {
      "type": "open",
      "question": "How should you shard a self-managed **ClickHouse** OLAP cluster for advertiser dashboards?",
      "answer": "Shard by **`AdvertiserId`** so a single node serves all active ads for an advertiser's overview query."
    },
    {
      "type": "twist",
      "question": "An ad hits 10k clicks/sec on 1 Kinesis shard (1,000 rec/s limit) and users double-click at `:59` and `:01`. What breaks and how do you fix it?",
      "answer": "Kinesis throttles/drops events and both clicks are billed in separate windows. Fix with **hot-ad salting (`ad_id#0..N`)** + two-stage merge and **pre-stream `impressionId` dedup**."
    }
  ]
});
