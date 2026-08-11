"""Train a real PyTorch model and log its metrics to the dashboard.

This is the end-to-end proof that the tracking pipeline works with an actual
model — not seeded fake data. It builds a synthetic 2D classification dataset
(two interleaving spirals), trains a small MLP, and logs train/val loss and
val accuracy every epoch via log_client.Run.

It runs a small hyperparameter sweep (a few learning rates) so the dashboard's
comparison chart and leaderboard have real, distinct runs to show.

Usage:
    # 1. have the API running (docker compose up, or npm start in server/)
    pip install torch requests
    python train_pytorch.py

    # point at a non-default API:
    EVAL_API=http://localhost:3001 python train_pytorch.py
"""
import math
import numpy as np
import torch
import torch.nn as nn
from log_client import Run

torch.manual_seed(0)
np.random.seed(0)


def make_spirals(n_per_class=500, noise=0.25):
    """Two interleaving spirals — a classic non-linear toy problem."""
    n = n_per_class
    theta = np.sqrt(np.random.rand(n)) * 3 * math.pi
    r = theta + noise * np.random.randn(n)
    spiral_a = np.stack([r * np.cos(theta), r * np.sin(theta)], axis=1)
    spiral_b = np.stack([-r * np.cos(theta), -r * np.sin(theta)], axis=1)
    X = np.vstack([spiral_a, spiral_b]).astype(np.float32)
    y = np.hstack([np.zeros(n), np.ones(n)]).astype(np.int64)
    # normalize
    X = (X - X.mean(0)) / X.std(0)
    idx = np.random.permutation(len(X))
    return X[idx], y[idx]


def split(X, y, val_frac=0.2):
    n_val = int(len(X) * val_frac)
    return (torch.tensor(X[n_val:]), torch.tensor(y[n_val:]),
            torch.tensor(X[:n_val]), torch.tensor(y[:n_val]))


class MLP(nn.Module):
    def __init__(self, hidden=64):
        super().__init__()
        self.net = nn.Sequential(
            nn.Linear(2, hidden), nn.ReLU(),
            nn.Linear(hidden, hidden), nn.ReLU(),
            nn.Linear(hidden, 2),
        )

    def forward(self, x):
        return self.net(x)


def train_one(lr, hidden, epochs, Xtr, ytr, Xval, yval):
    """Train a single model, logging every epoch. Returns final val_loss."""
    model = MLP(hidden)
    opt = torch.optim.Adam(model.parameters(), lr=lr)
    loss_fn = nn.CrossEntropyLoss()

    run = Run("spiral-mlp", hyperparams={"lr": lr, "hidden": hidden, "epochs": epochs})
    final_val = None

    for epoch in range(epochs):
        model.train()
        opt.zero_grad()
        out = model(Xtr)
        loss = loss_fn(out, ytr)
        loss.backward()
        opt.step()

        model.eval()
        with torch.no_grad():
            val_out = model(Xval)
            val_loss = loss_fn(val_out, yval).item()
            val_acc = (val_out.argmax(1) == yval).float().mean().item()

        run.log(epoch, train_loss=loss.item(), val_loss=val_loss, val_acc=val_acc)
        final_val = val_loss

    run.finish(status="completed")
    return run, final_val


def main():
    X, y = make_spirals()
    Xtr, ytr, Xval, yval = split(X, y)

    # small sweep over learning rate — gives the leaderboard real runs to rank
    sweep = [
        {"lr": 1e-2, "hidden": 64},
        {"lr": 3e-3, "hidden": 64},
        {"lr": 1e-3, "hidden": 64},
        {"lr": 3e-3, "hidden": 32},
    ]
    epochs = 150

    results = []
    for cfg in sweep:
        run, final_val = train_one(cfg["lr"], cfg["hidden"], epochs, Xtr, ytr, Xval, yval)
        results.append((run, final_val))
        print(f"lr={cfg['lr']:<6} hidden={cfg['hidden']:<3} -> final val_loss {final_val:.4f}")

    # mark the best run (lowest final val_loss) as best in the dashboard
    best_run, best_val = min(results, key=lambda t: t[1])
    best_run.finish(status="completed", best=True)
    print(f"\nbest run: {best_run.id} (val_loss {best_val:.4f}) — marked best")
    print("open the dashboard and select the 'spiral-mlp' experiment")


if __name__ == "__main__":
    main()
