// 직접 호스팅용 서버: 빌드된 게임(dist) + 방 연결용 PeerJS 신호 서버
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ExpressPeerServer } from 'peer';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(__dirname, '..', 'dist');
const port = +(process.env.PORT || 8080);

const app = express();
const server = http.createServer(app);
app.use('/peerjs', ExpressPeerServer(server, { path: '/', proxied: !!process.env.PROXIED, alive_timeout: 60000 }));
app.get('/peer-config.json', (req, res) => res.json({ path: '/peerjs' }));
app.use(express.static(dist, { maxAge: '1h', index: 'index.html' }));
server.listen(port, process.env.HOST || '0.0.0.0', () => console.log(`http://localhost:${port}`));
