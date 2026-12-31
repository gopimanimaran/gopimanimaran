window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "data-modeling",
  "group": "1. Foundations",
  "navTitle": "Data Modeling",
  "title": "Data Modeling for Scale",
  "subtitle": "Access-pattern-driven design, relational normalization vs. denormalization, wide-column partition/clustering keys, and auditability.",
  "source": "Hello Interview — Core Concepts",
  "patterns": [
    "Contention",
    "Large Blobs"
  ],
  "meta": [
    {
      "label": "Starting Point",
      "value": "Entities + top access patterns"
    },
    {
      "label": "OLTP Default",
      "value": "Normalized SQL + targeted indexes"
    },
    {
      "label": "High-Write KV/Wide",
      "value": "Partition key + clustering sort"
    },
    {
      "label": "Money / Inventory",
      "value": "Immutable ledger + constraints"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "Modeling Rules",
      "title": "Choosing Relational vs. Denormalized Schemas",
      "blocks": [
        {
          "type": "ul",
          "items": [
            "**Model from queries, not just ER diagrams:** Know whether reads are point lookups, range scans by time, or multi-entity joins.",
            "**Denormalize intentionally:** Duplicate read projections only when join latency or fan-out breaks SLAs — and document the sync/CDC contract.",
            "**Ledger over mutable counters:** For balances, credits, and reservations, append immutable events or enforce DB constraints alongside snapshots."
          ]
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "When is **denormalization** most justified?",
      "options": [
        "Before knowing any queries",
        "When hot read paths require expensive multi-table joins across sharded data",
        "To replace backups",
        "To avoid primary keys"
      ],
      "correct": 1,
      "answer": "Denormalization trades write amplification and sync complexity for predictable single-read latency."
    },
    {
      "type": "twist",
      "question": "A denormalized feed table drifts from the source post table after a deploy. How do you recover?",
      "answer": "Replay from the CDC/event log or run a scoped backfill job keyed by ID, then verify counts with reconciliation checks."
    }
  ]
});
