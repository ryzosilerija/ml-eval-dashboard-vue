-- Model Evaluation Dashboard — schema (MySQL 8 / compatible with Postgres w/ minor tweaks)
-- Run: mysql -u root -p < schema.sql

CREATE DATABASE IF NOT EXISTS eval_dashboard;
USE eval_dashboard;

CREATE TABLE IF NOT EXISTS experiments (
  id         BIGINT PRIMARY KEY AUTO_INCREMENT,
  name       VARCHAR(255) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_experiment_name (name)
);

CREATE TABLE IF NOT EXISTS runs (
  id            BIGINT PRIMARY KEY AUTO_INCREMENT,
  experiment_id BIGINT NOT NULL,
  status        ENUM('running','completed','failed') NOT NULL DEFAULT 'running',
  git_hash      VARCHAR(64),
  dataset_ver   VARCHAR(128),
  is_best       BOOLEAN NOT NULL DEFAULT FALSE,
  started_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  ended_at      TIMESTAMP NULL,
  FOREIGN KEY (experiment_id) REFERENCES experiments(id) ON DELETE CASCADE,
  INDEX idx_runs_experiment (experiment_id)
);

CREATE TABLE IF NOT EXISTS hyperparams (
  id       BIGINT PRIMARY KEY AUTO_INCREMENT,
  run_id   BIGINT NOT NULL,
  `key`    VARCHAR(128) NOT NULL,
  `value`  VARCHAR(512) NOT NULL,
  FOREIGN KEY (run_id) REFERENCES runs(id) ON DELETE CASCADE,
  INDEX idx_hp_run (run_id)
);

-- Time-series metrics: one row per (run, metric name, step)
CREATE TABLE IF NOT EXISTS metrics (
  id       BIGINT PRIMARY KEY AUTO_INCREMENT,
  run_id   BIGINT NOT NULL,
  name     VARCHAR(128) NOT NULL,
  step     INT NOT NULL,
  value    DOUBLE NOT NULL,
  logged_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (run_id) REFERENCES runs(id) ON DELETE CASCADE,
  INDEX idx_metrics_run_name_step (run_id, name, step)
);

CREATE TABLE IF NOT EXISTS tags (
  id     BIGINT PRIMARY KEY AUTO_INCREMENT,
  run_id BIGINT NOT NULL,
  label  VARCHAR(64) NOT NULL,
  FOREIGN KEY (run_id) REFERENCES runs(id) ON DELETE CASCADE,
  INDEX idx_tags_run (run_id),
  INDEX idx_tags_label (label)
);
