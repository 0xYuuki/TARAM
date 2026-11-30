import { openDatabaseAsync } from 'expo-sqlite';

let database;

function getDatabase() {
  database ??= openDatabaseAsync('taram.db').then(async db => {
    await db.execAsync('CREATE TABLE IF NOT EXISTS app_state (id INTEGER PRIMARY KEY, data TEXT NOT NULL)');
    return db;
  }).catch(error => {
    database = undefined;
    throw error;
  });
  return database;
}

export async function readProgress() {
  const db = await getDatabase();
  const row = await db.getFirstAsync('SELECT data FROM app_state WHERE id = 1');
  return row ? JSON.parse(row.data) : null;
}

export async function writeProgress(state) {
  const db = await getDatabase();
  await db.runAsync('INSERT INTO app_state (id, data) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data', JSON.stringify(state));
}
