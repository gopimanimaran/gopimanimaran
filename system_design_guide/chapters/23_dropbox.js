window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "dropbox",
  "group": "3. Problem Breakdowns",
  "navTitle": "Dropbox (File Storage)",
  "title": "Design a File Storage Service Like Dropbox",
  "subtitle": "Large-blob & sync breakdown: 50 GB uploads via S3 Multipart Presigned URLs, CDN signed downloads + Range requests, trust-but-verify ETag/ListParts checks, client-side Content-Defined Chunking (Rabin rolling hash) for delta sync & hybrid WS + polling sync.",
  "source": "Hello Interview — Design Dropbox (from NotebookLM)",
  "patterns": [
    "Large Blobs",
    "Real-Time",
    "Resilience & Faults"
  ],
  "meta": [
    {
      "label": "Max File Size",
      "value": "Up to 50 GB (client-side 5–10 MB chunks!)"
    },
    {
      "label": "CAP Choice",
      "value": "AP (Availability > Consistency; few-sec sync OK)"
    },
    {
      "label": "Data Plane",
      "value": "Direct Client ↔ S3 (Presigned) + CDN Signed URL"
    },
    {
      "label": "Sync Model",
      "value": "OS Watcher + 1 WS/device + Periodic Poll"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "Requirements",
      "title": "Requirements, Entities, Control vs. Data Plane & APIs",
      "blocks": [
        {
          "type": "two_col",
          "blocks": [
            {
              "type": "callout",
              "tone": "verdict",
              "title": "Functional Requirements (Core vs. Out of Scope)",
              "items": [
                "**1.** **Upload** a file from any device.",
                "**2.** **Download** a file from any device.",
                "**3.** **Share** files & view files shared with you.",
                "**4.** **Automatically sync** files across devices.",
                "*Below the line:* In-browser editing, preview without download, storage quotas, versioning, malware scanning."
              ]
            },
            {
              "type": "callout",
              "tone": "info",
              "title": "Non-Functional Requirements",
              "items": [
                "**AP over CP:** High availability; brief few-second sync delay between Germany & US is totally fine!",
                "**Huge blobs:** Files up to **`50 GB`**.",
                "**Reliable & secure:** Recover from lost/corrupted uploads; strict auth checks.",
                "**Fast transfer:** Low-latency upload, download & sync."
              ]
            }
          ]
        },
        {
          "type": "p",
          "text": "**Core Entities (3):** `File` (raw bytes stored in S3), `FileMetadata` (name, size, mime type, `uploadedBy`, status, `chunks[]`, fingerprint, plus a `shared_files` table mapping access), `User`."
        },
        {
          "type": "code",
          "title": "APIs Evolve: Direct S3 Presigned Multipart (Never Upload 50 GB Through App Server!)",
          "lang": "http",
          "code": "# 1. Initiate upload -> pure local cryptographic presigned URLs (NO S3 call to sign!)\nPOST  /files/presigned-url     Body: { FileMetadata }     -> { uploadId, partUrls[] }\n\n# 2. Client uploads 5-10 MB chunks DIRECTLY to S3 via PUT presigned URL (gets ETag back!)\nPUT   https://s3.amazonaws.com/...?uploadId=...&partNumber=1   Body: <chunk bytes>\n\n# 3. Client reports progress + ETag (backend verifies via S3 ListParts: 'trust but verify'!)\nPATCH /files/{fileId}/chunks   Body: { chunks: [ { id, status: \"uploaded\", etag } ] }\n\n# 4. Download (JWT auth check -> CDN signed URL; supports HTTP Range bytes!)\nGET   /files/{fileId}          -> { FileMetadata, cdnSignedUrl }\n\n# 5. Polling fallback safety net alongside per-device WebSocket/SSE\nGET   /files/changes?since={timestamp}"
        },
        {
          "type": "widget_dropbox_sim"
        }
      ]
    },
    {
      "num": "2",
      "short": "HLD",
      "title": "Final Architecture (Control Plane vs. S3/CDN Data Plane)",
      "blocks": [
        {
          "type": "mermaid",
          "title": "Dropbox Final Architecture (Presigned Multipart + CDN + Hybrid WS/Poll Sync)",
          "code": "flowchart TD\n  Up[\"Uploader / Sync Agent\\n(OS FSEvents/Watcher • CDC 5-10MB)\"] -->|\"1. JWT + Metadata\"| GW[\"LB / API Gateway\"]\n  GW --> FS[\"File Service\\n(Control Plane Only • Local URL Sign)\"]\n  FS --> MDB[(\"File Metadata DB\\n(Files • Chunks • Shared ACLs)\")]\n  Up -->|\"2. Direct PUT Chunks (Parallel)\"| S3[(\"Amazon S3\\n(Multipart Assemble)\")]\n  S3 -.->|\"3. Complete Notification\\n(Only on Final Object!)\"| FS\n  FS -->|\"ListParts Verify (ETags)\"| S3\n  FS -->|\"WS/SSE Push (1/device)\"| Dn[\"Downloader / Other Devices\"]\n  Dn -.->|\"Fallback: GET /files/changes\"| FS\n  Dn -->|\"4. CDN Signed URL + Range\"| CDN[\"CDN Edge (CloudFront)\"]\n  CDN -.->|\"Cache Miss\"| S3"
        },
        {
          "type": "p",
          "text": "**Pure local signing tip:** Generating an S3 presigned URL uses your service's AWS credentials to **cryptographically sign locally** — it makes **zero network call to S3**! Keep `File Service` purely as the *control plane*."
        }
      ]
    },
    {
      "num": "3",
      "short": "50 GB Uploads",
      "title": "Deep Dive 1 & 2: 50 GB Resumable Uploads, ETags & Content-Defined Chunking",
      "blocks": [
        {
          "type": "stepper",
          "stages": [
            {
              "stage": "V1 Bad",
              "title": "Upload / Download Full 50 GB Through File Server",
              "change": "Client streams the entire 50 GB file to the backend app server, which forwards it to S3 (double upload / double download!).",
              "solved": "Simple 1-step API concept.",
              "tradeoff": "**2× bandwidth & cost**, OOM/timeout failures on connection drops, zero progress bar, restarts from 0 GB if Wi-Fi blinks at 49 GB!",
              "why": "Never proxy large blobs through your API servers.",
              "mermaid": "flowchart LR\n  C[\"Client\"] -->|\"50 GB\"| App[\"File Server (CHOKED!)\"] -->|\"50 GB\"| S3[(\"S3\")]"
            },
            {
              "stage": "V2 Good",
              "title": "Direct S3 Presigned URL (Single Whole-File PUT)",
              "change": "Backend signs a **presigned URL**, client uploads **directly to S3**, and **S3 Event Notifications** update `FileMetadata.status → 'uploaded'`.",
              "solved": "Eliminates double-hop; backend stays lightweight control plane.",
              "tradeoff": "Single 50 GB PUT still restarts from scratch on failure; no parallel chunk speedup or progress bar!",
              "why": "Great for small avatars/PDFs — not 50 GB videos.",
              "mermaid": "flowchart LR\n  C[\"Client\"] -->|\"1. Get URL\"| App[\"File Service\"]\n  C -->|\"2. Direct PUT 50 GB\"| S3[(\"S3\")] -.->|\"3. Notify\"| App"
            },
            {
              "stage": "V3 Resumable MPU",
              "title": "Client-Side Chunking (5–10 MB) + S3 Multipart + Fingerprints",
              "change": "**Client chunks file** (*never chunk on server!*) into 5–10 MB pieces + computes **file & chunk fingerprints**. Calls `CreateMultipartUpload`, gets **1 presigned URL per part**, uploads chunks **in parallel**, tracks `ETags`, and calls `CompleteMultipartUpload`.",
              "solved": "Pause/resume from exact missing chunks, real progress bar, and saturates available bandwidth in parallel.",
              "tradeoff": "**Important S3 nuance:** S3 event notifications **do NOT fire per part** — only on final assembly! Never blindly trust client `PATCH` statuses (malicious user could mark fake chunks uploaded).",
              "why": "**Downloads stay simple:** Once assembled into 1 S3 object, use a single CDN signed URL + **HTTP `Range` requests** for parallel/resumable downloads!",
              "mermaid": "flowchart LR\n  C[\"Client (Chunk 5-10MB\\n+ Fingerprints)\"] -->|\"Parallel PUTs + ETags\"| S3[(\"S3 Multipart\\nListParts Verify\")]\n  S3 -->|\"CompleteMultipartUpload\"| Obj[\"Single S3 Object\\n(Range Downloads!)\"]"
            },
            {
              "stage": "V4 CDC + Verify",
              "title": "Trust-but-Verify `ListParts` + Content-Defined Chunking (CDC)",
              "change": "Backend accepts client `PATCH` updates for fast UI feedback, **verifies ETags server-side via S3 `ListParts`** before marking `uploaded`. Uses **Content-Defined Chunking (Rabin rolling hash)** so 1-byte edits don't shift every downstream chunk hash!",
              "solved": "Protects integrity against spoofed client PATCH calls AND makes **delta sync** actually work on real file edits.",
              "tradeoff": "Rolling hash adds slight client CPU; temporary multipart fragments cost money if abandoned (set S3 lifecycle abort rules!).",
              "why": "Calling out **fixed vs. Rabin rolling-hash chunking** is a classic Senior/Staff+ win!",
              "mermaid": "flowchart LR\n  Edit[\"1-Byte Edit @ Offset 0\"] --> CDC[\"Rabin Rolling Hash\"]\n  CDC -->|\"Only Chunk 1 changes!\"| Up[\"Upload 5 MB, Reuse 35 MB\"]"
            }
          ]
        }
      ]
    },
    {
      "num": "4",
      "short": "Sync & Security",
      "title": "Hybrid Device Sync, Security Rules & Level Expectations",
      "blocks": [
        {
          "type": "two_col",
          "blocks": [
            {
              "type": "callout",
              "tone": "lab",
              "title": "Hybrid Sync (Local Watcher + WS + Polling)",
              "items": [
                "**Local Agent:** Watches folder via OS events (**`FileSystemWatcher`** on Windows / **`FSEvents`** on macOS) → queues modified chunks.",
                "**Conflicts:** Simple **Last-Write-Wins** (versioning out of scope).",
                "**Server Push:** **1 WebSocket/SSE connection per device** (NOT per file!) for instant change alerts.",
                "**Safety Net:** Periodic **`GET /files/changes?since={ts}`** poll catches anything missed during dropped connections."
              ]
            },
            {
              "type": "callout",
              "tone": "security",
              "title": "Security Checklist (Never Skip in Interviews)",
              "items": [
                "**JWT / Session Auth:** NEVER trust `userId` in body/headers — verify access against the `shared_files` ACL table before signing any URL.",
                "**Short-Lived Signed URLs:** Presigned S3 upload URLs & CloudFront CDN signed download URLs expire automatically.",
                "**Server-Side Chunk Verification:** Confirm part ETags with **`S3 ListParts`** before calling `CompleteMultipartUpload`."
              ]
            }
          ]
        },
        {
          "type": "table",
          "headers": [
            "Level",
            "Focus",
            "Bar to Pass Dropbox"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Mid-Level (E4)**",
              "80% breadth / 20% depth",
              "Clean entities/APIs, separates metadata DB from S3 blob storage, presigned URL upload/download."
            ],
            [
              "**Senior (E5)**",
              "60% breadth / 40% depth",
              "Client-side chunking (**5–10 MB**), **S3 Multipart** + resumable fingerprints, **CDN signed downloads**, hybrid sync."
            ],
            [
              "**Staff+**",
              "40% breadth / 60% depth",
              "Catches **no per-part S3 notifications**, **`ListParts` ETag verification**, **HTTP `Range` downloads**, & **Rabin CDC delta sync**."
            ]
          ]
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "With **S3 Multipart Upload**, when does S3 fire an **Event Notification** to your backend?",
      "options": [
        "After every individual 5 MB chunk upload",
        "Only when the entire multipart upload is completed/assembled via CompleteMultipartUpload",
        "Before generating the presigned URL",
        "Every time a client downloads a byte range"
      ],
      "correct": 1,
      "answer": "**Only on final object assembly (`CompleteMultipartUpload`)** — S3 does *not* fire event notifications for individual part uploads! To verify part progress server-side, call **`S3 ListParts`** and check part **ETags**."
    },
    {
      "type": "open",
      "question": "Why is **chunking files on the server** a classic interview mistake — and how big should client-side chunks typically be?",
      "answer": "Server-side chunking **defeats the entire purpose**, because the client still has to upload the full 50 GB blob to the server first (double bandwidth, no pause/resume!). Always chunk on the **client** into roughly **`5–10 MB`** pieces and upload directly to S3 in parallel."
    },
    {
      "type": "open",
      "question": "Why does **fixed-size 5 MB chunking** break **delta sync**, and what fixes it?",
      "answer": "Inserting **1 byte at the start** of a file shifts *every* subsequent 5 MB boundary, changing every chunk's fingerprint and forcing a full re-upload! **Content-Defined Chunking (CDC)** uses a **rolling hash (e.g., Rabin fingerprinting)** so boundaries anchor to file content — isolating edits to just the nearby chunk."
    },
    {
      "type": "open",
      "question": "After `CompleteMultipartUpload` assembles a 50 GB file into 1 S3 object, do downloads need chunk metadata? How do you resume/parallelize large downloads?",
      "answer": "**No** — the client gets a **single CloudFront CDN signed URL** and downloads the assembled object. For huge 50 GB files, HTTP & S3 natively support **`Range` byte requests** for parallel fetching and resuming without exposing upload chunk boundaries."
    },
    {
      "type": "open",
      "question": "How does **Dropbox** combine **WebSockets/SSE** and **polling** for reliable cross-device sync without opening one socket per file?",
      "answer": "Each device maintains **one** persistent WebSocket/SSE connection (not one per file!) for instant push notifications. Because sockets drop, clients pair it with a periodic **`GET /files/changes?since={timestamp}`** polling safety net — achieving fast *and* reliable eventual consistency."
    },
    {
      "type": "twist",
      "question": "A user uploads a 50 GB video: your server receives the bytes and chunks them in RAM, trusts client `PATCH` calls blindly to mark chunks `'uploaded'`, and opens 1 WebSocket per file for sync. Name all 3 failures and your fixes.",
      "answer": "You trigger **server OOM/2× bandwidth meltdown**, **spoofed/corrupted file metadata**, and **massive socket exhaustion**.",
      "bullets": [
        "**Fix Server Chunking:** Chunk **client-side (`5–10 MB` via Rabin CDC rolling hash)** + compute file/chunk fingerprints + issue **local-signed S3 Multipart presigned URLs** (1 per part) so bytes bypass your app servers completely.",
        "**Fix Blind `PATCH` Trust:** Keep client `PATCH` for fast UI progress, then **verify ETags server-side via S3 `ListParts`** before calling `CompleteMultipartUpload` and flipping status to `'uploaded'`.",
        "**Fix 1-WS-Per-File:** Maintain **1 WebSocket/SSE per device/session** backed by a periodic **`GET /files/changes?since={ts}`** polling fallback; serve downloads via **CDN signed URLs + HTTP `Range`**."
      ]
    }
  ]
});
