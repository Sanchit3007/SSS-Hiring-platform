import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ command, mode }) => {
  if (command === 'build' && process.env.VERCEL === '1') {
    const { VITE_API_URL } = loadEnv(mode, process.cwd());
    const apiUrl = URL.canParse(VITE_API_URL) ? new URL(VITE_API_URL) : null;
    const localHosts = ['localhost', '127.0.0.1', '[::1]', '0.0.0.0'];

    if (apiUrl?.protocol !== 'https:' || localHosts.includes(apiUrl.hostname)) {
      throw new Error('Set the Vercel build variable VITE_API_URL to your hosted HTTPS API URL (for example, https://your-api.onrender.com/api), then redeploy.');
    }
  }

  return {
    plugins: [react()],
    server: {
      port: 5173,
      host: true,
    },
  };
});
