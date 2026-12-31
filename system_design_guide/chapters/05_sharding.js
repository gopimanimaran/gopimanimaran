window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "sharding",
  "group": "1. Foundations",
  "navTitle": "Sharding",
  "title": "Database Sharding & Partitioning",
  "subtitle": "Hash vs. range vs. directory sharding, shard keys, hot partitions, cross-shard joins, and resharding.",
  "source": "Hello Interview — Core Concepts",
  "patterns": [
    "Contention",
    "Load Balancing"
  ],
  "meta": [
    {
      "label": "Goal",
      "value": "Even data & QPS across independent DBs"
    },
    {
      "label": "Main Trap",
      "value": "Low-cardinality or skewed shard keys"
    },
    {
      "label": "Query Cost",
      "value": "Scatter-gather on non-key filters"
    },
    {
      "label": "Resharding",
      "value": "Dual-write / shadow copy + cutover"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "Keys & Skew",
      "title": "Picking Shard Keys Without Hotspots",
      "blocks": [
        {
          "type": "ul",
          "items": [
            "**Hash sharding:** Spreads writes evenly across shards, great for point lookups, poor for ordered range scans.",
            "**Range/time sharding:** Great for time-windowed scans, prone to writing all new data to the newest shard.",
            "**Handling celebrity skew:** Salt hot keys (`key#0..N`) or isolate VIP tenants/entities onto dedicated shards."
          ]
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "What is the biggest risk of sharding a high-write table by **`created_at`**?",
      "options": [
        "Keys cannot be indexed",
        "All new writes pile onto the latest shard (write hotspot)",
        "Reads become strongly consistent",
        "Backups stop working"
      ],
      "correct": 1,
      "answer": "Monotonic timestamps concentrate inserts onto a single active shard."
    },
    {
      "type": "twist",
      "question": "A product query needs filtering by both `tenant_id` and `category`, but you sharded by `user_id`. What happens?",
      "answer": "Every query becomes a scatter-gather across shards unless you maintain a secondary lookup index or route by tenant."
    }
  ]
});
