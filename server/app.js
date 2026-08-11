// Express app factory. Takes an injectable `db` ({ execute, query }) so it can
// run against real MySQL in production or a fake in tests — no DB needed to test routes.
import express from 'express';
import cors from 'cors';

export function createApp(db) {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '5mb' }));

  const q = async (sql, params = []) => {
    const [rows] = await db.execute(sql, params);
    return rows;
  };

  const isPosInt = (v) => Number.isInteger(Number(v)) && Number(v) > 0;

  // --- Ingestion ---

  app.post('/api/experiments', async (req, res, next) => {
    try {
      const { name } = req.body;
      if (!name || typeof name !== 'string') {
        return res.status(400).json({ error: 'name (string) is required' });
      }
      await q('INSERT IGNORE INTO experiments (name) VALUES (?)', [name]);
      const [exp] = await q('SELECT * FROM experiments WHERE name = ?', [name]);
      res.status(201).json(exp);
    } catch (e) { next(e); }
  });

  app.post('/api/runs', async (req, res, next) => {
    try {
      const { experiment_id, git_hash, dataset_ver, hyperparams = {} } = req.body;
      if (!isPosInt(experiment_id)) {
        return res.status(400).json({ error: 'experiment_id (positive int) is required' });
      }
      if (hyperparams && typeof hyperparams !== 'object') {
        return res.status(400).json({ error: 'hyperparams must be an object' });
      }
      const result = await q(
        'INSERT INTO runs (experiment_id, git_hash, dataset_ver) VALUES (?, ?, ?)',
        [experiment_id, git_hash ?? null, dataset_ver ?? null]
      );
      const runId = result.insertId;
      for (const [key, value] of Object.entries(hyperparams)) {
        await q('INSERT INTO hyperparams (run_id, `key`, `value`) VALUES (?, ?, ?)',
          [runId, key, String(value)]);
      }
      res.status(201).json({ id: runId });
    } catch (e) { next(e); }
  });

  app.post('/api/runs/:id/metrics', async (req, res, next) => {
    try {
      const runId = req.params.id;
      if (!isPosInt(runId)) return res.status(400).json({ error: 'invalid run id' });
      const points = Array.isArray(req.body) ? req.body : [req.body];
      if (!points.length) return res.status(400).json({ error: 'no metrics' });
      for (const p of points) {
        if (typeof p.name !== 'string' || !Number.isFinite(p.step) || !Number.isFinite(p.value)) {
          return res.status(400).json({
            error: 'each metric needs name (string), step (number), value (number)',
          });
        }
      }
      const values = points.map((p) => [runId, p.name, p.step, p.value]);
      await db.query('INSERT INTO metrics (run_id, name, step, value) VALUES ?', [values]);
      res.status(201).json({ inserted: points.length });
    } catch (e) { next(e); }
  });

  app.patch('/api/runs/:id', async (req, res, next) => {
    try {
      const { status, is_best } = req.body;
      const allowed = ['running', 'completed', 'failed'];
      if (status && !allowed.includes(status)) {
        return res.status(400).json({ error: `status must be one of ${allowed.join(', ')}` });
      }
      if (status) {
        await q('UPDATE runs SET status = ?, ended_at = NOW() WHERE id = ?',
          [status, req.params.id]);
      }
      if (is_best !== undefined) {
        const [run] = await q('SELECT experiment_id FROM runs WHERE id = ?', [req.params.id]);
        if (run) {
          await q('UPDATE runs SET is_best = FALSE WHERE experiment_id = ?', [run.experiment_id]);
          await q('UPDATE runs SET is_best = ? WHERE id = ?', [!!is_best, req.params.id]);
        }
      }
      res.json({ ok: true });
    } catch (e) { next(e); }
  });

  // --- Read ---

  app.get('/api/experiments', async (_req, res, next) => {
    try {
      res.json(await q(`
        SELECT e.*, COUNT(r.id) AS run_count
        FROM experiments e LEFT JOIN runs r ON r.experiment_id = e.id
        GROUP BY e.id ORDER BY e.created_at DESC`));
    } catch (e) { next(e); }
  });

  app.get('/api/experiments/:id/runs', async (req, res, next) => {
    try {
      const runs = await q(`
        SELECT r.*,
          (SELECT GROUP_CONCAT(t.label) FROM tags t WHERE t.run_id = r.id) AS tags
        FROM runs r WHERE r.experiment_id = ? ORDER BY r.started_at DESC`,
        [req.params.id]);
      for (const run of runs) {
        run.final_metrics = await q(`
          SELECT m.name, m.value FROM metrics m
          JOIN (SELECT name, MAX(step) mx FROM metrics WHERE run_id = ? GROUP BY name) l
            ON l.name = m.name AND l.mx = m.step
          WHERE m.run_id = ?`, [run.id, run.id]);
        run.hyperparams = await q(
          'SELECT `key`, `value` FROM hyperparams WHERE run_id = ?', [run.id]);
      }
      res.json(runs);
    } catch (e) { next(e); }
  });

  // Time-series for a run. Paginated — a long run has thousands of points.
  app.get('/api/runs/:id/metrics', async (req, res, next) => {
    try {
      const { name } = req.query;
       const limit = Math.min(Math.max(Number(req.query.limit) || 1000, 1), 5000);
      const offset = Math.max(Number(req.query.offset) || 0, 0);
      const params = [req.params.id];
      let sql = 'SELECT name, step, value FROM metrics WHERE run_id = ?';
      if (name) { sql += ' AND name = ?'; params.push(name); }
      sql += ` ORDER BY name, step LIMIT ${limit} OFFSET ${offset}`;
      res.json(await q(sql, params));
    } catch (e) { next(e); }
  });

  app.get('/api/experiments/:id/leaderboard', async (req, res, next) => {
    try {
      const metric = req.query.metric;
      const dir = (req.query.dir === 'desc') ? 'DESC' : 'ASC';
      if (!metric) return res.status(400).json({ error: 'metric query param required' });
      const rows = await q(`
        WITH final_vals AS (
          SELECT m.run_id, m.value FROM metrics m
          JOIN (SELECT run_id, MAX(step) mx FROM metrics WHERE name = ? GROUP BY run_id) l
            ON l.run_id = m.run_id AND l.mx = m.step
          WHERE m.name = ?
        )
        SELECT r.id, r.git_hash, r.status, r.is_best, fv.value AS final_metric
        FROM runs r JOIN final_vals fv ON fv.run_id = r.id
        WHERE r.experiment_id = ?
        ORDER BY fv.value ${dir}`, [metric, metric, req.params.id]);
      res.json(rows);
    } catch (e) { next(e); }
  });

  app.use((err, _req, res, _next) => {
    console.error(err);
    res.status(500).json({ error: err.message });
  });

  return app;
}
