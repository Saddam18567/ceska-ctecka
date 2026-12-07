import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';

function vercelApiDevPlugin(): Plugin {
  return {
    name: 'vercel-api-dev-middleware',
    configureServer(server) {
      server.middlewares.use('/api', async (req: IncomingMessage, res: ServerResponse, next) => {
        try {
          const url = new URL(req.url || '/', 'http://localhost');
          const routeName = url.pathname.replace(/^\/+/, '').split('/')[0];
          if (!routeName || !/^[a-zA-Z0-9_-]+$/.test(routeName)) {
            return next();
          }

          const handlerPath = path.resolve(process.cwd(), 'api', `${routeName}.js`);
          const mod = await import(`${pathToFileURL(handlerPath).href}?t=${Date.now()}`);
          const handler = mod.default;
          if (typeof handler !== 'function') {
            return next();
          }

          const query: Record<string, string> = {};
          url.searchParams.forEach((value, key) => {
            query[key] = value;
          });

          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          }
          const rawBody = Buffer.concat(chunks).toString('utf8');
          let parsedBody: unknown = rawBody;
          if (rawBody && req.headers['content-type']?.includes('application/json')) {
            try {
              parsedBody = JSON.parse(rawBody);
            } catch {
              parsedBody = {};
            }
          }

          const vercelReq = Object.assign(req, { query, body: parsedBody });
          const vercelRes = Object.assign(res, {
            status(code: number) {
              res.statusCode = code;
              return vercelRes;
            },
            json(data: unknown) {
              if (!res.headersSent) {
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
              }
              res.end(JSON.stringify(data));
              return vercelRes;
            },
            send(data: unknown) {
              if (Buffer.isBuffer(data) || typeof data === 'string') {
                res.end(data);
              } else {
                vercelRes.json(data);
              }
              return vercelRes;
            },
          });

          await handler(vercelReq, vercelRes);
        } catch (err) {
          console.error('[API dev error]', err);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: 'Internal API error' }));
          }
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), vercelApiDevPlugin()],
});
