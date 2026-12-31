window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "figma-multiplayer",
  "group": "4. In the Wild",
  "navTitle": "Figma Multiplayer CRDTs",
  "title": "How Figma Built Multiplayer Editing on Simplified CRDTs",
  "subtitle": "Trading a brutal distributed algorithms problem for a simpler infra one: one WebSocket process per open document, per-property LWW registers (no timestamps), server-side cycle rejection & atomic fractional indexing.",
  "source": "Hello Interview / Figma Engineering — Multiplayer CRDTs",
  "patterns": [
    "Real-Time",
    "Contention"
  ],
  "meta": [
    {
      "label": "Core Model",
      "value": "Map<ObjectID, Map<Property, Value>>"
    },
    {
      "label": "Ordering",
      "value": "1 process per open document (arrival order)"
    },
    {
      "label": "Tree Safety",
      "value": "Server rejects A↔B parent cycles"
    },
    {
      "label": "Sibling Order",
      "value": "Fractional index (0..1) + parentID atomic"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "Simplified CRDTs",
      "title": "Why Figma Skipped OT & Built Simplified CRDTs",
      "blocks": [
        {
          "type": "widget_figma_sim"
        },
        {
          "type": "ul",
          "items": [
            "**Why not OT:** Operational Transformation is notoriously error-prone even for 2 plain-text primitives (`insert`/`delete`), let alone a full vector design document.",
            "**Why simplified CRDTs:** Because every edit flows through a **central server**, arrival order replaces client timestamps and most tombstone bookkeeping.",
            "**Offline & reconnect for free:** Reconnecting downloads a fresh document snapshot and replays unacknowledged local edits over a new WebSocket.",
            "**Explicit carve-out:** Simultaneous text editing inside a single text box still needs a real text CRDT (e.g., Yjs)."
          ]
        }
      ]
    },
    {
      "num": "2",
      "short": "Architecture",
      "title": "One Process Per Document",
      "blocks": [
        {
          "type": "mermaid",
          "title": "Figma Document Ownership & WebSocket Sync",
          "code": "flowchart LR\n  E1[\"Editor A (WS)\"] & E2[\"Editor B (WS)\"] --> DOC[\"Document Process\\n(LWW Map • Cycle Check)\"]\n  DOC --> DB[(\"Durable Snapshot / Log\")]"
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "Why does Figma store **`parentID`** and **`position`** (a fraction between 0 and 1) together as **one atomic property**?",
      "options": [
        "To encrypt layer names",
        "Because a child's fractional position is only meaningful within a specific parent's child list",
        "To disable WebSockets",
        "To force full-list renumbering on every drag"
      ],
      "correct": 1,
      "answer": "Keeping `parentID` and `position` atomic prevents moving a layer to a new frame with a stale position from the old parent."
    },
    {
      "type": "open",
      "question": "How does Figma prevent **`A → B → A` hierarchy cycles** if every property uses Last-Writer-Wins?",
      "answer": "The central document server checks graph ancestry and rejects any parent update that introduces a cycle; clients temporarily hide cycled nodes until corrected."
    },
    {
      "type": "twist",
      "question": "Your document server process crashes mid-session. How do clients recover without split-brain writes?",
      "answer": "Ensure ownership hands off to a single replacement process, then have every client reconnect, fetch a fresh copy, and replay unacknowledged local edits."
    }
  ]
});
