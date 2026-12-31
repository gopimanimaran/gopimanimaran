window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "kafka",
  "group": "2. Key Technologies",
  "navTitle": "Kafka",
  "title": "Apache Kafka Deep Dive for System Design Interviews",
  "subtitle": "Distributed immutable commit log: brokers/topics/partitions, consumer groups & offsets, leader-follower ISR + acks=all, hot partitions, retry topics/DLQ, and blob anti-patterns.",
  "source": "Hello Interview — Kafka Deep Dive (from NotebookLM)",
  "patterns": [
    "Streams",
    "Async Jobs",
    "Resilience & Faults"
  ],
  "meta": [
    {
      "label": "Single Broker (Est.)",
      "value": "~1M msg/sec • ~1 TB storage (rough ballpark)"
    },
    {
      "label": "Message Size Rule",
      "value": "Keep < 1 MB (store blobs in S3, send pointer!)"
    },
    {
      "label": "Default Delivery",
      "value": "At-least-once • RF = 3 • acks=all • 7-day retention"
    },
    {
      "label": "Interview Catchphrase",
      "value": "Always available, sometimes consistent"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "TL;DR",
      "title": "TL;DR & Interactive Partition / Consumer Group Simulator",
      "blocks": [
        {
          "type": "ul",
          "items": [
            "**What it is:** Distributed **append-only immutable commit log** (used by **80% of Fortune 100**, per Kafka's site). Works as **both** a message queue (1 consumer group) and a replayable event stream (many independent groups).",
            "**Hierarchy (don't swap terms!):** A **Topic** is a *logical* grouping of **Partitions** (physical ordered logs) spread across **Brokers** (servers). Each partition goes to **at most 1 consumer** inside a consumer group.",
            "**Ordering & scale live on the partition key:** `partition = murmur2(key) % num_partitions`. Same key → same partition → strict **offset order** (NOT timestamp order!).",
            "**Never put big files in Kafka:** Keep messages **< 1 MB**. Upload videos/HTML to **S3** and publish only the **S3 pointer** to Kafka."
          ]
        },
        {
          "type": "kpis",
          "items": [
            {
              "value": "~1M msg/s",
              "label": "Approx single-broker throughput (hardware dependent)"
            },
            {
              "value": "< 1 MB",
              "label": "Recommended payload cap (use S3 pointers for blobs)"
            },
            {
              "value": "7 days",
              "label": "Default topic retention (`retention.ms` / `.bytes`)"
            },
            {
              "value": "RF = 3",
              "label": "Typical replication (1 leader + 2 ISR followers)"
            }
          ]
        },
        {
          "type": "widget_kafka_sim"
        }
      ]
    },
    {
      "num": "2",
      "short": "Evolution",
      "title": "Basics-to-Advanced Evolution (1 Queue → Durable Partitioned Cluster)",
      "blocks": [
        {
          "type": "p",
          "text": "Trace how a live World Cup sports feed evolves from a single overwhelmed queue into a durable, partitioned, replayable Kafka cluster. Click **V1 → V4** or toggle **Raw Table**."
        },
        {
          "type": "stepper",
          "stages": [
            {
              "stage": "V1 Naive",
              "title": "Single Queue Server & Random Workers",
              "change": "Sends all sports events to 1 queue server. When 1 consumer falls behind, adds random workers pulling from multiple uncoordinated queues.",
              "solved": "Decouples slow consumers from bursty producers briefly.",
              "tradeoff": "**Out-of-order chaos:** Goals show up before kickoff and yellow cards before fouls! Single server = SPOF and throughput ceiling.",
              "why": "Without grouping related events onto one ordered log, parallel consumers break causality.",
              "mermaid": "flowchart LR\n  P[\"Match Events\"] --> Q[\"1 Queue (SPOF)\"]\n  Q --> W1[\"Worker 1: Goal!\"]\n  Q --> W2[\"Worker 2: Kickoff!\"]"
            },
            {
              "stage": "V2 Keyed Partitions",
              "title": "Topics + Keyed Partitions + Consumer Groups",
              "change": "Separates sports into **Topics** (`soccer`, `basketball`). Hashes `game_id` (`murmur2(key) % N`) into **append-only partitions**. Wraps workers in a **Consumer Group** so each partition maps to 1 consumer.",
              "solved": "Strict per-game ordering, parallel topic scaling, and zero duplicate split delivery during normal operation.",
              "tradeoff": "Adding brokers does **nothing** if the topic lacks enough partitions! Single broker still risks losing data on crash.",
              "why": "A topic is *logical*; a partition is *physical* — sequential disk appends minimize seeks.",
              "mermaid": "flowchart LR\n  Prod[\"Producer (key=game_id)\"] --> T[\"Topic: soccer\"]\n  T --> P0[\"Partition 0 (game_1)\"]\n  T --> P1[\"Partition 1 (game_2)\"]\n  P0 --> C0[\"Consumer 0 (Group A)\"]\n  P1 --> C1[\"Consumer 1 (Group A)\"]"
            },
            {
              "stage": "V3 Replicated & Tuned",
              "title": "Leader-Follower ISR + acks=all + Pull Batching + Compression",
              "change": "Replicates every partition across **different brokers** (`RF = 3`: 1 leader + 2 followers). Configures `acks=all` (wait for all **In-Sync Replicas**), **idempotent producer retries**, batching (`sendBatch`), and compression (`GZIP`/`Snappy`/`LZ4`). Consumers **pull** at their own pace.",
              "solved": "Survives broker crashes without losing acknowledged writes, prevents slow consumers from being overwhelmed, and slashes network/disk overhead.",
              "tradeoff": "Higher write latency with `acks=all`; Kafka **still** lacks built-in consumer retries/DLQ (unlike AWS SQS).",
              "why": "Never place a partition's leader and follower on the same broker — Kafka enforces separate brokers.",
              "mermaid": "flowchart TD\n  Prod[\"Idempotent Producer\\n(acks=all + GZIP batch)\"] --> L[\"Broker 1: P0 Leader\"]\n  L -->|\"Sync\"| F1[\"Broker 2: P0 Follower (ISR)\"]\n  L -->|\"Sync\"| F2[\"Broker 3: P0 Follower (ISR)\"]\n  CG[\"Pull Consumer\"] -.->|\"Poll at own pace\"| L"
            },
            {
              "stage": "V4 Prod Hardened",
              "title": "Hot-Partition Fixes + Retry Topic/DLQ + Smart Offset Commits",
              "change": "Breaks hot keys (e.g., viral Nike/LeBron ad) with **sticky no-key**, **random salting**, **compound keys**, or **back pressure**. Adds custom **retry topic + DLQ** for failed consumers and keeps consumer work small (commit after S3 write, or async batched offset store).",
              "solved": "Eliminates hot-broker saturation, isolates poison messages without stalling the main partition, and minimizes duplicate rework on crash.",
              "tradeoff": "Salting complicates downstream aggregation; retry topics lose strict global ordering for failed records; batch offset commits keep small at-least-once window.",
              "why": "Use **AWS SQS** instead when built-in consumer retries, visibility timeouts, and DLQs are the main goal (e.g., Web Crawler).",
              "mermaid": "flowchart LR\n  Ad[\"Viral LeBron Ad\"] -->|\"ad_id#0..3 / compound\"| KP[\"Kafka Partitions\"]\n  KP --> Cons[\"Main Consumer\\n(small step -> commit offset)\"]\n  Cons -.->|\"Fail\"| RT[\"Retry Topic\"] -.->|\"Max Retries\"| DLQ[\"Dead-Letter Queue\"]"
            }
          ]
        }
      ]
    },
    {
      "num": "3",
      "short": "Architecture",
      "title": "Core Architecture, Replication & `ack` vs. `commit`",
      "blocks": [
        {
          "type": "mermaid",
          "title": "Kafka Cluster Topology (Controller, Brokers, Partitions, Replicas & Pull Consumers)",
          "code": "flowchart TD\n  Prod[\"Producer\\n(value, key, timestamp, headers)\"] -->|\"1. hash(key) % N -> Partition\\n2. Metadata lookup -> Leader Broker\"| B1[\"Broker 1 (P0 Leader • P1 Follower)\"]\n  Prod --> B2[\"Broker 2 (P1 Leader • P0 Follower)\"]\n  Ctrl[\"Cluster Controller\\n(Monitors brokers & elects ISR leader)\"] -.->|\"Metadata / Election\"| B1\n  Ctrl -.-> B2\n  B1 <-->|\"Replicate (RF=3 across diff brokers)\"| B3[\"Broker 3 (P0 Follower • P1 Follower)\"]\n  B1 -->|\"Pull poll()\"| G1C0[\"Group A: Consumer 0\"]\n  B2 -->|\"Pull poll()\"| G1C1[\"Group A: Consumer 1\"]\n  B1 -->|\"Independent Replay\"| G2[\"Group B: Analytics\"]"
        },
        {
          "type": "table",
          "headers": [
            "Concept",
            "Exact Role / Precision Note"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Message (Record)**",
              "4 optional fields: **value**, **key** (determines partition), **timestamp** (informational — *offsets* define order, NOT timestamps!), **headers**."
            ],
            [
              "**Append-Only Log**",
              "Immutable sequential writes minimize disk seeks; cleaned up only via **retention policy** (`7d` default) or **log compaction**."
            ],
            [
              "**Message Queue vs. Stream**",
              "**Queue:** 1 consumer group processes each message once. **Stream:** multiple independent groups continuously read & replay the retained log."
            ],
            [
              "**Producer `ack` ≠ Consumer `commit`**",
              "**`acks=all` (producer):** broker confirms all **ISRs** wrote the record (`acks=1` = leader only). **`commit` (consumer):** marks an offset processed inside the consumer group."
            ],
            [
              "**Pull vs. Push**",
              "Consumers **pull** (`poll`) — controls rate, avoids crushing slow workers, simplifies failure handling, and enables batching."
            ],
            [
              "**Replica Reads (Kafka 2.4+)**",
              "By default consumers read from the **leader**, though Kafka 2.4+ optionally allows follower reads to cut cross-AZ latency."
            ]
          ]
        },
        {
          "type": "callout",
          "tone": "lab",
          "title": "Production Offset-Commit Nuance (Latency vs. Safety)",
          "text": "Naive **auto-commit on read** loses messages if a worker crashes mid-job; naive **sync commit per message** kills throughput and balloons consumer lag into millions! Production compromise: keep `enable.auto.commit=true` with **`enable.auto.offset.store=false`** — only store an offset in the local in-memory store *after* work succeeds (e.g., HTML saved to S3), then let background intervals batch-commit those offsets. *(Still at-least-once on crash → keep consumers idempotent!)*"
        }
      ]
    },
    {
      "num": "4",
      "short": "Producer / Consumer",
      "title": "KafkaJS Code: Idempotent Producer, Compression & Consumer",
      "blocks": [
        {
          "type": "two_col",
          "blocks": [
            {
              "type": "code",
              "title": "Producer: Retries, Idempotent + GZIP Batching",
              "lang": "js",
              "code": "const { Kafka, CompressionTypes } = require('kafkajs');\nconst kafka = new Kafka({\n  clientId: 'my-app',\n  brokers: ['localhost:9092']\n});\n\nconst producer = kafka.producer({\n  retry: { retries: 5, initialRetryTime: 100 },\n  idempotent: true // prevents dupes on retry!\n});\n\nawait producer.connect();\nawait producer.send({\n  topic: 'my_topic',\n  compression: CompressionTypes.GZIP, // or Snappy / LZ4\n  messages: [\n    { key: 'key1', value: 'Hello, Kafka with key!' },\n    { key: 'key2', value: 'Another message' }\n  ]\n});"
            },
            {
              "type": "code",
              "title": "Consumer Group + CLI Inspection",
              "lang": "js",
              "code": "const consumer = kafka.consumer({ groupId: 'my-group' });\nawait consumer.connect();\nawait consumer.subscribe({ topic: 'my_topic' });\n\nawait consumer.run({\n  eachMessage: async ({ topic, partition, message }) => {\n    console.log({\n      key: message.key?.toString(),\n      value: message.value?.toString()\n    });\n  }\n});\n\n// CLI check:\n// kafka-console-consumer --bootstrap-server localhost:9092 \\\n//   --topic my_topic --from-beginning --property print.key=true"
            }
          ]
        },
        {
          "type": "p",
          "text": "**Delivery Semantics:** Kafka defaults to **at-least-once** (crash after processing, before offset commit → message reprocessed on restart). **Exactly-once** is possible using **idempotent producers + transactional APIs**, at extra complexity/cost. For **Web Crawler** style jobs, split download & parse into small phases so a crash redoes minimal work."
        }
      ]
    },
    {
      "num": "5",
      "short": "Hot Keys & Retries",
      "title": "Scaling Hot Partitions & Consumer Retry / DLQ Patterns",
      "blocks": [
        {
          "type": "table",
          "headers": [
            "Hot-Partition Fix (Nike/LeBron Ad)",
            "How It Works",
            "Trade-off / Watch-Out",
            "Best When"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**1. No key (sticky default)**",
              "Batches to 1 partition then rotates evenly across partitions",
              "**Loses ordering** for related messages",
              "Order doesn't matter"
            ],
            [
              "**2. Random salting**",
              "Append random suffix/timestamp (`ad_id#0..N`)",
              "Complicates consumer-side aggregation (must merge!)",
              "Viral hot keys / Click Aggregators"
            ],
            [
              "**3. Compound key**",
              "Combine `ad_id` + independent dim (`region`, `user_segment`)",
              "Spreads traffic while keeping regional/segment order",
              "Natural secondary dimension exists"
            ],
            [
              "**4. Back pressure**",
              "Check partition lag & throttle producers (or managed limits)",
              "Higher upstream latency / buffering needed",
              "Spiky downstream slowdown"
            ]
          ]
        },
        {
          "type": "table",
          "headers": [
            "Capability",
            "Apache Kafka",
            "AWS SQS",
            "Interview Pick"
          ],
          "rows": [
            [
              "**Built-in consumer retries + DLQ**",
              "**No** — build custom retry topic + DLQ consumer",
              "**Yes** (visibility timeout + redrive DLQ)",
              "SQS for simple job queues (Web Crawler)"
            ],
            [
              "**Strict per-key ordering & replay**",
              "**Yes** (retained offset log, multi-group replay)",
              "Limited (FIFO throughput limits; deletes after read)",
              "Kafka for streams / waiting queues (Ticketmaster)"
            ],
            [
              "**Throughput / Event Fan-Out**",
              "~1M msg/s per broker; many consumer groups",
              "1 consumer group per queue (pair w/ SNS)",
              "Kafka for high-throughput multi-consumer"
            ]
          ]
        }
      ]
    },
    {
      "num": "6",
      "short": "Traps",
      "title": "Top 5 Senior Interview Traps",
      "blocks": [
        {
          "type": "ol",
          "items": [
            "**Storing videos/large blobs inside Kafka (YouTube anti-pattern):** Keep messages **<1 MB**. Upload raw files to **S3** and push a tiny pointer/URL into Kafka.",
            "**Adding brokers without adding partitions:** If a topic has 4 partitions on 4 brokers and you add Broker 5, nothing speeds up until you increase partitions.",
            "**Saying \"What if Kafka goes down?\" without pushing back:** With multi-broker `RF=3` and ISR failover, Kafka is famously *\"always available, sometimes consistent\"* — **consumer crashes** are the realistic failure to design around!",
            "**Assuming Kafka handles consumer retries & DLQ out of the box:** Producer retries are built in; **consumer retries need custom retry topics + DLQ** (or pick **SQS** if you want them built in).",
            "**Assuming timestamps define order inside a partition:** **Sequential offsets** define order, never client/wall-clock timestamps."
          ]
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "In Kafka's architecture, what is the relationship between topics, partitions, and brokers? (Hello Interview Quiz #1)",
      "options": [
        "Partitions contain brokers which contain topics",
        "Brokers contain topics which contain partitions, each with its own log",
        "They are all equivalent concepts in Kafka's architecture",
        "Topics are logical groupings of partitions distributed across brokers"
      ],
      "correct": 3,
      "answer": "**Topics are logical groupings of partitions distributed across brokers.** A topic organizes events logically; its physical partitions are ordered, immutable append-only logs spread across broker servers for parallel scaling."
    },
    {
      "type": "open",
      "question": "What is the exact difference between **`acks=all`** and **consumer offset `commit`** in Kafka?",
      "answer": "**`acks=all`** is a *producer* setting: the broker waits until all **In-Sync Replicas (ISRs)** have written the message before acknowledging durability. **`commit`** is a *consumer* action: it records the latest processed **offset** for that consumer group so restarts resume right after it."
    },
    {
      "type": "open",
      "question": "Why does Kafka use a **pull-based** consumer model instead of pushing messages to consumers?",
      "answer": "Pulling lets each consumer control its own processing rate, prevents overwhelming slow workers, simplifies failure recovery (just re-poll from offset), and enables efficient batching."
    },
    {
      "type": "open",
      "question": "If a topic has **4 partitions** and you scale the Consumer Group from **4 → 6 consumers**, what happens to throughput?",
      "answer": "Throughput **does not increase** — in a consumer group, each partition is assigned to **exactly 1 consumer**, so the **2 extra consumers sit completely idle**. You must increase the topic's partition count to gain more parallelism."
    },
    {
      "type": "open",
      "question": "Why did Hello Interview pick **AWS SQS** over Kafka for the **Web Crawler** breakdown?",
      "answer": "Kafka does **not** ship built-in consumer retries, visibility timeouts, or dead-letter queues (you have to build custom retry topics + DLQ consumers). SQS provides all three out of the box when you don't need Kafka's multi-group replay or strict key ordering."
    },
    {
      "type": "twist",
      "question": "Your team pushes 500 MB raw YouTube video files straight into a 4-partition Kafka topic keyed by `ad_id` during a viral Nike/LeBron ad drop, AND Consumer 2 crashes mid-transcode before committing offsets. List all 3 failures and your fixes.",
      "answer": "This triggers the **3 classic Kafka disasters simultaneously**: blob memory/network exhaustion, hot-partition skew, and expensive duplicate rework on consumer crash.",
      "bullets": [
        "**Fix 500 MB Blobs:** Move video binaries to **S3** and publish only a small **<1 MB pointer message** (`{ s3Key, videoId }`) into Kafka.",
        "**Fix Hot `ad_id` Partition:** Switch to **random salting** (`ad_id#0..N`), a **compound key** (`ad_id + region`), or **no key (sticky)** if ordering isn't required — then aggregate salted partial sums downstream (and add back pressure if lagging).",
        "**Fix Consumer Crash Rework:** Split work into small idempotent stages (don't commit before the S3 write finishes!), route poison failures to a **retry topic + DLQ**, and batch offset commits cleanly (`enable.auto.offset.store=false`)."
      ]
    }
  ]
});
