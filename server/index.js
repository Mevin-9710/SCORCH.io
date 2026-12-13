// SCORCH.io Standalone Render-Ready Authoritative Server (HTTP + WebSocket)
// Can be run directly (`node server/index.js`) or attached to an existing HTTP server via attachScorchWebSocket().

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { RoomManager } from './roomManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function attachScorchWebSocket(httpServer, options = {}) {
  const room = new RoomManager(options);
  const wss = new WebSocketServer({ noServer: true });

  wss.on('connection', (ws) => {
    room.handleConnection(ws);
  });

  httpServer.on('upgrade', (req, socket, head) => {
    const urlPath = (req.url || '/').split('?')[0];
    // Accept /ws (preferred) and root / (for Render direct wss://host URLs)
    // Ignore Vite's internal HMR paths if ever present
    if (urlPath === '/ws' || urlPath === '/') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    }
  });

  room.start();

  const shutdown = () => {
    room.stop();
    try {
      wss.close();
    } catch {
      // ignore
    }
  };

  return { room, wss, shutdown };
}

// Standalone mode when executed directly (`node server/index.js`)
const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMain) {
  const PORT = Number(process.env.PORT || 3000);
  const distDir = path.resolve(__dirname, '../dist');

  const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.webp': 'image/webp',
    '.ico': 'image/x-icon',
    '.txt': 'text/plain; charset=utf-8',
  };

  let roomRef = null;

  const server = http.createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0];

    // Render health check endpoint
    if (req.method === 'GET' && urlPath === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          service: 'scorch-io',
          stats: roomRef ? roomRef.getStats() : null,
        })
      );
      return;
    }

    // Asset discovery manifest for user-provided files in client/public/assets
    if (req.method === 'GET' && urlPath === '/assets/index.json') {
      const assetsDir = path.resolve(__dirname, '../client/public/assets');
      let files = [];
      try {
        if (fs.existsSync(assetsDir)) {
          files = fs
            .readdirSync(assetsDir)
            .filter((f) => /\.(png|webp|jpg|jpeg|svg)$/i.test(f));
        }
      } catch {
        files = [];
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ files }));
      return;
    }

    // Optional static client serving from dist/
    if (fs.existsSync(distDir)) {
      const safeRel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      let filePath = path.resolve(distDir, safeRel);
      if (!filePath.startsWith(distDir) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(distDir, 'index.html');
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
      return;
    }

    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('SCORCH.io authoritative multiplayer server is running.');
  });

  const { room, shutdown } = attachScorchWebSocket(server);
  roomRef = room;

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[SCORCH.io] Server listening on http://0.0.0.0:${PORT}`);
  });

  const handleSignal = () => {
    console.log('[SCORCH.io] Received shutdown signal, closing cleanly...');
    shutdown();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };

  process.on('SIGTERM', handleSignal);
  process.on('SIGINT', handleSignal);
}
