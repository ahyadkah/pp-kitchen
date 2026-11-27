'use strict';
const app = require('./app');
const db = require('./db');

const log = (m) => console.log(`${new Date().toISOString()} ${m}`);
const info = app.init({ log });
const port = parseInt(process.env.PORT || '3000', 10);
const server = app.createServer();
server.keepAliveTimeout = 65000;
server.listen(port, '0.0.0.0', () => {
  log(`ПП-кухня ${info.version} (${info.build}) слушает порт ${port}`);
  app.startScheduler();
});

function shutdown(sig) {
  log(`Получен ${sig}, завершаю работу`);
  app.stopScheduler();
  server.close(() => { db.close(); process.exit(0); });
  setTimeout(() => { db.close(); process.exit(0); }, 8000).unref();
}
process.on('unhandledRejection', (e) => log('unhandledRejection: ' + (e && e.message)));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
