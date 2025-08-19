// src/index.js
require('dotenv').config();
const buildApp = require('./server');

const app = buildApp();            // build the app
const PORT = Number(process.env.PORT || 3000);

app.listen(PORT, () => {
  console.log(`[server] listening on http://localhost:${PORT}`);
});
