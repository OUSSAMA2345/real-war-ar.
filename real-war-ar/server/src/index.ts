import { createGameServer } from './server.js';

const port = Number(process.env.PORT ?? 8080);
const server = createGameServer();

server.listen(port).catch((err) => {
  console.error('failed to start server', err);
  process.exit(1);
});

function shutdown(): void {
  console.log('shutting down...');
  server
    .close()
    .catch(() => undefined)
    .finally(() => process.exit(0));
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
