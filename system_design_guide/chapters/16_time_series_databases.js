window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "time-series-databases",
  "group": "2. Key Technologies",
  "navTitle": "Time Series DBs",
  "title": "Time Series Databases for System Design Interviews",
  "subtitle": "How InfluxDB, TimescaleDB & Prometheus hit 10–100× over Postgres: LSM append-only logs, Gorilla delta-of-delta + XOR compression, time partitions (chunks), Bloom filters, downsampling rollups, block pruning & the high-cardinality bomb.",
  "source": "Hello Interview — Time Series Databases (from NotebookLM)",
  "patterns": [
    "Streams",
    "Resilience & Faults"
  ],
  "meta": [
    {
      "label": "Target Workload",
      "value": "50k–1M+ writes/s • low-card tags • regular deltas"
    },
    {
      "label": "Compression Tricks",
      "value": "Δ-of-Δ timestamps (~1 bit) • XOR floats (~1.37 B)"
    },
    {
      "label": "Key Trap",
      "value": "High-cardinality tags (user_id) → OOM!"
    },
    {
      "label": "Do NOT Use For",
      "value": "Top-K across millions of series / low-QPS apps"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "TL;DR",
      "title": "TL;DR & Interactive Storage, Cardinality & Rollup Estimator",
      "blocks": [
        {
          "type": "ul",
          "items": [
            "**Why vanilla Postgres chokes:** 100k servers × 5 metrics / 10s = **50k writes/sec** (**4.3B pts/day**, ~30B/week). Repeated `host` + `metric_name` strings bloat each row to **50–100 bytes** instead of 16 raw bytes, crushing indexes and disk I/O.",
            "**7 pillars behind 10–100× gains:** Append-only sequential I/O → **LSM trees** → **Gorilla compression** (Δ-of-Δ timestamps + XOR floats) → **time-based partitioning** (trivial drop-file retention!) → **Bloom filters** → **downsampling rollups** → **block-level min/max pruning**.",
            "**The #1 data-modeling rule:** **Tags** are indexed in RAM (keep low-cardinality: `host`, `region`, `env`). **Fields** are unindexed measured values (`value=45.2`). Put `user_id` or `request_id` in **fields, NEVER tags**!",
            "**Stretch general-purpose DBs first:** Just having timestamps doesn't mean you need a TSDB — **Top-K videos** is a classic trap where sorting across millions of series makes TSDBs *worse*!"
          ]
        },
        {
          "type": "kpis",
          "items": [
            {
              "value": "~1 bit/ts",
              "label": "Gorilla Δ-of-Δ timestamp avg (regular intervals)"
            },
            {
              "value": "~1.37 B/val",
              "label": "XOR float compression vs 8 B raw double"
            },
            {
              "value": "30× smaller",
              "label": "10s raw (8,640/d) → 5-min rollup (288/d)*"
            },
            {
              "value": "~10 bits/key",
              "label": "Bloom filter (~1% FP, 0 false negatives!)"
            }
          ]
        },
        {
          "type": "widget_tsdb_calc"
        }
      ]
    },
    {
      "num": "2",
      "short": "Evolution",
      "title": "Basics-to-Advanced Evolution (Vanilla Postgres → Full TSDB Engine)",
      "blocks": [
        {
          "type": "p",
          "text": "Watch how each optimization stacks to turn random 100-byte row inserts into compressed, prunable time-series blocks. Click **V1 → V4** or toggle **Raw Table**."
        },
        {
          "type": "stepper",
          "stages": [
            {
              "stage": "V1 Naive",
              "title": "Vanilla Postgres Row Table (`metrics`)",
              "change": "Stores `(timestamp, host, metric_name, value)` in a standard B-tree-indexed Postgres table at 50k writes/sec (4.3B rows/day).",
              "solved": "Familiar SQL, joins, zero new infra for low-volume monitoring.",
              "tradeoff": "Repeats long `host` & `metric_name` strings (**50–100 bytes/row**); random B-tree I/O (**HDD ~100–200 seeks/s**); slow multi-index writes; expensive `DELETE` sweeps for retention.",
              "why": "Every read scatters across disk pages instead of reading one host's contiguous values.",
              "mermaid": "flowchart LR\n  M[\"50k metrics/sec\\n(100k servers)\"] --> PG[(\"Postgres Row Table\\n50-100 B/row • Random I/O!\")]\n  PG -.->|\"4.3B rows/day\"| Slow[\"Slow B-Trees & DELETE scans\"]"
            },
            {
              "stage": "V2 Append + LSM",
              "title": "Append-Only WAL + Memtable + Sorted SSTables + Compaction",
              "change": "Switches to **sequential append-only writes**: WAL (durability) → sorted RAM **Memtable** (red-black tree / skip list) → immutable **SSTable** flush → background **Compaction** merging SSTables & purging duplicates/tombstones.",
              "solved": "Converts random writes into fast sequential writes (**SSD hundreds of thousands/s**); writes never block on reads.",
              "tradeoff": "Reads must check **Memtable + multiple SSTables**; background compaction adds **write amplification**.",
              "why": "Exact same core pattern as Cassandra — now let's add time-series compression & partitioning!",
              "mermaid": "flowchart LR\n  W[\"Incoming Metrics\"] --> WAL[(\"WAL (Seq Disk)\")]\n  W --> MT[\"Memtable (RAM, Sorted)\"]\n  MT -->|\"Flush\"| SS[(\"Immutable SSTables\")] --> C[\"Background Compaction\"]"
            },
            {
              "stage": "V3 Compress + Partition",
              "title": "Gorilla Compression (Δ-of-Δ + XOR) + Time Partitions + Tag Index",
              "change": "Partitions files by day/week (**chunks** in TimescaleDB) so writes always hit *\"now\"* and retention drops old files instantaneously. Groups points **by series** (`measurement + tags`) using **Δ-of-Δ timestamps (~1 bit)** + **varint** + **XOR float diffs (~1.37 B)**, plus an in-memory inverted **tag index**.",
              "solved": "Slashes disk (even 2 sample pts drop **32 B → ~13 B**, ~60%!); queries touch **only matching time chunks + series blocks** (~2 seeks per file).",
              "tradeoff": "Assumes **low-cardinality tags**, regular intervals & smooth deltas. Violate tags with `user_id` → OOM tag-index explosion!",
              "why": "Remember: **queries read BOTH Memtable buffer AND disk SSTables**, then merge.",
              "mermaid": "flowchart TD\n  Q[\"region=us-west AND env=prod\"] --> TP[\"Time Partition Filter\\n(Skip old days!)\"]\n  TP --> TI[\"In-Mem Tag Index\\n[S1, S2] ∩ [S1, S2, S3] = S1, S2\"]\n  TI --> Blk[\"Read Blocks 0, 1 + Memtable\\n(Skip Blocks 2, 3!)\"]"
            },
            {
              "stage": "V4 Read Opt + Rollups",
              "title": "Bloom Filters + Block Min/Max Pruning + Downsampling Tiers",
              "change": "Adds per-SSTable **Bloom filters** (`~10 bits/key`, `~1% FP`, **0 false negatives**), **block-level min/max metadata** (skip blocks with values `0–5%` if querying `>10%`), and background **rollups** (`min, max, sum, count`): 10s (24h) → 1m (7d) → 5m (30d) → 1h (1yr).",
              "solved": "Long-range dashboards read **30×** (5m) to **360×** (1h) fewer points and skip irrelevant SSTables/blocks with zero wasted disk reads.",
              "tradeoff": "Pre-computation trades background CPU & extra storage for fast historical queries — loses raw 10s spikes on old data.",
              "why": "Negotiate retention tiers out loud in interviews — classic Staff+ signal!",
              "mermaid": "flowchart LR\n  R10[\"Raw 10s (24h)\\n8,640 pts/d\"] --> R1[\"1-min (7d)\\n1,440 pts/d (6x)\"]\n  R1 --> R5[\"5-min (30d)\\n288 pts/d (30x)\"]\n  R5 --> R60[\"1-hr (1yr)\\n24 pts/d (360x)\"]"
            }
          ]
        }
      ]
    },
    {
      "num": "3",
      "short": "Compression",
      "title": "Gorilla Compression & Optimized File Format",
      "blocks": [
        {
          "type": "two_col",
          "blocks": [
            {
              "type": "code",
              "title": "Delta, Delta-of-Delta & XOR Compression",
              "lang": "text",
              "code": "# 1. Value Delta + Varint (1 -> 1B vs 1M -> 3B):\nRaw:    [45.2] [45.3] [45.1] [45.4]\nDelta:  [45.2] [+0.1] [-0.2] [+0.3]\n\n# 2. Timestamp Delta-of-Delta (Gorilla: ~1 bit/value!):\nRaw ts:     1000, 1010, 1020, 1030, 1040\nDeltas:       10,   10,   10,   10\nΔ-of-Δ:       10,    0,    0,    0  <-- almost 0 bits!\n\n# 3. Float XOR (Gorilla: ~1.37 B/val vs 8 B double!):\nV1:  0 10000010 01101000101000111101011\nV2:  0 10000010 01101000110000100000000\nXOR: 0 00000000 00000000011000011101011 (leading zeros!)"
            },
            {
              "type": "code",
              "title": "On-Disk File Layout & Line Protocol Data Model",
              "lang": "text",
              "code": "# Line protocol: measurement + indexed TAGS | unindexed FIELD | ts\ncpu_usage,host=server-1,region=us-west value=45.2 1699999200000000000\n\n# Compressed SSTable / TSM-style File Layout:\n[ Header                                       ]\n[ Block 0: Series 1  ts(Δ-of-Δ) + vals(XOR)    ] ~13B vs 32B raw\n[ Block 1: Series 2  ts(Δ-of-Δ) + vals(XOR)    ]\n[ ...                                          ]\n[ Index: series_key -> byte offset (2 seeks!)  ]\n[ Footer                                       ]"
            }
          ]
        },
        {
          "type": "p",
          "text": "*Precision Note on Rollup Math:* `86,400 sec/day ÷ 10s = 8,640 pts/day`, and `86,400 ÷ 300s (5-min) = 288 pts/day` → **`8,640 / 288 = 30×`** less data (`10s → 1h` is **`360×`**). Always double-check rollup ratios during back-of-the-envelope math!"
        }
      ]
    },
    {
      "num": "4",
      "short": "Query Walkthrough",
      "title": "Worked Multi-Tag Query (TSDB vs. Postgres)",
      "blocks": [
        {
          "type": "code",
          "title": "Query: Avg CPU for prod servers in us-west (4 Series, 2 Disk Blocks!)",
          "lang": "sql",
          "code": "SELECT mean(value) FROM cpu_usage\nWHERE region = 'us-west' AND env = 'prod'\n  AND time >= 1700000000000000000 AND time <= 1700000010000000000\n\n-- Execution Trace:\n-- 1. Prune to Nov 15 time partition (skip all other days)\n-- 2. In-mem Tag Index (inverted index!): region=us-west -> [S1, S2]  ∩  env=prod -> [S1, S2, S3]  = [S1, S2]\n-- 3. File Index: S1 -> Block 0, S2 -> Block 1\n-- 4. Read Memtable buffer + Blocks 0 & 1 ONLY (skip us-east Blocks 2 & 3!)\n-- 5. Stream-compute mean([45.2, 47.1, 62.3, 61.8]) = 54.1"
        },
        {
          "type": "table",
          "headers": [
            "Step / Concern",
            "TSDB (InfluxDB / Prometheus / TimescaleDB)",
            "Vanilla Postgres"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Write I/O**",
              "Sequential WAL + Memtable (fast appends)",
              "Random B-tree page updates across indexes"
            ],
            [
              "**Tag Filter**",
              "In-memory inverted tag index intersects series IDs",
              "Index finds scattered row IDs → random heap reads"
            ],
            [
              "**Retention (7d)**",
              "Drop old day/week partition files in ms",
              "Slow `DELETE FROM` scans + vacuum bloat"
            ],
            [
              "**Disk Footprint**",
              "Δ-of-Δ + XOR columnar blocks (~60–90%+ smaller)",
              "Full repeated host/metric strings (~50–100 B/row)"
            ]
          ]
        }
      ]
    },
    {
      "num": "5",
      "short": "Cardinality & Limits",
      "title": "Where Things Break: Cardinality Explosion & Interview Traps",
      "blocks": [
        {
          "type": "callout",
          "tone": "security",
          "title": "The Cardinality Explosion Math",
          "text": "`1,000 hosts × 50 metrics = 50,000 series` (**easy** in RAM!). Add `user_id` (`10M` unique values) as an indexed **tag** → **`500 billion` potential series** → **in-memory tag index runs out of RAM and dies!** Rule: put `user_id`, `request_id`, `trace_id`, or `ip` in **fields** (or logs/ClickHouse), NEVER as TSDB tags."
        },
        {
          "type": "ol",
          "items": [
            "**Using a TSDB just because data has timestamps:** For **YouTube Top-K**, cross-series sorting across millions of items fights what TSDBs optimize for — check **Postgres / DynamoDB / Flink + Heap** first!",
            "**Putting high-cardinality IDs in tags:** Always check unique combinations (`hosts × metrics × tag_values`) before declaring a tag.",
            "**Forgetting Memtable on reads:** Queries must merge recent **in-memory buffer** points with historical **disk SSTable** blocks.",
            "**Deleting old metrics with SQL `DELETE`:** Use **time-based partitions** and drop expired partition files instead.",
            "**Blindly storing 10s raw data for 1 year:** Proactively negotiate **downsampling rollups** (24h @ 10s → 7d @ 1m → 30d @ 5m → 1yr @ 1h) with your interviewer!"
          ]
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "What happens during the compaction phase of an LSM tree? (Hello Interview Quiz #1)",
      "options": [
        "Data blocks are compressed using delta encoding techniques",
        "The memtable is flushed to disk as a sorted SSTable file",
        "Smaller SSTables are merged, removing duplicates and tombstones",
        "The write-ahead log is truncated after writes are confirmed"
      ],
      "correct": 2,
      "answer": "**Smaller SSTables are merged, removing duplicates and tombstones.** Compaction prevents SSTable sprawl from slowing reads — trading background **write amplification** for faster lookups."
    },
    {
      "type": "open",
      "question": "How does **Facebook's Gorilla compression** shrink both **timestamps** and **float values**?",
      "answer": "**Timestamps** use **delta-of-delta encoding** (if metrics arrive every 10s, deltas stay constant so Δ-of-Δ is `0`, averaging **~1 bit/value**). **Floats** use **XOR compression** between consecutive values — similar numbers share lots of leading zeros, compressing to **~1.37 bytes/value** vs. 8 bytes raw double."
    },
    {
      "type": "open",
      "question": "Why does putting **`user_id`** or **`request_id`** as a **tag** crash a TSDB — and where should those IDs go instead?",
      "answer": "Every unique `measurement + tag combination` creates a new **series** tracked in the **in-memory inverted tag index**. Adding 10M `user_id`s multiplies `1,000 hosts × 50 metrics` into **500 billion series**, causing OOM and slow scans. Put high-cardinality IDs in unindexed **fields** (or use a log/OLAP store)."
    },
    {
      "type": "open",
      "question": "Explain the 3 exact wins of **time-based partitioning** (e.g., TimescaleDB *chunks*).",
      "answer": "**(1) Localized writes:** all incoming points go to the current *\"now\"* partition. **(2) Efficient reads:** queries skip partitions outside the requested time window. **(3) Trivial retention:** expire old data by **dropping old files** instead of running slow `DELETE` table scans."
    },
    {
      "type": "open",
      "question": "Why are **Bloom filters** paired with **block-level min/max metadata** during TSDB reads?",
      "answer": "**Bloom filters** (`~10 bits/key`, `~1% FP`, **0 false negatives**) skip entire SSTables that *definitely* lack a series ID without any disk I/O. **Block min/max metadata** prunes individual blocks inside files (e.g., skipping blocks with values `0–5%` when querying `CPU > 10%`)."
    },
    {
      "type": "twist",
      "question": "Your observability team sends 100k hosts × 5 metrics/10s into InfluxDB, adds `request_id` and `user_id` as **tags**, keeps 10s raw resolution for 1 year with nightly `DELETE` jobs, AND tries to power a global **Top-K users by latency** dashboard from it. What breaks and how do you fix it?",
      "answer": "You triggered **cardinality OOM**, **expensive DELETE write churn**, **bloated 1-year raw storage**, and an **anti-pattern cross-series Top-K query**.",
      "bullets": [
        "**Fix Cardinality OOM:** Immediately move `user_id` and `request_id` out of **tags** into **fields** (or ship trace/user-level queries to logs / ClickHouse / OpenSearch) so tags stay low-cardinality (`host`, `region`, `env`).",
        "**Fix Retention & Storage:** Drop nightly `DELETE` queries — partition by day/week and **drop expired files**. Negotiate **downsampling rollups** (`24h @ 10s → 7d @ 1m → 30d @ 5m [30×] → 1yr @ 1h [360×]`).",
        "**Fix Top-K:** Don't force TSDBs to sort/aggregate across millions of distinct series — use a **stream processor (Flink) / count-min sketch / heap** or OLAP store for global Top-K."
      ]
    }
  ]
});
