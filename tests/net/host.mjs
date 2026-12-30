// The host that the tests between two network namespaces scan. It answers as its services would:
// a page with a title, TLS, an SSH greeting, a UDP port that answers, and a TCP port that keeps
// silent until it is spoken to. Usage: node host.mjs DIR, where DIR holds key.pem and cert.pem.
import { createSocket } from 'node:dgram';
import { readFileSync } from 'node:fs';
import { createServer as web } from 'node:http';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { createServer as secure } from 'node:tls';

const dir = process.argv[2];
const page = (request, response) => response.writeHead(200, { server: 'test-host', 'content-type': 'text/html' }).end('<html><head><title>a test host</title></head><body>hello</body></html>');
const quiet = (socket) => socket.on('error', () => {});
const listening = (server, port) => new Promise((resolve) => { server.listen(port, '0.0.0.0', resolve); });
const udp = createSocket('udp4');
udp.on('message', (_, from) => udp.send('answer of a test host', from.port, from.address));

await Promise.all([
  listening(web(page), 80), listening(web(page), 8080),
  listening(secure({ key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')) }, quiet), 443),
  listening(createServer((socket) => { quiet(socket); socket.write('SSH-2.0-TestHost_1.0\r\n'); }), 22),
  listening(createServer(quiet), 9998),
  new Promise((resolve) => { udp.bind(9999, '0.0.0.0', resolve); }),
]);
