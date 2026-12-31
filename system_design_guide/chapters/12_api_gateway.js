window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "api-gateway",
  "group": "2. Key Technologies",
  "navTitle": "API Gateway",
  "title": "API Gateway Deep Dive for System Design Interviews",
  "subtitle": "Single front-door for microservices: 6-step request trace (validation, middleware, routing, gRPC translation, transform, optional caching), scaling, managed vs OSS options & 30-second pacing rule.",
  "source": "Hello Interview — API Gateway Deep Dive (from NotebookLM)",
  "patterns": [
    "Networking & Protocols",
    "Load Balancing",
    "Resilience & Faults"
  ],
  "meta": [
    {
      "label": "Primary Function",
      "value": "Request Routing (NOT just middleware!)"
    },
    {
      "label": "Interview Budget",
      "value": "~30 seconds (draw 1 box, move on!)"
    },
    {
      "label": "Use When",
      "value": "Microservices (skip for simple monoliths)"
    },
    {
      "label": "Scaling Model",
      "value": "Stateless horizontal + GeoDNS regions"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "TL;DR",
      "title": "TL;DR & Interactive 6-Stage Request Pipeline",
      "blocks": [
        {
          "type": "ul",
          "items": [
            "**Hotel front desk (or traffic police):** Single entry point separating your external API surface from internal microservices so clients never track individual service hosts or ports.",
            "**Don't forget its #1 job:** Candidates routinely list JWT auth and rate limiting while forgetting the core reason gateways exist — **request routing**!",
            "**Keep it thin & stateless:** Because gateways hold no session state, you scale horizontally behind a load balancer and replicate globally across regions using **GeoDNS**.",
            "**The 30-second interview rule:** Far more candidates lose points spending *too much* time here than too little. Say: *\"I'll add an API Gateway to handle routing and basic middleware\"* — then move straight to the hard problems."
          ]
        },
        {
          "type": "kpis",
          "items": [
            {
              "value": "~30 sec",
              "label": "Recommended interview time on API Gateway"
            },
            {
              "value": "6 Stages",
              "label": "Validate → Middleware → Route → Call → Transform → Cache"
            },
            {
              "value": "Top 3 MW",
              "label": "Auth (JWT) • Rate Limiting • IP Allow/Denylist"
            },
            {
              "value": "2 LB Layers",
              "label": "Client→GW (ELB/NGINX) • GW→Service"
            }
          ]
        },
        {
          "type": "widget_apigw_sim"
        }
      ]
    },
    {
      "num": "2",
      "short": "Evolution",
      "title": "Basics-to-Advanced Evolution (Direct Microservices → Global Gateway)",
      "blocks": [
        {
          "type": "p",
          "text": "See why teams introduce an API Gateway as a monolith splits into microservices — and how entry points evolve at global scale. Click **V1 → V4** or toggle **Raw Table**."
        },
        {
          "type": "stepper",
          "stages": [
            {
              "stage": "V1 Naive",
              "title": "Clients Talk Directly to Every Microservice",
              "change": "Mobile/web clients call `user-service:8080`, `order-service:8081`, and `payment-service:8082` directly. Each service re-implements JWT checks, rate limiting, CORS, and TLS.",
              "solved": "No extra network hop or gateway component to operate.",
              "tradeoff": "Clients are tightly coupled to internal topology; duplicated auth/rate-limit logic drifts across services; malformed requests hammer backend pods.",
              "why": "Acceptable ONLY for a simple single-service monolith — breaks quickly once microservices multiply.",
              "mermaid": "flowchart LR\n  C[\"Mobile / Web\"] --> U[\"user-service:8080\\n(Auth + RL duplicated)\"]\n  C --> O[\"order-service:8081\\n(Auth + RL duplicated)\"]\n  C --> P[\"payment-service:8082\\n(Auth + RL duplicated)\"]"
            },
            {
              "stage": "V2 Single Gateway",
              "title": "Centralized API Gateway (Routing + Middleware)",
              "change": "Places one gateway in front mapping `/users/*`, `/orders/*`, and `/payments/*` to internal services while centralizing validation, JWT auth, rate limiting (`429`), TLS termination, and IP allow/denylists.",
              "solved": "Decouples clients from internal services, rejects bad JSON early, and enforces consistent cross-cutting security in one place.",
              "tradeoff": "Single gateway instance is a **SPOF** and throughput bottleneck; adds 1 small network hop.",
              "why": "Most gateway value comes from routing + these top 3 middleware tasks.",
              "mermaid": "flowchart LR\n  C[\"Clients\"] --> GW[\"1 API Gateway\\n(SPOF!)\"]\n  GW -->|\"/users/*\"| U[\"user-service:8080\"]\n  GW -->|\"/orders/*\"| O[\"order-service:8081\"]\n  GW -->|\"/payments/*\"| P[\"payment-service:8082\"]"
            },
            {
              "stage": "V3 HA + Transform",
              "title": "Stateless Horizontal Fleet + LB + Protocol Translation + Cache",
              "change": "Runs multiple stateless gateway instances behind a **client-to-gateway LB** (AWS ELB / NGINX). Gateway handles **GW-to-service LB**, optional **REST ↔ gRPC** translation, and caches non-user-specific responses in memory or Redis.",
              "solved": "Removes SPOF, scales linearly with traffic, keeps internal RPCs fast/binary while serving clean JSON externally, and absorbs hot public reads.",
              "tradeoff": "Two LB tiers to monitor (abstracted as 1 box in interviews); **never cache user-specific responses** by URL alone or you leak data!",
              "why": "Only use HTTP ↔ gRPC translation when internal efficiency clearly justifies the extra mapping layer.",
              "mermaid": "flowchart LR\n  C[\"Clients\"] --> LB[\"Client->GW LB\\n(ELB / NGINX)\"]\n  LB --> G1[\"GW Instance 1\"]\n  LB --> G2[\"GW Instance 2\"]\n  G1 <--> R[\"Redis (Public Cache)\"]\n  G1 -->|\"gRPC\"| S[\"Backend Fleet\"]"
            },
            {
              "stage": "V4 Global Edge",
              "title": "Multi-Region Gateways + GeoDNS + Config Sync",
              "change": "Deploys regional API Gateway fleets closer to users worldwide (similar to CDN edge PoPs), routes via **GeoDNS**, and synchronizes routing tables & rate-limit policies across all regions.",
              "solved": "Cuts TLS handshake & validation RTT for distant continents and isolates regional outages.",
              "tradeoff": "Cross-region config sync lag (inconsistent rules briefly during rollout) and higher multi-region operational cost.",
              "why": "Matches the regional partitioning pattern covered in Networking Essentials.",
              "mermaid": "flowchart TD\n  Geo[\"GeoDNS Router\"] --> US[\"US Region Gateways\\n(Synced Policies)\"]\n  Geo --> EU[\"EU Region Gateways\\n(Synced Policies)\"]\n  Geo --> IN[\"APAC / Mumbai Gateways\\n(Synced Policies)\"]"
            }
          ]
        }
      ]
    },
    {
      "num": "3",
      "short": "6-Step Flow",
      "title": "Routing Config, gRPC Translation & Full Middleware Checklist",
      "blocks": [
        {
          "type": "two_col",
          "blocks": [
            {
              "type": "code",
              "title": "Sample Routing Table (Path / Method / Query / Header)",
              "lang": "yaml",
              "code": "routes:\n  - path: /users/*\n    service: user-service\n    port: 8080\n  - path: /orders/*\n    service: order-service\n    port: 8081\n  - path: /payments/*\n    service: payment-service\n    port: 8082"
            },
            {
              "type": "code",
              "title": "HTTP -> Internal gRPC -> JSON Response Transform",
              "lang": "json",
              "code": "// 1. External client request:\n// GET /users/123/profile\n\n// 2. Gateway translates to internal gRPC call:\n// userService.getProfile({ userId: \"123\" })\n\n// 3. Gateway returns JSON over HTTP:\n{\n  \"userId\": \"123\",\n  \"name\": \"John Doe\",\n  \"email\": \"john@example.com\"\n}"
            }
          ]
        },
        {
          "type": "table",
          "headers": [
            "Middleware Category",
            "Tasks Handled at the Gateway",
            "Interview Priority"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Security & Abuse**",
              "**JWT authentication**, **rate limiting / throttling**, **IP allowlist/denylist** *(prefer over legacy terms)*, TLS/SSL termination, request size limits",
              "**Mention top 3**"
            ],
            [
              "**Traffic Control**",
              "API versioning, response timeouts, service discovery integration, CORS headers",
              "Only if relevant"
            ],
            [
              "**Observability & Perf**",
              "Logging/monitoring, response compression, **full or partial caching** (TTL / event invalidation; *non-user-specific only!*)",
              "Brief mention"
            ]
          ]
        }
      ]
    },
    {
      "num": "4",
      "short": "Solutions",
      "title": "Managed vs. Open-Source API Gateways",
      "blocks": [
        {
          "type": "table",
          "headers": [
            "Gateway",
            "Type",
            "Key Strengths",
            "Caveat / Note",
            "Interview Pick"
          ],
          "rows": [
            [
              "**AWS API Gateway**",
              "Managed (Cloud)",
              "REST + WebSockets, throttling, API keys/usage plans, Lambda & CloudWatch",
              "Costlier at massive scale",
              "Easy AWS default"
            ],
            [
              "**Azure API Management**",
              "Managed (Cloud)",
              "Strong OAuth/OIDC, policy configs, built-in developer portal",
              "Cloud ecosystem tie-in",
              "Azure shops"
            ],
            [
              "**Google Cloud Endpoints**",
              "Managed (Cloud)",
              "GCP integration, strong **gRPC**, auto OpenAPI docs",
              "Cloud ecosystem tie-in",
              "GCP / gRPC APIs"
            ],
            [
              "**Kong**",
              "Open Source",
              "Built on **NGINX**, huge plugin ecosystem, traditional + service mesh",
              "Self-managed ops",
              "Top OSS pick"
            ],
            [
              "**Tyk**",
              "Open Source",
              "Native **GraphQL**, built-in analytics, multi-DC support",
              "Smaller ecosystem than Kong",
              "GraphQL / multi-DC"
            ],
            [
              "**Express Gateway**",
              "Open Source (Node)",
              "Lightweight JS/Node.js config",
              "**Note:** unmaintained for years — avoid recommending in new designs!",
              "Legacy reference only"
            ]
          ]
        }
      ]
    },
    {
      "num": "5",
      "short": "When & Traps",
      "title": "When to Use (vs. Skip) & Top Interview Traps",
      "blocks": [
        {
          "type": "callout",
          "tone": "verdict",
          "title": "Abstract Entry Points Cleanly in Interviews",
          "text": "Drawing **one box labeled `API Gateway / Load Balancer`** is completely acceptable in most loops — you don't need separate ELB + Kong + Envoy boxes unless the prompt specifically tests edge networking."
        },
        {
          "type": "ol",
          "items": [
            "**Listing middleware and forgetting routing:** Always state **request routing** first — it is the gateway's primary function.",
            "**Spending 5–10 minutes designing the gateway:** Cap it around **~30 seconds**; jump straight into the core system bottleneck.",
            "**Adding a gateway in front of a simple monolith:** For a single client-server app, it adds an extra hop and complexity with minimal payoff.",
            "**Caching user-specific responses globally at the gateway:** Only cache endpoints that return identical output for a given input (or carefully key by user/claims!).",
            "**Recommending Express Gateway for new greenfield designs:** Mention **Kong** or **AWS API Gateway** instead (Express Gateway has gone years without active maintenance)."
          ]
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "What is the primary function of an API Gateway? (Hello Interview Quiz #1)",
      "options": [
        "User interface rendering and client-side hydration",
        "Routing requests to backend services",
        "Data storage and persistence",
        "Database query optimization"
      ],
      "correct": 1,
      "answer": "**Routing requests to backend services.** Cross-cutting middleware (JWT auth, rate limiting, TLS termination, IP allow/denylist) rides on top of that core routing table."
    },
    {
      "type": "open",
      "question": "Which 2 distinct load-balancing roles exist around an API Gateway—and how should you draw them in an interview?",
      "answer": "**(1) Client-to-Gateway LB** (e.g., AWS ELB / NGINX) spreads traffic across horizontally scaled stateless gateway instances. **(2) Gateway-to-Service LB** spreads routed requests across backend service pods. In interviews, combining them into **one box** (`API Gateway & Load Balancer`) keeps the diagram clean."
    },
    {
      "type": "open",
      "question": "Why should API Gateway response caching generally be restricted to **non-user-specific** endpoints?",
      "answer": "Gateway caches typically key by request path/query to serve identical responses cheaply across many callers. Caching user-specific payloads (like `/users/123/profile` or private orders) risks **leaking one user's data to another** or blowing up RAM with low hit rates."
    },
    {
      "type": "open",
      "question": "Name the **3 middleware responsibilities** most worth mentioning in a system design interview, plus when you should **skip** adding a gateway entirely.",
      "answer": "Top 3: **authentication (JWT)**, **rate limiting**, and **IP allowlisting/denylisting**. Skip an API Gateway in **simple monolithic / single-client-type** architectures where there are no multiple internal services to route between."
    },
    {
      "type": "open",
      "question": "Compare **AWS API Gateway** vs **Kong** in one sentence each.",
      "answer": "**AWS API Gateway** is fully managed (easiest, supports REST/WebSockets/Lambda/usage plans, pricier at huge scale). **Kong** is open-source, built on **NGINX** with a rich plugin ecosystem for self-managed or service-mesh deployments."
    },
    {
      "type": "twist",
      "question": "Your global microservices app has 1 gateway instance in US-East, mobile clients suddenly spam malformed JSON, and internal teams want to migrate REST services to gRPC without breaking old app versions. What fails and how do you upgrade the edge?",
      "answer": "A single US-East gateway creates a **SPOF**, high cross-ocean latency for EU/APAC users, and tight protocol coupling with clients.",
      "bullets": [
        "**Horizontal HA + Regional GeoDNS:** Deploy stateless gateway fleets across multiple regions behind LBs, routed via **GeoDNS** with synchronized routing/rate-limit configs.",
        "**Early Validation + Rate Limits:** Reject malformed JSON (`400`) and abusive bursts (`429`) at Stage 1/2 before traffic ever touches backend services.",
        "**Seamless REST → gRPC Migration:** Keep external `/v1/*` REST contracts intact while the gateway translates `GET /users/123/profile` into internal **gRPC** calls (`userService.getProfile`) and maps responses back to JSON."
      ]
    }
  ]
});
