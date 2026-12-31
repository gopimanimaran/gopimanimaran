window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "caching",
  "group": "1. Foundations",
  "navTitle": "Caching",
  "title": "Caching Strategies & Failure Modes",
  "subtitle": "Cache-aside, read-through, write-through, write-behind, TTL + eviction, stampedes, hot keys, and stale-read bounds.",
  "source": "Hello Interview — Core Concepts",
  "patterns": [
    "Load Balancing",
    "Resilience & Faults"
  ],
  "meta": [
    {
      "label": "Default Pattern",
      "value": "Cache-aside + jittered TTL"
    },
    {
      "label": "Stampede Defense",
      "value": "Single-flight / per-key fill lock"
    },
    {
      "label": "Memory Policy",
      "value": "allkeys-lru / volatile-lru"
    },
    {
      "label": "Failure Mode",
      "value": "DB overload on cold/expired keys"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "Patterns",
      "title": "Read/Write Topologies & Stampede Guards",
      "blocks": [
        {
          "type": "ul",
          "items": [
            "**Cache-aside (lazy loading):** App checks cache, falls back to DB on miss, populates cache. Simple, only caches requested keys, risks stale reads without invalidation/TTL.",
            "**Write-through vs. write-behind:** Write-through keeps cache and DB aligned synchronously; write-behind batches async flushes at the cost of potential data loss on crash.",
            "**Thundering herd & negative caching:** Use per-key fill locks (request coalescing), TTL jitter, and short-TTL negative entries for missing IDs."
          ]
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "What prevents a **thundering herd** when a popular cached key expires?",
      "options": [
        "Disabling TTL everywhere",
        "Coalescing concurrent misses behind a per-key fill lock / single-flight fetch",
        "Increasing DB connection timeouts to 10m",
        "Removing replicas"
      ],
      "correct": 1,
      "answer": "Single-flight / per-key fill locks let one caller refill the entry while peers wait or serve stale fallback."
    },
    {
      "type": "twist",
      "question": "A cache cluster restarts and 100% of traffic hits the primary DB. How do you protect the DB?",
      "answer": "Gate DB queries with concurrency limits/admission control, serve degraded/stale responses where allowed, and warm top keys from recent traffic."
    }
  ]
});
