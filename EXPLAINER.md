# What this project is — a plain-language guide

This document explains the whole project from the ground up: what it does, why it exists, what each part is for, and how the pieces fit together. No prior context needed.

## The one-sentence version

It's a web app for tracking and comparing machine-learning experiments — a small, self-hostable version of a tool called Weights & Biases that real ML teams use every day.

## The problem it solves

When you train a machine-learning model, you don't do it once. You run it many times, changing settings each time — a different learning rate, a bigger batch size, more layers. Each of these runs produces numbers over time: how wrong the model is (loss), how accurate it is, and so on.

The question you constantly need to answer is: *which combination of settings worked best?* If you're eyeballing numbers printed to a terminal or scattered across text files, that's painful and error-prone. You lose track of what you tried. You can't easily see two runs side by side.

This tool fixes that. Your training code sends its numbers to the app as it runs. The app stores them, draws the loss curves, and ranks the runs so the best one is obvious at a glance.

## The three parts and why each exists

The project is a classic three-tier web application. Each tier has one job.

### 1. The database (SQL / MySQL)

This is where the numbers live permanently. It's organized into linked tables:

- `experiments` — a named model you're working on (e.g. "mnist-cnn").
- `runs` — one training attempt of that model, with its settings.
- `metrics` — the time-series data: for each run, the value of each metric at each training step. This is the biggest and most important table.
- `hyperparams` — the settings for each run (learning rate, batch size).
- `tags` — optional labels.

The interesting design choice is the `metrics` table. Instead of one row per run, there's one row per *(run, metric name, step)*. So a single run logging three metrics over forty steps produces 120 rows. This "long" shape is what makes flexible queries possible — "final value of each metric," "best run per experiment," "moving average" — all fall out of standard SQL grouping and window functions. Those queries are in `server/queries.sql`.

### 2. The backend (Node.js / Express)

This is the middle layer — an API server. It sits between the database and the outside world and does two things:

- **Ingestion**: training scripts send it data via HTTP POST requests ("here's a new run," "here are metric values for step 12"). It validates that data and writes it to the database.
- **Serving**: the frontend asks it questions ("give me all runs for experiment 1," "rank them by validation loss") and it runs the SQL and returns JSON.

The backend never talks to a human directly — it only speaks JSON to other programs. It's the traffic controller between raw storage and everything else.

### 3. The frontend (Vue.js)

This is the part a person actually looks at — the dashboard in the browser. It asks the backend for data and turns that data into something visual: summary cards, loss-curve charts, and a leaderboard table. When you click a metric dropdown or toggle a run on and off, the frontend re-fetches or re-draws. It holds no data of its own permanently; it's a window onto what the backend serves.

## How a single number flows through the system

Following one value end to end makes the architecture concrete:

1. Your training loop finishes step 12 and computes a validation loss of 0.34.
2. It calls `run.log(12, val_loss=0.34)` — a helper in `log_client.py`.
3. That sends an HTTP POST to the backend at `/api/runs/5/metrics`.
4. The backend validates it (is the step a number? the value a number?) and runs an SQL `INSERT` into the `metrics` table.
5. Later, you open the dashboard. The frontend requests `/api/experiments/1/runs`.
6. The backend runs SQL to gather each run's final metrics and returns JSON.
7. The frontend draws the point at step 12, height 0.34, as part of that run's curve.

Every feature in the app is a variation on this round trip.

## What "senior-level" additions were made, and why they matter

The basic app works, but a few things separate a student project from professional work. These were added deliberately:

- **Automated tests** (`vitest`, `supertest`). The code has 24 tests that check the logic without needing a real database — the leaderboard sorts correctly, malformed data is rejected, pagination limits are enforced. Tests are the clearest signal that you write code other people can safely change.

- **Continuous integration** (GitHub Actions). Every time code is pushed, the tests and the build run automatically on a fresh machine. The green checkmark on the repo proves it isn't broken. This is standard practice on every professional team.

- **Dependency injection in the backend.** The API was restructured so the database connection is passed *in* rather than hard-wired. This is what makes the code testable — tests pass a fake database and check the routes behave, no MySQL required. It's a small change with a big payoff in testability.

- **Input validation.** The API now rejects bad data (missing names, non-numeric metrics, invalid statuses) with clear error messages instead of crashing or corrupting the database. Never trusting incoming data is a core backend habit.

- **Pagination.** The metrics endpoint returns at most a capped number of points per request. A real training run has thousands of data points; returning all of them in one unbounded response is a classic performance mistake. Capping it shows you thought about scale.

- **Docker** (`Dockerfile`, `docker-compose.yml`). One command — `docker compose up` — starts the database and the API together, with the schema loaded automatically. Without this, anyone wanting to try the project has to install and configure MySQL by hand. With it, the whole stack runs anywhere Docker runs. This is how modern software is shipped.

## The file map

```
ml-eval-dashboard-vue/
├── server/                  the backend (Node/Express)
│   ├── app.js               the API, built to be testable
│   ├── index.js             starts it against real MySQL
│   ├── schema.sql           the database structure
│   ├── queries.sql          the interesting SQL, annotated
│   ├── log_client.py        helper your training code uses to send data
│   ├── train_pytorch.py     a real PyTorch model that trains and logs into the app
│   └── tests/api.test.js    backend tests
├── client/                  the frontend (Vue)
│   ├── src/Dashboard.vue     the dashboard UI
│   ├── src/logic.js          pure logic (sorting, colors) — separated so it's testable
│   └── tests/logic.test.js   frontend tests
├── .github/workflows/ci.yml  runs the tests automatically on every push
├── Dockerfile                packages the backend
├── docker-compose.yml        runs the whole stack with one command
├── eval-dashboard-demo.html  standalone demo — open in a browser, no setup
└── README.md                 quick-start instructions
```

## If someone asks you to explain it in an interview

Say this: "It's a full-stack experiment tracker for ML. Vue frontend, Express API, MySQL with a time-series metrics table. Training scripts log metrics over HTTP; the dashboard visualizes and ranks the runs. I separated the pure logic so it's unit-tested, injected the database so the API routes are testable without MySQL, added validation and pagination for robustness, and containerized the whole thing so it runs with one Docker command. CI runs the test suite on every push."

That sentence covers the architecture, the data modeling choice, and the engineering practices — which is exactly what an interviewer is listening for.
