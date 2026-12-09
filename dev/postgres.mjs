import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const directory = process.env.CARDLOOP_DB_DIR || './.cardloop-db';
const port = Number(process.env.CARDLOOP_DB_PORT || 54973);
const db = await PGlite.create(directory === 'memory' ? undefined : directory);
const server = new PGLiteSocketServer({ db, host: '127.0.0.1', port, maxConnections: 1 });
await server.start();
console.log('Cardloop local database listening on port ' + port);
async function close() {
  await server.stop();
  await db.close();
}
process.once('SIGINT', close);
process.once('SIGTERM', close);
