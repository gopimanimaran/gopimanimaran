window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "meta-zgateway-zippydb",
  "group": "4. In the Wild",
  "navTitle": "Meta ZGateway & ZippyDB",
  "title": "5 Techniques Meta Uses to Scale a Database to Millions of Clients",
  "subtitle": "Production reverse-proxy playbook for ZippyDB (1M+ client hosts): connection pooling, batching, request coalescing, read-through caching with CDC invalidation & admission control.",
  "source": "Hello Interview / Meta Engineering — ZGateway & ZippyDB",
  "patterns": [
    "Load Balancing",
    "Resilience & Faults"
  ],
  "meta": [
    {
      "label": "Scale Context",
      "value": "1M+ internal client hosts → ZippyDB"
    },
    {
      "label": "Read Optimizations",
      "value": "Coalescing + L1 cache + CDC refresh"
    },
    {
      "label": "Write/RPC Guard",
      "value": "Connection pooling + batching"
    },
    {
      "label": "Overload Defense",
      "value": "Bounded priority admission queues"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "5 Techniques",
      "title": "ZGateway Reverse-Proxy Playbook & Interactive Lab",
      "blocks": [
        {
          "type": "widget_zgateway_sim"
        },
        {
          "type": "table",
          "headers": [
            "Technique",
            "Bottleneck Solved",
            "Trade-Off to Call Out"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Connection Pooling**",
              "Idle sockets, auth & TLS churn on DB hosts",
              "Extra proxy hop & pool lifecycle management."
            ],
            [
              "**Batching**",
              "Per-RPC serialization/network overhead",
              "Brief batch wait adds tail latency if unbounded."
            ],
            [
              "**Request Coalescing**",
              "Duplicate in-flight reads for same key",
              "Per-gateway scope; bound waiting memory."
            ],
            [
              "**Read-Through + CDC**",
              "Repeated reads & stampedes (fill lock)",
              "Staleness bounds; CDC signals external writes."
            ],
            [
              "**Admission Control**",
              "Noisy-neighbor spikes saturating DB",
              "Rejects excess; clients must back off."
            ]
          ]
        }
      ]
    },
    {
      "num": "2",
      "short": "Diagram",
      "title": "How Traffic Flows Through ZGateway",
      "blocks": [
        {
          "type": "mermaid",
          "title": "ZGateway Proxy Between Clients and ZippyDB",
          "code": "flowchart LR\n  C[\"1M+ Client Hosts\"] --> ZG[\"ZGateway Proxy\\n(Pool • Batch • Coalesce • L1 • Admit)\"]\n  ZG --> ZDB[(\"ZippyDB Shards\")]\n  ZDB -.->|\"CDC Stream\"| ZG"
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "How does **request coalescing** differ from **batching** in ZGateway?",
      "options": [
        "Batching only works for reads; coalescing only works for writes",
        "Coalescing merges duplicate in-flight reads for the same key into 1 lookup; batching groups distinct keys into 1 RPC",
        "Coalescing bypasses the network",
        "Batching disables caching"
      ],
      "correct": 1,
      "answer": "Coalescing deduplicates identical in-flight work; batching amortizes transport/RPC framing across multiple distinct operations."
    },
    {
      "type": "open",
      "question": "Why use a **CDC stream** for ZGateway cache refresh when direct invalidation is usually preferred?",
      "answer": "Because ZGateway is a shared reverse-proxy layer outside individual writers, so CDC provides an external change signal with bounded staleness."
    },
    {
      "type": "open",
      "question": "What happens if **admission control** rejects excess traffic without client backoff?",
      "answer": "Immediate retries recreate the exact overload spike, starving healthy teams."
    },
    {
      "type": "twist",
      "question": "A single team's cron job bursts 10× reads on ZippyDB during a deploy. Which ZGateway controls protect everyone else?",
      "answer": "Bounded per-use-case admission queues (shedding excess traffic), L1 cache with per-key fill locks, and request coalescing."
    }
  ]
});
