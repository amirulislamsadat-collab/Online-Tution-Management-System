// sequelize.sync({ alter: false }) creates missing tables but never adds new
// columns to tables that already exist. When a model gains a column (for
// example users.latitude / users.longitude), an older database would make every
// query on that table fail with "Unknown column". This adds only the missing
// columns after sync. It never drops, renames or changes existing columns or data.
async function addMissingColumns(sequelize) {
  const qi = sequelize.getQueryInterface();
  const added = [];

  for (const model of Object.values(sequelize.models)) {
    const table = model.getTableName();
    let existing;
    try {
      existing = await qi.describeTable(table);
    } catch (err) {
      continue; // table not created yet; sync() handles it
    }

    for (const [name, attr] of Object.entries(model.rawAttributes)) {
      const column = attr.field || name;
      if (existing[column]) continue;

      const definition = { type: attr.type, allowNull: attr.allowNull !== false };
      if (attr.defaultValue !== undefined) definition.defaultValue = attr.defaultValue;

      await qi.addColumn(table, column, definition);
      added.push(`${typeof table === 'string' ? table : table.tableName}.${column}`);
    }
  }

  if (added.length) {
    console.log(`Added missing database columns: ${added.join(', ')}`);
  }
  return added;
}

module.exports = addMissingColumns;
