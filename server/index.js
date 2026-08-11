// Entry point: wire up the real MySQL pool and start the app.
import mysql from 'mysql2/promise';
import { createApp } from './app.js';

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASS || '',
  database: process.env.DB_NAME || 'eval_dashboard',
  connectionLimit: 10,
  waitForConnections: true,
});

const app = createApp(pool);
const PORT = process.env.PORT || 3001;
app.listen(PORT, () => console.log(`API on :${PORT}`));
