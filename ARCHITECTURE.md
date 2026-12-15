# CivicTrust Architecture

CivicTrust connects citizen reports, ward officer decisions, repair evidence and public progress updates. The Next.js server validates requests, enforces permissions and records workflow changes in a hash-chained audit log.

## Issue-to-repair workflow

<a href="Docs/Diagrams/civictrust-repair-workflow-en.svg"><picture><source media="(prefers-color-scheme: dark)" srcset="Docs/Diagrams/civictrust-repair-workflow-en-dark.svg"><img src="Docs/Diagrams/civictrust-repair-workflow-en.svg" alt="Six steps from citizen report to public repair status, with branches for out-of-scope reports, duplicates and uncertain evidence"></picture></a>

[Full-size SVG](Docs/Diagrams/civictrust-repair-workflow-en.svg) · [English PNG](Docs/Diagrams/civictrust-architecture-en.png) · [Bangla SVG](Docs/Diagrams/civictrust-repair-workflow-bn.svg) · [Bangla PNG](Docs/Diagrams/civictrust-architecture-bn.png) · [Interactive workflow](https://civictrust-eight.vercel.app/architecture)

1. **Report.** A citizen submits a photo and provides a GPS location or a map pin.
2. **Analyse.** Gemini identifies the issue type, visible damage and hazards. A visual duplicate check compares candidate issues of the same type within 25 m.
3. **Prioritise.** The server computes a 1–10 urgency score using the visual assessment, road and facility data, report count and time open.
4. **Assign.** A ward officer assigns a contractor or NGO. The work order records a deadline and the corresponding pilot policy reference. Optional [work phases](web/BACKEND_CONTRACT.md#phased-work-and-unfinished-handovers) track evidence, partial settlements and reassignment of unfinished work.
5. **Verify.** The server checks for a fresh after-photo and measured GPS within 15 m. Gemini compares the before and after photos. Uncertain evidence goes to an officer.
6. **Publish.** Approval makes the work order eligible for payment. An officer releases payment, the reporter can confirm or dispute the repair, and progress appears in the public tracker.

## System data flow

<a href="Docs/Diagrams/civictrust-data-flow.svg"><picture><source media="(prefers-color-scheme: dark)" srcset="Docs/Diagrams/civictrust-data-flow-dark.svg"><img src="Docs/Diagrams/civictrust-data-flow.svg" alt="Browser requests and reference data enter the Next.js server, which calls AI services, reads and writes Supabase data, and serves public views and authenticated APIs"></picture></a>

The server owns workflow decisions and database writes. The officer page loads the authorized pilot queue in pages, then filters the table and map in the browser; each filter selection avoids a new database request. Opening issue details uses server data, and successful workflow actions refresh the queue.

Road and facility data come from OpenStreetMap. Public figures use official wards when boundaries are loaded, and recorded OpenStreetMap areas until then. Policy retrieval combines keyword and vector search over contextualised policy sections. The assistant can rewrite queries and use the accountability graph to connect issues, work orders and assignees. Severity-based deadline rules remain available if retrieval fails.

## System components

| Component | Responsibility |
|---|---|
| Next.js web app | Bangla and English screens for citizens, staff and the public. Server actions validate submissions and enforce account, role and organisation permissions. |
| Supabase | Auth handles sign-in. Postgres stores reports, issues, work orders and audit events. PostGIS supports proximity searches and pgvector indexes the pilot policy. |
| Gemini and text providers | Gemini handles photos and policy embeddings. A configured OpenAI key enables gpt-6-luna for text with Groq fallback. Without it, Groq stays primary. GLM and optional Ollama provide further explanation fallbacks. |
| Private photo storage | Originals stay in private storage. The optional ONNX service produces blurred copies, and only officer-approved blurred copies can appear publicly. |
| OpenStreetMap | Supplies road, facility and area data used in prioritisation and public views. |

## Integration boundaries

- The server applies the scoring formula, workflow rules and payment eligibility checks. Officers can correct AI assessments, and the audit log records those corrections.
- The officer assistant uses read-only tools. The MCP endpoint exposes authenticated read-only tools to compatible clients. Open311 exposes authenticated GeoReport v2 reads in JSON and XML.
- YOLOX-S v2 has completed training and RDD2022 evaluation with 58.40% test mAP@0.5. Its [verified evidence](ml-service/yolox/evidence/v2-final/README.md) covers the model that now runs on the inference service in shadow mode. It replaced YOLOX-Nano v1 on 15 December 2026. Dhaka validation is pending.
- Vercel Cron or n8n can call the authenticated overdue check to record missed deadlines.
- The [Kaggle evidence](ml-service/yolox/README.md#kaggle-evidence) traces the earlier YOLOX-Nano v1 from GPU training in version 3 to CPU verification and testing in version 4. Keep road-damage detection off or in shadow mode until the [Dhaka evaluation and shadow review](ml-service/yolox/README.md) are complete.

[MCP guide](Docs/MCP_GUIDE.md) · [Open311 guide](Docs/OPEN311_GUIDE.md) · [Developer setup](web/README.md)
