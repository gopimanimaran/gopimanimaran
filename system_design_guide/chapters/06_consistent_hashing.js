window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "consistent-hashing",
  "group": "1. Foundations",
  "navTitle": "Consistent Hashing",
  "title": "Consistent Hashing & Virtual Nodes",
  "subtitle": "Minimizing key movement on node add/remove, virtual nodes for balance, and interactive ring simulation.",
  "source": "Hello Interview — Core Concepts",
  "patterns": [
    "Load Balancing",
    "Resilience & Faults"
  ],
  "meta": [
    {
      "label": "Key Movement",
      "value": "~K/N keys remapped (vs. most with % N)"
    },
    {
      "label": "Balance Fix",
      "value": "Virtual nodes (vnodes) per physical node"
    },
    {
      "label": "Used In",
      "value": "Distributed caches, Dynamo-style rings"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "Ring Lab",
      "title": "Interactive Hash Ring Simulator",
      "blocks": [
        {
          "type": "widget_hash_ring"
        },
        {
          "type": "p",
          "text": "Virtual nodes break up contiguous ownership arcs so a single failed node distributes its load across many survivors instead of dumping onto one neighbor."
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "Why do production consistent-hash rings use **virtual nodes**?",
      "options": [
        "To skip hashing keys",
        "To prevent uneven load skew and hot neighbors when nodes join or fail",
        "To eliminate replication",
        "To compress values"
      ],
      "correct": 1,
      "answer": "Multiple vnodes per host smooth out random placement variance and spread failover load."
    },
    {
      "type": "twist",
      "question": "A node fails and its neighbors immediately hit 100% CPU from cache misses. How do you mitigate?",
      "answer": "Over-provision headroom, enable request coalescing/single-flight on misses, and keep replica/standby capacity warm."
    }
  ]
});
