window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "youtube",
  "group": "3. Problem Breakdowns",
  "navTitle": "YouTube (Video Streaming)",
  "title": "Design a Video Streaming Platform Like YouTube",
  "subtitle": "Large-blob streaming breakdown: ~1M uploads/day & 100M watches/day, S3 Multipart presigned uploads, FFmpeg 5–10s segments + DAG transcoding (Temporal), adaptive bitrate manifests, CDN edge caching & Cassandra hot-video mitigation.",
  "source": "Hello Interview — Design YouTube (from NotebookLM)",
  "patterns": [
    "Large Blobs",
    "Async Jobs",
    "Resilience & Faults"
  ],
  "meta": [
    {
      "label": "Daily Traffic",
      "value": "~1M uploads/day • ~100M watches/day"
    },
    {
      "label": "CAP Choice",
      "value": "AP (Availability > Consistency)"
    },
    {
      "label": "Streaming Model",
      "value": "Adaptive Bitrate (Primary/Media Manifests)"
    },
    {
      "label": "Core Stack",
      "value": "S3 Multipart • Temporal DAG • CDN • Cassandra"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "Requirements",
      "title": "Requirements, Entities, APIs & Interactive ABR Lab",
      "blocks": [
        {
          "type": "two_col",
          "blocks": [
            {
              "type": "callout",
              "tone": "verdict",
              "title": "Functional Requirements (Core vs. Out of Scope)",
              "items": [
                "**1.** Users can **upload videos** (tens of GBs, resumable).",
                "**2.** Users can **watch / stream videos** smoothly.",
                "*Below the line:* Moderation/bad-content detection, anti-bot/fake accounts, observability."
              ]
            },
            {
              "type": "callout",
              "tone": "info",
              "title": "Non-Functional Requirements",
              "items": [
                "**AP over CP:** High availability dominates.",
                "**Scale:** **~1M uploads/day**, **~100M watches/day**; multi-GB files.",
                "**Low-latency playback:** Fast startup even on **low bandwidth** + resumable uploads."
              ]
            }
          ]
        },
        {
          "type": "p",
          "text": "**Core Entities (3):** `User` (uploader or viewer), `Video` (raw/processed media), `VideoMetadata` (uploader, transcript URL, manifest URL, status)."
        },
        {
          "type": "code",
          "title": "APIs Evolve: Direct S3 Presigned Upload + Manifest Streaming",
          "lang": "http",
          "code": "# Initial naive API (proxies huge video through app server):\nPOST /upload   Body: { Video, VideoMetadata }\nGET  /videos/{videoId}   -> Video & VideoMetadata\n\n# Evolved API (Large Blobs + ABR):\nPOST /presigned_url     Body: { VideoMetadata }   -> { uploadId, partUrls[] }\nGET  /videos/{videoId}   -> { VideoMetadata, primaryManifestUrl }"
        },
        {
          "type": "widget_yt_dag_sim"
        }
      ]
    },
    {
      "num": "2",
      "short": "HLD & Streaming",
      "title": "Architecture & Video Streaming Fundamentals (Chunks vs. Segments)",
      "blocks": [
        {
          "type": "mermaid",
          "title": "YouTube Final Architecture (Multipart S3 → DAG Transcode → CDN ABR)",
          "code": "flowchart TD\n  Up[\"Uploader\"] -->|\"1. Presigned URL\"| VS[\"Video Service (Stateless)\"]\n  Up -->|\"2. Multipart PUT\"| S3[(\"S3 Raw + Segments\")]\n  S3 -.->|\"3. Event Notify\"| DAG[\"Video Processing DAG\\n(FFmpeg • Temporal)\"]\n  DAG -->|\"Segments + Manifests\"| S3\n  VS --> MDB[(\"Cassandra Metadata\\n(videoId • Hot Replicas)\")]\n  VS --> MC[\"LRU Cache (videoId)\"]\n  VW[\"Viewer\"] -->|\"Manifest + 5-10s Segs\"| CDN[\"CDN Edge\"]\n  CDN -.->|\"Miss\"| S3"
        },
        {
          "type": "table",
          "headers": [
            "Concept",
            "What It Means",
            "Interview Takeaway"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Codec vs. Container**",
              "Codec = compression (H.264, HEVC/H.265, VP9, AV1); Container = wrapper (MP4/HLS/DASH)",
              "Different devices support different codec+container pairs."
            ],
            [
              "**Manifests**",
              "**Primary** lists formats; **Media** lists playable segment URLs",
              "Player fetches manifest → picks bitrate → downloads segments."
            ],
            [
              "**Chunks vs. Segments**",
              "**Chunks** = arbitrary byte ranges (resumable upload); **Segments** = 5–10s playable clips",
              "Never confuse upload byte chunks with ABR streaming segments!"
            ]
          ]
        }
      ]
    },
    {
      "num": "3",
      "short": "DAG & Scaling",
      "title": "Deep Dives: Post-Processing DAG, Hot Videos & Extra Follow-Ups",
      "blocks": [
        {
          "type": "stepper",
          "stages": [
            {
              "stage": "V1 Raw Only",
              "title": "Store Raw Video & Full-File Download",
              "change": "Saves original upload in S3; client downloads full file.",
              "solved": "Simplest MVP.",
              "tradeoff": "10 GB @ 100 Mbps takes **13+ min** before playback; incompatible codecs; drops fail completely.",
              "why": "Not viable for streaming.",
              "mermaid": "flowchart LR\n  Up[\"Upload\"] --> S3[(\"Raw 10 GB\")] --> Dn[\"Full Download (13m+)\"]"
            },
            {
              "stage": "V2 Multi-Format",
              "title": "Transcode Whole Files into Multiple Formats",
              "change": "S3 event triggers transcoding into several codecs/resolutions.",
              "solved": "Device compatibility.",
              "tradeoff": "Whole-file segments can't adapt bitrate mid-stream without seeking/re-buffering.",
              "why": "Intermediate step.",
              "mermaid": "flowchart LR\n  S3[(\"Raw\")] --> Tx[\"Transcode Full Files\"] --> S3"
            },
            {
              "stage": "V3 DAG + ABR",
              "title": "5–10s Segments + Parallel DAG + Adaptive Bitrate",
              "change": "Splits via **FFmpeg**, runs parallel **DAG** (transcode codecs, audio, transcripts) orchestrated by **Temporal** passing S3 URLs, outputs **primary + media manifests**.",
              "solved": "Instant startup + seamless quality switching as bandwidth fluctuates.",
              "tradeoff": "CPU-heavy fan-out/fan-in; S3 single-region bucket needs CDN for global edge latency.",
              "why": "Core Senior/Staff+ answer.",
              "mermaid": "flowchart LR\n  Split[\"5–10s Split\"] --> P1[\"Codec A\"] & P2[\"Codec B\"] & P3[\"Audio/ASR\"] --> M[\"Manifests + S3\"]"
            },
            {
              "stage": "V4 Hot-Key Shield",
              "title": "Cassandra Hot-Video Replication + LRU Cache + CDN",
              "change": "Partitions **Cassandra** by `videoId`, boosts replication factor for viral hot keys, adds **LRU metadata cache**, and serves manifests/segments from **CDN**.",
              "solved": "Insulates DB from `100M` daily views & viral spikes; keeps streaming off origin.",
              "why": "Bonus follow-ups: upload **pipelining**, resume playback position, exact vs. estimated **view counts**.",
              "mermaid": "flowchart LR\n  CDN[\"CDN (Manifests + Segs)\"] --> V[\"100M Views/day\"]\n  MC[\"LRU Cache\"] -.->|\"Miss\"| C[(\"Cassandra\")]"
            }
          ]
        }
      ]
    },
    {
      "num": "4",
      "short": "Level Bar",
      "title": "Level Expectations (E4 → E5 → Staff+)",
      "blocks": [
        {
          "type": "table",
          "headers": [
            "Level",
            "Depth",
            "Bar to Pass YouTube"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Mid-Level (E4)**",
              "80/20",
              "Direct S3 upload/download, multipart concept, segment-based playback, 1 deep dive."
            ],
            [
              "**Senior (E5)**",
              "60/40",
              "Fast HLD → **multipart resumable uploads** + **ABR DAG post-processing**."
            ],
            [
              "**Staff+**",
              "40/60",
              "Chunks vs. segments clarity, **Temporal DAG**, Cassandra **hot-video replication**, upload pipelining & view-count trade-offs."
            ]
          ]
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "What is the difference between an upload **chunk** and a streaming **segment** in YouTube?",
      "options": [
        "They are identical 5 MB ZIP archives",
        "Chunks are arbitrary byte ranges for resumable upload; segments are 5–10s playable containers for ABR streaming",
        "Chunks are stored in Cassandra; segments are stored in Redis",
        "Segments are only used for audio transcripts"
      ],
      "correct": 1,
      "answer": "**Chunks** are arbitrary byte ranges (e.g., 5–10 MB) for resumable multipart upload; **segments** are self-contained 5–10s playable clips indexed by media manifests for adaptive bitrate streaming."
    },
    {
      "type": "open",
      "question": "Why does YouTube orchestrate post-processing as a **DAG** (e.g., via **Temporal**) passing S3 URLs?",
      "answer": "Splitting into 5–10s segments unlocks independent parallel fan-out across CPU-bound workers (multiple codecs, audio, transcripts) before fan-in to manifests — passing S3 URLs avoids shipping huge blobs between workers."
    },
    {
      "type": "open",
      "question": "How does **adaptive bitrate streaming** prevent buffering when mobile bandwidth drops mid-video?",
      "answer": "The player reads the primary/media manifests and switches to lower-bitrate/smaller segments on subsequent requests without restarting the video."
    },
    {
      "type": "open",
      "question": "How do you mitigate a **viral video hot partition** in **Cassandra** + metadata reads?",
      "answer": "Use a distributed **LRU cache** keyed by `videoId`, tune Cassandra replication factor so more nodes serve hot metadata, and keep manifests/segments on the **CDN**."
    },
    {
      "type": "open",
      "question": "Name **two** trade-offs of **upload pipelining** (processing segments before full video upload finishes).",
      "answer": "Faster average time-to-publish, at the cost of extra client complexity and potential orphan/\"garbage\" segments if an upload is abandoned."
    },
    {
      "type": "twist",
      "question": "A viral creator uploads a 25 GB 4K video: your app proxies raw bytes, stores only 1 MP4 file, and hits Cassandra directly for every segment fetch. Fix all 3 failures.",
      "answer": "Proxy/DB collapse and poor playback across devices/networks.",
      "bullets": [
        "**Upload:** Switch to `POST /presigned_url` + **S3 Multipart Upload** directly from client.",
        "**Processing:** Run **FFmpeg split + Temporal DAG** into 5–10s segments + primary/media manifests.",
        "**Delivery:** Serve manifests & segments via **CDN**, with **LRU cache** + Cassandra replication protecting metadata."
      ]
    }
  ]
});
