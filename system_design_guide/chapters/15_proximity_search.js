window.SD_CHAPTERS = window.SD_CHAPTERS || [];
window.SD_CHAPTERS.push({
  "id": "proximity-search",
  "group": "2. Key Technologies",
  "navTitle": "Proximity Search",
  "title": "Proximity Search for System Design Interviews",
  "subtitle": "Why B-trees fail on 2D lat/long, Custom Spatial Trees (Quadtree → k-d/BKD → R*/PostGIS) vs Encoded Keys (Geohash 3×3, Google S2, Uber H3), and exact post-filtering.",
  "source": "Hello Interview — Proximity Search (from NotebookLM)",
  "patterns": [
    "Geo"
  ],
  "meta": [
    {
      "label": "Core Rule",
      "value": "Trees for shapes • Encoded cells for moving points"
    },
    {
      "label": "Universal Step",
      "value": "Index = candidate generator → ALWAYS post-filter!"
    },
    {
      "label": "Polygon / Zone Default",
      "value": "PostGIS (GiST / R*-tree) or Elasticsearch"
    },
    {
      "label": "Moving Points Default",
      "value": "Geohash (Redis Geo) / S2 / H3"
    }
  ],
  "sections": [
    {
      "num": "1",
      "short": "TL;DR",
      "title": "TL;DR & Interactive Proximity Visualizer",
      "blocks": [
        {
          "type": "ul",
          "items": [
            "**Why plain B-trees fail:** A 1D sort (`age BETWEEN 20 AND 30`) keeps neighbors packed on disk. In 2D (`lat, lon`), indexing `lat` pulls a giant horizontal strip (even a composite `(lat, lon)` sorts primarily on `lat`!) — none ranked by straight-line distance.",
            "**Two winning families:** **(1) Custom Spatial Trees** for *shapes/polygons/containment* (PostGIS, Elasticsearch) vs. **(2) Encoded Keys** for *fast-moving points* (Redis Geo, Geohash, S2, H3).",
            "**Every spatial index just narrows candidates:** It turns *\"scan every row\"* into *\"check a small patch\"* — **always post-filter** that small candidate set with exact distance or geometry math!",
            "**Golden rule:** **Spatial tree for shapes. Encoded cells for moving points. Always, always post-filter.**"
          ]
        },
        {
          "type": "kpis",
          "items": [
            {
              "value": "5 bits / char",
              "label": "Geohash: 5 chars ≈ 5 km • 9 chars ≈ 5 m"
            },
            {
              "value": "3×3 = 9 cells",
              "label": "Boundary trick (center + 8 neighbors)"
            },
            {
              "value": "111 km → 0",
              "label": "1° longitude shrinks equator → poles (S2 fixes!)"
            },
            {
              "value": "6 equal",
              "label": "H3 hexagon neighbors vs square's 4 + 4"
            }
          ]
        },
        {
          "type": "widget_geo_sim"
        }
      ]
    },
    {
      "num": "2",
      "short": "Evolution",
      "title": "Basics-to-Advanced Evolution (B-Tree Strip → Trees & Encoded Cells)",
      "blocks": [
        {
          "type": "p",
          "text": "Follow the clean chain of fixes from naive lat/long B-trees through spatial trees and planet-scale hexagonal indexes. Click **V1 → V4** or toggle **Raw Table**."
        },
        {
          "type": "stepper",
          "stages": [
            {
              "stage": "V1 Naive",
              "title": "Plain B-Tree on `lat` or Composite `(lat, lon)`",
              "change": "Runs `WHERE lat BETWEEN x1 AND x2 AND lon BETWEEN y1 AND y2` on a standard B-tree index, just like `age BETWEEN 20 AND 30`.",
              "solved": "Works effortlessly on 1D ranges (ages, timestamps).",
              "tradeoff": "Pulls an entire horizontal strip of the earth holding **millions of rows** unranked by distance — falls back to brute-force distance calc!",
              "why": "Flattening 2D closeness onto a 1D axis scatters real-world neighbors far apart on disk.",
              "mermaid": "flowchart LR\n  Q[\"Drivers < 2km\"] --> BT[\"B-Tree on (lat, lon)\"]\n  BT --> Strip[\"Horizontal Strip Across Earth\\n(Millions of junk rows!)\"]"
            },
            {
              "stage": "V2 In-Mem Trees",
              "title": "Quadtrees → k-d Trees (Memory-Friendly Spatial Splits)",
              "change": "**Quadtree** splits each crowded cell into 4 equal geometric quadrants (adapts to Manhattan vs lake). **k-d tree** alternates `x`/`y` splits at the **median** so dense clusters stay balanced at `log(n)` depth.",
              "solved": "Fixes 2D scanning in RAM (Google Maps tiles, games); k-d median splits defeat lopsided downtown clustering (9 east, 1 west → 5/5 split!).",
              "tradeoff": "Quadtree depth spikes in Manhattan (10+ levels vs 2 in Vermont). Both are **pointer-heavy** — terrible random page reads once data overflows RAM onto disk!",
              "why": "Great intuition builders, rarely stored raw on disk inside general DBs.",
              "mermaid": "flowchart LR\n  QT[\"Quadtree (4-way area split)\\nManhattan = 10+ levels\"] --> KD[\"k-d Tree (median x/y split)\\nBalanced log(n) depth\"]\n  KD -.->|\"Disk pointer reads!\"| NeedDisk[\"Need page-sized nodes\"]"
            },
            {
              "stage": "V3 On-Disk Trees",
              "title": "BKD Trees (Elasticsearch) & R*-Trees (PostGIS GiST)",
              "change": "**BKD Tree** packs points into disk-page blocks (write-once batch build — powers **Elasticsearch** `geo`). **R-Tree / R*-Tree** wraps *points, lines, and polygons* in page-sized **Minimum Bounding Rectangles (MBRs)**, balanced like a B-tree (**PostGIS GiST**, SQLite, Oracle Spatial).",
              "solved": "Predictable disk-page I/O + full geometric shapes (highways, counties, Starbucks delivery-zone polygons, containment/intersection queries).",
              "tradeoff": "Overlapping R-tree MBRs force descending multiple branches (**R*-tree** minimizes overlap); BKD is essentially **write-once** — neither loves churning live driver pings!",
              "why": "Default pick whenever your prompt involves **polygons, zones, or containment**.",
              "mermaid": "flowchart LR\n  Shapes[\"Polygons / Delivery Zones / Roads\"] --> RT[\"R*-Tree / PostGIS GiST\\n(Balanced MBR Pages)\"]\n  Batch[\"Search / Catalog Geo Points\"] --> BKD[\"BKD Tree (Elasticsearch)\\n(Block k-d, Write-Once)\"]"
            },
            {
              "stage": "V4 Encoded Cells",
              "title": "Geohash (3×3) / Google S2 / Uber H3 (Millions of Moving Points/s)",
              "change": "Encodes `(lat, lon)` into a single sortable integer/prefix (**Geohash** 52-bit in Redis `GEOADD`, **S2** spherical 64-bit cube in MongoDB `2dsphere`, **H3** 64-bit hexagons for Uber dispatch). Queries cell + **neighbor ring**, then **post-filters exact distance**.",
              "solved": "Reuses **ordinary B-trees / Redis ZSETs** with no spatial extension! A moving driver = **1 cheap integer update** (millions writes/sec).",
              "tradeoff": "Mostly limited to points (not complex polygons); **boundary edge cases** require querying the 3×3 / 6-hex ring every single time.",
              "why": "Remember: **H3** has no space-filling curve (use grid math + `IN (...)`), unlike Geohash/S2 range scans.",
              "mermaid": "flowchart LR\n  Ping[\"Driver Ping (lat, lon)\"] --> Enc[\"Encode -> Geohash / S2 / H3 ID\"]\n  Enc --> Idx[(\"Redis ZSET / SQL B-Tree\\n(1 cheap integer write!)\")]\n  Rider[\"Rider Search\"] --> Ring[\"Center + Neighbor Ring\\n(3x3 or 6-Hex)\"] --> PF[\"Exact Distance Post-Filter\"]"
            }
          ]
        }
      ]
    },
    {
      "num": "3",
      "short": "Spatial Trees",
      "title": "Custom Spatial Trees Deep Dive (Quadtree, k-d, BKD, R*-Tree)",
      "blocks": [
        {
          "type": "table",
          "headers": [
            "Tree",
            "Split Strategy",
            "Disk-Friendly?",
            "Supports Polygons?",
            "Where It Lives"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Quadtree**",
              "4 equal geometric quadrants; points in leaves",
              "No (pointer-heavy)",
              "Points (awkward for sprawling shapes)",
              "In-memory: Google Maps tiles, game collision"
            ],
            [
              "**k-d Tree**",
              "Binary alternating `x`/`y` at **median** (depth `log n`)",
              "No (pointer-heavy)",
              "No (points)",
              "In-memory nearest-neighbor"
            ],
            [
              "**BKD Tree**",
              "k-d packed into disk-page blocks (**write-once**)",
              "**Yes**",
              "Points (ES uses BKD for `geo_point`)",
              "**Elasticsearch** geo fields"
            ],
            [
              "**R-Tree / R\\*-Tree**",
              "Balanced page-sized **MBR** nesting (R* cuts overlap)",
              "**Yes**",
              "**Yes** (lines, counties, delivery polygons)",
              "**PostGIS (GiST)**, SQLite, Oracle Spatial"
            ]
          ]
        },
        {
          "type": "callout",
          "tone": "lab",
          "title": "The 10-Driver Street Example (Why k-d Median Beats Quadtree Midpoint)",
          "text": "Imagine **10 drivers on one street** — **9 bunched east**, **1 west**. A **Quadtree** slices the geometric middle: 1 alone on the left, **9 still crammed right** (repeated cuts through empty space = Manhattan problem!). A **k-d Tree** cuts at the **5th driver (median)** → **5 left, 5 right**, staying balanced at `log(n)` regardless of skew."
        }
      ]
    },
    {
      "num": "4",
      "short": "Encoded Keys",
      "title": "Encoded Keys Deep Dive: Geohash vs. S2 vs. H3",
      "blocks": [
        {
          "type": "table",
          "headers": [
            "Encoding",
            "Shape & Projection",
            "ID / Curve",
            "Query Pattern",
            "Strength / Caveat"
          ],
          "pillVerdict": false,
          "rows": [
            [
              "**Geohash**",
              "Flat lat/lon grid (32 cells/level, **5 bits/char**)",
              "Text (`dr5ru`) OR **52-bit int** (Redis ZSET); **yes** space-filling curve",
              "`LIKE 'dr5ru%'` or `ZRANGEBYSCORE` across **3×3 cells**",
              "Simple (`5ch ≈ 5km`, `9ch ≈ 5m`); distorts near poles (`1° lon = 111km → 0`)!"
            ],
            [
              "**Google S2**",
              "Cube projected onto **sphere** (equal-area cells)",
              "**64-bit** hierarchical ID; **yes** space-filling curve",
              "Range scan covering region + post-filter",
              "Handles poles & **antimeridian (±180°)** cleanly; powers **MongoDB `2dsphere`**"
            ],
            [
              "**Uber H3**",
              "**Hexagons** (6 equidistant neighbors!)",
              "**64-bit** hierarchical ID; **NO** space-filling curve",
              "Grid math → `WHERE h3_cell IN (center + ring)`",
              "Clean rings/surge heatmaps; close IDs ≠ close on map (use ring list, not range!)"
            ]
          ]
        },
        {
          "type": "code",
          "title": "Ordinary SQL & Redis Queries (Zero Spatial Extension Needed!)",
          "lang": "sql",
          "code": "-- 1. Geohash prefix scan (3x3 = center + 8 neighbors to avoid boundary misses):\nSELECT driver_id FROM drivers\nWHERE SUBSTRING(geohash, 1, 5) IN ('dr5ru','dr5rg','dr5rf','dr5r8','dr5r9','dr5rs','dr5rq','dr5rv','dr5ry');\n\n-- 2. Uber H3 dispatch (~200m cells; expand ring if too few drivers found):\nSELECT driver_id FROM drivers WHERE h3_cell IN (617700169958293503, /* +6 ring IDs */);\n\n-- 3. Redis Geo (52-bit geohash stored in Sorted Set; box scan + exact radius filter):\n-- GEOADD drivers:pune 73.92 18.50 \"drv_77\"\n-- GEOSEARCH drivers:pune FROMLONLAT 73.92 18.50 BYRADIUS 2 km"
        }
      ]
    },
    {
      "num": "5",
      "short": "Decision Guide",
      "title": "Which Should You Pick in an Interview? (Uber vs. Yelp vs. Tinder)",
      "blocks": [
        {
          "type": "table",
          "headers": [
            "Prompt / Workload",
            "Data Shape & Churn",
            "Recommended Approach",
            "Why"
          ],
          "rows": [
            [
              "**Uber / Lyft Dispatch**",
              "Millions of **moving points** (5s pings)",
              "**Encoded cells** (`Redis Geo` / `H3` / `S2`)",
              "1 cheap integer write/ping; rings + post-filter"
            ],
            [
              "**Delivery Zones / Counties / Roads**",
              "Static **polygons / lines** (containment)",
              "**PostGIS (R*-tree GiST)**",
              "True polygon/intersection math on disk"
            ],
            [
              "**Yelp / Restaurant Discovery**",
              "Mostly static points + text filters + radius",
              "**Elasticsearch** (`geo_point` BKD + `geo_shape`)",
              "Multi-faceted text + rating + geo in 1 query"
            ],
            [
              "**Tinder Nearby Users**",
              "Points moving occasionally + age/interest filters",
              "**ES** OR **Postgres + S2/H3**",
              "Reasoning > library name: pick encoded cells for churn, ES/PostGIS for rich filters"
            ]
          ]
        },
        {
          "type": "callout",
          "tone": "verdict",
          "title": "Exact Interview Soundbite",
          "text": "*\"A plain B-tree sorts 1D, so `lat` only grabs a giant strip of the earth. Because our data is **moving points** (not polygons), I'll encode `(lat, lon)` as a **geohash / H3 / S2 cell** (e.g., Redis `GEOADD` or an integer B-tree column), query the **center + neighbor ring** to avoid cell-boundary misses, and **post-filter** that small candidate set by exact distance.\"*"
        }
      ]
    }
  ],
  "quiz": [
    {
      "type": "mcq",
      "question": "Why does a B-tree index on latitude alone fail to speed up \"find all drivers within 2 km of this rider\"? (Hello Interview Quiz #1)",
      "options": [
        "Latitude values change too frequently for the index to stay current",
        "B-trees only support exact-match lookups, not ranges",
        "It selects a horizontal strip of the earth that still contains a huge number of rows, none ranked by distance",
        "B-trees can't index floating point numbers precisely"
      ],
      "correct": 2,
      "answer": "**It selects a horizontal strip of the earth holding huge numbers of unranked rows.** Even a composite `(lat, lon)` B-tree still sorts primarily on `lat` and only breaks ties on `lon` — 1D sorting cannot preserve 2D closeness."
    },
    {
      "type": "open",
      "question": "Why does **Uber** love **H3 hexagons** over square cells — and what ONE property do Geohash & S2 have that H3 lacks?",
      "answer": "Squares have **2 neighbor types** (4 edge + 4 farther diagonal corners). **Hexagons** have **6 equidistant neighbors**, making ring expansions and surge heatmaps clean. However, unlike Geohash & S2, H3 **does NOT use a space-filling curve** — numerically close H3 IDs aren't reliably close on the map, so you compute ring IDs and run `WHERE h3_cell IN (...)` instead of a numeric range scan."
    },
    {
      "type": "open",
      "question": "Explain **the 3×3 Geohash trick** and why **post-filtering** is still required afterward.",
      "answer": "Two points 10 m apart straddling a cell boundary can have completely different prefixes (`dr5ru` vs `dr5rg`), so scanning 1 cell misses the closest driver! Querying the **center cell + 8 neighbors (9 cells)** eliminates boundary misses, and **exact distance post-filtering** removes false positives sitting in the far corners outside the radius."
    },
    {
      "type": "open",
      "question": "Contrast **Quadtree**, **BKD Tree (Elasticsearch)**, and **R*-Tree (PostGIS GiST)** in terms of disk performance, updates, and polygons.",
      "answer": "**Quadtree:** pointer-heavy, variable depth (Manhattan problem), best **in-memory** (tiles/games). **BKD Tree:** disk-page blocks, median-balanced, **write-once** (bad for churning moving points; powers ES geo). **R*-Tree:** balanced on-disk MBR pages supporting **lines & polygons** (smarter inserts reduce MBR overlap; powers PostGIS GiST)."
    },
    {
      "type": "open",
      "question": "Why does **Google S2** beat **Geohash** for planet-scale queries?",
      "answer": "Geohash treats lat/lon as a flat rectangle, so `1° longitude` shrinks from **~111 km at the equator to 0 at the poles** — warping cells. S2 projects a **cube onto a sphere** for roughly equal-area 64-bit cells everywhere and cleanly handles the **antimeridian (`±180°` wrap)**."
    },
    {
      "type": "twist",
      "question": "You put **2M moving Uber driver pings/sec** into **Elasticsearch** (BKD tree) and query a single 5-char Geohash cell (`dr5ru%`) for dispatch near the equator AND near the North Pole. What breaks across all 3 decisions?",
      "answer": "BKD trees choke on high-churn writes, single-cell prefix queries miss drivers right across edges, and flat Geohash cells distort wildly near the poles.",
      "bullets": [
        "**Fix Write Churn:** Move live moving points out of ES's write-once BKD tree into **encoded integer cells** (e.g., **Redis `GEOADD` / `GEOSEARCH`** or an H3/S2 integer column) — 1 cheap update per ping.",
        "**Fix Boundary Misses:** Query the **neighbor ring** (3×3 for squares, 6-hex ring for H3) instead of 1 cell prefix, then **post-filter** candidates by exact Haversine distance.",
        "**Fix Polar Distortion:** Switch from flat Geohash to spherical **S2** (cube-projected equal-area cells) or **H3** (equidistant hexagons) for global coverage including `±180°` antimeridian crossings."
      ]
    }
  ]
});
