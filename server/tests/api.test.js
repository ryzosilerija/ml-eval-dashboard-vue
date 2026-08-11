import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';

// Minimal fake of the mysql2 pool interface: records calls and returns canned rows.
function fakeDb(handlers = {}) {
  const calls = [];
  const match = (sql) =>
    Object.entries(handlers).find(([frag]) => sql.includes(frag))?.[1];
  return {
    calls,
    async execute(sql, params) {
      calls.push({ sql, params });
      const h = match(sql);
      const rows = typeof h === 'function' ? h(params) : (h ?? []);
      return [rows, []];
    },
    async query(sql, params) {
      calls.push({ sql, params });
      return [{ affectedRows: (params?.[0]?.length) ?? 0 }, []];
    },
  };
}

describe('POST /api/experiments', () => {
  it('400s without a name', async () => {
    const app = createApp(fakeDb());
    const res = await request(app).post('/api/experiments').send({});
    expect(res.status).toBe(400);
  });

  it('creates and returns the experiment', async () => {
    const db = fakeDb({ 'SELECT * FROM experiments': [{ id: 7, name: 'mnist' }] });
    const res = await request(createApp(db)).post('/api/experiments').send({ name: 'mnist' });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: 7, name: 'mnist' });
  });
});

describe('POST /api/runs', () => {
  it('400s without a valid experiment_id', async () => {
    const res = await request(createApp(fakeDb())).post('/api/runs').send({ experiment_id: 'x' });
    expect(res.status).toBe(400);
  });

  it('inserts a run and its hyperparams', async () => {
    const db = fakeDb({ 'INSERT INTO runs': () => ({ insertId: 42 }) });
    const res = await request(createApp(db))
      .post('/api/runs')
      .send({ experiment_id: 1, hyperparams: { lr: 3e-4, batch: 64 } });
    expect(res.status).toBe(201);
    expect(res.body.id).toBe(42);
    const hpInserts = db.calls.filter((c) => c.sql.includes('INSERT INTO hyperparams'));
    expect(hpInserts).toHaveLength(2);
  });
});

describe('POST /api/runs/:id/metrics', () => {
  it('rejects malformed points', async () => {
    const res = await request(createApp(fakeDb()))
      .post('/api/runs/1/metrics')
      .send([{ name: 'val_loss', step: 'oops', value: 0.3 }]);
    expect(res.status).toBe(400);
  });

  it('accepts a batch of valid points', async () => {
    const res = await request(createApp(fakeDb()))
      .post('/api/runs/1/metrics')
      .send([{ name: 'val_loss', step: 0, value: 1.2 }, { name: 'val_loss', step: 1, value: 0.9 }]);
    expect(res.status).toBe(201);
    expect(res.body.inserted).toBe(2);
  });
});

describe('PATCH /api/runs/:id', () => {
  it('rejects an invalid status', async () => {
    const res = await request(createApp(fakeDb()))
      .patch('/api/runs/1').send({ status: 'bogus' });
    expect(res.status).toBe(400);
  });

  it('accepts a valid status', async () => {
    const res = await request(createApp(fakeDb()))
      .patch('/api/runs/1').send({ status: 'completed' });
    expect(res.status).toBe(200);
  });
});

describe('GET /api/runs/:id/metrics', () => {
  it('applies a LIMIT/OFFSET to the query', async () => {
    const db = fakeDb();
    await request(createApp(db)).get('/api/runs/1/metrics?limit=100&offset=50');
    const call = db.calls.find((c) => c.sql.includes('FROM metrics'));
    expect(call.sql).toContain('LIMIT ? OFFSET ?');
    expect(call.params.slice(-2)).toEqual([100, 50]);
  });

  it('caps limit at 5000', async () => {
    const db = fakeDb();
    await request(createApp(db)).get('/api/runs/1/metrics?limit=999999');
    const call = db.calls.find((c) => c.sql.includes('FROM metrics'));
    expect(call.params.at(-2)).toBe(5000);
  });
});

describe('GET /api/experiments/:id/leaderboard', () => {
  it('400s without a metric param', async () => {
    const res = await request(createApp(fakeDb())).get('/api/experiments/1/leaderboard');
    expect(res.status).toBe(400);
  });
});
