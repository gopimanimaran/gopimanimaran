window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "cap-theorem",
  "group": "1. Foundations",
  "navTitle": "CAP Theorem",
  "title": "CAP Theorem & Real-World Consistency",
  "subtitle": "Partition behavior (CP vs. AP), PACELC framing, per-feature consistency choices, and interactive partition simulation.",
  "source": "Hello Interview — Core Concepts",
  "patterns": [
    "Resilience & Faults",
    "Contention"
  ],
  "meta": [
    {
      "label": "During Partition",
      "value": "Choose CP (reject/block) or AP (stale/available)"
    },
    {
      "label": "Normal Operation",
      "value": "Both consistency and availability can hold"
    },
    {
      "label": "Best Practice",
      "value": "Decide per workflow, not whole product"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "CAP Lab",
      "title": "Interactive Network Partition Simulator",
      "blocks": [
        {
          "type": "widget_cap_sim"
        },
        {
          "type": "ul",
          "items": [
            "**Financial/seat correctness:** Lean CP on the mutation/reservation boundary to prevent double-spends or double-bookings.",
            "**Social/browse surfaces:** Lean AP with clear staleness bounds so users aren't blocked by transient cross-region links."
          ]
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "In a **CP** choice during a network partition between regions, what happens to reads on the isolated side?",
      "options": [
        "They return stale data silently",
        "They may fail/block rather than risk returning out-of-date state",
        "They bypass replication",
        "They delete the partition"
      ],
      "correct": 1,
      "answer": "CP prioritizes linearizable/fresh correctness over availability when quorum/coordination cannot be reached."
    },
    {
      "type": "twist",
      "question": "Can a single app use CP for checkout reservations and AP for product catalog browsing?",
      "answer": "Yes — consistency is a per-operation and per-store design decision, not a single global label."
    }
  ]
});
