window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "elasticsearch",
  "group": "2. Key Technologies",
  "navTitle": "Elasticsearch",
  "title": "Elasticsearch Deep Dive for System Design Interviews",
  "subtitle": "Distributed layer on Apache Lucene: inverted index + doc values, immutable segments, BKD-tree geo search, PIT/search_after pagination, query planner, and CDC sync from Postgres.",
  "source": "Hello Interview — Elasticsearch Deep Dive (from NotebookLM)",
  "patterns": [
    "Geo"
  ],
  "meta": [
    {
      "label": "Core Engine",
      "value": "Distributed layer over Apache Lucene"
    },
    {
      "label": "Use Threshold",
      "value": "Read-heavy > ~100k docs (else SQL FTS!)"
    },
    {
      "label": "Write Pattern",
      "value": "CDC (Debezium -> Kafka -> ES) • Eventual"
    },
    {
      "label": "Geo Index Structure",
      "value": "BKD trees (geo_point) • geo_shape polygons"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "TL;DR",
      "title": "TL;DR & Interactive Inverted Index Playground",
      "blocks": [
        {
          "type": "ul",
          "items": [
            "**What it is:** A distributed orchestration layer built **on top of Apache Lucene** (1 ES shard = 1 Lucene index made of **immutable segments**). Solves full-text search, relevance ranking (**TF-IDF**), filtering, faceting, and geo queries.",
            "**Two structures inside every segment:** The **Inverted Index** turns `O(n)` text scans into `O(1)` token→doc lookups (skip lists & FSTs); **Doc Values** store fields column-wise so sorting/aggregating doesn't load full rows.",
            "**Not your database:** Attach ES asynchronously via **CDC** (e.g., **Debezium** → **Kafka** → ES) from Postgres/DynamoDB. **Avoid** ES for primary persistence, `<100k` docs, joins, or high-churn updates (like post like counts!).",
            "**Core interview takeaway:** Immutability makes writes append-fast, caching trivial, and reads lock-free — at the cost of **soft deletes**, expensive updates, and periodic segment merges."
          ]
        },
        {
          "type": "widget_es_query_sim"
        }
      ]
    },
    {
      "num": "2",
      "short": "Evolution",
      "title": "Basics-to-Advanced Evolution (SQL LIKE → Sharded CDC Search Cluster)",
      "blocks": [
        {
          "type": "p",
          "text": "See how search grows from a simple SQL table into a distributed, CDC-fed Elasticsearch cluster with consistent deep pagination. Click **V1 → V4** or toggle **Raw Table**."
        },
        {
          "type": "stepper",
          "stages": [
            {
              "stage": "V1 Naive",
              "title": "Direct SQL Table Scans (`<100k` Docs / Postgres FTS)",
              "change": "Queries live directly against PostgreSQL. Small catalogs (`<100k` docs) use Postgres built-in full-text indexing cleanly.",
              "solved": "Zero sync drift, zero extra infra, strong ACID consistency, joins work natively.",
              "tradeoff": "At millions/billions of docs with faceting, relevance ranking, nested filters, and geo polygons, row-oriented SQL indexes choke on multi-dimensional search & sorting.",
              "why": "Don't add ES prematurely — always check if Postgres full-text search fits first!",
              "mermaid": "flowchart LR\n  Q[\"Search: Italian < 2mi + rating\"] --> PG[(\"PostgreSQL\\nRow-oriented • Fine < 100k docs\")]"
            },
            {
              "stage": "V2 Single ES Index",
              "title": "Dedicated ES Index + Explicit Mappings (1 Shard, 1 Replica)",
              "change": "Creates `/books` with explicit mappings (`id: keyword`, `title: text`, `price: float`, `location: geo_point`) — avoiding mapping unused fields that waste RAM. Separates raw `_source` from Lucene inverted indexes.",
              "solved": "`O(1)` inverted-index keyword lookup, TF-IDF `_score` relevance, BKD-tree `geo_distance` queries, and columnar `doc_values` sorting.",
              "tradeoff": "Naive `from`/`size` pagination collapses past **10,000 results**; app-level dual writes risk drift between Postgres and ES.",
              "why": "Remember: `keyword` = exact whole value (hash-like), `text` = tokenized full-text (inverted index).",
              "mermaid": "flowchart LR\n  App[\"App\"] --> ES[\"ES Index: /books\\n1 Shard (Lucene) + 1 Replica\\nInverted Idx + Doc Values\"]"
            },
            {
              "stage": "V3 Distributed Cluster",
              "title": "Multi-Shard Cluster + 5 Node Roles + Query/Fetch 2-Phase",
              "change": "Splits index across multiple **Data Nodes** (parallel search) + **Replicas** (`X TPS × Y replicas` read scale & HA). **Coordinating Nodes** run statistics-driven **query planning** (rare term first!), then **Query Phase** (find IDs) → **Fetch Phase** (pull `_source`).",
              "solved": "Scales across billions of documents and high read QPS; optimizes multi-term intersections by orders of magnitude (`\"nye\"` before `\"bill\"`).",
              "tradeoff": "Eventual consistency lag, extra memory for cluster metadata/mappings, and updates rewrite docs via soft delete + insert.",
              "why": "Specialized roles (**Master**, **Data**, **Coordinating**, **Ingest**, **ML**) scale search and storage independently.",
              "mermaid": "flowchart TD\n  C[\"Search Client\"] --> Coord[\"Coordinating Node\\n(Query Planner: rare term first!)\"]\n  Coord -->|\"Phase 1: Query IDs\"| D1[\"Data Node 1\\n(Shard 0 + Replica 1)\"]\n  Coord -->|\"Phase 1: Query IDs\"| D2[\"Data Node 2\\n(Shard 1 + Replica 0)\"]\n  Coord -->|\"Phase 2: Fetch _source\"| D1"
            },
            {
              "stage": "V4 CDC + PIT Sync",
              "title": "Postgres Truth + CDC (Debezium → Kafka) + PIT Pagination",
              "change": "Removes dual writes: **Postgres** remains authoritative source of truth. **CDC** (e.g., Debezium reading WAL / replication slot) streams row deltas into **Kafka** → **Ingest/Indexer** → denormalized ES docs. Uses **`_version`** OCC for updates and **`search_after` + PIT** for consistent deep pagination (`DELETE /_pit` on finish).",
              "solved": "Zero silent dual-write drift, atomic conflict-safe updates, consistent paging even during live writes, and ES holds only denormalized read-heavy search fields.",
              "tradeoff": "Eventual consistency staleness (sec+); stateful PIT cursors cost memory; high-churn counters (likes/views) stay OUT of ES.",
              "why": "This CDC → Broker → Elasticsearch triangle is the standard interview blueprint for Yelp, Airbnb, and Post Search.",
              "mermaid": "flowchart LR\n  W[\"Write API\"] --> PG[(\"PostgreSQL\\n(Source of Truth)\")]\n  PG -->|\"WAL / Repl Slot\"| CDC[\"CDC (Debezium)\"]\n  CDC --> K[[\"Kafka / Broker\"]] --> ES[\"ES Cluster\\n(Denormalized Read-Heavy)\"]\n  R[\"Search API\"] -->|\"search_after + PIT\"| ES"
            }
          ]
        }
      ]
    },
    {
      "num": "3",
      "short": "Concepts & API",
      "title": "Core Concepts, REST APIs, OCC (`_version`) & Geo Queries",
      "blocks": [
        {
          "type": "table",
          "headers": [
            "ES Term",
            "SQL Analog / Role",
            "Critical Detail / Performance Impact"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Document**",
              "Row (JSON object)",
              "Unit of search (e.g., book `XYZ123`: *The Great Gatsby*, `$10.99`)."
            ],
            [
              "**Index**",
              "Table (collection of docs)",
              "Overloaded word! Distinct from Lucene's internal *inverted index*."
            ],
            [
              "**Mapping**",
              "Schema (`keyword`, `text`, `geo_point`, `geo_shape`, `nested`)",
              "`keyword` = exact match/sort • `text` = tokenized full text. **Don't map unused fields** — bloats cluster RAM!"
            ],
            [
              "**`_version` / `_seq_no`**",
              "Optimistic concurrency token",
              "Pass `?version=1` on `PUT` so concurrent updates fail instead of silently overwriting."
            ],
            [
              "**`_source`**",
              "Stored raw JSON payload",
              "Separate from Lucene index; ideal queries skip `_source` via included fields."
            ]
          ]
        },
        {
          "type": "two_col",
          "blocks": [
            {
              "type": "code",
              "title": "Create Index + Explicit Mapping",
              "lang": "json",
              "code": "// PUT /books\n{\n  \"settings\": { \"number_of_shards\": 1, \"number_of_replicas\": 1 }\n}\n\n// PUT /books/_mapping\n{\n  \"properties\": {\n    \"id\":        { \"type\": \"keyword\" },\n    \"title\":     { \"type\": \"text\" },\n    \"author\":    { \"type\": \"keyword\" },\n    \"price\":     { \"type\": \"float\" },\n    \"location\":  { \"type\": \"geo_point\" },\n    \"zone\":      { \"type\": \"geo_shape\" },\n    \"reviews\":   { \"type\": \"nested\" }\n  }\n}"
            },
            {
              "type": "code",
              "title": "OCC Update + Partial Update + Geo Distance",
              "lang": "json",
              "code": "// Optimistic concurrency (fails if version != 1):\n// PUT /books/_doc/kLEH...?version=1\n\n// Partial update (avoids full doc fetch):\n// POST /books/_update/kLEH...\n{ \"doc\": { \"price\": 14.99 } }\n\n// GET /restaurants/_search (use POST if proxy blocks GET body)\n{\n  \"query\": {\n    \"geo_distance\": {\n      \"distance\": \"5km\",\n      \"location\": { \"lat\": 40.7128, \"lon\": -74.0060 }\n    }\n  }\n}"
            }
          ]
        },
        {
          "type": "p",
          "text": "**Nested & Scripted Sorting:** For nested arrays like `reviews`, include `nested: { path: \"reviews\" }` and `mode: \"max\"` so rating fields stay bound to the *same* review object. Default sort (when unspecified) uses relevance **`_score`** based closely on **TF-IDF**. *(Note: `geo_point` uses **BKD trees** — block-storage k-d trees — avoiding standard B-tree limits on separate lat/lon columns!)*"
        }
      ]
    },
    {
      "num": "4",
      "short": "Pagination",
      "title": "Pagination Progression: `from/size` → `search_after` → `PIT`",
      "blocks": [
        {
          "type": "table",
          "headers": [
            "Method",
            "How It Works",
            "Pros",
            "Cons / Failure Mode",
            "Verdict"
          ],
          "rows": [
            [
              "**`from` / `size`**",
              "Skip first `from` hits, return `size`",
              "Simple page numbers",
              "Breaks past **~10,000 results** — collects & sorts all prior docs per page!",
              "Shallow pages only"
            ],
            [
              "**`search_after`**",
              "Bookmark last hit's sort values (e.g., `[1463538857, \"654323\"]`)",
              "Fast deep pagination; stateless",
              "Forward-only; live inserts/updates can shift bookmark (dups/skips)",
              "Deep forward scroll"
            ],
            [
              "**`PIT` + `search_after`**",
              "`POST /_pit?keep_alive=1m` snapshot ID + `search_after`",
              "Consistent snapshot even during live writes",
              "Stateful memory overhead; must call **`DELETE /_pit`** when done",
              "Consistent deep cursors"
            ]
          ]
        },
        {
          "type": "code",
          "title": "Consistent Cursor Flow (PIT + search_after + Cleanup)",
          "lang": "json",
          "code": "// 1. POST /my_index/_pit?keep_alive=1m  ->  returns { \"id\": \"46To...\" }\n// 2. Subsequent page:\n// GET /_search\n{\n  \"size\": 10,\n  \"query\": { \"match\": { \"title\": \"elasticsearch\" } },\n  \"pit\": { \"id\": \"46To...\", \"keep_alive\": \"1m\" },\n  \"sort\": [ { \"_score\": \"desc\" }, { \"_id\": \"asc\" } ],\n  \"search_after\": [1.0, \"1234\"]\n}\n// 3. DELETE /_pit  { \"id\": \"46To...\" }"
        }
      ]
    },
    {
      "num": "5",
      "short": "Cluster & Lucene",
      "title": "Cluster Architecture (5 Node Roles) & Immutable Lucene Segments",
      "blocks": [
        {
          "type": "mermaid",
          "title": "The 'Russian Dolls' Hierarchy & 5 Elasticsearch Node Types",
          "code": "flowchart TD\n  subgraph Roles[\"Cluster Node Types\"]\n    M[\"Master Node\\n(Admin: nodes/indices)\"]\n    I[\"Ingest Node\\n(Transform docs)\"]\n    ML[\"ML Node\\n(ML jobs)\"]\n    Co[\"Coordinating Node\\n(Query planner + merge)\"]\n  end\n  subgraph Dolls[\"Data Node Internals (Russian Dolls)\"]\n    Idx[\"Index (e.g., /books)\"] --> Sh[\"Primary + Replica Shards\"]\n    Sh --> Luc[\"1:1 Apache Lucene Index\"]\n    Luc --> Seg[\"Immutable Segments\\n(Inverted Index + Doc Values + Deleted IDs)\"]\n  end\n  Co --> Sh\n  M -.->|\"Cluster state\"| Dolls"
        },
        {
          "type": "two_col",
          "blocks": [
            {
              "type": "callout",
              "tone": "trap",
              "title": "Why Updates Hurt Worse Than Inserts in Lucene",
              "text": "Lucene segments are **immutable**! Inserts append to new segments. **Deletes** mark IDs in a tombstone list (bytes stay on disk until merge!). **Updates = soft-delete old doc + insert new doc** — worse perf & temporary disk bloat until background **segment merges** compact them away."
            },
            {
              "type": "callout",
              "tone": "verdict",
              "title": "6 Wins of Immutable Segments",
              "items": [
                "**Fast writes:** batch & append, never mutate in place.",
                "**Safe caching:** RAM/SSD caches never invalidate mid-segment.",
                "**Lock-free concurrency:** readers see consistent snapshots.",
                "**Easier crash recovery**, **better compression**, & **faster search structures** (FSTs, skip lists)."
              ]
            }
          ]
        },
        {
          "type": "p",
          "text": "**Query Planner Data-Dependence Lesson (`\"bill nye\"`):** If `\"bill\"` matches **millions** of docs and `\"nye\"` matches a **few hundred**, the Coordinating Node checks term/length statistics and intersects from **`\"nye\"` first** — cutting work by orders of magnitude!"
        }
      ]
    },
    {
      "num": "6",
      "short": "Interview Rules",
      "title": "6 Interview Rules & Architectural Lessons",
      "blocks": [
        {
          "type": "ol",
          "items": [
            "**Never use ES as your primary database:** Earlier consistency/durability flaws — keep source of truth in Postgres/DynamoDB and sync via **CDC** (e.g., Debezium reading WAL → Kafka → ES).",
            "**Read-heavy only:** Putting rapidly changing counters (likes, impression counts) in ES triggers constant soft-delete + re-insert churn.",
            "**Design for eventual consistency:** Search results *will* lag behind primary DB writes — call that out explicitly.",
            "**Denormalize for 1–2 queries:** ES is **not relational**; avoid joins by shaping flat searchable docs on write.",
            "**Skip ES when `<100k` docs:** A well-indexed primary DB (e.g., Postgres FTS) is faster and simpler below ~100k docs.",
            "**Prevent sync drift:** Sync failures between DB and ES are a top real-world bug source — rely on durable CDC/outbox pipelines rather than brittle app-level dual writes."
          ]
        },
        {
          "type": "callout",
          "tone": "lab",
          "title": "5 Reusable Infrastructure Lessons (Even Without ES)",
          "items": [
            "**Immutability** enables fast appends, caching, lock-free reads, and compression.",
            "**Separate query execution from storage** (Coordinating vs Data nodes) to scale each independently.",
            "**Pair indexes by access pattern:** Inverted index (lookup) + columnar Doc Values (sort/aggregate).",
            "**Data-dependent query planners** adapt execution order using statistics.",
            "**Tailored data structures** (BKD trees, skip lists, FSTs) crush generic B-trees for specialized queries."
          ]
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "What is the fundamental relationship between Elasticsearch and Apache Lucene? (Hello Interview Quiz #1)",
      "options": [
        "Lucene is a distributed wrapper around Elasticsearch",
        "Elasticsearch and Lucene are competing search engines",
        "Elasticsearch is a distributed layer built on top of Lucene",
        "Elasticsearch replaced Lucene and shares no code with it"
      ],
      "correct": 2,
      "answer": "**Elasticsearch is a distributed layer built on top of Lucene.** Each ES shard maps **1:1** to an Apache Lucene index (made of immutable segments); ES adds clustering, REST APIs, replication, and distributed query planning."
    },
    {
      "type": "open",
      "question": "Why are **updates** slower and costlier than **inserts** in Elasticsearch?",
      "answer": "Because Lucene **segments are immutable**. An update cannot edit bytes in place — it **soft-deletes** the old document (adding its ID to a tombstone list) and **inserts a brand-new document**. Disk space and scan overhead linger until background **segment merges** compact deleted records away."
    },
    {
      "type": "open",
      "question": "Explain the difference between the **Inverted Index** and **Doc Values** inside a Lucene segment.",
      "answer": "The **Inverted Index** maps tokenized terms → matching document IDs (`\"lazy\" → [#12, #53]`), turning `O(n)` scans into fast lookups. **Doc Values** store field values in a **columnar, contiguous** layout per segment so sorting and aggregations (e.g., sort by `price`) don't need to read entire row documents."
    },
    {
      "type": "open",
      "question": "Why does `from/size` pagination fail at deep offsets (>10,000), and how does `PIT` improve on bare `search_after`?",
      "answer": "`from/size` must collect and sort *all* preceding hits across every shard on every page request. `search_after` jumps from the last hit's sort values, but live inserts/updates can shift results around that bookmark. Pairing **`search_after` with a Point in Time (`PIT`)** locks a consistent snapshot view (remembering to `DELETE /_pit` when done)."
    },
    {
      "type": "open",
      "question": "When searching `\"bill nye\"` where `\"bill\"` hits millions of docs and `\"nye\"` hits a few hundred, what does the Coordinating Node's query planner do?",
      "answer": "It uses index **statistics** (term frequency, doc length, field types) to **intersect the smallest posting list (`\"nye\"`) first**, checking `\"bill\"` only against those few hundred candidates instead of loading millions — orders of magnitude faster."
    },
    {
      "type": "twist",
      "question": "A teammate puts `like_count` directly inside your Elasticsearch `posts` index (50M docs, 100k likes/sec) and replaces Postgres with ES as the sole database. What breaks, and how do you re-architect it cleanly?",
      "answer": "100k updates/sec on immutable Lucene segments causes massive **soft-delete churn, disk bloat, and constant segment merges**, stalling read searches — while relying on ES alone risks **data loss / drift** with no ACID guarantees.",
      "bullets": [
        "**Restore Postgres/DynamoDB as System of Record:** Store authoritative posts and strongly consistent metadata there; keep ES strictly as a **read-heavy search index**.",
        "**Move Hot Counters Out of ES:** Store fast-changing `like_count` in **Redis / dedicated counter store** (or batch/hydrate exact counts in a second fetch stage — never trigger per-like ES doc rewrites!).",
        "**Sync via CDC:** Stream durable post-content changes from Postgres WAL via **CDC (Debezium) → Kafka → ES**, eliminating fragile dual writes, and define explicit `keyword` vs `text` mappings to avoid wasting RAM."
      ]
    }
  ]
});
