window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "cassandra",
  "group": "2. Key Technologies",
  "navTitle": "Cassandra",
  "title": "Apache Cassandra Deep Dive for System Design Interviews",
  "subtitle": "Masterless Dynamo+Bigtable wide-column DB: partition vs clustering keys, vnode ring, NetworkTopologyStrategy, tunable quorum (R+W>N), LSM trees (Commit Log/Memtable/SSTable/Bloom Filter), gossip & hinted handoff, plus Discord & Ticketmaster schemas.",
  "source": "Hello Interview — Cassandra Deep Dive (from NotebookLM)",
  "patterns": [
    "Streams",
    "Resilience & Faults",
    "Contention"
  ],
  "meta": [
    {
      "label": "CAP Profile",
      "value": "AP-biased (tunable ONE / QUORUM / ALL)"
    },
    {
      "label": "Storage Engine",
      "value": "LSM Tree (write-optimized append-only)"
    },
    {
      "label": "Data Modeling Rule",
      "value": "Query-driven (no JOINs, no FKs, no ACID txns)"
    },
    {
      "label": "Conflict Resolution",
      "value": "Last Write Wins (per-column timestamps)"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "TL;DR",
      "title": "TL;DR & Interactive Tunable Quorum Calculator",
      "blocks": [
        {
          "type": "ul",
          "items": [
            "**Masterless wide-column NoSQL:** Built by **Facebook** (inbox search), combining **Amazon Dynamo** (consistent-hash ring, gossip, tunable consistency) + **Google Bigtable** (wide-column model, LSM trees). Used by **Discord, Netflix, Apple, and Bloomberg** *(note: Discord later moved trillions of messages to **ScyllaDB**, a C++ Cassandra-compatible engine)*.",
            "**No SPOF — every node can coordinate:** Nodes share cluster state via peer-to-peer **gossip** (`seed` nodes + vector clocks). Any node accepts client queries and routes to replicas.",
            "**Insane write throughput via LSM trees:** Writes append to the **Commit Log** + sorted in-memory **Memtable**, flushing to immutable **SSTables** on disk. Deletes write **tombstones** cleaned up during **compaction**.",
            "**Query-driven modeling (NOT relational!):** No JOINs, no foreign keys, no multi-row ACID transactions (only atomic/isolated single-row writes in a partition). Design tables strictly around your **access patterns** and bound **partition size**!"
          ]
        },
        {
          "type": "kpis",
          "items": [
            {
              "value": "n/2 + 1",
              "label": "QUORUM formula (N=3 → 2 nodes must respond)"
            },
            {
              "value": "W + R > N",
              "label": "Overlap rule guaranteeing reads see latest write"
            },
            {
              "value": "10-day bucket",
              "label": "Discord fix stopping unbounded channel partitions"
            },
            {
              "value": "LSM Tree",
              "label": "Commit Log → Memtable → Immutable SSTables"
            }
          ]
        },
        {
          "type": "widget_cass_quorum"
        }
      ]
    },
    {
      "num": "2",
      "short": "Evolution",
      "title": "Basics-to-Advanced Evolution (Naive Partition → Production Query-Driven Schema)",
      "blocks": [
        {
          "type": "p",
          "text": "Trace how **Discord** (and **Ticketmaster's browsing UI**) evolve Cassandra schemas from a naive single key into bounded, production-safe wide-column tables. Click **V1 → V4** or toggle **Raw Table**."
        },
        {
          "type": "stepper",
          "stages": [
            {
              "stage": "V1 Naive",
              "title": "Relational Mindset or Timestamp-Only Clustering Key",
              "change": "Tries to normalize tables with JOINs/FKs — OR creates `messages` with `PRIMARY KEY (channel_id, created_at)` expecting exact chronological ordering.",
              "solved": "Familiar ER shape on a whiteboard for tiny datasets.",
              "tradeoff": "Cassandra has **no JOINs or FKs**. Even millisecond `created_at` collides when two users message simultaneously, silently overwriting data via Last Write Wins!",
              "why": "Every Cassandra table serves specific single-partition queries — never normalized entities.",
              "mermaid": "flowchart LR\n  M1[\"User A @ 12:00:00.123\"] --> Coll[\"Same created_at PK!\"]\n  M2[\"User B @ 12:00:00.123\"] --> Coll\n  Coll -.->|\"Silent overwrite (LWW)!\"| Lost[\"Message Lost!\"]"
            },
            {
              "stage": "V2 Snowflake Key",
              "title": "Single Partition + Chronologically Sortable Snowflake ID",
              "change": "Replaces `created_at` with **Snowflake ID** (`PRIMARY KEY (channel_id, message_id) WITH CLUSTERING ORDER BY (message_id DESC)`). Single partition serves recent chat history with zero scatter-gather.",
              "solved": "Zero PK collisions (unique UUID-like IDs sorted chronologically) + 1-partition reads for recent messages.",
              "tradeoff": "**Unbounded partition growth!** Hyper-active Discord channels grow forever, hitting massive multi-GB hot partitions that degrade compaction & reads.",
              "why": "Same trap hit Ticketmaster V1 (`PRIMARY KEY (event_id, seat_id)`) — 10,000+ seats hammered 1 partition per event.",
              "mermaid": "flowchart LR\n  Chan[\"Busy #general Channel\"] --> P[(\"1 Giant Partition\\n(Grows forever!)\")]\n  P -.->|\"GC / Compaction pain\"| Slow[\"Slow Queries\"]"
            },
            {
              "stage": "V3 Bucketed / Split PK",
              "title": "Composite Partition Key + Denormalized Summary Table",
              "change": "Adds **10-day `bucket`** (`DISCORD_EPOCH = Jan 1, 2015`) → `PRIMARY KEY ((channel_id, bucket), message_id)`. For Ticketmaster browse: splits seats by **`(event_id, section_id)`** + denormalized **`event_sections`** table (`num_tickets`, `price_floor`, `<100` rows/event).",
              "solved": "Bounds partition size permanently; distributes busy venues across nodes; top-level UI map loads from **1 tiny partition** (showing `100+` seats — eventual consistency OK!).",
              "tradeoff": "Multi-table writes need app-level fan-out (or **Materialized Views**); inactive Discord channels may query across older 10-day buckets.",
              "why": "Always check BOTH **partition key alignment** AND **worst-case partition size**.",
              "mermaid": "flowchart LR\n  D[\"channel_id=99\"] --> B1[(\"Bucket 410 (Days 0-9)\\nBounded!\")]\n  D --> B2[(\"Bucket 411 (Days 10-19)\\nBounded!\")]\n  TM[\"Ticketmaster UI\"] --> ES[(\"event_sections (1 partition)\\n< 100 section summaries\")]\n  TM -->|\"Click Section\"| TK[(\"tickets ((event, section), seat)\")]"
            },
            {
              "stage": "V4 Multi-DC Production",
              "title": "NetworkTopologyStrategy + Gossip + Hinted Handoffs + SAI",
              "change": "Runs **`NetworkTopologyStrategy`** (`'dc1': 3, 'dc2': 2`) across racks/DCs skipping duplicate physical nodes on the vnode ring. Uses **QUORUM** (`W=R=2` on RF=3) where needed, **Phi Accrual** + **hinted handoffs** for transient blips, and **SAI** / **ES plugins** only for infrequent secondary lookups.",
              "solved": "Rack/DC-level fault tolerance, zero SPOFs, fast write recovery without flapping rebalances, and fewer redundant denormalized tables.",
              "tradeoff": "No multi-row ACID (strict Ticketmaster *checkout* still hits SQL/CP DB!), tombstone bloat on heavy deletes, and tuning compaction/repair ops.",
              "why": "Pair AP Cassandra (fast venue *browsing*) with CP Postgres (seat *checkout*)!",
              "mermaid": "flowchart TD\n  C[\"Client\"] --> Coord[\"Any Node = Coordinator\\n(Gossip + Vector Clock)\"]\n  Coord -->|\"RF=3 diff racks\"| DC1[\"DC1 (3 Replicas)\"]\n  Coord -.->|\"Async\"| DC2[\"DC2 (2 Replicas)\"]\n  Coord -.->|\"Node Down -> Short Hint\"| HH[\"Hinted Handoff / Read Repair\"]"
            }
          ]
        }
      ]
    },
    {
      "num": "3",
      "short": "Data Model & CQL",
      "title": "Data Model, Primary Keys & Real-World CQL Schemas",
      "blocks": [
        {
          "type": "table",
          "headers": [
            "Term",
            "SQL Analog",
            "Cassandra Twist"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Keyspace**",
              "Database",
              "Owns **replication strategy** (`SimpleStrategy` / `NetworkTopologyStrategy`) & User-Defined Types (UDTs)."
            ],
            [
              "**Table / Row**",
              "Table / Row",
              "Sparse **wide-column**: columns vary per row (no NULL filler stored!)."
            ],
            [
              "**Column**",
              "Cell",
              "Stores `name`, `type`, `value`, + **write timestamp** → conflicts resolved via **Last Write Wins (LWW)**."
            ],
            [
              "**Partition Key**",
              "Shard key",
              "First group inside `PRIMARY KEY` (parentheses for composite!). Determines **which node/ring token** owns the row."
            ],
            [
              "**Clustering Key**",
              "Sort key",
              "Remaining columns inside `PRIMARY KEY`. Controls **on-disk sorted order** inside the partition (1:1 w/ DynamoDB sort key!)."
            ]
          ]
        },
        {
          "type": "two_col",
          "blocks": [
            {
              "type": "code",
              "title": "CQL Primary Key Syntax Variations",
              "lang": "cql",
              "code": "-- 1. Partition key a only\nCREATE TABLE t (a text, b text, PRIMARY KEY (a));\n\n-- 2. Partition key a, clustering key b (ASC)\nCREATE TABLE t (a text, b text, c text,\n  PRIMARY KEY ((a), b))\nWITH CLUSTERING ORDER BY (b ASC);\n\n-- 3. Composite partition key (a, b), cluster c\nCREATE TABLE t (a text, b text, c text, d text,\n  PRIMARY KEY ((a, b), c));\n\n-- 4. Partition a, clustering b then c (equivalent)\nCREATE TABLE t (a text, b text, c text, d text,\n  PRIMARY KEY (a, b, c));"
            },
            {
              "type": "code",
              "title": "Discord V2 (10-Day Bucket) & Ticketmaster Browse UI",
              "lang": "cql",
              "code": "-- Discord: bounded 10-day partition + Snowflake IDs\nCREATE TABLE messages (\n  channel_id bigint,\n  bucket int,         -- aligned to 2015-01-01 epoch\n  message_id bigint,  -- Snowflake (chronologically sortable)\n  author_id bigint,\n  content text,\n  PRIMARY KEY ((channel_id, bucket), message_id)\n) WITH CLUSTERING ORDER BY (message_id DESC);\n\n-- Ticketmaster Browse (AP; checkout uses CP DB!)\nCREATE TABLE tickets (\n  event_id bigint, section_id bigint, seat_id bigint, price bigint,\n  PRIMARY KEY ((event_id, section_id), seat_id)\n);\nCREATE TABLE event_sections (\n  event_id bigint, section_id bigint, num_tickets bigint, price_floor bigint,\n  PRIMARY KEY (event_id, section_id)\n);"
            }
          ]
        }
      ]
    },
    {
      "num": "4",
      "short": "LSM Tree",
      "title": "LSM Tree Storage Engine: Write Path, Read Path & Compaction",
      "blocks": [
        {
          "type": "mermaid",
          "title": "Cassandra LSM Tree (Append-Only Writes + Bloom-Filtered Reads)",
          "code": "flowchart TD\n  subgraph WP[\"Write Path (Ultra-Fast Append-Only)\"]\n    W[\"Client Write / Update / Delete (Tombstone)\"] --> CL[(\"1. Commit Log (Disk WAL)\\nDurability if node crashes\")]\n    W --> MT[\"2. Memtable (RAM, Sorted by PK)\"]\n    MT -->|\"Flush on size/time threshold\"| SS1[(\"3. Immutable SSTable (Disk)\\n+ Byte-Offset Index + Bloom Filter\")]\n    SS1 -.->|\"Drop flushed segment\"| CL\n    SS1 --> COMP[\"Compaction\\nMerges sorted SSTables & removes Tombstones\"]\n  end\n  subgraph RP[\"Read Path (Memtable -> Bloom -> Newest SSTables)\"]\n    R[\"Client Read (key=12)\"] --> MCheck{\"In Memtable?\"}\n    MCheck -->|\"No\"| BF{\"Bloom Filter\\n(SSTable might have key?)\"}\n    BF -->|\"Skip definite misses!\"| Skip[\"Skip SSTable\"]\n    BF -->|\"Maybe\"| Off[\"SSTable Offset Index\\n(e.g., key 12 -> byte 984)\"]\n  end"
        },
        {
          "type": "ul",
          "items": [
            "**Why LSM beats B-tree for massive writes:** B-trees mutate pages in place (random disk seeks). Cassandra appends sequentially to **Commit Log** + sorted RAM **Memtable**, flushing immutable **SSTables** in bulk.",
            "**Deletes are 'tombstones':** Deleting writes a removal marker (not immediate erasure). Data + tombstones remain on disk until background **Compaction** merges sorted SSTables and purges expired deleted rows.",
            "**Fast SSTable lookups:** **Bloom filters** eliminate unnecessary disk reads on SSTables that definitely don't contain the key; **SSTable Indexing** maps keys directly to byte offsets (e.g., key `12` → offset `984`)."
          ]
        }
      ]
    },
    {
      "num": "5",
      "short": "Ring & Faults",
      "title": "Vnode Replication, Gossip, Seed Nodes & Fault Tolerance",
      "blocks": [
        {
          "type": "code",
          "title": "SimpleStrategy (Dev) vs. NetworkTopologyStrategy (Production!)",
          "lang": "cql",
          "code": "-- Dev / testing only (scans clockwise on ring):\nALTER KEYSPACE hello_interview WITH REPLICATION =\n  { 'class' : 'SimpleStrategy', 'replication_factor' : 3 };\n\n-- Production (DC & rack-aware! Avoids losing all copies in 1 rack/DC):\nALTER KEYSPACE hello_interview WITH REPLICATION =\n  { 'class' : 'NetworkTopologyStrategy', 'dc1' : 3, 'dc2' : 2 };"
        },
        {
          "type": "table",
          "headers": [
            "Mechanism",
            "How Cassandra Does It",
            "Why It Matters"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Virtual Nodes (vnodes)**",
              "Multiple ring tokens owned per physical server (bigger hosts get more vnodes)",
              "Balances storage & load evenly across heterogeneous hardware"
            ],
            [
              "**Replica Skipping**",
              "Clockwise scan skips vnodes on the **same physical node** already holding a copy",
              "1 dead server never knocks out 2 replicas at once"
            ],
            [
              "**Gossip + Seed Nodes**",
              "Peer-to-peer exchange using `generation` (boot ts) + `version` (~1s clock) = **vector clock**; biased toward discoverable **seed nodes**",
              "Prevents isolated sub-clusters & ignores stale cluster state with zero master SPOF"
            ],
            [
              "**Phi Accrual Failure Detector**",
              "Each node independently convicts unresponsive peers; **keeps node in ring** until admin changes topology",
              "Stops short network blips / restarts from triggering massive data rebalances"
            ],
            [
              "**Hinted Handoffs**",
              "Coordinator stores short-lived write *hint* for offline replica, replays on return",
              "Smooths brief outages; **long outages** require node rebuild or **read repair**"
            ]
          ]
        }
      ]
    },
    {
      "num": "6",
      "short": "Advanced & Limits",
      "title": "Advanced Features, When to Use/Avoid & ScyllaDB Note",
      "blocks": [
        {
          "type": "table",
          "headers": [
            "Feature / Boundary",
            "Role & Interview Guidance"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Storage Attached Indexes (SAI)**",
              "Newer secondary indexes for **low-frequency queries** so you don't maintain a whole extra denormalized table (slower than partition-key lookup)."
            ],
            [
              "**Materialized Views**",
              "Automatically materialize alternate denormalized query tables from a base table — cuts app-side dual-write code."
            ],
            [
              "**Search Integration**",
              "Wire to **Elasticsearch / Solr** via plugins (e.g., Stratio Lucene Index) for full-text queries."
            ],
            [
              "**Single-Partition Scale Note**",
              "Unlike DynamoDB's explicit `3,000 RCU / 1,000 WCU` per-partition limits, Cassandra has no rigid RCU/WCU cap — **you** must keep partitions bounded & avoid hot keys!"
            ],
            [
              "**ScyllaDB Evolution**",
              "Drop-in C++ next-gen Cassandra-compatible alternative for lower tail latency / higher efficiency (*Discord later migrated trillions of messages off Cassandra → ScyllaDB*; covered in Section 4 In the Wild!)."
            ]
          ]
        },
        {
          "type": "two_col",
          "blocks": [
            {
              "type": "callout",
              "tone": "verdict",
              "title": "Use Cassandra When",
              "items": [
                "**AP-skewed availability** & horizontal commodity scaling.",
                "**Massive write throughput** (telemetry, chat history, event logs — LSM shines!).",
                "**Sparse / flexible columns** & clear known **query patterns**."
              ]
            },
            {
              "type": "callout",
              "tone": "security",
              "title": "Avoid Cassandra When",
              "items": [
                "**Strict ACID / multi-row transactions** (Ticketmaster *checkout*, bank ledgers → Postgres!).",
                "**Ad-hoc queries, multi-table JOINs, or complex aggregations**."
              ]
            }
          ]
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "What is Apache Cassandra? (Hello Interview Quiz #1)",
      "options": [
        "A distributed NoSQL database with eventual consistency",
        "A message queue system for real-time communication",
        "A columnar database for analytics workloads",
        "A relational database with ACID transactions and SQL compliance"
      ],
      "correct": 0,
      "answer": "**A distributed NoSQL database with eventual consistency** — combining Dynamo's masterless ring/gossip/tunable consistency with Bigtable's wide-column LSM-tree storage."
    },
    {
      "type": "open",
      "question": "Why did **Discord** switch its `messages` primary key from `(channel_id, created_at)` → `(channel_id, message_id)` → `((channel_id, bucket), message_id)`?",
      "answer": "**Step 1 (`created_at` → Snowflake `message_id`):** Millisecond timestamps collide during concurrent messages (silent overwrite via LWW), whereas **Snowflake IDs** are unique *and* chronologically sortable. **Step 2 (`bucket`):** Busy channels grew **unbounded giant partitions** over time — adding a **10-day `bucket`** aligned to `DISCORD_EPOCH` keeps every partition bounded while keeping recent reads in 1 partition."
    },
    {
      "type": "open",
      "question": "Explain Cassandra's **LSM write path** (3 structures) and how **Bloom Filters** speed up its read path.",
      "answer": "**Write path:** (1) append to **Commit Log** on disk (WAL durability) → (2) write into sorted in-memory **Memtable** → (3) flush full Memtable to immutable **SSTable** on disk (then drop flushed Commit Log segment). **Read path:** check Memtable first, then consult each SSTable's **Bloom Filter** to skip files that *definitely* don't contain the key before checking byte-offset indexes newest → oldest."
    },
    {
      "type": "open",
      "question": "With Replication Factor `N = 3`, why does `W = QUORUM` + `R = QUORUM` guarantee reads see the latest write?",
      "answer": "`QUORUM = floor(N/2) + 1 = 2`. Since any write hits **2 of 3** replicas and any read queries **2 of 3** replicas (`W + R = 4 > 3`), by pigeonhole overlap **at least 1 node** appears in both sets and returns the latest timestamped value."
    },
    {
      "type": "open",
      "question": "Why does Cassandra keep a **convicted (down) node** in the ring instead of immediately rebalancing, and how does it avoid losing writes during short blips?",
      "answer": "To stop brief network blips or restarts from triggering huge cluster-wide data shuffles. During short outages, the **coordinator** saves temporary **hinted handoffs** and replays them once the **Phi Accrual Failure Detector** sees the node heartbeating again (*longer outages need node rebuild / read repair*)."
    },
    {
      "type": "twist",
      "question": "You put **Ticketmaster** seat *browsing* AND *checkout* into Cassandra with `PRIMARY KEY (event_id, seat_id)`, `SimpleStrategy`, and `W=ONE, R=ONE`. During a 50,000-seat stadium onsale, 1 rack drops and two fans book Seat 6A at the same time. What fails and how do you re-architect?",
      "answer": "Three failures hit at once: **(1)** `SimpleStrategy` may put multiple replicas on the **same dead rack**, **(2)** `event_id`-only partitions overload on 50,000 seats, and **(3)** Cassandra (`W=1, R=1`, no ACID txns!) allows **double-booking Seat 6A**!",
      "bullets": [
        "**Separate Browse (AP) from Checkout (CP):** Keep **Cassandra** *only* for Ticketmaster's venue **browsing UI** (`100+` seat estimates); move **seat checkout/locking** to an ACID **CP** database (e.g., PostgreSQL / transactions).",
        "**Split Browse Schema + Denormalize:** Change `tickets` to **`PRIMARY KEY ((event_id, section_id), seat_id)`** to distribute a 50k-seat stadium across nodes, and add **`event_sections`** (`event_id, section_id, num_tickets, price_floor`) so the top-level venue map reads 1 small partition.",
        "**Production Replication & Consistency:** Switch to **`NetworkTopologyStrategy`** (rack + DC aware), use **`QUORUM`** where stale overlap hurts, and let **compaction** clear tombstones generated by deleted holds."
      ]
    }
  ]
});
