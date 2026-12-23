import { readFileSync } from 'node:fs';

const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
const apiRewrite = config.rewrites.find(({ source }) => source === '/api/:path*');
const demoHost = new URL(apiRewrite.destination).hostname;
const backend = URL.canParse(process.argv[2]) ? new URL(process.argv[2]) : null;

if (!backend || backend.protocol !== 'https:' || backend.pathname !== '/' ||
    backend.username || backend.password || backend.search || backend.hash ||
    backend.hostname.replace(/\.$/, '') === demoHost) {
  console.error('Ingresá el origen HTTPS de un backend de evaluación separado de la demo.');
  process.exit(1);
}

apiRewrite.destination = `${backend.origin}/api/:path*`;
process.stdout.write(JSON.stringify(config, null, 2) + '\n');
