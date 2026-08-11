# ml-eval-dashboard-vue

![CI](https://github.com/ryzosilerija/ml-eval-dashboard-vue/actions/workflows/ci.yml/badge.svg)

A self-hostable model evaluation dashboard for tracking and comparing ML experiment runs — a stripped-down Weights & Biases. Training scripts log metrics over HTTP; the dashboard visualizes loss curves, compares runs, and ranks a leaderboard per experiment.

![Dashboard](screenshot.png)

New here? Read [EXPLAINER.md](EXPLAINER.md) for a plain-language tour of what the project is and how the pieces fit together.

## Stack
- **Vue 3** (Composition API) — dashboard, comparison charts, leaderboard
- **Node / Express** — ingestion + aggregation API
- **MySQL 8** — normalized time-series metrics schema

## Data model
```
experiments ──< runs ──< metrics   (run_id, name, step, value)  ← time-series
                  │
                  ├──< hyperparams (run_id, key, value)
                  └──< tags        (run_id, label)
```
The `metrics` table is the interesting part: one row per (run, metric, step). "Final value per run", "best run per experiment", and moving averages all fall out of window/group-by queries — see `server/queries.sql`.

## Run it with Docker (one command)

Brings up MySQL + the API together, schema loaded automatically:

```bash
docker compose up
# API on :3001, MySQL on :3306
```

Then seed demo data and start the frontend:

```bash
cd server && python log_client.py     # needs `pip install requests`
cd ../client && cp .env.example .env && npm install && npm run dev   # :5173
```

## Run it manually

```bash
# 1. Database
mysql -u root -p < server/schema.sql

# 2. API
cd server
npm install
DB_USER=root DB_PASS=yourpass npm start      # :3001

# 3. Seed demo data (needs `pip install requests`)
python log_client.py

# 4. Frontend
cd ../client
cp .env.example .env                          # point VITE_API at the server
npm install
npm run dev                                    # :5173

# No backend? Open eval-dashboard-demo.html directly — it runs
# standalone against seeded mock data, no server needed.
```

## Train a real model into it

`server/train_pytorch.py` is a real PyTorch MLP that trains on a synthetic
two-spiral dataset and logs its actual metrics to the dashboard — end-to-end
proof the pipeline works with a live model, not just seeded data. It runs a
small learning-rate sweep so the comparison chart and leaderboard have real,
distinct runs.

```bash
# with the API running:
cd server
pip install -r requirements.txt
python train_pytorch.py        # trains 4 runs, logs every epoch, marks the best
```

Then open the dashboard and select the `spiral-mlp` experiment. The higher
learning rates converge to ~0.99 val accuracy; the lowest one visibly lags —
a genuine hyperparameter comparison.

## Logging from your own training code
```python
from log_client import Run
run = Run("mnist-cnn", hyperparams={"lr": 3e-4, "batch": 64})
for step in range(epochs):
    run.log(step, train_loss=tl, val_loss=vl, val_acc=acc)
run.finish(best=True)
```

## API
| Method | Path | Purpose |
|--------|------|---------|
| POST | `/api/experiments` | create/get experiment |
| POST | `/api/runs` | start a run + hyperparams |
| POST | `/api/runs/:id/metrics` | batch-log metric points |
| PATCH | `/api/runs/:id` | finish run / mark best |
| GET | `/api/experiments` | list w/ run counts |
| GET | `/api/experiments/:id/runs` | runs + final metrics + hyperparams |
| GET | `/api/runs/:id/metrics` | time-series for a run |
| GET | `/api/experiments/:id/leaderboard?metric=val_loss` | ranked runs |

## Tests

```bash
cd server && npm test      # API routes against a fake DB (no MySQL needed)
cd client && npm test      # pure dashboard logic (sort, colors, summaries)
```

24 tests run on every push via GitHub Actions (`.github/workflows/ci.yml`). The backend is built with dependency injection so routes are tested without a live database.

## Next steps
- WebSocket push for live-updating curves during training
- Diff view: two runs' hyperparams side by side with deltas highlighted
- Auth + multi-user (JWT), so it's genuinely self-hostable for a team
- Export a run's config as JSON for reproducibility
