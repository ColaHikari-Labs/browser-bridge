// Mock "extension" for integration testing the bridge without a browser.
// Connects to the bridge WS port, declares test routes, answers rpc calls.

const WS_PORT = process.env.BB_WS_PORT || 8789;

const ws = new WebSocket(`ws://127.0.0.1:${WS_PORT}`);

ws.onopen = () => {
  console.log('[mock-ext] connected');
  ws.send(JSON.stringify({
    type: 'manifest',
    routes: [
      { http: 'GET', path: '/ping/:id', namespace: 'test', method: 'echo' },
      { http: 'POST', path: '/boom', namespace: 'test', method: 'boom' },
      { http: 'GET', path: '/bookmarks', namespace: 'test', method: 'fakeTree' },
    ],
  }));
};

ws.onmessage = (ev) => {
  let msg;
  try { msg = JSON.parse(ev.data); } catch { return; }
  if (msg.type !== 'rpc') return;
  if (msg.method === 'boom') {
    ws.send(JSON.stringify({ type: 'rpc-reply', id: msg.id, ok: false, error: 'boom!' }));
  } else if (msg.method === 'fakeTree') {
    ws.send(JSON.stringify({ type: 'rpc-reply', id: msg.id, ok: true, result: [{ id: '0', title: 'root', children: [{ id: '1', title: 'bar' }] }] }));
  } else {
    ws.send(JSON.stringify({ type: 'rpc-reply', id: msg.id, ok: true, result: { echo: msg.params } }));
  }
};

setInterval(() => {}, 1e9); // keep process alive
