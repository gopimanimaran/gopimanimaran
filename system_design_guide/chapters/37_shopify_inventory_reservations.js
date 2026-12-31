window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "shopify-inventory-reservations",
  "group": "4. In the Wild",
  "navTitle": "Shopify Inventory (Redis → MySQL)",
  "title": "How Shopify Moved Inventory Reservations from Redis to MySQL",
  "subtitle": "Closing the dual-write gap at Black Friday scale ($5.1M/min): moving temporary holds into MySQL 8 alongside the ledger using a bounded row pool (≤1,000 rows/item), FOR UPDATE SKIP LOCKED, composite PK & READ COMMITTED.",
  "source": "Hello Interview / Shopify Engineering — Inventory Reservations",
  "patterns": [
    "Contention",
    "Resilience & Faults"
  ],
  "meta": [
    {
      "label": "Peak Scale",
      "value": "Black Friday 2025 ($5.1M/min)"
    },
    {
      "label": "Core Fix",
      "value": "Same-DB ACID txns (Redis → MySQL 8)"
    },
    {
      "label": "Concurrency",
      "value": "Bounded pool (≤1k rows) + SKIP LOCKED"
    },
    {
      "label": "Isolation Trick",
      "value": "READ COMMITTED (no gap-lock deadlocks)"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "Redis → MySQL",
      "title": "Why Dual-Writes Failed & How MySQL 8 Solved It",
      "blocks": [
        {
          "type": "widget_shopify_sim"
        },
        {
          "type": "table",
          "headers": [
            "Optimization",
            "Problem It Fixed",
            "Key Detail"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**1 Row per Unit**",
              "Single-row InnoDB lock jam on flash sales",
              "`SELECT ... FOR UPDATE SKIP LOCKED` claims rows in parallel."
            ],
            [
              "**Bounded Pool (≤1,000)**",
              "Unbounded rows & slow scans for high-stock SKUs",
              "Background + locked inline replenishment refills empty pools."
            ],
            [
              "**Composite Primary Key**",
              "Double locking (secondary index + clustered PK)",
              "`PRIMARY KEY (shop_id, inventory_item_id, inventory_group_id, id)`."
            ],
            [
              "**READ COMMITTED**",
              "Gap locks on empty pools blocking replenishment",
              "First non-default isolation level in Shopify's codebase."
            ],
            [
              "**Fixed Lock Ordering**",
              "Ordering deadlocks across code paths",
              "Always delete from `reservation_units` before inserting `reserved_quantities`."
            ]
          ]
        }
      ]
    },
    {
      "num": "2",
      "short": "SQL Pattern",
      "title": "The Core SKIP LOCKED Transaction",
      "blocks": [
        {
          "type": "code",
          "title": "MySQL 8 Parallel Reservation Claim",
          "lang": "sql",
          "code": "BEGIN;\nSELECT id FROM reservation_units\nWHERE shop_id = 1\n  AND inventory_item_id = 42\n  AND inventory_group_id = 7\nLIMIT 3\nFOR UPDATE SKIP LOCKED;\n-- Delete selected rows from reservation_units,\n-- then insert 1 active hold row (with expires_at) into reserved_quantities.\nCOMMIT;"
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "Why did Shopify move reservations **from Redis into MySQL**, even though Redis handled concurrent decrements correctly?",
      "options": [
        "Redis cannot run single-threaded scripts",
        "To commit temporary reservations and permanent ledger deductions in ONE atomic database transaction",
        "MySQL has lower RAM cost than Redis",
        "Redis does not support integers"
      ],
      "correct": 1,
      "answer": "Dual-writes across Redis and MySQL created a crash window that could either hide available stock or oversell inventory."
    },
    {
      "type": "open",
      "question": "Why did Shopify switch these transactions to **`READ COMMITTED`**?",
      "answer": "Under MySQL's default `REPEATABLE READ`, scanning an empty pool takes a gap lock at the end of the index — blocking or deadlocking with the replenishment insert."
    },
    {
      "type": "open",
      "question": "How do you prevent **expired holds** from locking up stock when a buyer closes their laptop?",
      "answer": "Store `expires_at` on the hold row; availability queries filter expired rows by deadline, and a background sweep reclaims them as garbage collection (not correctness)."
    },
    {
      "type": "twist",
      "question": "A flash sale drains the 1,000-row pool before background replenishment runs. How do you avoid rejecting buyers?",
      "answer": "Run an **inline refill** guarded by a lock so only one transaction replenishes capacity, then retry the `SKIP LOCKED` claim."
    }
  ]
});
