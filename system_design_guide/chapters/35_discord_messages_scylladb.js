window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "discord-messages-scylladb",
  "group": "4. In the Wild",
  "navTitle": "Discord → ScyllaDB",
  "title": "Discord Message Storage: Cassandra to ScyllaDB",
  "subtitle": "High-volume chat storage lessons: avoiding JVM GC pauses & hot partitions via bucketed keys, read coalescing, and shard-per-core execution.",
  "source": "Hello Interview / Discord Engineering — ScyllaDB Migration",
  "patterns": [
    "Streams",
    "Resilience & Faults"
  ],
  "meta": [
    {
      "label": "Core Lesson",
      "value": "Eliminate GC pauses & unbounded partitions"
    },
    {
      "label": "Data Layout",
      "value": "Time-bucketed channel keys + range reads"
    },
    {
      "label": "Burst Guard",
      "value": "Request coalescing & caching"
    },
    {
      "label": "Runtime Shift",
      "value": "Shard-per-core C++/Rust data path"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "Storage Lab",
      "title": "Why Discord Moved Off Cassandra & Key Takeaways",
      "blocks": [
        {
          "type": "widget_discord_sim"
        },
        {
          "type": "ul",
          "items": [
            "**Bounded partitions:** Bucket large channels by time windows so partitions never grow infinitely.",
            "**Tail-latency discipline:** Garbage collection and compaction stalls hurt chat p99 far more than average throughput.",
            "**Coalesce hot reads:** Shared in-flight deduplication protects storage shards during channel spikes."
          ]
        }
      ]
    },
    {
      "num": "2",
      "short": "Architecture",
      "title": "Message Read/Write Path",
      "blocks": [
        {
          "type": "mermaid",
          "title": "Discord Bucketed Message Storage",
          "code": "flowchart LR\n  U[\"Client\"] --> MS[\"Message Service\"] --> RC[\"Coalesce / Cache\"] --> SDB[(\"ScyllaDB\\n(channel, bucket, msg_id)\")]"
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "Why do wide-column chat stores use **time buckets** in the partition key?",
      "options": [
        "To encrypt older messages automatically",
        "To keep partitions bounded and prevent hot/oversized nodes in active channels",
        "To allow SQL JOINs across servers",
        "To eliminate replication"
      ],
      "correct": 1,
      "answer": "Time bucketing bounds partition size and spreads writes/reads across the cluster."
    },
    {
      "type": "open",
      "question": "How does **request coalescing** complement a bucketed message store?",
      "answer": "It collapses concurrent identical reads onto one underlying fetch, shielding ScyllaDB shards during bursts."
    },
    {
      "type": "twist",
      "question": "A viral guild triggers simultaneous history fetches across thousands of online members. How do you protect p99?",
      "answer": "Coalesce in-flight reads, cache recent buckets, and keep partitions time-bounded."
    }
  ]
});
