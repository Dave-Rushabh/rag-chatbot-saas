import { createWidgetServer } from './app.js';

const apiUrl = process.env['API_URL'] ?? '';
const trustedProxies = Number(process.env['TRUSTED_PROXIES'] || 0);
if (!URL.canParse(apiUrl) || !Number.isInteger(trustedProxies) || trustedProxies < 0) {
  console.error('Refusing to start. Set API_URL, and TRUSTED_PROXIES to a whole number.');
  process.exit(1);
}
const server = createWidgetServer({
  apiUrl,
  trustedProxies,
  disabledVersions: (process.env['DISABLED_WIDGET_VERSIONS'] ?? '').split(',').filter(Boolean),
}).listen(Number(process.env['PORT'] || 3002), () => {
  console.log('widget server started');
});
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => {
    server.close(() => process.exit(0));
  });
}
