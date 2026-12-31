window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "networking-essentials",
  "group": "1. Foundations",
  "navTitle": "Networking Essentials",
  "title": "Networking Essentials for System Design Interviews",
  "subtitle": "Fiber latency floors, TCP vs. UDP, HTTP/1.1–HTTP/3, REST vs. GraphQL vs. gRPC, SSE vs. WebSockets vs. WebRTC, and DNS/TLS trade-offs.",
  "source": "Hello Interview — Core Concepts",
  "patterns": [
    "Networking & Protocols",
    "Real-Time"
  ],
  "meta": [
    {
      "label": "Speed-of-Light Floor",
      "value": "~200 km/ms one-way fiber (~100 km/ms RTT)"
    },
    {
      "label": "Default External API",
      "value": "HTTPS + REST (JSON) or GraphQL"
    },
    {
      "label": "Default Internal RPC",
      "value": "gRPC (HTTP/2 + Protobuf)"
    },
    {
      "label": "Push / Duplex",
      "value": "SSE (1-way) • WS (duplex) • WebRTC (P2P AV)"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "Latency & Picker",
      "title": "Fiber RTT Estimator & Interactive Protocol Picker",
      "blocks": [
        {
          "type": "widget_rtt"
        },
        {
          "type": "widget_protocol_picker"
        },
        {
          "type": "table",
          "headers": [
            "Protocol",
            "Transport",
            "Best Interview Fit",
            "Main Caveat"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**REST / HTTPS**",
              "TCP + TLS",
              "Public CRUD APIs, caching, tooling",
              "Verbose JSON; chatty without BFF."
            ],
            [
              "**GraphQL**",
              "TCP + TLS",
              "Flexible UI queries, mobile screens",
              "Query depth/N+1 cost; harder HTTP caching."
            ],
            [
              "**gRPC**",
              "HTTP/2 + Protobuf",
              "Internal service-to-service RPC",
              "Not browser-native without Envoy/grpc-web."
            ],
            [
              "**SSE**",
              "HTTP stream",
              "Server-to-client feeds, AI tokens, live logs",
              "Unidirectional; proxies can buffer chunks."
            ],
            [
              "**WebSockets**",
              "TCP upgrade",
              "Chat, multiplayer cursors, trading",
              "Stateful connections complicate LB/draining."
            ],
            [
              "**WebRTC**",
              "UDP + STUN/TURN",
              "Low-latency audio/video calls",
              "NAT traversal & relay bandwidth costs."
            ]
          ]
        }
      ]
    },
    {
      "num": "2",
      "short": "Flow",
      "title": "Connection Setup & Edge Path",
      "blocks": [
        {
          "type": "mermaid",
          "title": "DNS, TLS & Protocol Routing",
          "code": "flowchart LR\n  C[\"Client\"] --> DNS[\"DNS / Anycast Edge\"] --> CDN[\"CDN / L7 Proxy\"] --> API[\"API / RPC Tier\"]"
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "When should you pick **SSE** over **WebSockets**?",
      "options": [
        "When clients stream high-frequency binary inputs to the server",
        "When only the server pushes updates and automatic reconnection matters",
        "When doing peer-to-peer video",
        "When bypassing TLS"
      ],
      "correct": 1,
      "answer": "SSE is simpler over standard HTTP with built-in `Last-Event-ID` reconnects when client-to-server traffic is just normal requests."
    },
    {
      "type": "twist",
      "question": "A cross-ocean API call shows 240 ms p99 even with a fast DB. What is the first thing you check?",
      "answer": "Fiber RTT floor, un-reused TCP/TLS handshakes, DNS TTL misses, and serializing multiple round trips instead of batching."
    }
  ]
});
