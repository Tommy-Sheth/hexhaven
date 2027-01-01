// Builds the game once, serves it to the whole Wi-Fi network and prints the address phones can open.
import { spawn, spawnSync } from 'node:child_process';
import { networkInterfaces } from 'node:os';

const port = process.env.PORT || '3000';
const shell = process.platform === 'win32';
if (spawnSync('npx', ['vite', 'build'], { stdio: 'inherit', shell }).status !== 0) process.exit(1);

const ips = Object.values(networkInterfaces()).flat().filter((n) => n && n.family === 'IPv4' && !n.internal).map((n) => n.address);
const base = `http://${ips[0] ?? 'localhost'}:${port}`;
const server = spawn('npx', ['tsx', 'server.ts'], { stdio: 'inherit', shell, env: { ...process.env, NODE_ENV: 'production', PORT: port } });
server.on('exit', (code) => process.exit(code ?? 0));

setTimeout(() => {
  console.log(`\nAround one table:   open ${base}/?table on this laptop`);
  console.log(`On your own device: open ${base} and create a room`);
  if (ips.length > 1) console.log(`Other addresses on this machine: ${ips.slice(1).join(', ')}`);
}, 2500);
