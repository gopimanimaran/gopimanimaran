window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "slack-job-queue",
  "group": "4. In the Wild",
  "navTitle": "Slack Kafka + Redis Queue",
  "title": "How Slack Put Kafka in Front of Its Redis Job Queue",
  "subtitle": "Separating burst buffering from dispatch: why putting backlog, dedup, and in-flight state in one RAM pool caused lockups, and how Kafka disk buffering + throttled relay fixed it.",
  "source": "Hello Interview / Slack Engineering — Job Queue",
  "patterns": [
    "Streams",
    "Async Jobs",
    "Resilience & Faults"
  ],
  "meta": [
    {
      "label": "Failure Mode",
      "value": "RAM-bound burst lockup"
    },
    {
      "label": "Burst Layer",
      "value": "Kafka (durable disk backlog)"
    },
    {
      "label": "Dispatch Layer",
      "value": "Redis (short-term drain & dedup)"
    },
    {
      "label": "Gotcha",
      "value": "Cross-runtime JSON/encoding parity"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "Burst Lab",
      "title": "RAM-Only Queue vs. Kafka + Redis Split",
      "blocks": [
        {
          "type": "widget_slack_sim"
        },
        {
          "type": "mermaid",
          "title": "Slack Durable Buffer + Fast Dispatch",
          "code": "flowchart LR\n  APP[\"App\"] --> K[[\"Kafka (Disk Backlog)\"]] --> REL[\"Relay / Throttler\"] --> R[(\"Redis (Dispatch & Dedup)\")] --> W[\"Workers\"]"
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "Why did Slack place **Kafka in front of Redis** for its job queue?",
      "options": [
        "Kafka is faster than memory for single-item lookups",
        "To decouple durable disk-backed burst buffering from Redis's bounded RAM dispatch workspace",
        "Redis cannot run worker consumers",
        "To eliminate retries"
      ],
      "correct": 1,
      "answer": "Letting backlog, dedup, and in-flight state share one RAM pool caused lockups during spikes; Kafka absorbs bursts on disk."
    },
    {
      "type": "twist",
      "question": "A relay service decodes and re-encodes jobs across two languages with different escaping rules. What risk arises?",
      "answer": "Job identifiers or payload bytes can diverge across runtimes, breaking deduplication or parsing."
    }
  ]
});
