window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "web-crawler",
  "group": "3. Problem Breakdowns",
  "navTitle": "Web Crawler",
  "title": "Design a Web Crawler",
  "subtitle": "Large-scale traversal: 10B pages in <5 days, pipelined fetch/extract stages, robots.txt & Redis NX per-domain politeness with SQS ChangeMessageVisibility, DNS caching, deduplication & depth caps.",
  "source": "Hello Interview — Design a Web Crawler (from NotebookLM)",
  "patterns": [
    "Async Jobs",
    "Resilience & Faults"
  ],
  "meta": [
    {
      "label": "Scale Target",
      "value": "10B pages in < 5 days (~3.75K/s @ 30% util)"
    },
    {
      "label": "Politeness",
      "value": "robots.txt + ~1 req/s per domain (Redis NX)"
    },
    {
      "label": "Storage",
      "value": "Frontier queue + S3 HTML/text + Metadata DB"
    },
    {
      "label": "Trap Defense",
      "value": "Max hop depth (15–20) + URL/content dedup"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "Requirements & Lab",
      "title": "Requirements, Pipeline Flow & Politeness Lab",
      "blocks": [
        {
          "type": "two_col",
          "blocks": [
            {
              "type": "callout",
              "tone": "verdict",
              "title": "Core Requirements",
              "items": [
                "**Input / Output:** Seed URLs → extracted text / indexed content.",
                "**Scale & Speed:** **10B pages** in **< 5 days**.",
                "**Fault tolerance & politeness:** Resume cleanly; honor `robots.txt` and per-domain rate limits."
              ]
            },
            {
              "type": "callout",
              "tone": "trap",
              "title": "Watch Out for DNS & Traps",
              "items": [
                "DNS lookups can dominate thread time at scale — **cache DNS** and rotate providers.",
                "Cap **link-hop depth** (15–20) to escape infinite crawler traps."
              ]
            }
          ]
        },
        {
          "type": "widget_wc_sim"
        }
      ]
    },
    {
      "num": "2",
      "short": "HLD & Stages",
      "title": "Pipelined Architecture: Fetch, Parse, Dedupe & Defer",
      "blocks": [
        {
          "type": "mermaid",
          "title": "Web Crawler Pipeline (Frontier → Politeness/DNS → Fetch → S3/Extract)",
          "code": "flowchart TD\n  FQ[[\"Frontier Queue (SQS/Kafka)\"]] --> RL[\"Domain Rate/Lock\\n(Redis NX + robots.txt)\"]\n  RL -->|\"Defer: ChangeMessageVisibility\"| FQ\n  RL --> DNS[\"DNS Cache + Resolvers\"] --> F[\"URL Fetcher\"]\n  F --> S3[(\"S3 Raw HTML / Text\")]\n  F --> EX[\"Text & Link Extractor\"]\n  EX --> DD[\"URL & Content Dedupe\\n(DB Index / Bloom)\"] --> FQ"
        },
        {
          "type": "table",
          "headers": [
            "Concern",
            "Mechanism",
            "Interview Nuance"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Crawl-delay deferral**",
              "Redis `SET NX` lock + SQS `ChangeMessageVisibility`",
              "`DelaySeconds` only works on *new* sends, not in-flight messages."
            ],
            [
              "**Deduplication**",
              "URL check first + content hash after fetch",
              "DB index is practical; Bloom filters have false positives."
            ],
            [
              "**Updates / Priority**",
              "Separate queues or URL scheduler",
              "Re-crawls & JS rendering are common follow-ups."
            ]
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
            "Bar to Pass Web Crawler"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Mid-Level**",
              "80/20",
              "Frontier, DNS, fetcher, parser, S3 storage, basic politeness."
            ],
            [
              "**Senior / Staff+**",
              "40–60% depth",
              "Pipelined retries, `ChangeMessageVisibility`, DNS scaling, dedup & depth caps."
            ]
          ]
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "A crawler worker crashes mid-fetch on an in-flight SQS URL. How does the queue recover it?",
      "options": [
        "Visibility timeout re-exposes the unacknowledged message to another worker",
        "TCP keepalive replays the HTTP response",
        "S3 lifecycle rules recreate the frontier",
        "DNS TTL rolls back the offset"
      ],
      "correct": 0,
      "answer": "**Visibility timeout** re-exposes un-ACKed messages so another worker retries the fetch."
    },
    {
      "type": "open",
      "question": "Why use **`ChangeMessageVisibility`** instead of `DelaySeconds` to honor `Crawl-delay` on an already-pulled URL?",
      "answer": "`DelaySeconds` only delays initial message visibility; in-flight messages require extending visibility timeout (paired with a Redis lock across parallel workers)."
    },
    {
      "type": "open",
      "question": "Why isn't **URL-level deduplication** enough on its own?",
      "answer": "Distinct URLs (`http://example.com` vs `https://www.example.com` or mirrors) can serve identical HTML; content hashing catches duplicates post-fetch."
    },
    {
      "type": "open",
      "question": "How do you achieve thousands of pages/sec while capping **1 req/sec per domain**?",
      "answer": "Crawl millions of distinct domains concurrently across wide worker pools so per-domain limits never throttle aggregate throughput."
    },
    {
      "type": "open",
      "question": "How do you stop **crawler traps** (infinite calendars/links)?",
      "answer": "Track hop depth from seed URLs in metadata and stop expanding branches past a max depth (e.g., 15–20)."
    },
    {
      "type": "twist",
      "question": "Two workers race on `example.com` and violate `Crawl-delay: 10`. Fix the race.",
      "answer": "Acquire an atomic per-domain Redis `NX` lock with TTL matching `Crawl-delay` before fetching; if locked, defer via `ChangeMessageVisibility`."
    }
  ]
});
