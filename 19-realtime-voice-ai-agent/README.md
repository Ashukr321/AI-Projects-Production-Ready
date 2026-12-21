<p align="center"><img src="../assets/banners/19.svg" alt="19 · Real-time Voice AI Agent" width="100%"></p>

# 19 · Real-time Voice AI Agent for Call Centers — Senior System Design

> **Senior tier.** A phone agent that answers inbound calls for a bank or clinic: books appointments, answers questions, verifies identity, and transfers to humans. The defining constraint is **latency**. Humans notice a pause longer than about 800 ms, so the whole speech-to-text → LLM → text-to-speech loop must fit in that time.

## 1. Context
- 5k concurrent calls at peak across 200 customers, connected over phone lines (SIP) and web calls (WebRTC).
- Callers interrupt, talk over the agent, use accents, and call from noisy places.
- Regulated industries: call recording consent, PCI (card numbers spoken aloud), HIPAA.

## 2. Requirements and SLOs
**Functional:** answer calls, hold a natural conversation, call tools (calendar, CRM), take DTMF and voice input, warm-transfer to a human with a summary, record and transcribe calls, analytics.

| SLO | Target |
|---|---|
| Voice-to-voice latency (end of user speech → first agent audio) | **p50 ≤ 600 ms, p95 ≤ 900 ms** |
| Barge-in reaction (user interrupts → agent stops) | ≤ 200 ms |
| Call setup success | 99.95% |
| Dropped calls caused by the platform | < 0.1% |

## 3. Latency budget (the core of the design)
| Stage | Budget |
|---|---|
| Network in (phone carrier → media server) | 50 ms |
| End-of-speech detection (VAD + endpointing) | 150–250 ms |
| Streaming speech-to-text final | 100 ms (already streaming during speech) |
| LLM time to first token | 250–350 ms |
| Text-to-speech first audio chunk | 100 ms |
| Network out | 50 ms |
| **Total** | **~700–900 ms**, so **every stage must stream**, and the LLM, speech services and media server must be in the same region |

## 4. Scale and cost model
| Metric | Estimate |
|---|---|
| Concurrent calls | 5k peak, avg 4 min, ~1.5M min/month |
| Audio | 5k × 8 kHz telephony audio, ~64 kbps each way ≈ 640 Mbps bidirectional |
| Cost per minute | STT ~$0.006 + LLM ~$0.01 + TTS ~$0.015 + phone line ~$0.01 ≈ **$0.04/min** (vs ~$0.50–1/min for a human agent) |
| Media servers | ~200 calls per node (CPU for audio processing) → ~30 nodes + N+2 |

## 5. Architecture
```mermaid
flowchart LR
  PSTN[Phone network / SIP carrier] --> SBC[SIP Edge / SBC]
  WEB[WebRTC clients] --> SFU[WebRTC Gateway]
  SBC & SFU --> MS[Media Servers<br/>audio frames, VAD, echo cancel]
  MS <-->|bidirectional stream| CO[Conversation Orchestrator<br/>1 actor per call]
  CO <-->|streaming| STT[Streaming STT]
  CO <-->|streaming| LLM[LLM - tool calling]
  CO <-->|streaming| TTS[Streaming TTS]
  CO --> TOOLS[Tools: calendar, CRM, KB]
  CO --> XFER[Transfer Service → human queue]
  MS --> REC[(Recordings - encrypted)]
  CO -->|events| K[(Event Stream)] --> AN[Analytics, QA scoring, transcripts]
  CP[Control plane: agent configs, prompts,<br/>phone numbers, routing] --> CO
```

## 6. Key components
| Component | Senior-level concern |
|---|---|
| Media servers | Real-time audio processing with no garbage-collection pauses (Go, Rust or C++, **not** Node for this layer), jitter buffers, echo cancellation so the agent doesn't hear itself |
| Turn detection | Voice-activity detection plus a semantic end-of-turn model: "my number is… 5, 5, 2…" shouldn't trigger a reply. Too eager cuts users off, too slow feels laggy |
| Conversation orchestrator | One stateful actor per call. Pipelines partial speech-to-text → **speculative LLM start** on a likely end of turn, cancelled if the user keeps talking |
| Barge-in | When the user speaks while text-to-speech is playing: stop playback within 200 ms, cancel the pending LLM and TTS calls, cut the agent's last turn in history to what was actually heard |
| Filler and latency masking | Instant acknowledgements ("Sure, let me check that…") while slow tools run |
| Transfer | Warm transfer: a SIP REFER or bridge to a human queue, with the AI summary pushed to the agent's desktop screen |

