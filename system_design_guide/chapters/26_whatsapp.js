window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "whatsapp",
  "group": "3. Problem Breakdowns",
  "navTitle": "WhatsApp (Messaging)",
  "title": "Design a Messaging App Like WhatsApp",
  "subtitle": "Real-time chat at billion-user scale: TLS WebSockets behind L4 load balancers, per-client 30-day offline Inbox + ACKs, presigned media uploads, Redis Pub/Sub vs ZooKeeper routing, heartbeats, ordering & last-seen.",
  "source": "Hello Interview — Design WhatsApp (from NotebookLM)",
  "patterns": [
    "Real-Time",
    "Streams",
    "Resilience & Faults"
  ],
  "meta": [
    {
      "label": "Scale Estimate",
      "value": "200M DAU • ~40K msg/s (~100K w/ groups)"
    },
    {
      "label": "Latency Target",
      "value": "< 500 ms delivery • 30-day offline Inbox"
    },
    {
      "label": "Transport",
      "value": "TLS WebSockets + L4 Load Balancer"
    },
    {
      "label": "Core Stack",
      "value": "DynamoDB • Redis Pub/Sub • Presigned Blob"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "Requirements",
      "title": "Requirements, Entities, Socket Commands & Inbox Lab",
      "blocks": [
        {
          "type": "two_col",
          "blocks": [
            {
              "type": "callout",
              "tone": "verdict",
              "title": "Functional Requirements (Core vs. Out of Scope)",
              "items": [
                "**1.** Group chats up to **100 participants**.",
                "**2.** Send / receive real-time messages.",
                "**3.** Deliver offline messages up to **30 days**.",
                "**4.** Send / receive media attachments.",
                "*Below the line:* Audio/video calls, business APIs, registration/profile management."
              ]
            },
            {
              "type": "callout",
              "tone": "info",
              "title": "Non-Functional Requirements",
              "items": [
                "**Low latency:** `< 500 ms` delivery to online users.",
                "**Guaranteed delivery:** Client ACKs + durable Inbox.",
                "**Minimal retention & resilience:** Expire server copies via TTL; survive node failures."
              ]
            }
          ]
        },
        {
          "type": "p",
          "text": "**Core Entities:** `Users`, `Chats` (2–100 participants), `Messages`, and `Clients` (multi-device sessions per user)."
        },
        {
          "type": "code",
          "title": "Bi-Directional WebSocket Commands (With Explicit ACKs!)",
          "lang": "json",
          "code": "// Client -> Server: createChat, sendMessage, modifyChatParticipants, getAttachmentTarget, ack\n// Server -> Client: chatUpdate, newMessage, updateLastSeen (each expects ack to clear Inbox)"
        },
        {
          "type": "widget_wa_sim"
        }
      ]
    },
    {
      "num": "2",
      "short": "HLD & Media",
      "title": "Architecture, Offline Inbox & Presigned Attachments",
      "blocks": [
        {
          "type": "mermaid",
          "title": "WhatsApp Messaging Architecture (L4 LB + Chat Servers + Inbox + Pub/Sub)",
          "code": "flowchart TD\n  C1[\"Sender Client\"] -->|\"TLS WebSocket\"| L4[\"L4 Load Balancer\"]\n  L4 --> CS[\"Chat Servers\"]\n  CS --> DDB[(\"DynamoDB\\nMessages • Per-Client Inbox • Clients\")]\n  CS -->|\"PUBLISH userId\"| PS[(\"Redis Pub/Sub\")]\n  PS --> CS2[\"Recipient Chat Server\"] --> C2[\"Recipient Devices\"]\n  C1 -.->|\"Presigned URL\"| Blob[(\"Blob Storage\")]"
        },
        {
          "type": "ul",
          "items": [
            "**L4 over L7:** WebSockets don't need path/header HTTP routing per frame — an L4 load balancer is simpler and faster.",
            "**Inbox + ACK flow:** Persist to `Messages`, write per-client `Inbox` rows (TTL up to 30 days), push over WS, and delete only after client `ack`.",
            "**Media:** Upload/download directly via **presigned blob URLs**; pass opaque attachment IDs/URLs inside messages."
          ]
        }
      ]
    },
    {
      "num": "3",
      "short": "Deep Dives",
      "title": "Scaling, Multi-Device Sync, Heartbeats, Ordering & Last Seen",
      "blocks": [
        {
          "type": "stepper",
          "stages": [
            {
              "stage": "Routing",
              "title": "Redis Pub/Sub vs. ZooKeeper User Pinning",
              "change": "Avoid a Kafka topic per user! Use **Redis Pub/Sub** keyed by `userId` (note: at-most-once) or pin users to Chat Servers via consistent hashing in **ZooKeeper/etcd**.",
              "solved": "Horizontal fan-out across connected chat nodes.",
              "tradeoff": "Pub/Sub can drop messages on transient misses — Inbox drain on connect is the safety net.",
              "why": "Keep user-to-client mappings bounded (e.g., 3 clients).",
              "mermaid": "flowchart LR\n  CS1[\"Chat Svc\"] -->|\"userId\"| RP[(\"Pub/Sub\")] --> CS2[\"Owner Svc\"]"
            },
            {
              "stage": "Liveness",
              "title": "App Heartbeats + ACK Retries + Sequence IDs",
              "change": "Ping/pong every 10–30s (5s timeout), retry un-ACKed pushes, and attach sequence numbers/timestamps for ordering & gap detection.",
              "solved": "Detects silently dead sockets much faster than TCP keepalives.",
              "tradeoff": "Atomic counters (`INCR`) add coordination overhead.",
              "why": "Combine heartbeats with periodic catch-up polling.",
              "mermaid": "flowchart LR\n  S[\"Server\"] -->|\"Ping 10-30s\"| C[\"Client\"] -->|\"Pong <5s\"| S"
            },
            {
              "stage": "Presence",
              "title": "Parallel Last-Seen Lookup + Live Online Check",
              "change": "Query `LastSeen` DB and fan out `getLastSeen` via Pub/Sub to target's active server; merge `ONLINE` vs last disconnect timestamp client-side.",
              "solved": "Accurate green dot without losing offline timestamps.",
              "why": "Standard Staff+ presence pattern.",
              "mermaid": "flowchart LR\n  Q[\"getLastSeen\"] --> DB[(\"LastSeen\")] & PS[\"Pub/Sub (ONLINE?)\"]"
            }
          ]
        },
        {
          "type": "table",
          "headers": [
            "Level",
            "Depth",
            "Bar to Pass WhatsApp"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Mid-Level (E4)**",
              "80/20",
              "WS commands, Inbox for offline delivery, ACK cleanup, presigned media."
            ],
            [
              "**Senior (E5)**",
              "60/40",
              "Multi-client Inbox, Pub/Sub vs. ZooKeeper pinning, heartbeats & retries."
            ],
            [
              "**Staff+**",
              "40/60",
              "Ordering/gap recovery, Redis-failure consolidation, parallel last-seen."
            ]
          ]
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "Why is a **per-client Inbox** required instead of a single **per-user Inbox** in WhatsApp?",
      "options": [
        "DynamoDB forbids user IDs as partition keys",
        "Users have multiple devices — ACKing on a phone must not delete undelivered messages for an offline laptop",
        "WebSockets cannot carry message IDs",
        "Group chats require separate databases per device"
      ],
      "correct": 1,
      "answer": "Tracking undelivered messages **per client** (e.g., up to 3 devices) ensures each device drains and ACKs independently."
    },
    {
      "type": "open",
      "question": "Why are **application-level heartbeats** better than relying on TCP keepalives for dead WebSockets?",
      "answer": "TCP keepalives take minutes to surface severed connections; ping/pong heartbeats (every 10–30s with a ~5s timeout) detect dead sockets quickly."
    },
    {
      "type": "open",
      "question": "Why is **one Kafka topic per user** an anti-pattern for WhatsApp?",
      "answer": "Hundreds of millions or billions of dynamic per-user topics overwhelm broker metadata, partitions, and consumer subscriptions."
    },
    {
      "type": "open",
      "question": "How do you prevent losing **offline media** and avoid proxying large files through Chat Servers?",
      "answer": "Use **presigned blob URLs** for direct client uploads/downloads and pass opaque attachment references inside messages."
    },
    {
      "type": "open",
      "question": "How does **last-seen** merge stored history and live presence?",
      "answer": "Read `LastSeen` storage while checking the target's connected server via Pub/Sub; if an `ONLINE` reply arrives, show online, else show the last disconnect time."
    },
    {
      "type": "twist",
      "question": "A user's laptop wakes after 2 days while Redis Pub/Sub hiccups — how do you avoid lost or scrambled messages?",
      "answer": "Drain durable per-client `Inbox` entries on reconnect, require explicit `ack` before deletion, and deduplicate/order using message IDs & sequence numbers."
    }
  ]
});
