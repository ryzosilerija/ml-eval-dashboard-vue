<script setup>
// Vue 3 Composition API — talks to the Express API at VITE_API (default :3001)
import { ref, reactive, computed, watch, nextTick, onMounted } from 'vue';
import Chart from 'chart.js/auto';
import { finalOf, leaderboard as rankRuns, colorFor as pickColor, summarize } from './logic.js';

const API = import.meta.env.VITE_API || 'http://localhost:3001';

const experiments = ref([]);
const activeExp = ref(null);
const runs = ref([]);           // runs w/ final_metrics + hyperparams
const seriesCache = reactive({}); // runId -> { metricName: [{step,value}] }
const metric = ref('val_loss');
const compareOn = reactive({});
let chart = null;

async function api(path) {
  const r = await fetch(`${API}${path}`);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
}

async function loadExperiments() {
  experiments.value = await api('/api/experiments');
  if (experiments.value.length) selectExp(experiments.value[0].id);
}

async function selectExp(id) {
  activeExp.value = id;
  runs.value = await api(`/api/experiments/${id}/runs`);
  for (const r of runs.value) {
    if (compareOn[r.id] === undefined) compareOn[r.id] = true;
    if (!seriesCache[r.id]) {
      const pts = await api(`/api/runs/${r.id}/metrics`);
      const byName = {};
      for (const p of pts) (byName[p.name] ??= []).push(p);
      seriesCache[r.id] = byName;
    }
  }
  nextTick(draw);
}

const expName = computed(() =>
  experiments.value.find(e => e.id === activeExp.value)?.name ?? '');

const selectedRuns = computed(() =>
  runs.value.filter(r => compareOn[r.id] !== false));

const leaderboard = computed(() =>
  rankRuns(runs.value, metric.value, metric.value === 'val_acc' ? 'desc' : 'asc'));

const stats = computed(() => summarize(runs.value, metric.value));

function colorFor(id) {
  return pickColor(runs.value, id);
}

function draw() {
  const ctx = document.getElementById('curve');
  if (!ctx) return;
  const datasets = selectedRuns.value.map(r => {
    const pts = (seriesCache[r.id]?.[metric.value] ?? []).sort((a, b) => a.step - b.step);
    return {
      label: `run ${r.id}`,
      data: pts.map(p => ({ x: p.step, y: p.value })),
      borderColor: colorFor(r.id), backgroundColor: colorFor(r.id),
      borderWidth: 2, pointRadius: 0, tension: 0.25,
    };
  });
  if (chart) chart.destroy();
  chart = new Chart(ctx, {
    type: 'line',
    data: { datasets },
    options: {
      responsive: true, maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: { legend: { display: false } },
      scales: {
        x: { type: 'linear', title: { display: true, text: 'step' } },
        y: { title: { display: true, text: metric.value } },
      },
    },
  });
}

watch(metric, () => nextTick(draw));
onMounted(loadExperiments);
</script>

<template>
  <div class="app">
    <aside class="sidebar">
      <div class="brand"><span class="dot" /> evaltrack</div>
      <div class="nav-label">Experiments</div>
      <div v-for="e in experiments" :key="e.id" class="exp-item"
           :class="{ active: e.id === activeExp }" @click="selectExp(e.id)">
        <span>{{ e.name }}</span>
        <span class="count">{{ e.run_count }} runs</span>
      </div>
    </aside>

    <main class="main">
      <div class="head">
        <div>
          <h1>{{ expName }}</h1>
          <div class="sub">Compare runs, inspect curves, rank the leaderboard.</div>
        </div>
        <select v-model="metric">
          <option>val_loss</option><option>train_loss</option><option>val_acc</option>
        </select>
      </div>

      <div class="cards">
        <div class="card"><div class="k">Total runs</div><div class="v">{{ stats.total }}</div></div>
        <div class="card"><div class="k">Completed</div><div class="v">{{ stats.completed }}</div></div>
        <div class="card"><div class="k">Best {{ metric }}</div><div class="v">{{ stats.bestVal }}</div></div>
      </div>

      <div class="panel">
        <h2>{{ metric }} over steps</h2>
        <div class="row">
          <span v-for="r in runs" :key="r.id" class="chip"
                :class="{ on: compareOn[r.id] }" @click="compareOn[r.id] = !compareOn[r.id]">
            <span class="swatch" :style="{ background: colorFor(r.id) }" />run {{ r.id }}
          </span>
        </div>
        <div class="chart-wrap"><canvas id="curve" /></div>
      </div>

      <div class="panel">
        <h2>Leaderboard — ranked by {{ metric }}</h2>
        <table>
          <thead><tr><th>#</th><th>Run</th><th>Status</th><th>Commit</th><th>Final</th></tr></thead>
          <tbody>
            <tr v-for="(r, i) in leaderboard" :key="r.id" :class="{ best: r.is_best }">
              <td>{{ i + 1 }}</td>
              <td><span class="swatch" :style="{ background: colorFor(r.id) }" />{{ r.id }}</td>
              <td>{{ r.is_best ? 'best' : r.status }}</td>
              <td class="git">{{ r.git_hash }}</td>
              <td>{{ finalOf(r, metric)?.toFixed(4) ?? '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </main>
  </div>
</template>
