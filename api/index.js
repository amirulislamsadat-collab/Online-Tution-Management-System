require('dotenv').config();
const app = require('../src/app');
const { sequelize } = require('../src/models');
const addMissingColumns = require('../src/config/addMissingColumns');

let isDbReady = false;

module.exports = async (req, res) => {
  if (!isDbReady) {
    try {
      await sequelize.authenticate();
      await sequelize.sync({ alter: false });
      await addMissingColumns(sequelize);
      isDbReady = true;
    } catch (err) {
      console.error('Database initialization error on Vercel:', err.message);
      return res.status(500).send('Database connection error.');
    }
  }
  return app(req, res);
};
