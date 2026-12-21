<p align="center"><img src="../assets/banners/16.svg" alt="16 · AI Travel Planner Agent" width="100%"></p>

# 16 · AI Travel Planner Agent — System Design

## 1. Problem
A user says "5 days in Japan in April, $2k budget, love food and temples, hate early mornings". An agent researches flights, hotels, attractions, travel times and weather through external APIs, builds a day-by-day itinerary on a map, keeps it within budget, and re-plans when the user changes something.

## 2. Requirements
**Functional**
- Conversational planning, producing a structured itinerary (days → activities with time, place, cost and travel time).
- Live data: flights, hotels, places, opening hours, routes, weather.
- Edit by chat ("swap day 2 and 3", "cheaper hotel") or by drag-and-drop. Share and export.
- Booking via deep links or affiliate links. **The agent never pays.**

**Non-functional**
- First itinerary in under 30 s, streamed progressively.
- Respect strict rate limits and per-call costs of third-party APIs.
- Itineraries are feasible: opening hours, travel times and budget are checked in code.

## 3. Capacity estimation
| Metric | Assumption | Result |
|---|---|---|
| Plans/day | 50k new + 200k edits | **~3 plans/s, peak ~30** |
| Tool calls/plan | ~25 (search, places, routes) | ~1.25M external API calls/day: **cost and quotas dominate** |
| Cache hit potential | Popular cities and places repeat heavily | 70%+ of place/route lookups can come from cache |

**Takeaway:** an agent with many tools on top of expensive, rate-limited APIs. **Caching and a tool budget per plan** are core design concerns.

## 4. High-level architecture
```mermaid
flowchart LR
  C[Client: chat + map + itinerary] <-->|SSE/WebSocket| API[API]
  API --> PL[Planner Orchestrator]
  PL --> AG[Agent LLM - Claude<br/>tool calling]
  AG --> TL[Tool Layer]
  TL --> FL[Flights API]
  TL --> HT[Hotels API]
  TL --> PLC[Places / POI API]
  TL --> RT[Routing API]
  TL --> WX[Weather API]
  TL --> CACHE[(Cache: places, routes, prices TTL)]
  TL --> RL[Rate limiter + budget per plan]
  PL --> SOL[Constraint Checker - code<br/>hours, travel time, budget]
  PL --> DB[(MongoDB: trips, versions, preferences)]
```

## 5. Core components
| Component | Responsibility |
|---|---|
| Preference extractor | Turns chat into a structured profile `{dates, budget, pace, interests[], dislikes[], travelers}` |
| Planner orchestrator | Phases: **research** (gather candidates through tools) → **draft** (LLM proposes a day plan as JSON) → **validate** (code) → **repair** (LLM fixes violations) → stream to the client |
| Tool layer | A typed wrapper per provider: normalized output, caching (places 7 days, routes 1 day, prices 15 minutes), per-provider rate limits, cost accounting |
| Constraint checker (plain code) | Opening hours, travel time between consecutive stops, day length, budget total, "no activities before 10am" |
| Itinerary store | Versioned. Every edit creates a new version, so the user can undo |

## 6. Planning flow
<!-- archify:16-planning-flow -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../diagrams/svg/16-planning-flow-dark.svg">
  <img src="../diagrams/svg/16-planning-flow-light.svg" alt="Planning flow: Preferences → Research → Draft itinerary → Validate → Stream itinerary">
</picture>

<details>
<summary>Text version</summary>

```mermaid
sequenceDiagram
  User->>API: "5 days Japan, $2k, food+temples"
  API->>Orchestrator: preferences
  Orchestrator->>Agent: research with tools (budget 30 calls)
  Agent->>Tools: flights, hotels, places (cached)
  Orchestrator->>Agent: draft itinerary JSON
  Orchestrator->>Checker: validate
  loop until valid (max 2)
    Checker-->>Orchestrator: violations
    Orchestrator->>Agent: repair these
  end
  Orchestrator-->>User: stream day-by-day + map pins
```

</details>
<!-- /archify:16-planning-flow -->

## 7. Deep dives
- **LLM proposes, code checks:** LLMs are bad at arithmetic and time maths. Feasibility (hours, routes, budget) is computed in code, and violations go back to the LLM as feedback.
- **Incremental re-planning:** "make day 3 cheaper" re-plans day 3 only and keeps everything else fixed. Cheaper and less surprising for the user.
- **Tool budget:** a maximum number of tool calls per plan, plus deduplication of identical calls within a run, plus caching. Prices are always labeled with when they were fetched, since they're stale by nature.
- **Bookings:** deep links to the provider with the details filled in. The user completes payment on the provider's site, so the agent never handles cards.

## 8. Data model
- `trips {userId, title, preferences{}, currentVersion}`
- `trip_versions {tripId, v, days[{date, items[{time, placeId, name, cost, travelMins}]}], totalCost, createdBy: ai|user}`
- `places_cache {placeId, data, fetchedAt}` with TTL indexes
- `tool_calls {tripId, tool, args, costUsd, cached, latencyMs}`

## 9. Scaling and reliability
- The orchestrator is stateless. Long planning runs as a job, with progress streamed through pub/sub.
- If a provider is down, skip that data type with a note ("live hotel prices unavailable") rather than failing the plan.
- Shared trips are served from a read-only cached snapshot.

## 10. Security
- API keys for providers live server-side only, with per-provider spend caps.
- Location and travel dates are personal data: private by default, with explicit share links.
- Prompt injection from place descriptions and reviews: treated as data, and tools are read-only.

## 11. Trade-offs
| Decision | Alternative | Why |
|---|---|---|
| Phased orchestrator | A free-running agent | Bounded cost and latency, and outcomes are testable |
| Code constraint checker | Trust the LLM's itinerary | Feasibility errors (closed museums, 3-hour transfers) ruin trust |
| Deep-link booking | In-app checkout | No payment or PCI scope, and no liability for bookings |

## Real-world use cases
- Travel agencies creating itineraries faster
- Online travel apps: AI trip-planning feature
- Corporate travel desks
- Tourism boards promoting local experiences

## How to implement it for real
- APIs: OpenStreetMap / Nominatim and OSRM for places and routes, Open-Meteo for weather (free), Amadeus Self-Service test APIs for flights and hotels
- MVP: chat → preferences → tool research → itinerary JSON → code constraint check → map view
- Show it off: an itinerary where the checker caught and fixed a closed attraction or an impossible transfer
