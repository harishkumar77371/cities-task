const router = require('express').Router();
const { getCities } = require('../controllers/cities.controller');

// GET /cities?country=PL&page=1&limit=10
router.get('/', getCities);

module.exports = router;
