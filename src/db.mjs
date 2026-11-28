import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

let DatabaseSync;
try {
  ({ DatabaseSync } = await import('node:sqlite'));
} catch {
  // Fallback transparente para entornos con Node < 22.5 (ej. Node 18/20 en CI)
  // usando el motor sqlite3 nativo de Python 3 mediante tuberías FIFO síncronas.
  const PY_WORKER = `
import sys, json, sqlite3

db_path, req_path, res_path = sys.argv[1], sys.argv[2], sys.argv[3]
conn = sqlite3.connect(db_path, isolation_level=None, check_same_thread=False)
conn.row_factory = sqlite3.Row

def exec_multi(sql):
    buf = ""
    for part in sql.split(";"):
        if not part.strip() and not buf.strip():
            continue
        buf += part + ";"
        if sqlite3.complete_statement(buf):
            stmt = buf.strip()
            buf = ""
            if stmt and stmt != ";":
                conn.execute(stmt)
    if buf.strip() and buf.strip() != ";":
        conn.execute(buf.strip())

req_f = open(req_path, 'r', encoding='utf-8')
res_f = open(res_path, 'w', encoding='utf-8', buffering=1)

for line in req_f:
    line = line.strip()
    if not line:
        continue
    msg = json.loads(line)
    op = msg.get('op')
    if op == 'close':
        conn.close()
        res_f.write(json.dumps({'ok': True}) + '\\n')
        res_f.flush()
        break
    sql = msg.get('sql', '')
    args = msg.get('args', [])
    try:
        if op == 'exec':
            exec_multi(sql)
            res_f.write(json.dumps({'ok': True}) + '\\n')
        elif op == 'get':
            cur = conn.execute(sql, args)
            row = cur.fetchone()
            res_f.write(json.dumps({'ok': True, 'data': dict(row) if row is not None else None}) + '\\n')
        elif op == 'all':
            cur = conn.execute(sql, args)
            rows = [dict(r) for r in cur.fetchall()]
            res_f.write(json.dumps({'ok': True, 'data': rows}) + '\\n')
        elif op == 'run':
            before = conn.total_changes
            cur = conn.execute(sql, args)
            changes = conn.total_changes - before
            res_f.write(json.dumps({'ok': True, 'data': {'changes': changes, 'lastInsertRowid': cur.lastrowid}}) + '\\n')
    except Exception as e:
        res_f.write(json.dumps({'ok': False, 'error': str(e)}) + '\\n')
    res_f.flush()
`;

  DatabaseSync = class FallbackDatabaseSync {
    constructor(filename) {
      this.filename = filename;
      this.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lt777-pydb-'));
      this.reqPath = path.join(this.dir, 'req.fifo');
      this.resPath = path.join(this.dir, 'res.fifo');
      spawnSync('mkfifo', [this.reqPath, this.resPath]);
      this.proc = spawn('python3', ['-u', '-c', PY_WORKER, filename, this.reqPath, this.resPath], {
        stdio: 'ignore',
        detached: true
      });
      this.proc.unref();
      this.wfd = fs.openSync(this.reqPath, 'w');
      this.rfd = fs.openSync(this.resPath, 'r');
      this.closed = false;
      const cleanup = () => this.close();
      process.once('beforeExit', cleanup);
      process.once('exit', cleanup);
      process.once('SIGTERM', () => { cleanup(); process.exit(0); });
      process.once('SIGINT', () => { cleanup(); process.exit(0); });
    }
    _call(payload) {
      if (this.closed) throw new Error('Database is closed');
      fs.writeSync(this.wfd, JSON.stringify(payload) + '\n');
      const chunks = [];
      const buf = Buffer.alloc(65536);
      while (true) {
        const n = fs.readSync(this.rfd, buf, 0, buf.length, null);
        if (n === 0) break;
        chunks.push(Buffer.from(buf.subarray(0, n)));
        if (buf.subarray(0, n).includes(10)) break;
      }
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      const parsed = JSON.parse(raw);
      if (!parsed.ok) throw new Error(parsed.error);
      return parsed.data;
    }
    exec(sql) {
      this._call({ op: 'exec', sql });
    }
    prepare(sql) {
      const self = this;
      return {
        get(...args) {
          const res = self._call({ op: 'get', sql, args });
          return res === null ? undefined : res;
        },
        all(...args) {
          return self._call({ op: 'all', sql, args });
        },
        run(...args) {
          return self._call({ op: 'run', sql, args });
        }
      };
    }
    close() {
      if (this.closed) return;
      this.closed = true;
      try {
        fs.writeSync(this.wfd, JSON.stringify({ op: 'close' }) + '\n');
      } catch {}
      try { fs.closeSync(this.wfd); } catch {}
      try { fs.closeSync(this.rfd); } catch {}
      try { this.proc.kill('SIGTERM'); } catch {}
      try { fs.rmSync(this.dir, { recursive: true, force: true }); } catch {}
    }
  };
}

const DATA_DIR = path.resolve(process.env.LEGALTECH_DATA_DIR || './data');
fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
export const db = new DatabaseSync(path.join(DATA_DIR, 'legaltech-demo.sqlite'));
db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout=3000;');
export function one(sql,...args){ return db.prepare(sql).get(...args); }
export function all(sql,...args){ return db.prepare(sql).all(...args); }
export function run(sql,...args){ return db.prepare(sql).run(...args); }
export function transaction(fn){
 db.exec('BEGIN IMMEDIATE');
 try { const result=fn(); db.exec('COMMIT'); return result; }
 catch(err){ db.exec('ROLLBACK'); throw err; }
}
export { DATA_DIR, DatabaseSync };
