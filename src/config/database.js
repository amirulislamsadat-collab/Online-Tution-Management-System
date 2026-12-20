const { Sequelize } = require('sequelize');
require('dotenv').config();

const useSSL = process.env.DB_SSL === 'true';
// Cloud MySQL-compatible databases such as TiDB read a snapshot taken when the transaction
// starts, so a count after a row lock can miss seats taken a moment earlier. READ COMMITTED
// makes every query see the latest committed data, like local MySQL does. Turn it on with
// DB_READ_COMMITTED=true in the cloud settings; local XAMPP does not need it.
const useReadCommitted = process.env.DB_READ_COMMITTED === 'true';

const sequelize = new Sequelize(
  process.env.DB_NAME || 'otms_db',
  process.env.DB_USER || 'root',
  process.env.DB_PASS || '',
  {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT) || 3306,
    dialect: 'mysql',
    // Hand Sequelize the driver directly. Sequelize loads "mysql2" by name, and Vercel then
    // leaves it out of the deployed files ("Please install mysql2 package manually").
    dialectModule: require('mysql2'),
    ...(useReadCommitted ? { isolationLevel: 'READ COMMITTED' } : {}),
    logging: process.env.NODE_ENV === 'development' ? false : false,
    pool: {
      max: 5,
      min: 0,
      acquire: 30000,
      idle: 10000,
    },
    dialectOptions: useSSL
      ? {
          ssl: {
            require: true,
            rejectUnauthorized: false,
          },
        }
      : {},
  }
);

module.exports = sequelize;
