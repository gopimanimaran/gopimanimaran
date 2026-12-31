window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "vector-databases",
  "group": "2. Key Technologies",
  "navTitle": "Vector DBs",
  "title": "Vector Databases Deep Dive for System Design Interviews",
  "subtitle": "Semantic similarity at scale: embeddings & similarity metrics, ANN recall/latency/RAM triad, HNSW vs IVF vs LSH vs Annoy, pre/post/integrated filtering & hybrid search, hot+cold index maintenance, and when pgvector beats Pinecone/Milvus.",
  "source": "Hello Interview — Vector Databases Deep Dive (from NotebookLM)",
  "patterns": [
    "Streams",
    "Resilience & Faults"
  ],
  "meta": [
    {
      "label": "Start Simple Rule",
      "value": "< ~100M vectors → pgvector / ES kNN / Redis"
    },
    {
      "label": "Default ANN Index",
      "value": "HNSW (O(log n) • 95%+ recall • ~2× RAM)"
    },
    {
      "label": "Memory Formula",
      "value": "1M × 1536d float32 ≈ 6 GB raw (~12 GB+ HNSW)"
    },
    {
      "label": "Latency / Recall",
      "value": "1–5 ms common (<10 ms) • 95%+ recall target"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "TL;DR",
      "title": "TL;DR & Interactive RAM Sizing & Filtering Lab",
      "blocks": [
        {
          "type": "ul",
          "items": [
            "**What it solves:** Traditional DBs answer exact lookups (`id = 12345`); **vector DBs** store numeric **embeddings** so you can find *semantically similar* items (or co-purchase pairs like diapers & bottles) fast via **Approximate Nearest Neighbor (ANN)** search.",
            "**Always start simple (`<100M` vectors):** Try extensions on DBs you already run — **`pgvector`** (Postgres ACID + SQL joins!), **`Elasticsearch kNN`** (native BM25 + vector **hybrid search**), or **`Redis Vector Search`** — before operating a dedicated DB (**Pinecone, Qdrant, Weaviate, Milvus**).",
            "**One index to remember — `HNSW`:** Skip-list-like multi-layer graph giving **`O(log n)`** queries and **95%+ recall** at **1–5 ms**, at the cost of **~2× raw vector RAM** and slow index builds (`10M` vectors can take **1+ hour**).",
            "**Never use as your source of truth:** Vector DBs are **non-transactional indexes**. Store authoritative rows in Postgres/DynamoDB, expect eventual consistency, and tag embeddings with the **model version** to survive embedding drift!"
          ]
        },
        {
          "type": "kpis",
          "items": [
            {
              "value": "~6 KB / vec",
              "label": "1536 dims × 4 B float32 (~12 GB+ w/ HNSW / 1M)"
            },
            {
              "value": "~6B FLOPs",
              "label": "Brute-force exact KNN per query (1M × 1536d)"
            },
            {
              "value": "95%+ / <10ms",
              "label": "Typical ANN recall & tuned latency (1–5 ms)"
            },
            {
              "value": ">100M Rule",
              "label": "Rough threshold for dedicated Vector DB"
            }
          ]
        },
        {
          "type": "widget_vec_calc"
        }
      ]
    },
    {
      "num": "2",
      "short": "Evolution",
      "title": "Basics-to-Advanced Evolution (Brute-Force KNN → Sharded Hybrid Retrieval)",
      "blocks": [
        {
          "type": "p",
          "text": "Trace how semantic retrieval scales from exact brute-force dot products up to hybrid BM25 + HNSW + reranking pipelines. Click **V1 → V4** or toggle **Raw Table**."
        },
        {
          "type": "stepper",
          "stages": [
            {
              "stage": "V1 Naive",
              "title": "Brute-Force Exact KNN Over All Vectors",
              "change": "Embeds every document (e.g., `1536d` float32) and computes Cosine/L2 distance against *every single stored vector* on each query.",
              "solved": "100% exact recall, zero index build time, instant updates/deletes.",
              "tradeoff": "**~6 billion FLOPs/query** at 1M × 1536d (even SIMD 2–8× or GPU batching gets costly & slow for high QPS online traffic!).",
              "why": "Acceptable ONLY for tiny catalogs (< ~10k–50k vectors) or aggressive SQL pre-filters.",
              "mermaid": "flowchart LR\n  Q[\"Query Vector (1536d)\"] --> Scan[\"Scan ALL 1M Vectors\\n(~6B FLOPs/query!)\"]"
            },
            {
              "stage": "V2 pgvector / ANN",
              "title": "Add HNSW / IVF Extension Inside Existing DB",
              "change": "Adds **`pgvector`** (Postgres) or **`Elasticsearch kNN`** using an **HNSW** multi-layer graph. Pattern 1: query vector index → get top-K IDs → fetch full metadata/rows from primary DB.",
              "solved": "Drops latency to **1–5 ms** at **95%+ recall** with ACID joins (Postgres!) and **zero extra distributed DB** to operate!",
              "tradeoff": "HNSW **doubles RAM** (`~6 GB → ~12 GB` / 1M @ 1536d); `pgvector` planner lacks true filtered-HNSW walk in the middle selectivity zone.",
              "why": "Handles millions of vectors cleanly — recommended interview starting point!",
              "mermaid": "flowchart LR\n  App[\"App + Embed Model\"] --> PG[(\"Postgres + pgvector\\n(HNSW Graph • ACID Joins)\")]\n  App -->|\"Fallback: IDs -> Fetch\"| Obj[(\"Primary Docs DB\")]"
            },
            {
              "stage": "V3 Filtered + Hybrid",
              "title": "Hybrid Search (BM25 + kNN) + Hot/Cold Index Maintenance",
              "change": "Combines **keyword matching** (*\"red running shoes\"*) + **vector similarity** in parallel (ES `sub_searches` / `rescore`, or Pinecone metadata inverted indexes up to 40 KB). Handles write churn via a small **Hot Index** (or unindexed list) merged periodically into the **Cold HNSW Index**, purging soft-delete tombstones via rolling rebuilds.",
              "solved": "Matches exact product tokens *and* semantic intent; guarantees `K` filtered results; absorbs live inserts without degrading HNSW graph connectivity.",
              "tradeoff": "Restrictive filters traverse more of the HNSW graph (higher latency); HNSW rebuilds over 10M vectors take **1+ hour**.",
              "why": "Always pair a **Hot + Cold** or **Deleted-IDs blocklist** pattern when deletes/inserts happen live.",
              "mermaid": "flowchart TD\n  Q[\"Query: 'red running shoes'\"] --> BM[\"BM25 Keyword Index\"]\n  Q --> HC[\"Hot List + Cold HNSW\\n(Skip Soft-Deleted IDs)\"]\n  BM --> Merge[\"Merge & Score\"]\n  HC --> Merge"
            },
            {
              "stage": "V4 Dedicated + 2-Stage",
              "title": "Purpose-Built (>100M) + Two-Stage Retrieval & Model Versioning",
              "change": "Graduates past **~100M vectors** to **Pinecone / Milvus / Qdrant / Weaviate**. Uses **two-stage retrieval**: ANN returns top-1,000 candidates → slower rich ML **reranker** picks final results. Tags every vector/index with **`embedding_model_version`** for zero-downtime dual-index swaps during model upgrades.",
              "solved": "Scales to billions of vectors, boosts ranking quality with cross-encoders/user features, and eliminates silent **embedding drift** corruption.",
              "tradeoff": "Significant operational cost/complexity (avoid Pattern 3 unless the prompt focuses on recommendations/retrieval!).",
              "why": "Don't over-architect — stick with **Pattern 1** unless asked to go deep on ranking or billion-scale.",
              "mermaid": "flowchart LR\n  Q[\"Query (model=v3)\"] --> VDB[\"Milvus / Pinecone / Qdrant\\n(Top 1,000 ANN)\"]\n  VDB --> RR[\"Stage 2: ML Reranker\\n(Rich features -> Top 10)\"]"
            }
          ]
        }
      ]
    },
    {
      "num": "3",
      "short": "Metrics & ANN",
      "title": "Similarity Metrics & 4 ANN Indexing Strategies",
      "blocks": [
        {
          "type": "table",
          "headers": [
            "Metric",
            "What It Measures",
            "Best Used When"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Cosine Similarity**",
              "Angle between vectors (`1` same, `0` perp, `-1` opp)",
              "Normalized text/LLM embeddings *(equals dot product of unit vectors!)*"
            ],
            [
              "**Dot Product**",
              "Cosine × magnitudes (slightly faster!)",
              "Pre-normalized models or magnitude-aware recSys scores"
            ],
            [
              "**Euclidean (L2)**",
              "Straight-line distance (angle + magnitude)",
              "Spatial/dense features where magnitude matters"
            ],
            [
              "**Hamming Distance**",
              "Differing bit count (`XOR + popcount`, ultra fast)",
              "Binary vectors & **LSH** hashing"
            ]
          ]
        },
        {
          "type": "mermaid",
          "title": "HNSW Search Intuition (Skip-List Express Lanes for High-Dim Space)",
          "code": "flowchart TD\n  L2[\"Layer 2 (Sparse Express Lane • Hundreds of nodes)\\nRandom entry -> Greedy jump to target neighborhood\"] -->|\"Drop down\"| L1[\"Layer 1 (Medium • Tens of thousands)\\nContinue greedy walk\"]\n  L1 -->|\"Drop down\"| L0[\"Layer 0 (ALL Millions of Vectors)\\nThorough local neighborhood search -> Top-K\"]"
        },
        {
          "type": "table",
          "headers": [
            "Algorithm",
            "Core Structure",
            "Memory & Build",
            "Inserts / Mutability",
            "Best For"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**HNSW**",
              "Multi-layer navigable graph",
              "**High (~2× raw)** • slow build (`10M ≈ 1+ hr`)",
              "Expensive live inserts (degrades over time)",
              "**Default prod pick** (`O(log n)`, 95%+ recall)"
            ],
            [
              "**IVF**",
              "k-means clusters + `nprobe` centroids",
              "Low RAM • faster build",
              "Easy insert (assign centroid); re-cluster on drift",
              "Tighter RAM / high-dim edge tuning (`nprobe`)"
            ],
            [
              "**LSH**",
              "Random hyperplanes (multi hash tables)",
              "Tunable (more tables = more RAM/recall)",
              "Ultra-fast streaming hashes",
              "Streaming data & **Hamming** distance"
            ],
            [
              "**Annoy** *(Spotify)*",
              "Forest of 10–100 random-split trees (**mmap**)",
              "Shared across procs; **works > RAM**!",
              "**Immutable!** (full rebuild to update)",
              "Static batch catalogs (music/media)"
            ]
          ]
        }
      ]
    },
    {
      "num": "4",
      "short": "Options & Patterns",
      "title": "Database Options (`pgvector` → `Milvus`) & 3 Architecture Patterns",
      "blocks": [
        {
          "type": "table",
          "headers": [
            "Option",
            "Category",
            "Killer Strength",
            "Trade-off / Pick When"
          ],
          "rows": [
            [
              "**pgvector**",
              "Postgres Extension",
              "**ACID + SQL joins** (`WHERE in_stock AND region=X`)",
              "Start here! Millions of vectors; limited middle-ground filtered HNSW"
            ],
            [
              "**Elasticsearch kNN**",
              "Search Extension",
              "Native **BM25 + vector hybrid search** & filtered HNSW walk",
              "Start here if already running ES (ops complexity already paid)"
            ],
            [
              "**Redis Vector Search**",
              "Cache Extension",
              "Real-time ultra-low latency",
              "Simpler index options; RAM cost"
            ],
            [
              "**AWS S3 Vectors**",
              "Object Storage",
              "Store/query vectors directly via S3 API",
              "Low-ops option if already invested in S3"
            ],
            [
              "**Pinecone**",
              "Dedicated (Managed)",
              "Serverless, **40 KB metadata** inverted-idx filtering + filter effort knob",
              "Easiest >100M ops; costlier & less control"
            ],
            [
              "**Qdrant**",
              "Dedicated (OSS Rust)",
              "Particularly strong **filtered search**",
              "Complex metadata-heavy retrieval"
            ],
            [
              "**Weaviate**",
              "Dedicated (OSS)",
              "Good hybrid search + GraphQL API",
              "Balanced self-hosted middle ground"
            ],
            [
              "**Milvus**",
              "Dedicated (OSS)",
              "Built for **billions of vectors**",
              "Heavy distributed multi-node ops"
            ],
            [
              "**Chroma**",
              "Lightweight OSS",
              "Zero-friction RAG/LLM setup",
              "Prototyping / local dev"
            ]
          ]
        },
        {
          "type": "callout",
          "tone": "verdict",
          "title": "Common Interview Scenarios & 3 Patterns (Default to #1!)",
          "text": "**Scenarios:** Semantic search, Recommendations, Reverse image/video search, **RAG Q&A**, Near-duplicate detection, Fraud/anomaly detection. **Pattern 1 (Default):** Separate vector service → returns IDs → fetch full docs from primary DB. **Pattern 2:** Hybrid search (BM25 + vector merged). **Pattern 3:** Two-stage retrieval (top-1,000 ANN → ML reranker)."
        }
      ]
    },
    {
      "num": "5",
      "short": "Gotchas",
      "title": "5 Production Gotchas (Embedding Drift, Soft Deletes & Cold Start)",
      "blocks": [
        {
          "type": "ol",
          "items": [
            "**Not transactional / never source of truth:** Treat the vector DB like Elasticsearch — an **eventually consistent derived index** synced from Postgres/DynamoDB.",
            "**Embedding drift breaks everything:** Upgrading your embedding model makes old vectors incompatible! Store **`model_version`** metadata/APIs and run dual-index rolling rebuilds during migrations.",
            "**Soft deletes bloat HNSW:** Updates = delete + insert (marking vectors deleted without removing bytes). Pair a **hot list / deleted-IDs set** with periodic background/rolling rebuilds.",
            "**Dimensionality bloat (`1536d` isn't always needed):** `128d` or `384d` cuts RAM & compute **4–12×** — don't assume maximum model dimensions automatically pay off.",
            "**Cold start & exact IDs:** New users have zero behavior to embed (need fallback popular/content rankings), and exact lookups (`id = 123`) belong in your primary DB, never vector search!"
          ]
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "What does the 'recall' metric measure in approximate nearest neighbor search? (Hello Interview Quiz #1)",
      "options": [
        "Fraction of true top-K neighbors found",
        "Total memory consumed by the index structure",
        "Percentage of the total database scanned",
        "Average query latency under load"
      ],
      "correct": 0,
      "answer": "**Fraction of true top-K neighbors found.** A recall of `0.95` means ANN returned 95% of the exact brute-force top-K results — trading a tiny accuracy drop for orders-of-magnitude lower latency."
    },
    {
      "type": "open",
      "question": "Explain how **HNSW** finds similar vectors in **`O(log n)`** time — and name its **2 main costs**.",
      "answer": "HNSW builds a **multi-layer graph** (like **skip lists** in high-dim space): Layer 0 holds all vectors densely connected, while sparse upper layers hold \"express lane\" long-range links. Search starts at the top, greedily jumps closer, and drops down layer by layer until a local search at Layer 0. **2 costs:** **~2× raw vector RAM** (graph edges) and **slow index builds / expensive inserts** (`10M` vectors ≈ `1+ hr`)."
    },
    {
      "type": "open",
      "question": "Estimate the raw vector RAM and approximate HNSW RAM for **10 million `1536`-dim `float32` vectors**.",
      "answer": "`1536 × 4 bytes = 6,144 bytes ≈ 6 KB/vector`. `10M × ~6 KB ≈ ~60 GB` raw vectors (more accurately `~61.4 GB` decimal / `~57.2 GiB`). With **HNSW** (~2× overhead for graph edges), budget **`~120 GB+` of RAM** (or lower dims / quantization!)."
    },
    {
      "type": "open",
      "question": "Contrast **post-filtering** vs **pre-filtering** vs **integrated filtering** (Elasticsearch kNN / Pinecone) when only `0.5%` of items are in stock.",
      "answer": "**Post-filtering** grabs top-N (e.g., 50) then filters — fails to return K valid items when only 0.5% match! **Pre-filtering** filters down to 0.5% first — great if tiny subset (brute-force on filtered rows is fast), poor for broad subsets since ANN graph breaks. **Integrated filtering** (ES kNN filter-during-traversal or Pinecone inverted metadata indexes) intersects filters *during* ANN search so you still get K valid hits."
    },
    {
      "type": "open",
      "question": "When should you stick with **`pgvector`** or **`Elasticsearch kNN`** vs. adopting **`Pinecone` / `Milvus` / `Qdrant`**?",
      "answer": "General rule of thumb: **start with extensions (`<~100M` vectors)** — `pgvector` gives ACID transactions + SQL joins, `ES kNN` gives native BM25 + vector hybrid search. Graduate to a **purpose-built vector DB past `~100M` vectors** (or when complex metadata filtering / serverless / billions-scale ops demand it)."
    },
    {
      "type": "twist",
      "question": "A team uses **Pinecone as their sole database** for 20M products, switches from a 384d model to a 1536d model **in place** without tagging versions, runs strict `in_stock = true` **post-filtering** (`top_N = 20`), and deletes 50k items/hour directly inside HNSW. List all 4 breakages and fixes.",
      "answer": "This triggers **non-transactional data loss**, **incompatible embedding drift**, **empty filtered results**, and **tombstone/graph degradation**.",
      "bullets": [
        "**Restore Authoritative DB:** Keep source-of-truth records & exact ID lookups in **Postgres / DynamoDB**; treat vector DB strictly as an **eventually consistent derived index**.",
        "**Version Embeddings & Dual-Index Swap:** Tag every API request & vector with **`embedding_model_version`**, build a **new 1536d index alongside the old 384d one**, backfill all 20M vectors (~120 GB raw + HNSW), then cut over atomically (never mix 384d & 1536d!).",
        "**Fix Post-Filter Starvation:** Use **integrated metadata filtering** (Pinecone / ES kNN filter-during-traversal / Qdrant) so selective `in_stock` predicates still return K results.",
        "**Fix Real-Time Write/Delete Churn:** Route fresh inserts/deletes through a **Hot + Cold index** + deleted-ID blocklist, and run **rolling/partitioned rebuilds** to clear soft-delete tombstones."
      ]
    }
  ]
});
