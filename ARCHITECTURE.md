# CivicTrust Architecture

CivicTrust connects citizen reports, ward officer decisions, repair evidence and public progress updates. The Next.js server validates requests, enforces permissions and records workflow changes in a hash-chained audit log.

## Issue-to-repair workflow

[![Six steps from citizen report to public repair status, with branches for out-of-scope reports, duplicates and uncertain evidence](Docs/Diagrams/civictrust-architecture-en.png)](Docs/Diagrams/civictrust-architecture-en.png)

[Full-size English PNG](Docs/Diagrams/civictrust-architecture-en.png) · [Full-size Bangla PNG](Docs/Diagrams/civictrust-architecture-bn.png) · [Interactive workflow](https://civictrust-eight.vercel.app/architecture)

1. **Report.** A citizen submits a photo and provides a GPS location or a map pin.
2. **Analyse.** Gemini identifies the issue type, visible damage and hazards. A visual duplicate check compares candidate issues of the same type within 25 m.
3. **Prioritise.** The server computes a 1–10 urgency score using the visual assessment, road and facility data, report count and time open.
4. **Assign.** A ward officer assigns a contractor or NGO. The work order records a deadline and the corresponding pilot policy reference.
5. **Verify.** The server checks for a fresh after-photo and measured GPS within 15 m. Gemini compares the before and after photos. Uncertain evidence goes to an officer.
6. **Publish.** Approval makes the work order eligible for payment. An officer releases payment, the reporter can confirm or dispute the repair, and progress appears in the public tracker.

## System data flow

```mermaid
flowchart TB
    subgraph Client["Browser · Bangla / English"]
        UI["Citizen · Officer · Contractor · NGO · Admin · Public"]
        Local["Camera, GPS or manual report pin<br/>Offline report queue · Leaflet map and local officer filters"]
        UI --- Local
    end

    subgraph Server["Next.js 16 server"]
        Actions["Server actions<br/>Signed-in account and staff-role checks · input validation"]
        Workflow["Report and duplicate processing · severity formula<br/>Assignment and policy deadlines · repair review<br/>Payment gate · citizen feedback · public views"]
        Actions --> Workflow
        MCP["MCP endpoint /api/mcp<br/>Bearer authentication · validated read-only tools"] --> Workflow
    end

    subgraph AI["AI providers"]
        Gemini["Gemini<br/>Issue, duplicate and repair vision<br/>Policy embeddings"]
        Text["Groq primary → GLM fallback<br/>Bangla and English explanations"]
        ML["ML service (FastAPI + ONNX)<br/>Face and plate blur · road damage (shadow)"]
    end

    subgraph Data["Supabase · server-only access"]
        Auth["Supabase Auth<br/>Google for citizens · email or Google for staff"]
        DB[("Postgres + PostGIS + pgvector<br/>Issues, work orders, ratings, staff accounts, policy chunks<br/>Hash-chained audit records")]
        Photos["Private photo storage<br/>Original kept private · blurred display copy · signed URLs"]
    end

    OSM["OpenStreetMap<br/>Roads, schools, hospitals and area names"]
    Policy["Team-authored pilot service policy"]

    UI <-->|"Server requests and results"| Actions
    Assistant["MCP client / AI assistant"] <-->|"Streamable HTTP"| MCP
    Workflow <--> Gemini
    Workflow <--> Text
    Workflow <--> ML
    Actions <--> Auth
    Workflow <--> DB
    Workflow <--> Photos
    OSM -->|"Reference-data seeding"| DB
    OSM -->|"Cached area lookup"| Workflow
    Policy -->|"Embedding and seed script"| DB
```

The server owns workflow decisions and database writes. The officer page loads the authorized pilot queue in pages, then filters the table and map in the browser; each filter selection avoids a new database request. Opening issue details uses server data, and successful workflow actions refresh the queue.

Road and facility data come from OpenStreetMap. Public figures use official wards when boundaries are loaded, and recorded OpenStreetMap areas until then. Policy retrieval uses Gemini embeddings and pgvector, with severity-based deadline rules available if retrieval fails.

## System components

| Component | Responsibility |
|---|---|
| Next.js web app | Bangla and English screens for citizens, staff and the public. Server actions validate submissions and enforce account, role and organisation permissions. |
| Supabase | Auth handles sign-in. Postgres stores reports, issues, work orders and audit events. PostGIS supports proximity searches and pgvector indexes the pilot policy. |
| Gemini and text providers | Gemini analyses photos, checks duplicates, compares repair evidence and embeds policy text. Groq generates explanations in Bangla and English, with GLM and an optional local model as fallbacks. |
| Private photo storage | Originals stay in private storage. The optional ONNX service produces blurred copies, and only officer-approved blurred copies can appear publicly. |
| OpenStreetMap | Supplies road, facility and area data used in prioritisation and public views. |

## Integration boundaries

- The server applies the scoring formula, workflow rules and payment eligibility checks. Officers can correct AI assessments, and the audit log records those corrections.
- The officer assistant uses read-only tools. The MCP endpoint exposes authenticated read-only tools to compatible clients. Open311 exposes authenticated GeoReport v2 reads in JSON and XML.
- Vercel Cron or n8n can call the authenticated overdue check to record missed deadlines.
- The YOLOX road-damage pipeline is implemented. Model training and evaluation are pending.

[MCP guide](Docs/MCP_GUIDE.md) · [Open311 guide](Docs/OPEN311_GUIDE.md) · [Developer setup](web/README.md)
