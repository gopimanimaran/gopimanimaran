window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "leetcode",
  "group": "3. Problem Breakdowns",
  "navTitle": "LeetCode (Code Runner)",
  "title": "Design a Coding Platform Like LeetCode",
  "subtitle": "Untrusted code execution: why warmed Docker containers beat API-server execution and serverless cold starts, seccomp/network/FS hardening, async job queues, GET /check/:id polling & Redis ZSET leaderboards.",
  "source": "Hello Interview — Design LeetCode (from NotebookLM)",
  "patterns": [
    "Async Jobs",
    "Resilience & Faults"
  ],
  "meta": [
    {
      "label": "Execution Model",
      "value": "Async Queue + Warmed Container Pool"
    },
    {
      "label": "Hardening",
      "value": "RO FS • CPU/RAM caps • 5s timeout • Seccomp"
    },
    {
      "label": "Result Delivery",
      "value": "GET /check/:id polling (~1s)"
    },
    {
      "label": "Leaderboard",
      "value": "Redis Sorted Set (ZSET) + ~5s poll"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "Requirements & APIs",
      "title": "Requirements, Sandbox Lab & Submission Flow",
      "blocks": [
        {
          "type": "two_col",
          "blocks": [
            {
              "type": "callout",
              "tone": "verdict",
              "title": "Core Focus",
              "items": [
                "**1.** Browse & view coding problems.",
                "**2.** Submit solutions against test cases with fast feedback.",
                "**3.** Contest leaderboards & peak reliability."
              ]
            },
            {
              "type": "callout",
              "tone": "security",
              "title": "Non-Negotiable Isolation",
              "items": [
                "**Never** run untrusted submissions on API servers.",
                "Enforce **CPU/memory bounds**, **explicit timeouts** (~5s), **no egress network**, **read-only FS**, and **seccomp** syscall filters."
              ]
            }
          ]
        },
        {
          "type": "code",
          "title": "Async Submission & Polling API",
          "lang": "http",
          "code": "POST /submissions          Body: { problemId, language, code } -> { submissionId }\nGET  /check/:submissionId  -> { status: \"processing\" | \"done\", verdict, stdout }"
        },
        {
          "type": "widget_lc_sim"
        }
      ]
    },
    {
      "num": "2",
      "short": "HLD & Queue",
      "title": "Architecture: Container Pool vs. Serverless & Leaderboard",
      "blocks": [
        {
          "type": "mermaid",
          "title": "LeetCode Architecture (Queue + Hardened Runners + Redis ZSET)",
          "code": "flowchart TD\n  C[\"Client\"] -->|\"POST /submissions\"| API[\"API Server\"] --> Q[[\"Submission Queue\"]]\n  Q --> W[\"Runner Worker\"] -->|\"exec (RO • no net • seccomp)\"| D[\"Docker Pool\"]\n  W --> DB[(\"Submissions DB\")]\n  W --> Z[(\"Redis ZSET Leaderboard\")]\n  C -.->|\"Poll ~1s: GET /check/:id\"| API"
        },
        {
          "type": "table",
          "headers": [
            "Runtime Option",
            "Strengths",
            "Trade-offs"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Warmed Docker Pool**",
              "Fast reuse, predictable latency, fine seccomp/FS controls",
              "Shared host kernel requires strict hardening."
            ],
            [
              "**Serverless Functions**",
              "Elastic burst scaling, strong isolation",
              "Cold starts & tighter runtime limits."
            ],
            [
              "**API Server Exec**",
              "Zero extra infra",
              "Catastrophic security & stability risk — avoid."
            ]
          ]
        }
      ]
    },
    {
      "num": "3",
      "short": "Level Bar",
      "title": "Contest Scaling & Level Expectations (IC4 → IC5+)",
      "blocks": [
        {
          "type": "ul",
          "items": [
            "**Why queue even at moderate volume:** Decouples bursts, enables **retries on container crashes**, and pairs cleanly with `GET /check/:id` polling.",
            "**Leaderboard:** Redis `ZSET` scores top rankings with `~5s` client polling (no WebSocket needed)."
          ]
        },
        {
          "type": "table",
          "headers": [
            "Level",
            "Depth",
            "Bar to Pass LeetCode"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Mid-Level (IC4)**",
              "80/20",
              "APIs, data model, container/VM/serverless isolation."
            ],
            [
              "**Senior (IC5+)**",
              "60/40",
              "Seccomp/network/FS hardening, test-case harness, queue retries & ZSET board."
            ]
          ]
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "Why does LeetCode typically use **async queue + `GET /check/:id` polling** instead of holding the `POST /submissions` HTTP request open?",
      "options": [
        "HTTP POST cannot carry source code",
        "Test-case execution takes seconds — async jobs avoid timeouts, buffer spikes, and allow worker retries",
        "Browsers block responses longer than 200ms",
        "Databases reject writes from worker processes"
      ],
      "correct": 1,
      "answer": "Long-running test execution fits the **long-running tasks** pattern: return `submissionId`, process in a queue, and poll `GET /check/:id`."
    },
    {
      "type": "open",
      "question": "List **four** container hardening controls for untrusted code runners.",
      "answer": "Read-only code mount (ephemeral scratch dir), CPU & memory limits, hard execution timeout (e.g., 5s), disabled network access, and seccomp syscall restrictions."
    },
    {
      "type": "open",
      "question": "Why prefer **warmed containers** over serverless if contest traffic is steady?",
      "answer": "Avoids cold-start latency spikes while keeping language toolchains cached in memory."
    },
    {
      "type": "open",
      "question": "How do you build a contest **leaderboard** without over-engineering WebSockets?",
      "answer": "Update a **Redis Sorted Set (`ZSET`)** on grading and let clients poll top pages every ~5s."
    },
    {
      "type": "open",
      "question": "What happens if a runner container crashes mid-evaluation?",
      "answer": "The queue un-acks or retries the job on another healthy worker, writing final status once verified."
    },
    {
      "type": "twist",
      "question": "A submission triggers a fork bomb + outbound port scan on an unhardened worker. What fails and how do you lock it down?",
      "answer": "Enforce PID/memory/CPU limits, drop container networking (VPC/egress rules), mount code read-only, and apply seccomp."
    }
  ]
});
