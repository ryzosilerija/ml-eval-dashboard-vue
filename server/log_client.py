"""Tiny client so your training scripts can log runs.

    from log_client import Run
    run = Run("mnist-cnn", git_hash="abc123", hyperparams={"lr": 3e-4, "batch": 64})
    for step in range(epochs):
        run.log(step, train_loss=..., val_loss=..., val_acc=...)
    run.finish(best=True)
"""
import os, subprocess, requests

API = os.environ.get("EVAL_API", "http://localhost:3001")


def _git_hash():
    try:
        return subprocess.check_output(
            ["git", "rev-parse", "--short", "HEAD"]).decode().strip()
    except Exception:
        return None


class Run:
    def __init__(self, experiment, git_hash=None, dataset_ver=None, hyperparams=None):
        exp = requests.post(f"{API}/api/experiments", json={"name": experiment}).json()
        r = requests.post(f"{API}/api/runs", json={
            "experiment_id": exp["id"],
            "git_hash": git_hash or _git_hash(),
            "dataset_ver": dataset_ver,
            "hyperparams": hyperparams or {},
        }).json()
        self.id = r["id"]

    def log(self, step, **metrics):
        points = [{"name": k, "step": step, "value": float(v)} for k, v in metrics.items()]
        requests.post(f"{API}/api/runs/{self.id}/metrics", json=points)

    def finish(self, status="completed", best=False):
        requests.patch(f"{API}/api/runs/{self.id}", json={"status": status, "is_best": best})


if __name__ == "__main__":
    # Seed demo data so the dashboard has something to show.
    import math, random
    for exp_name, runs_cfg in {
        "mnist-cnn": [
            {"lr": 3e-4, "batch": 64, "floor": 0.06},
            {"lr": 1e-3, "batch": 64, "floor": 0.09},
            {"lr": 3e-4, "batch": 128, "floor": 0.05},
        ],
        "sentiment-lstm": [
            {"lr": 1e-3, "batch": 32, "floor": 0.28},
            {"lr": 5e-4, "batch": 32, "floor": 0.24},
        ],
    }.items():
        for i, cfg in enumerate(runs_cfg):
            run = Run(exp_name, hyperparams={k: v for k, v in cfg.items() if k != "floor"})
            for step in range(40):
                decay = math.exp(-step / 12)
                tl = cfg["floor"] + 1.4 * decay + random.uniform(-0.02, 0.02)
                vl = cfg["floor"] + 1.5 * decay + random.uniform(-0.01, 0.05)
                acc = 1 - vl / 2 + random.uniform(-0.01, 0.01)
                run.log(step, train_loss=max(tl, 0), val_loss=max(vl, 0), val_acc=acc)
            run.finish(best=(i == len(runs_cfg) - 1))
    print("seeded")
