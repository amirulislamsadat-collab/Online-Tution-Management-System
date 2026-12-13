require('dotenv').config();
const app = require('./src/app');
const { sequelize } = require('./src/models');
const addMissingColumns = require('./src/config/addMissingColumns');

const PORT = process.env.PORT || 3000;

async function startServer() {
  try {
    await sequelize.authenticate();
    console.log('MySQL connection established successfully.');

    await sequelize.sync({ alter: false });
    await addMissingColumns(sequelize);
    console.log('Database models synchronized.');

    app.listen(PORT, () => {
      console.log(`OTMS server running at http://localhost:${PORT}`);
    });
  } catch (error) {
    console.error('Failed to start OTMS server:', error.message);
    process.exit(1);
  }
}

startServer();
