window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "api-design",
  "group": "1. Foundations",
  "navTitle": "API Design",
  "title": "API Design Fundamentals",
  "subtitle": "Resource modeling, pagination (cursor vs. offset), idempotency keys, rate-limit headers, versioning, and error contracts.",
  "source": "Hello Interview — Core Concepts",
  "patterns": [
    "Networking & Protocols",
    "Resilience & Faults"
  ],
  "meta": [
    {
      "label": "Pagination Default",
      "value": "Cursor / keyset for feeds & streams"
    },
    {
      "label": "Mutation Safety",
      "value": "Idempotency-Key on retries"
    },
    {
      "label": "Throttling Signal",
      "value": "429 + Retry-After"
    },
    {
      "label": "Contracts",
      "value": "Explicit status codes & schemas"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "Patterns",
      "title": "Core API Contracts for Interviews",
      "blocks": [
        {
          "type": "ul",
          "items": [
            "**Cursor vs. offset pagination:** Offset (`LIMIT/OFFSET`) skips rows poorly and duplicates/drops items under concurrent inserts; cursor pagination (`after=<opaque_id>`) stays stable.",
            "**Idempotency keys:** Payments, bookings, and order submits accept an `Idempotency-Key` header so client retries after timeouts never double-charge.",
            "**Error & retry semantics:** Separate `4xx` (client fix, do not retry blindly) from `429` (back off with jitter) and `5xx` (bounded retry with timeout budget)."
          ]
        },
        {
          "type": "code",
          "title": "Idempotent Order Submit",
          "lang": "http",
          "code": "POST /v1/orders HTTP/1.1\nIdempotency-Key: ord-9f8c2a1b\nContent-Type: application/json\n\n{\"itemId\":\"sku-42\",\"qty\":1}"
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "Why is **cursor pagination** preferred over `OFFSET` for live feeds?",
      "options": [
        "It requires no database indexes",
        "It avoids row drift/duplicates when new items arrive and stays O(log N)",
        "It works only with XML",
        "It removes auth checks"
      ],
      "correct": 1,
      "answer": "Keyset/cursor pagination anchors on the last seen item rather than shifting row counts."
    },
    {
      "type": "twist",
      "question": "A mobile client retries `POST /payments` after a 504 gateway timeout. How do you guarantee safety?",
      "answer": "Persist an idempotency record keyed by `(client/tenant, Idempotency-Key)` with request-hash validation and atomic state transitions."
    }
  ]
});
