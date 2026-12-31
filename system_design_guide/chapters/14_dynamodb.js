window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "dynamodb",
  "group": "2. Key Technologies",
  "navTitle": "DynamoDB",
  "title": "Amazon DynamoDB Deep Dive for System Design Interviews",
  "subtitle": "Fully-managed Multi-Paxos KV/NoSQL: centralized partition map + B-tree sort keys, GSI vs LSI, per-request Strong vs Eventual reads, 100-item ACID transactions, 3,000 RCU / 1,000 WCU limits, DAX & Streams.",
  "source": "Hello Interview — DynamoDB Deep Dive (from NotebookLM)",
  "patterns": [
    "Contention",
    "Streams",
    "Resilience & Faults"
  ],
  "meta": [
    {
      "label": "Partition Throughput",
      "value": "3,000 RCU (12 MB/s) • 1,000 WCU (1 MB/s)"
    },
    {
      "label": "Item Size & Replication",
      "value": "400 KB max • Auto 3-AZ Multi-Paxos (2/3 WAL)"
    },
    {
      "label": "Consistency Knob",
      "value": "Per-request! (ConsistentRead=true = 2× RCU)"
    },
    {
      "label": "ACID Transactions",
      "value": "Up to 100 items across tables (serializable)"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "TL;DR",
      "title": "TL;DR & Interactive RCU / WCU & Partition Calculator",
      "blocks": [
        {
          "type": "ul",
          "items": [
            "**Outdated myth — 'NoSQL means no consistency/txns':** DynamoDB offers **per-request** `ConsistentRead=true` (leader read) AND serializable ACID transactions (`TransactWriteItems` / `TransactGetItems`) up to **100 items** across multiple tables.",
            "**Two-tier engine under the hood:** **Hash partitioning** via a *centralized* partition metadata/placement service *(NOT a P2P ring like the 2007 Dynamo paper!)* + **B-tree** indexed by the **Sort Key** inside each partition.",
            "**Always know the physical partition numbers:** Each physical partition caps at **3,000 RCU** (`4 KB` units = 12 MB/s) and **1,000 WCU** (`1 KB` units = 1 MB/s). Writes round *up* to 1 KB; reads round *up* to 4 KB.",
            "**Watch the 4 limits:** Write-heavy cost (e.g., 10M views/s ≈ **~$156k/day** provisioned), no JOINs/ad-hoc SQL, heavy GSI/LSI sprawl signals Postgres fits better, and **AWS vendor lock-in**."
          ]
        },
        {
          "type": "kpis",
          "items": [
            {
              "value": "400 KB",
              "label": "Max single item size (incl. all attributes)"
            },
            {
              "value": "3,000 / 1,000",
              "label": "RCU / WCU cap per physical partition"
            },
            {
              "value": "0.5 vs 1 RCU",
              "label": "Eventual vs Strong read cost per 4 KB block"
            },
            {
              "value": "20 GSI / 5 LSI",
              "label": "Max secondary indexes per table"
            }
          ]
        },
        {
          "type": "widget_ddb_calc"
        }
      ]
    },
    {
      "num": "2",
      "short": "Evolution",
      "title": "Basics-to-Advanced Evolution (Naive Scan → Multi-Region DAX + Streams)",
      "blocks": [
        {
          "type": "p",
          "text": "Trace how a group-chat app modeled on DynamoDB evolves from expensive scans and colliding timestamps into a strongly consistent, cached, CDC-synced architecture. Click **V1 → V4** or toggle **Raw Table**."
        },
        {
          "type": "stepper",
          "stages": [
            {
              "stage": "V1 Naive",
              "title": "Timestamp Sort Key + Full-Table Scan",
              "change": "Creates `messages` keyed by `(chat_id, created_at)` and calls `dynamodb.scan({ TableName: 'users' })` to look up messages across users.",
              "solved": "Schema-less setup takes 2 minutes in AWS Console with zero migrations.",
              "tradeoff": "Two messages in the same millisecond **collide & overwrite**. `scan()` reads every item in the table, burning RCUs and latency.",
              "why": "Remember: `ProjectionExpression` saves network bytes ONLY — full item size is still read and billed!",
              "mermaid": "flowchart LR\n  Q[\"scan(users)\"] --> T[(\"DynamoDB Table\\nReads 100% of items!\\n(Timestamp PK collisions)\")]"
            },
            {
              "stage": "V2 Composite Key + B-Tree",
              "title": "UUID v7 / Snowflake Sort Key + Query()",
              "change": "Uses **`chat_id`** as Partition Key + monotonic unique Sort Key (**UUID v7**, **Snowflake ID**, or **ULID**). Switches from `Scan` to `Query`.",
              "solved": "Zero collisions, chronological range queries inside one partition's **B-tree**, automatic **3-AZ Multi-Paxos** durability (2/3 WAL quorum).",
              "tradeoff": "Cannot efficiently answer *\"all messages sent by `user_id` across all chats\"* or *\"most attachments in this chat\"* without scanning.",
              "why": "Prefer **UUID v7** over UUID v1 (timestamp-first sortable string + does NOT leak MAC address!).",
              "mermaid": "flowchart LR\n  Q[\"Query(chat_id=9, msg_id>X)\"] --> PM[\"Centralized Partition Map\"]\n  PM --> P[(\"Partition (3-AZ Multi-Paxos)\\nItems sorted in B-Tree by UUIDv7\")]"
            },
            {
              "stage": "V3 Secondary Indexes + Txns",
              "title": "Add GSI (user_id) + LSI (num_attachments) + ConsistentRead",
              "change": "Adds a **GSI** on `(user_id, message_id)` for cross-chat user history (separate async internal table) and an **LSI** on `num_attachments` at *table-creation time* (co-located sync B-tree). Enables `ConsistentRead=true` or `TransactWriteItems` (≤100 items) on critical paths.",
              "solved": "Supports alternate queries cleanly without scans, plus strong consistency & ACID transactions when required.",
              "tradeoff": "GSIs are **eventually consistent only**; LSIs cap each partition key at **10 GB** and cannot be added/removed later; heavy GSI/LSI sprawl signals SQL may fit better.",
              "why": "Pick strong reads (`1 RCU`) on base/LSI only when needed; leave read-heavy paths eventual (`0.5 RCU`).",
              "mermaid": "flowchart TD\n  Base[(\"Base Table\\n(chat_id, msg_id)\")] -->|\"Sync (same 10GB part)\"| LSI[\"LSI: num_attachments\\n(Strong OR Eventual)\"]\n  Base -.->|\"Async (separate table)\"| GSI[\"GSI: (user_id, msg_id)\\n(Eventual ONLY!)\"]"
            },
            {
              "stage": "V4 DAX + Streams + Global",
              "title": "DAX Microsecond Cache + Streams CDC + Global Tables",
              "change": "Drops **DAX** (read/write-through item + query caches) in front for microsecond hot reads, wires **DynamoDB Streams → Lambda** to keep search/caches in sync, and enables **Global Tables** for active-active cross-region replication.",
              "solved": "Sub-ms read performance without spinning up separate Redis, event-driven cross-store sync, and low-latency multi-region failover.",
              "tradeoff": "DAX **skips caching strong reads** and stays stale on direct DB writes bypassing DAX; Global Tables multiply write replication costs.",
              "why": "Remember to swap your client to the DAX SDK — API-compatible, though not 100% transparent.",
              "mermaid": "flowchart LR\n  App[\"App (DAX SDK)\"] --> DAX[\"DAX In-Memory\\n(Item + Query Cache)\"]\n  DAX -->|\"Miss / Strong Read Bypass\"| DDB[(\"DynamoDB Region 1\\n(3 AZ Multi-Paxos)\")]\n  DDB <-->|\"Global Tables (Active-Active)\"| DDB2[(\"Region 2\")]\n  DDB -->|\"DynamoDB Streams\"| Lam[\"Lambda -> ES / Alerts\"]"
            }
          ]
        }
      ]
    },
    {
      "num": "3",
      "short": "GSI vs LSI",
      "title": "Global vs. Local Secondary Indexes (Complete Matrix)",
      "blocks": [
        {
          "type": "table",
          "headers": [
            "Feature",
            "Global Secondary Index (GSI)",
            "Local Secondary Index (LSI)"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Key Definition**",
              "**Different** partition key (+ optional sort key)",
              "**Same** partition key, **different** sort key"
            ],
            [
              "**Physical Storage**",
              "Separate internal table, partitions & replicas",
              "Co-located on base partition (separate B-tree)"
            ],
            [
              "**Update Sync**",
              "**Asynchronous** (eventually consistent only)",
              "**Synchronous** (supports strong **or** eventual reads)"
            ],
            [
              "**Size Limit**",
              "No 10 GB partition-key cap",
              "**10 GB max** per partition key"
            ],
            [
              "**Throughput**",
              "Separate RCU / WCU pool",
              "Shares base table RCU / WCU"
            ],
            [
              "**Create / Delete**",
              "Add or delete **anytime** (base unaffected)",
              "**Table creation time ONLY** (cannot remove!)"
            ],
            [
              "**Max per Table**",
              "Up to **20 GSIs**",
              "Up to **5 LSIs**"
            ],
            [
              "**Example**",
              "Find user by `email` or all messages by `user_id`",
              "Find messages sorted by `num_attachments` in 1 chat"
            ]
          ]
        },
        {
          "type": "callout",
          "tone": "trap",
          "title": "Top Access Gotchas: Scan vs Query & ProjectionExpression",
          "text": "Avoid `dynamodb.scan()` in production — it walks every item in the table. Use `Query()` with key conditions instead. Also remember: **`ProjectionExpression` only trims network bytes** — DynamoDB still reads the **entire item from storage** and bills full RCUs!"
        }
      ]
    },
    {
      "num": "4",
      "short": "Architecture & CAP",
      "title": "Multi-Paxos Replication, Consistency Modes & Pricing Math",
      "blocks": [
        {
          "type": "mermaid",
          "title": "Inside One DynamoDB Partition (3-AZ Multi-Paxos Quorum)",
          "code": "flowchart LR\n  W[\"Write / Strong Read\"] --> L[\"AZ-A: Leader Replica\\n(WAL + B-Tree)\"]\n  L -->|\"Sync WAL (2 of 3 quorum ack!)\"| F1[\"AZ-B: Follower 1\"]\n  L -.->|\"Async after quorum\"| F2[\"AZ-C: Follower 2\"]\n  ER[\"Eventual Read (0.5 RCU)\"] -.->|\"Any replica\"| F1\n  ER -.-> F2"
        },
        {
          "type": "table",
          "headers": [
            "Pricing / Capacity Metric",
            "Rule / Example (Hello Interview)",
            "Architectural Impact"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**On-Demand vs Provisioned**",
              "Pay-per-request (unpredictable) vs reserved RCU/WCU/hr (predictable)",
              "Provisioned is cheaper at steady scale; on-demand handles spikes"
            ],
            [
              "**1 RCU** (`~$1.12 / 1M` ref)",
              "1 **strong** read/s OR 2 **eventual** reads/s up to **4 KB**",
              "Strong reads cost **2×** RCUs & hit leader only"
            ],
            [
              "**1 WCU** (`~$5.62 / 1M` ref)",
              "1 write/s up to **1 KB** (tiny writes still round up to **1 WCU**!)",
              "10M YouTube views/s = **~10k partitions** & **~$156k/day** provisioned (`~$0.00065/WCU-hr`)"
            ],
            [
              "**Per Physical Partition**",
              "**3,000 RCU** (12 MB/s) & **1,000 WCU** (1 MB/s)",
              "Auto-splits on size/TPS; hot keys still throttle if 1 partition saturates!"
            ]
          ]
        },
        {
          "type": "p",
          "text": "**Important Distinction vs. 2007 Dynamo Paper / Cassandra:** Modern DynamoDB uses a **centralized partition map & placement service** + **B-trees** + **Multi-Paxos 3-AZ leader consensus** (NOT a peer-to-peer gossip ring or LSM trees!). *Exact AWS pricing varies by region and changes over time — treat figures above as order-of-magnitude interview gut checks.*"
        }
      ]
    },
    {
      "num": "5",
      "short": "DAX & Streams",
      "title": "DAX Caching, DynamoDB Streams & DynamoDB vs. Cassandra",
      "blocks": [
        {
          "type": "two_col",
          "blocks": [
            {
              "type": "callout",
              "tone": "lab",
              "title": "DAX (Read/Write-Through In-Memory Cache)",
              "items": [
                "Microsecond latency; swap DynamoDB client for **DAX SDK** (Java, .NET, Node, Python, Go).",
                "Runs **both** Item Cache (`GetItem`/`BatchGetItem`) and Query Cache (`Query`/`Scan`).",
                "**Caveat 1:** Direct writes bypassing DAX stay stale until TTL/eviction!",
                "**Caveat 2:** **Does NOT cache `ConsistentRead=true`** — bypasses straight to DynamoDB."
              ]
            },
            {
              "type": "callout",
              "tone": "verdict",
              "title": "DynamoDB Streams + Global Tables",
              "items": [
                "**DynamoDB Streams:** Managed CDC log feeding **Lambda** for notifications, cache updates, or syncing Elasticsearch/analytics.",
                "**Global Tables:** Active-active cross-region replication for local global read/write latency."
              ]
            }
          ]
        },
        {
          "type": "table",
          "headers": [
            "Dimension",
            "Amazon DynamoDB",
            "Apache Cassandra"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Operations**",
              "Fully managed AWS serverless",
              "Self-managed (or ScyllaDB / AstraDB)"
            ],
            [
              "**Storage Engine**",
              "**B-tree** (per partition) + central placement map",
              "**LSM tree** (append-only Commit Log/SSTables) + P2P vnode ring"
            ],
            [
              "**Consistency**",
              "Per-request Eventual / Strong + **100-item ACID txns**",
              "Tunable `ONE`/`QUORUM`/`ALL` (no multi-row ACID)"
            ],
            [
              "**CDC**",
              "Managed **DynamoDB Streams**",
              "Commit-log CDC (more ops setup)"
            ],
            [
              "**Vendor Lock-In**",
              "**High (AWS only)**",
              "Open source (cloud-neutral)"
            ]
          ]
        }
      ]
    },
    {
      "num": "6",
      "short": "When & Traps",
      "title": "When to Use (vs. Avoid) & Top 5 Traps",
      "blocks": [
        {
          "type": "ol",
          "items": [
            "**Assuming DynamoDB is 'AP-only with no transactions':** Outdated! Pass `ConsistentRead=true` per call and use `TransactWriteItems` (≤100 items) when needed.",
            "**Requesting Strong Reads on a GSI:** GSIs replicate asynchronously — **only base tables and LSIs** support `ConsistentRead=true`.",
            "**Forgetting LSIs lock in at creation:** You can add/remove GSIs anytime, but LSIs **cannot be added or removed** after table creation (and cap partition keys at **10 GB**).",
            "**Writing directly to DynamoDB when using DAX:** Bypassing DAX leaves stale cached items until TTL; and strong reads bypass DAX anyway.",
            "**Ignoring cost at massive write QPS:** Putting 10M raw views/sec directly into DynamoDB burns **~$156k/day+** in WCU rounding alone — batch/aggregate first or pick a cheaper store!"
          ]
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "Which DynamoDB index supports strongly consistent reads (`ConsistentRead=true`) AND must be defined at table creation time?",
      "options": [
        "Global Secondary Index (GSI)",
        "Local Secondary Index (LSI)",
        "DAX Query Cache",
        "DynamoDB Stream"
      ],
      "correct": 1,
      "answer": "**Local Secondary Index (LSI).** LSIs live on the same physical partition and update synchronously with base-table writes — so they support strong reads, share RCUs/WCUs, cap at **10 GB per partition key**, and cannot be added or removed later."
    },
    {
      "type": "open",
      "question": "How does **DynamoDB** actually partition and replicate data under the hood — and how does it differ from the 2007 Dynamo paper / Cassandra?",
      "answer": "Instead of a peer-to-peer gossip hash ring with LSM trees, modern DynamoDB uses a **centralized partition map & placement service** (with auto split/merge), **B-trees** indexed by the sort key inside each partition, and **Multi-Paxos consensus** across **3 non-configurable AZ replicas** (1 leader + 2 followers; writes ack after **2 of 3** persist WAL)."
    },
    {
      "type": "open",
      "question": "Why does **`ProjectionExpression`** NOT cut your DynamoDB RCU bill?",
      "answer": "DynamoDB always reads the **full item** from storage (up to 400 KB) before stripping unwanted attributes on the way out. `ProjectionExpression` saves **network bandwidth** only — RCUs are billed on the item's total stored size (rounded up to 4 KB blocks)."
    },
    {
      "type": "open",
      "question": "Name the **two subtle caveats** when placing **DAX** in front of DynamoDB.",
      "answer": "**(1)** DAX only auto-invalidates writes sent **through DAX** — direct DynamoDB updates leave stale entries until TTL/eviction. **(2)** DAX **never caches strongly consistent reads** (`ConsistentRead=true` passes straight to DynamoDB)."
    },
    {
      "type": "open",
      "question": "Why is **UUID v7** preferred over both raw `created_at` timestamps and **UUID v1** as a DynamoDB sort key?",
      "answer": "Raw timestamps **collide** when two events land in the same millisecond (overwriting items). **UUID v7** is unique *and* puts the **timestamp first** so it sorts chronologically as a string — unlike UUID v1, it also doesn't expose the machine's MAC address."
    },
    {
      "type": "twist",
      "question": "Your team proposes writing **10M raw view events/sec (100 bytes each)** into DynamoDB with a GSI for user history, querying `ConsistentRead=true` on the GSI, and attaching DAX to speed up those strong reads. List all 4 flaws and the right fixes.",
      "answer": "This hits **cost rounding, GSI consistency limits, DAX bypass, and hot-write scaling** all at once.",
      "bullets": [
        "**10M WCU Cost Explosion:** Even 100-byte writes round up to **1 WCU (1 KB)** → **~10,000 partitions** and **~$156,000/day** provisioned (much more on-demand)! Aggregate in **Flink / Kafka** before writing counts.",
        "**Invalid Strong Read on GSI:** GSIs replicate **asynchronously** and support **eventual reads only** — switch to base table / LSI for strong reads, or accept eventual consistency on the GSI.",
        "**DAX Bypass:** `ConsistentRead=true` completely bypasses the DAX cache — use eventual reads on hot read-heavy items if you want DAX's microsecond cache hits.",
        "**Write Hygiene:** Route all writes *through* DAX if caching those items (to prevent stale entries) and normalize large items instead of leaning on `ProjectionExpression`."
      ]
    }
  ]
});
