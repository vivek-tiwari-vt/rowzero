# Keys: what each one switches on

Parts that need a key say "Not connected" without one. For development use a private `.env` and restart the API after a change. For the isolated [Nebius deployment](./11-NEBIUS.md) use `.env.nebius.local` on the VM. Never commit either file.

The amounts below are application estimates. Provider billing is independent. Both evaluation commands use a fresh temporary database each time. They do not share the running app's ledger or any previous evaluation's allowance. Review the account before each run.

None of these has been used with a real key yet. The times are estimates.

## In this order

| | Key | Settings in `.env` | What it switches on | Cost and limit | Check it with |
|---|---|---|---|---|---|
| 1 | Nebius Token Factory | `NEBIUS_API_KEY` | "What happened here?", a table from a picture, screens written from a question, an AI by instructions, the second AI that judges answers, the language model in "Does it work?" | Default estimates of $1.00 a day across general calls (`LLM_SPEND_LIMIT_USD_PER_DAY`) and $2.00 a day for Train your own AI (`TOKEN_SPEND_LIMIT_USD_PER_DAY`). The VM profile uses lower limits. | `make eval-llm` |
| 2 | Composio, with throwaway accounts | `COMPOSIO_API_KEY`, `ORDER_SHEET_ID`, `TODO_REPO`, `CALENDAR_ID`, `CHAT_CHANNEL` | A started fix really changes a sheet, opens a to-do, adds a calendar entry and posts a message | Free plan. At most 20 an hour and 75 a day for each app | `make check-apps` |
| 3 | Tavily | `TAVILY_API_KEY` | A daily look at official sites, which may offer a rule | Free plan. One search a day for each topic | `make check-apps` |
| 4 | Nebius AI Cloud | the settings under "4." below | Training a model of your own on a rented GPU, and opening it to users | Off until `GPU_SPEND_LIMIT_USD` is above 0. This limits RowZero's estimated rental spend. The VM hosting the application is billed separately. | `make smoke-train` |
| 5 | Nebius Tracing | `NEBIUS_TRACING_KEY`, with `NEBIUS_PROJECT_ID` and `NEBIUS_REGION` | A copy of every step's timing in Nebius | See Nebius's price page | `make check-apps` |
| 6 | Hugging Face | none: a team connects its token in Train your own AI. `SECRETS_KEY` must be set first | Base models and data that ask for a licence, and fewer refusals when many people look | Free | Open a gated model there |

Where they are made: [Token Factory](https://tokenfactory.nebius.com), [Composio](https://dashboard.composio.dev) (its [key permissions](https://docs.composio.dev/reference/authenticating-to-composio/project-api-key-permissions)), [Tavily](https://app.tavily.com), Nebius AI Cloud: [service account key](https://docs.nebius.com/iam/service-accounts/authorized-keys), [bucket key](https://docs.nebius.com/iam/service-accounts/access-keys), [tracing key](https://docs.nebius.com/iam/authorization/static-keys) with the service Observability, and [Hugging Face](https://huggingface.co/settings/tokens).

## 2. Composio

1. Make new accounts that hold nothing else: Google, GitHub, Slack. Whoever has the Composio key can do what these accounts allowed.
2. Make the places: a new Google Sheet that anyone with the link can view, a public GitHub repository with issues on, a calendar, a Slack channel.
3. In Composio make a project. Connect one account for each of Google Sheets, Google Calendar, GitHub and Slack, each with the user ID `demo`.
4. Make a project key with two permissions only: "Tool execution (Legacy): Write" and "Connected accounts: Read".
5. Put the key and the four ids in `.env`, on one installation only: the limits are counted per database.
6. Switch the apps on in Connected apps. An hour without a change switches them off again.

## 4. Nebius AI Cloud

| Setting | What it is |
|---|---|
| `NEBIUS_PROJECT_ID`, `NEBIUS_REGION` | Where machines are rented |
| `NEBIUS_INSTALLATION` | A short name (a-z, 0-9, up to 12) for this installation. The server stops every machine with its name that its database does not know, so never use one name twice |
| `NEBIUS_SERVICE_ACCOUNT_ID`, `NEBIUS_PUBLIC_KEY_ID`, `NEBIUS_PRIVATE_KEY_PATH` | A service account and its key. `NEBIUS_IAM_TOKEN` works instead, for a few hours |
| `NEBIUS_BUCKET_ID`, `NEBIUS_BUCKET_NAME`, `NEBIUS_S3_KEY_ID`, `NEBIUS_S3_SECRET` | The bucket that training files go through |
| `GPU_SPEND_LIMIT_USD` | Total application allowance for estimated rental costs |

The project also needs GPU quota. Then let one team rent, and make the first real run. It asks for the most you accept to pay:

```bash
make allow-renting TEAM=<team id>
make smoke-train TEAM=<team id> SMOKE_ARGS='--approve-usd 3'
```

## Before a public link

| Setting | Why |
|---|---|
| `TRUSTED_PROXY_HOPS` | The number of proxies in front of the web server (1 behind ngrok). At 0 all visitors share one limit |
| `SITE_URL` | The public address, for the picture and title of a shared link. Read when the web app is built |
| `SECRETS_KEY` | Encrypts stored Hugging Face tokens. Make one with `uv run --with cryptography python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"` |
| `PII_HASH_SECRET` | The secret behind the codes that replace personal details. Set your own before the first start |
| `POSTGRES_PASSWORD` | And the same password in `DATABASE_URL` |
| `WORKER_TOKEN` | Whenever the scoring worker is on another machine |
