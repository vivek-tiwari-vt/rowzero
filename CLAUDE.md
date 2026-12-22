# CLAUDE.md — Auto-Loaded Project Context for Claude Code

Read `AGENTS.md` and `docs/01-PRD.md` through `docs/06-IMPLEMENTATION-TASK-CHECKLIST.md` before making architectural or implementation changes.

## Critical Rules
1. Keep `/LICENSE` (Apache-2.0) intact at the repository root.
2. Call Nebius Token Factory (`NEBIUS_BASE_URL`) directly using the official `openai` SDK—never introduce third-party LLM routers.
3. Isolate `NVIDIA/structured-data-models` (`Kumo-Labs TLP` and `KumoTabular`) inside `services/gpu_worker/adapters/tabular_foundation.py` and verify exact upstream signatures via `scripts/verify_phase0.py`.
4. Enforce read-only DuckDB SQL / AST-sandboxed Python verification for every numeric claim in `forensics_agent.py`.
5. Follow the third-edition design system in `docs/03-DESIGN-SYSTEM-AND-FRONTEND.md`: plain names, one question per screen, every chart in a `ChartCard` that explains itself, tabular numbers, verified numbers that open their query, no sign-in needed to judge.
6. Check off completed tasks in `docs/06-IMPLEMENTATION-TASK-CHECKLIST.md` only after automated tests pass.
