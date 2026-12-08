/// <reference types="vitest" />
import { defineConfig, type HttpProxy, type Plugin, type ProxyOptions } from 'vite';
import vue from '@vitejs/plugin-vue';
import vueDevTools from 'vite-plugin-vue-devtools';
import path from 'path';

const checkinMock = process.env.CHECKIN_MOCK === '1';

function checkinSessionMock(): Plugin {
  const session = {
    authenticated: true,
    user: {
      id: 'mock',
      name: 'Léo Garcia',
      email: 'agent@cineslot.test',
      role: process.env.CHECKIN_MOCK_ROLE || 'CINEMA_AGENT',
      cinemaSlugs: ['cine-bellecour'],
    },
    googleEnabled: false,
  };
  const cinema = { slug: 'cine-bellecour', name: 'Ciné Bellecour', address: '1 place Bellecour', city: 'Lyon', status: 'ACTIVE' };
  const routes: Record<string, unknown> = { '/api/session': session, '/api/cinemas/current': cinema };
  return {
    name: 'checkin-session-mock',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const body = req.method === 'GET' ? routes[(req.url ?? '').split('?')[0]] : undefined;
        if (!body) return next();
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(body));
      });
    },
  };
}

function onProxyError(proxy: HttpProxy.Server) {
  proxy.on('error', (err, _req, res) => {
    if (res && !res.headersSent && typeof res.writeHead === 'function') {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Proxy error', message: err.message }));
    }
  });
}

const checkinPrismProxy: Record<string, ProxyOptions> = checkinMock
  ? {
      '/api/checkin': {
        target: 'http://127.0.0.1:4010',
        changeOrigin: false,
        configure: (proxy) => {
          onProxyError(proxy);
          proxy.on('proxyReq', (r) => {
            r.setHeader('cookie', 'cineslot_session=test');
            if (process.env.CHECKIN_PREFER) r.setHeader('Prefer', process.env.CHECKIN_PREFER);
          });
        },
      },
    }
  : {};

export default defineConfig({
  plugins: [vue(), ...(process.env.VITEST ? [] : [vueDevTools()]), ...(checkinMock ? [checkinSessionMock()] : [])],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/tests/setup.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      reportsDirectory: './coverage',
      include: ['src/**'],
      exclude: ['src/tests/**', 'src/**/*.test.ts', 'src/**/*.spec.ts', 'src/main.ts'],
    },
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: ['.cineslot.localhost'],
    proxy: {
      ...checkinPrismProxy,
      '/api': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: false,
        configure: onProxyError,
      },
      '/health': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
        configure: onProxyError,
      },
      '/otlp': {
        target: 'http://127.0.0.1:4318',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/otlp/, ''),
      },
    },
  },
});
