// Full-stack entry point for AI Studio dev (`tsx server.ts`) and Render production (`node server.ts`)
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { attachScorchWebSocket } from './server/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';

  app.set('trust proxy', 1);

  let scorchRoom: { getStats: () => unknown } | null = null;

  app.get('/health', (_req, res) => {
    res.status(200).json({
      ok: true,
      service: 'scorch-io',
      stats: scorchRoom ? scorchRoom.getStats() : null,
    });
  });

  app.get('/assets/index.json', (_req, res) => {
    const assetsDir = path.resolve(__dirname, 'client/public/assets');
    let files: string[] = [];
    try {
      if (fs.existsSync(assetsDir)) {
        files = fs
          .readdirSync(assetsDir)
          .filter((f) => /\.(png|webp|jpg|jpeg|svg)$/i.test(f));
      }
    } catch {
      files = [];
    }
    res.status(200).json({ files });
  });

  const distDir = path.resolve(__dirname, 'dist');
  const shouldServeStatic = isProd && fs.existsSync(distDir);

  if (!shouldServeStatic) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir, { maxAge: '1h' }));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  const { room, shutdown } = attachScorchWebSocket(httpServer);
  scorchRoom = room;

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`[SCORCH.io] Full-stack server ready on http://0.0.0.0:${PORT}`);
  });

  const gracefulExit = () => {
    shutdown();
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };

  process.on('SIGTERM', gracefulExit);
  process.on('SIGINT', gracefulExit);
}

startServer().catch((err) => {
  console.error('[SCORCH.io] Failed to start server:', err);
  process.exit(1);
});
