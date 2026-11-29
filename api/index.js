require('dotenv').config();
const app = require('../src/app');
const { sequelize } = require('../src/models');

let isDbReady = false;

module.exports = async (req, res) => {
  if (!isDbReady) {
    try {
      await sequelize.authenticate();
      await sequelize.sync({ alter: false });
      isDbReady = true;
    } catch (err) {
      console.error('Database initialization error on Vercel:', err.message);
      return res.status(500).send('Database connection error.');
    }
  }
  return app(req, res);
};
