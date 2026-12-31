window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "spotify-data-lake-point-queries",
  "group": "4. In the Wild",
  "navTitle": "Spotify Data Lake Point Queries",
  "title": "How Spotify Serves Point Queries from an Exabyte Data Lake",
  "subtitle": "Closing the scan-vs-lookup gap without duplicating data: user-ID bucketing, Bloom filters, external Random Access Parquet (RAP) indexes, key-aligned pages & covering entries.",
  "source": "Hello Interview / Spotify Engineering — RAP Point Queries",
  "patterns": [
    "Large Blobs"
  ],
  "meta": [
    {
      "label": "Lake Format",
      "value": "Parquet on object storage (scans first)"
    },
    {
      "label": "Pruning",
      "value": "Deterministic buckets + Bloom filters"
    },
    {
      "label": "Direct Lookup",
      "value": "RAP external multimap index"
    },
    {
      "label": "Read Shrink",
      "value": "Key-aligned pages + covering values"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "RAP Lab",
      "title": "Pruning From 90,000 Files to Parallel Ranged Reads",
      "blocks": [
        {
          "type": "widget_spotify_sim"
        },
        {
          "type": "ul",
          "items": [
            "**Why RAP:** Data lakes excel at scans, while copying everything into a KV store costs extra per GB. RAP adds an external immutable index mapping keys to file ordinals and row ranges.",
            "**Page boundaries matter:** Object/page reads fetch whole pages — grouping rows by key and splitting pages on key boundaries avoids dragging unrelated records.",
            "**Secondary keys cost more:** Secondary indexes over unmodified files scatter across more partitions than the primary bucket key."
          ]
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "What does a **Bloom filter** guarantee when pruning Parquet files for a user's point query?",
      "options": [
        "Exact row offsets inside every matching file",
        "Definite absence (safe to skip) with possible false positives (may still need inspection)",
        "Zero disk reads even on cache misses",
        "Transactional updates in place"
      ],
      "correct": 1,
      "answer": "Bloom filters never produce false negatives, so files marked absent can be skipped safely."
    },
    {
      "type": "twist",
      "question": "You add a secondary index on `seller_id` over Parquet files bucketed by `buyer_id` using RAP. What trade-off appears?",
      "answer": "No data rewrite is required, but `seller_id` lookups scatter across more files/byte ranges than primary `buyer_id` lookups."
    }
  ]
});
