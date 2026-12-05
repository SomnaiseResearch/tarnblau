import { createServer, connect } from 'node:net';
import type { Socket } from 'node:net';

const [targetHost, targetPort] = process.argv.slice(2);
const listenHost = process.env.PRIVACY_RELAY_ADDRESS ?? '127.0.0.1';
const localApi = targetHost === '127.0.0.1' && targetPort === '4390';
const internalGateway = targetHost === 'api' && targetPort === '4386';

if ((!localApi && !internalGateway) || !['127.0.0.1', '0.0.0.0'].includes(listenHost)) {
  throw new Error('Das Relay benötigt eine konfigurierte lokale Route.');
}

const server = createServer({ allowHalfOpen: true }, (client: Socket) => {
  const upstream = connect({ host: targetHost, port: Number(targetPort), allowHalfOpen: true });

  function disconnect(): void {
    client.destroy();
    upstream.destroy();
  }

  for (const socket of [client, upstream]) {
    socket.setTimeout(75_000, disconnect);
    socket.on('error', disconnect);
  }

  client.pipe(upstream);
  upstream.pipe(client);
});

server.maxConnections = 256;
server.listen(4386, listenHost);
