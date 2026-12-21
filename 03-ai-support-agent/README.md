<p align="center"><img src="../assets/banners/03.svg" alt="03 · AI Customer Support Agent" width="100%"></p>

# 03 · AI Customer Support Agent — System Design

## 1. Problem
An e-commerce company wants an AI agent in its chat widget. The agent answers FAQs, checks order status, starts refunds and updates addresses by calling backend services. When it can't help, it hands the conversation to a human with full context.

## 2. Requirements
**Functional**
- Real-time chat between the customer and the AI, and between the customer and a human agent.
- The AI calls backend tools: order lookup, refund, address change, knowledge-base search.
- Write actions need explicit customer confirmation.
- Escalation to the human agent queue, with an AI summary.

**Non-functional**
- First reply token in under 2 s.
- **The AI must never act on another customer's data.**
- Every tool call is audited.
- The bot resolves at least 60% of conversations without escalation (target metric).

## 3. Capacity estimation
| Metric | Assumption | Result |
|---|---|---|
| Conversations/day | 100k | |
| Messages/conversation | 8 | 800k msgs/day ≈ **10 msg/s avg, 80 peak** |
| Concurrent connections | ~5% of daily convos live at peak | **~5k WebSockets** |
| LLM calls/message | 1–3 (agent loop) | ~1.5M LLM calls/day |
| Human agents | 40% escalation × 100k / 50 per agent/day | ~800 agent-shifts/day (bot cuts this) |

**Takeaway:** connections are long-lived and stateful, so the socket tier needs a pub/sub backplane. The agent loop multiplies LLM calls, so iterations are capped.

## 4. High-level architecture
```mermaid
flowchart LR
  W[Customer Widget] <-->|WebSocket| RT[Realtime Gateway<br/>Socket.IO cluster]
  D[Agent Dashboard] <-->|WebSocket| RT
  RT <--> PS[(Redis Pub/Sub + presence)]
  RT --> CONV[Conversation Service]
  CONV --> ORCH[Agent Orchestrator]
  ORCH <--> LLM[LLM API]
  ORCH --> TOOLS[Tool Executor<br/>authz + validation]
  TOOLS --> OMS[Order Service]
  TOOLS --> PAY[Refund/Payment Service]
  TOOLS --> KB[KB Search - RAG]
  CONV --> DB[(MongoDB: conversations, messages, audit)]
  CONV --> ROUTE[Routing Service<br/>escalation queue]
  ROUTE --> RT
```

## 5. Core components
| Component | Responsibility |
|---|---|
| Realtime gateway | Holds connections. Rooms per conversation. Redis adapter so any node can deliver to any socket |
| Conversation service | Owns the state machine: `bot → awaiting_confirmation → waiting_human → human → closed` |
| Agent orchestrator | Runs the LLM ↔ tool loop with a max-iteration cap and timeouts |
| Tool executor | Validates arguments against a schema, **injects `customerId` from the session**, checks ownership, applies business limits, writes the audit log |
| Routing service | Skill-based queue for human agents, tracks agent presence and load |
| Intent/sentiment classifier | A small, fast model that flags anger, legal threats or VIP customers so they escalate early |

## 6. Agent loop flow
<!-- archify:03-agent-loop -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../diagrams/svg/03-agent-loop-dark.svg">
  <img src="../diagrams/svg/03-agent-loop-light.svg" alt="Agent loop flow: Customer message → LLM picks next step → Run tool → Tool result → Final answer">
</picture>

<details>
<summary>Text version</summary>

```mermaid
sequenceDiagram
  Customer->>Gateway: "Where is order 123?"
  Gateway->>Orchestrator: message + session(customerId)
  Orchestrator->>LLM: history + tool definitions
  LLM-->>Orchestrator: tool_call getOrderStatus(123)
  Orchestrator->>Tools: execute (customerId from session)
  Tools->>OMS: GET order 123 where customerId = X
  OMS-->>Tools: shipped, ETA Fri
  Tools-->>Orchestrator: result (audited)
  Orchestrator->>LLM: tool result
  LLM-->>Orchestrator: final text (stream)
  Orchestrator-->>Customer: "Shipped, arriving Friday"
```

</details>
<!-- /archify:03-agent-loop -->

## 7. Deep dives
**Safety of actions**
- Authorization lives in the tool layer, never in the prompt. Even if prompt injection persuades the model to call `refund(orderOfSomeoneElse)`, the ownership check fails.
- Write tools are two-phase: the LLM proposes, the UI shows a confirmation card, the customer clicks, then the action runs. Refund amounts are capped in code.

**Escalation**
- Escalation triggers when the model calls `escalate`, when the classifier flags the conversation, when the bot fails twice, or when the customer asks for a human.
- The handoff packet contains the transcript, the AI summary, detected intent and the tool calls made. The human doesn't have to ask again.

**Loop control**
- At most 5 tool iterations and a 20 s budget per turn. Repeating the same tool call with the same arguments short-circuits.

## 8. Data model
- `conversations {customerId, status, assignedAgentId, summary, sentiment, channel}`
- `messages {conversationId, role: user|assistant|tool|agent, content, toolCall{name,args,result}}`
- `audit_log {conversationId, tool, args, result, actor: ai|human, ts}`: append-only
- `kb_articles {title, body, embedding}`

## 9. Scaling
- **WebSockets:** horizontal Socket.IO nodes with the Redis adapter, plus sticky sessions at the load balancer.
- **Orchestrator:** stateless. Conversation state is loaded per turn from Mongo, with the last N messages cached in Redis.
- **LLM:** route classification to a small model and reasoning to a large one. Use prompt caching for the system prompt and tool definitions.

## 10. Reliability
- If the LLM is down, show "connecting you to an agent" and auto-escalate.
- If a tool fails (for example the order service times out), the model is told the tool failed and offers to escalate. It must not make up a status.
- Messages are saved before delivery. The client resumes from the last message id after reconnecting.

## 11. Security
- Customer identity comes from the store's signed session token (JWT) handed to the widget.
- PII is masked in logs. The full audit trail is retained.
- Rate limits per customer and per IP.

## 12. Metrics
Bot resolution rate, escalation rate, tool error rate, CSAT, time to human, and cost per conversation.

## 13. Trade-offs
| Decision | Alternative | Why |
|---|---|---|
| Authorization in tools | "Only access your own data" in the prompt | Prompts aren't a security boundary |
| Two-phase writes | Direct execution | Prevents irreversible mistakes |
| WebSocket | SSE + POST | Two-way events: typing, confirmation, agent takeover |

## Real-world use cases
- D2C / Shopify-style stores: order tracking, returns, address changes
- Food delivery and quick commerce: "where is my order", refunds
- Telecom and ISP: plan info, recharge issues, ticket creation
- SaaS products: account and billing questions with human handoff

## How to implement it for real
- Data: build a mock store (Mongo seed with customers + orders) or a Shopify development store via its Admin API
- MVP: embeddable widget, 3 tools (order status, KB search, refund with confirmation), human dashboard
- Show it off: a demo video of an injection attempt ("refund someone else's order") being blocked by the tool's authz
