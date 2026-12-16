#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
try {
  const { ensureNexusCommand } = await import('./nexus-command.js');
  ensureNexusCommand({ harnessRoot: packageRoot });
} catch {
  // Providing nexus is best effort; the harness itself must always start.
}
// A bare version flag reports this package's version. The bundled runtime keeps its own
// upstream version, which plugin compatibility checks rely on, so it is not changed.
const cliArgs = process.argv.slice(2);
if (cliArgs.length === 1 && ['--version', '-V', '-v'].includes(cliArgs[0])) {
  const manifest = JSON.parse(fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8'));
  process.stdout.write(String(manifest.version) + '\n');
  process.exit(0);
}
if (process.stderr?.isTTY && !process.env.VITEST && !process.env.NEXUS_PROJECT_ROOT) {
  const rawArgs = process.argv.slice(2);
  const quietFlags = new Set(['--version', '-v', '--help', '-h', '--json', 'dump-config', 'dump-config-schema', 'plugin']);
  if (!rawArgs.some((arg) => quietFlags.has(arg))) {
    const isHeadless = rawArgs.includes('headless');
    const modeLabel = isHeadless ? 'Autonomous Headless Agent' : 'Web IDE & Agent Cockpit';
    process.stderr.write(
      [
        '',
        '  \x1b[36m🔮 NEXUS HARNESS\x1b[0m — \x1b[2mAI-Native Execution Runtime & Cordis Engine\x1b[0m',
        `  \x1b[36m▸ Mode:\x1b[0m         \x1b[1m${modeLabel}\x1b[0m`,
        `  \x1b[36m▸ Working Dir:\x1b[0m  \x1b[2m${process.cwd()}\x1b[0m`,
        '  \x1b[36m▸ Engine:\x1b[0m       \x1b[2mChild-quiescent rounds · Live subagent telemetry · HTTP 402 credit clamp\x1b[0m',
        '  \x1b[36m▸ Quick Start:\x1b[0m  \x1b[36mnexus harness\x1b[0m \x1b[2m(mounts .nexus/ Brain)\x1b[0m · \x1b[36mnexus agent "<task>"\x1b[0m · \x1b[33mCtrl+C\x1b[0m \x1b[2mto stop\x1b[0m',
        '',
      ].join('\n') + '\n',
    );
  }
}
const entry = path.join(packageRoot, 'runtime', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js');
process.argv[1] = entry;
const { runCli } = await import(pathToFileURL(entry).href);
await runCli();
