# Feature Map: RowZero 3.0

User-facing features and the one name each goes by. A feature's row is updated in the same commit that changes the feature. Status: `planned`, `built` (tests pass), `live-verified` (checked against the Nebius GPU and Token Factory).

| Feature | Where | Phase | Status |
|---|---|---|---|
| Six seeded industry workspaces | Loaded at API startup when the database is empty (`services/seeder.py`) | 1 | built |
| Column profiling and PII masking | `services/profiler.py`; reached through `/connect` once the ingest endpoint exists (Phase 3) | 1 | built (service only) |
| Row scoring engine (three tiers) | `services/gpu_worker`: `POST /score`, `POST /context/sync`; the two CPU tiers are tested, the GPU tier is written and untested | 2 | built (CPU tiers) |
| Drift (OOD) score | `services/gpu_worker/adapters/ood_sentinel.py`; returned with every score | 2 | built |
| Checkpoint and SIGTERM recovery | `services/gpu_worker`: S3 checkpoint per workspace, `POST /preemption/simulate` | 2 | built |
| Workspace switcher | Top bar; `GET /workspaces` | 4 | planned |
| Engine / Token Factory status strip | Top bar; `GET /health` | 4 | planned |
| Keyboard shortcuts | Global; `?` modal | 4 | planned |
| Policy hot-deploy editor | `/` left rail; `PUT /workspaces/{slug}/policy` | 4 | planned |
| Anchor cards | `/` left rail | 4 | planned |
| Lever cost editor | `/` left rail; `PUT /workspaces/{slug}/policy` | 4 | planned |
| Live stream grid | `/` centre; `GET /workspaces/{slug}/stream` (SSE) | 4 | planned |
| Zero-day burst | `/` toolbar; `POST /workspaces/{slug}/stream/control` | 4 | planned |
| Net Value Saved banner | `/` toolbar | 4 | planned |
| Row Inspector: class bars | `/` right drawer, tab A | 4 | planned |
| Row Inspector: Delta-EV cards | `/` right drawer, tab A; `POST /workspaces/{slug}/score`, `POST /decisions/{id}/approve` | 4 | planned |
| Row Inspector: What-If | `/` right drawer, tab A; `POST /workspaces/{slug}/what-if` | 4 | planned |
| Row Inspector: Override & Teach | `/` right drawer, tab A; `POST /decisions/{id}/feedback` | 4 | planned |
| Forensics with SQL provenance pills | `/` right drawer, tab B; `POST /decisions/{id}/forensics` | 4 | planned |
| Visual Evidence | `/` right drawer, tab B | 4 | planned |
| Benchmark Arena | `/arena`; `POST /workspaces/{slug}/arena/run` | 4 | planned |
| Connect wizard (CSV/Parquet + image drop) | `/connect`; `POST /workspaces`, `POST /workspaces/{slug}/ingest` | 4 | planned |
| FinOps calculator | `/finops` | 4 | planned |
| Spot preemption drill | `/finops`; `POST /finops/simulate-preemption` | 4 | planned |
