// Isolated SQLite database per comparison. The parent bounds runtime and memory.
const { parentPort, workerData } = require("node:worker_threads");
const init = require("sql.js/dist/sql-asm.js");
const quote = name => '"' + name.replaceAll('"', '""') + '"';

async function run() {
  const SQL = await init();
  const db = new SQL.Database();
  try {
    for (const table of workerData.tables) {
      db.run("CREATE TABLE " + quote(table.name) + " (" + table.columns.map(quote).join(",") + ")");
      const insert = db.prepare("INSERT INTO " + quote(table.name) + " VALUES (" + table.columns.map(() => "?").join(",") + ")");
      try {
        for (const row of table.rows || []) insert.run(table.columns.map(key => row[key] ?? null));
      } finally { insert.free(); }
    }
    db.run("PRAGMA query_only = ON");
    return workerData.queries.map(query => {
      if (!/^\s*(SELECT|WITH)\b/i.test(query)) throw Error("Only a SELECT query can be checked.");
      const statements = db.iterateStatements(query);
      let result;
      try {
        for (const stmt of statements) {
          if (result) throw Error("Expected one query.");
          result = { columns: stmt.getColumnNames(), rows: [] };
          while (stmt.step()) {
            if (result.rows.length >= 500) throw Error("Fixture output exceeded 500 rows.");
            result.rows.push(stmt.get());
          }
        }
        if (!result?.columns.length) throw Error("Query produced no result schema.");
        return result;
      } finally { statements.return?.(); }
    });
  } finally { db.close(); }
}
run().then(results => parentPort.postMessage({ results }), err => parentPort.postMessage({ error: err.message }));