## 7. Critical flow: one turn with interruption
<!-- archify:19-turn-flow -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../diagrams/svg/19-turn-flow-dark.svg">
  <img src="../diagrams/svg/19-turn-flow-light.svg" alt="One turn with interruption: Caller speaks → Streaming STT → End of turn? → Speculative LLM → Stream TTS → Barge-in → Stop + truncate">
</picture>

<details>
<summary>Text version</summary>

```mermaid
sequenceDiagram
  Caller->>Media: audio frames (20ms)
  Media->>STT: stream
  STT-->>Orch: partials... "I want to move my appointment"
  Orch->>Orch: end-of-turn predicted (VAD silence 200ms + semantic)
  Orch->>LLM: start (speculative)
  LLM-->>Orch: tokens "Sure — which day works..."
  Orch->>TTS: stream sentence chunks
  TTS-->>Media: audio → caller
  Caller->>Media: speaks over agent ("Friday")
  Media->>Orch: barge-in (VAD)
  Orch->>Media: stop playback; cancel TTS/LLM
  Orch->>Orch: truncate history to heard text
```

</details>
<!-- /archify:19-turn-flow -->

## 8. Deep dives
1. **Call stickiness and failover.** A call is a stateful actor on one node. If the node dies, the media session is re-established through the SIP edge onto a new node, and the actor's state is rebuilt from the event log (transcript so far). The user hears a ~1 s gap instead of a dropped call.
2. **Region placement.** Media servers, speech services and the LLM must be co-located. Pick the region by the caller's phone number or carrier entry point. Calls crossing an ocean add ~150 ms.
3. **PCI / sensitive input.** When a card number is collected, switch to DTMF keypad capture or a secure payment IVR, **pause recording and transcription**, and send only a token to the tools.
4. **Quality evaluation.** Automatic QA scoring of transcripts (resolution, policy adherence, sentiment), plus a regression suite of simulated calls run against new prompts and models with a synthetic caller agent.

## 9. Data and consistency
| Data | Store |
|---|---|
| Live call state | In memory (actor) + event log to a Redis stream for recovery |
| Transcripts, events | Kafka → ClickHouse (analytics) + MongoDB (per-call view) |
| Recordings | Object storage, encrypted with per-tenant keys, retention policies |
| Agent configs, prompts | Postgres, versioned, pinned per call |

## 10. Failure modes
| Failure | Mitigation |
|---|---|
| LLM latency spike | Hedged requests (a second provider after 400 ms), filler phrases, smaller fallback model |
| STT provider outage | Fail over to a second STT vendor. As a last resort, a DTMF menu fallback ("press 1 for…") |
| Media node crash | SIP re-INVITE to a new node, rebuild state from the event log |
| Agent loops or confusion | Turn counter, repeated-intent detection, automatic transfer to a human |
| Carrier issues | Multiple SIP trunks, failover routing |

## 11. Security and compliance
- Recording consent announcement per jurisdiction. Recording paused during sensitive capture.
- Voice identity verification through knowledge-based questions or one-time codes, never by voice alone, because of deepfake risk.
- HIPAA/PCI scope reduced by tokenizing sensitive data and isolating those services.

## 12. Evolution path
- **v1:** WebRTC only, single region, a half-duplex turn-based agent (no barge-in), one tool.
- **v2:** phone/SIP, barge-in, warm transfer, recordings and QA.
- **v3:** speculative LLM, multi-region, simulated-caller regression suite, outbound campaigns.

## 13. Key decisions
| Decision | Rejected option | Why |
|---|---|---|
| Cascaded STT → LLM → TTS | One speech-to-speech model | Control over tools, auditability and vendor choice. Re-evaluate as speech-to-speech models mature |
| Media layer in Go/Rust, business logic in Node | All Node | Real-time audio can't tolerate garbage-collection pauses |
| Stateful actor per call | Stateless request/response | A conversation is a long-lived stream, so stateless adds latency |

## Real-world use cases
- Clinic and salon appointment booking by phone
- Restaurant reservations and order status calls
- Insurance first-notice-of-loss intake
- Customer support hotlines with handoff to humans

## How to implement it for real
- Stack: browser WebRTC demo first, then a telephony provider trial number for real calls
- MVP: streaming STT → LLM → streaming TTS, one booking tool, barge-in, latency per stage logged
- Show it off: a recorded call with a measured voice-to-voice latency chart

## 14. Questions a senior interviewer will ask
- Break down your 800 ms budget. Which stage do you attack first, and how?
- How do you test voice agents before release, when every call is different?
- What happens to an in-progress call during a deploy? (Draining: nodes stop taking new calls and wait for existing ones to end.)
