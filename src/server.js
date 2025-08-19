// src/server.js
const express = require('express');
const citiesRouter = require('./routes/cities');

function buildApp() {
  const app = express();
  app.use(express.json());
  app.get('/health', (_req, res) => res.json({ ok: true }));
  app.use('/cities', citiesRouter);
  app.use((err, _req, res, _next) => {
    console.error('[ERROR]', err);
    res.status(err.status || 500).json({ error: { message: err.message || 'Internal Server Error' } });
  });
  return app;
}

module.exports = buildApp;
