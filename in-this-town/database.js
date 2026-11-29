import path from "node:path";
import pg from "pg";

export async function openDatabase(dataDir, Pool = pg.Pool) {
  if (process.env.DATABASE_URL) {
    const pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 4,
      connectionTimeoutMillis: 10000,
    });
    const sql = (text) => {
      let i = 0;
      return text.replace(/\?/g, () => "$" + ++i);
    };
    const query = async (text, params = []) => {
      try {
        return await pool.query(sql(text), params);
      } catch (error) {
        if (error.code === "23505") throw new Error("UNIQUE constraint failed");
        throw error;
      }
    };
    return {
      exec: async (text) => {
        text = text
          .replaceAll("id INTEGER PRIMARY KEY", "id SERIAL PRIMARY KEY")
          .replaceAll(
            "created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP",
            "created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP",
          );
        await query(text);
      },
      get: async (text, params) => (await query(text, params)).rows[0],
      all: async (text, params) => (await query(text, params)).rows,
      run: async (text, params) => {
        const insert =
          /^INSERT INTO (users|submissions|scheduled_videos)\(/i.test(text);
        const result = await query(
          text + (insert ? " RETURNING id" : ""),
          params,
        );
        return {
          changes: result.rowCount,
          lastInsertRowid: result.rows[0]?.id,
        };
      },
      close: () => pool.end(),
    };
  }
  if (process.env.NODE_ENV === "production")
    throw new Error(
      "Set DATABASE_URL to the Coolify PostgreSQL internal URL before production startup.",
    );
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(path.join(dataDir, "studio.sqlite"));
  db.exec("PRAGMA journal_mode = WAL");
  return {
    exec: async (text) => db.exec(text),
    get: async (text, params = []) => db.prepare(text).get(...params),
    all: async (text, params = []) => db.prepare(text).all(...params),
    run: async (text, params = []) => db.prepare(text).run(...params),
    close: async () => db.close(),
  };
}
