// 개발용: 방 연결 신호 서버만 따로 (vite dev 서버와 함께 쓸 때)
import { PeerServer } from 'peer';
const port = +(process.env.PORT || 9000);
const host = process.env.HOST || '0.0.0.0';
PeerServer({ port, host, path: '/peerjs' });
console.log(`signal server: ${host}:${port}/peerjs  (게임 주소 뒤에 ?peer=127.0.0.1:${port}/peerjs)`);
