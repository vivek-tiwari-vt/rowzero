# Run and verify RowZero on Nebius

The [Compose overlay](../docker-compose.nebius.yml) puts the Next.js site, API, PostgreSQL, Redis, RustFS and the CUDA worker on **one Nebius AI Cloud GPU VM**. Language requests go directly from the API to Nebius Token Factory. RustFS stores checkpoints on the VM's disk. No desktop service or external scoring worker is needed.

**Evidence so far.** The merged configuration, fake provider responses and failure paths have been checked offline. The images still need a Linux build and a live pass on the intended hardware. This guide does not provision a VM or establish that an account has credits, quota or model access.

## Before spending anything

In a clean checkout with Make, Python 3.11+ and Docker Compose 2.24.4+ run

```bash
git rev-parse HEAD
make nebius-dry-run
```

This merges the real files with disposable values, ignores the development environment and checks the configuration without contacting Docker Engine or a provider. The regular development stack and the older worker-only file are separate.

Check both account balances, expiry dates, eligible products and regions, taxes, payment method and other running resources. Set separate allowances for verification and judging. Include VM startup, model downloads, disk, IP, data transfer and time to stop. [Budgets](https://docs.nebius.com/signup-billing/budgets) send alerts. They cannot enforce a hard spending limit. If credits must be the only payment source, verify that condition in the account before starting. Leave the VM off if you cannot bound the charge.

## Verify the GPU first

Use a fresh x86-64 Linux VM with one supported NVIDIA GPU, a compatible driver for CUDA 12.6, Docker Engine with NVIDIA Container Toolkit, the tools above, and enough disk for the images and weights. Check the [available presets](https://docs.nebius.com/compute/virtual-machines/types), [current rates](https://docs.nebius.com/compute/resources/pricing) and actual quota first. The VM must reach container registries, package indexes, Hugging Face and Token Factory. Use sample data only.

Record the exact VM ID, UTC start time, cost estimate and an independent deadline to stop it through the cloud control plane. Keep ingress private for verification. On that VM, from a clean checkout of the same revision, run

```bash
nvidia-smi
make nebius-cuda
```

This builds only the worker, downloads weights into a named cache and runs the eight CUDA tests with temporary in-memory checkpoints. No Token Factory key is needed. A missing GPU, missing weights, skipped case or fallback is a failed rehearsal. Check that **eight tests pass**. The run must precede the long-lived worker so that both copies of the weights do not occupy VRAM together. The CUDA classifier supports up to eight observed labels. The six included businesses fit that limit.

## Configure the site on the VM

Choose a lower-case public HTTPS origin with no path, trailing slash or explicit default port. Use a single trusted reverse proxy that sets the forwarding headers and forwards only to `127.0.0.1:3000`. Restrict access until verification passes. A [Nebius Tunnel](https://docs.nebius.com/tunnels/quickstart) to that VM port is an option for a rehearsal. Never expose the database, store, API, worker or credentials. Changing the site address requires rebuilding the web image.

In a clean login shell on the VM, create the ignored `.env.nebius.local` once with mode 0600. The prompt hides the Token Factory key. Use a dedicated restricted key. The generated database and storage credentials belong only to this deployment. Keep them with the persistent volumes. Shell variables take precedence over the file.

```bash
make nebius-init
make nebius-config
```

The file stays on the VM. Keep the resolved Compose JSON and container environment private as they include credentials. The API receives the Token Factory key. The GPU worker receives no provider key. The profile disables additional GPU rentals, paid Own AI and Arena calls, tracing and third-party actions.

## Run the live checks

Check the remaining time and allowances before each step. Stop at the first failure.

```bash
make nebius-up
make nebius-check
make nebius-seed
make nebius-check
```

The API lists models during startup. The [probe](../scripts/check_nebius.py) goes through the web proxy, checks the bundled sorter and its exam, checks configured model IDs and scores a what-if request in each sample business. It checks primary CUDA telemetry, allocated VRAM, class probabilities and applicable quantiles. Seeding writes fictional orders in the fresh database. It skips Arena and Workshop to avoid replacing the GPU scorer. Both probes must pass. Neither test proves a language model produced a useful answer.

**The next command spends Token Factory credits.** Run it once only after checking the remaining allowance.

```bash
make nebius-nvidia
```

The [evaluator](../apps/api/evals/run.py) uses a separate temporary database and an in-process fixture for order scoring. It requires `nvidia/Nemotron-3.5-Super-VL` in the catalog, selection and every response, complete token usage, verified report figures and passing image and report cases. Check the exit status and [report directory](../apps/api/evals/reports). A missing cost is unknown. Review failures before retrying. This test exercises real Token Factory inference independently of the CUDA checks.

The profile allows an estimated $0.10 per UTC day for general app calls. Each evaluation starts a **separate** ledger with its own allowance at the configured daily rate. Multiple runs, midnight UTC, provider retries and other workloads can all change actual spend. Check the provider's usage. The application cannot stop the VM.

For public access test `/watch`, `/app/orders`, `/app/record` and a verified report from a clean signed-out browser on desktop and mobile. Compare two fictional inputs that should change the answer. Save the Git revision, UTC times, region, device, model IDs, response times, verified query and measured charges. Avoid recording tokens, private data or full environment dumps. Share a URL only after confirming access for the entire judging period.

Try `/ai/sort-freight-messages` without signing in. This CPU classifier runs on the VM and uses 90 bundled fictional messages. It requires no language call. After verifying the site, set `ROWZERO_ORIGIN` to the site's HTTPS origin and compare the browser result with this request. Both should answer `route`.

```bash
curl -fsS "${ROWZERO_ORIGIN:?Set the verified HTTPS origin}/api/v1/own-ai/sort-freight-messages/ask" \
  -H 'Content-Type: application/json' \
  -d '{"question":"The carrier has cancelled the lane"}'
```

For an independent training check, use [the included freight messages](../README.md#train-and-download-a-freight-sorter). Run the ZIP on the VM with `python3 -I -S predict.py "The carrier has cancelled the lane"`. Check that a second visitor cannot download the model. Open the fictional model to users and compare the same question through the supplied HTTP example. This page allows anonymous questions. Use the ZIP for a private integration. This test trains a text classifier on the VM's CPU. It provides no evidence of a LoRA run or a private managed endpoint.

## Stop and reconcile

Run `make nebius-stop` to stop the containers. **Then stop the specific VM in the Nebius console** or use `nebius compute instance stop --id <VM_ID>` from an authenticated control machine. Verify the VM shows **Stopped**. Linux shutdown may cause an automatic reboot with continued charges. [VM stop instructions](https://docs.nebius.com/compute/virtual-machines/stop-start)

Check both billing pages again, including retained disks, public IPs, storage and any independent jobs or endpoints. Close test ingress and revoke temporary keys. Preserve evidence and any data you need before releasing disposable resources.

## Optional custom models

GPU fine-tuning and hosted custom weights require separate credentials, approval and a separate spending plan. This deployment intentionally cannot rent a second machine. See [keys](./10-KEYS.md) and [training and serving](./09-PLATFORM-SPEC.md#96-training-on-nebius). Before promising a link, verify the particular GPU offer, storage, training job, held-out evaluation, authorized and unauthorized inference, export parity, teardown and actual cost. [Serverless hardware](https://docs.nebius.com/serverless/list-hardware) · [Endpoint access](https://docs.nebius.com/serverless/endpoints/call) · [Hackathon rules](https://nebiusaibuilderhackathon.devpost.com/rules)
