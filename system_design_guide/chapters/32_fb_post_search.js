window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "fb-post-search",
  "group": "3. Problem Breakdowns",
  "navTitle": "FB Post Search",
  "title": "Design Facebook's Post Search",
  "subtitle": "Keyword search at scale: <500ms median queries, <1m freshness for new posts, Kafka-buffered tokenization, sharded inverted indexes, dual recency/like indexes, two-stage re-ranking & bounded posting lists.",
  "source": "Hello Interview — Design FB Post Search (from NotebookLM)",
  "patterns": [
    "Streams",
    "Load Balancing",
    "Resilience & Faults"
  ],
  "meta": [
    {
      "label": "Query SLA",
      "value": "< 500 ms median • < 1 min new-post lag"
    },
    {
      "label": "Write Pipeline",
      "value": "Kafka → Tokenizer → Sharded Inverted Index"
    },
    {
      "label": "Ranking",
      "value": "Dual indexes + Two-stage 2×N re-rank"
    },
    {
      "label": "Storage Guard",
      "value": "Cap posting lists (1k–10k) / tiered layers"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "Requirements & Lab",
      "title": "Requirements, Scope Trade-Offs & Ranking Lab",
      "blocks": [
        {
          "type": "two_col",
          "blocks": [
            {
              "type": "callout",
              "tone": "verdict",
              "title": "Core Requirements",
              "items": [
                "**1.** Create and like posts.",
                "**2.** Search posts by keyword.",
                "**3.** Sort results by **recency** or **like count**."
              ]
            },
            {
              "type": "callout",
              "tone": "info",
              "title": "Below the Line (Simplifies Caching!)",
              "items": [
                "Personalization, privacy ACLs, fuzzy matching, media search, and live-streamed search UI updates."
              ]
            }
          ]
        },
        {
          "type": "widget_postsearch_sim"
        }
      ]
    },
    {
      "num": "2",
      "short": "Architecture",
      "title": "Ingestion, Sharded Inverted Indexes & Two-Stage Ranking",
      "blocks": [
        {
          "type": "mermaid",
          "title": "FB Post Search Architecture (Kafka Tokenization + Sharded Index + Two-Stage Rank)",
          "code": "flowchart TD\n  P[\"Post / Like Event\"] --> K[[\"Kafka Stream\"]] --> ING[\"Tokenizer / Ingestion\"]\n  ING --> IDX[(\"Sharded Inverted Index\\n(Recency & Approx Likes)\")]\n  Q[\"Search Query\"] --> SS[\"Search Service\"]\n  SS --> IDX\n  SS -->|\"Top 2xN fresh counts\"| LS[\"Like / Post Service\"] --> SS"
        },
        {
          "type": "ul",
          "items": [
            "**Why not request-time sort:** Common terms match tens of millions of posts — sorting at query time blows latency.",
            "**Two-stage ranking:** Fetch `2×N` candidates using index/approx scores, then hydrate fresh like counts from the Like Service to rank accurately.",
            "**Storage control:** Shard indexes by keyword, cap per-term posting lists (e.g., 1k–10k), and beware sparse bigram explosion."
          ]
        }
      ]
    },
    {
      "num": "3",
      "short": "Level Bar",
      "title": "Level Expectations (Mid → Staff+)",
      "blocks": [
        {
          "type": "table",
          "headers": [
            "Level",
            "Depth",
            "Bar to Pass FB Post Search"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Mid-Level**",
              "80/20",
              "Inverted index, tokenization, basic recency/like sorting."
            ],
            [
              "**Senior / Staff+**",
              "40–60% depth",
              "Kafka ingestion bursts, **two-stage re-ranking**, posting-list caps & tiered storage."
            ]
          ]
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "Why is **two-stage ranking** (fetch `2×N` from index, then hydrate fresh like counts) popular for FB Post Search?",
      "options": [
        "It eliminates the need for an inverted index",
        "It avoids updating every keyword index on every like while still returning exact fresh order for top results",
        "It removes the need for Kafka",
        "It encrypts post IDs automatically"
      ],
      "correct": 1,
      "answer": "Approx/stale index order filters candidates quickly; re-ranking top `2×N` against fresh counts gives accurate results with far fewer write fan-outs."
    },
    {
      "type": "open",
      "question": "Why is **request-time sorting** a trap for popular keywords?",
      "answer": "Millions of matching post IDs cause huge payloads and fan-out lookups that break `<500 ms` latency."
    },
    {
      "type": "open",
      "question": "What is the trade-off of indexing **bigrams** for phrase queries?",
      "answer": "Bigrams multiply indexed keys dramatically (100M+ sparse entries), so teams cap them or fall back to posting-list intersection."
    },
    {
      "type": "open",
      "question": "How do you absorb spikes when one post triggers hundreds of keyword writes?",
      "answer": "Buffer in **Kafka**, scale tokenizer workers horizontally, and shard indexes by keyword."
    },
    {
      "type": "open",
      "question": "How do you keep index memory bounded at billion-post scale?",
      "answer": "Cap posting lists per term (e.g., 1k–10k) and tier hot recent data from older/cold layers."
    },
    {
      "type": "twist",
      "question": "A viral post receives 500k likes/minute and saturates your keyword-sharded like index. Fix it.",
      "answer": "Stop mutating every keyword index per like; store approx/bucketed scores in the index and fetch exact counts on the top `2×N` candidates at query time."
    }
  ]
});
