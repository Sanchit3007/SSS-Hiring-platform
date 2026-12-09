import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ command, mode }) => {
  if (command === 'build' && (mode === 'deployment' || process.env.VERCEL === '1')) {
    const { VITE_API_URL } = loadEnv(mode, process.cwd());
    const apiUrl = URL.canParse(VITE_API_URL) ? new URL(VITE_API_URL) : null;
    const localHosts = ['localhost', '127.0.0.1', '[::1]', '0.0.0.0'];
    const sameOriginProxy = VITE_API_URL === '/api' || VITE_API_URL === '/api/';
    const hostedApi = apiUrl?.protocol === 'https:' &&
      !localHosts.includes(apiUrl.hostname) &&
      apiUrl.pathname.replace(/\/+$/, '').endsWith('/api');

    if (!hostedApi && !sameOriginProxy) {
      throw new Error('Set VITE_API_URL to your hosted HTTPS API URL ending in /api or to /api if your host proxies that path.');
    }
  }

  return {
    plugins: [react()],
    build: {
      assetsInlineLimit: (file) => file.endsWith('vad.worklet.bundle.min.js') ? false : undefined,
      rollupOptions: {
        output: {
          assetFileNames(asset) {
            // MicVAD resolves these two files by their original names.
            return ['silero_vad_v5.onnx', 'vad.worklet.bundle.min.js'].includes(asset.name)
              ? 'assets/exam-audio/[name][extname]'
              : 'assets/[name]-[hash][extname]';
          },
        },
      },
    },
    server: {
      port: 5173,
      host: true,
    },
  };
});
