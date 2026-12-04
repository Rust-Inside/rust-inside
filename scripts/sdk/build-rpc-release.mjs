import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, readdir, realpath, rm } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { generateRpc } from './generate-rpc.mjs';
import { packageRpcClients } from './rpc-packages.mjs';
import { planDistribution, validateVersion } from './distribute.mjs';

const [manifestFile, outputDirectory, version, source] = process.argv.slice(2);
if (!source) throw new Error('Usage: build-rpc-release.mjs <manifest> <output> <X.Y.Z> <owner/repo@sha>');
validateVersion(version);
const output = resolve(outputDirectory);
await mkdir(output, { recursive: true });
if ((await readdir(output)).length) throw new Error(`Choose an empty release directory: ${output}`);
const stage = await mkdtemp(join(tmpdir(), 'rust-inside-service-'));
try {
  const generated = join(stage, 'generated');
  const sdk = await generateRpc(manifestFile, generated, version);
  const config = JSON.parse(await readFile(manifestFile, 'utf8'));
  const manifest = resolve(dirname(await realpath(manifestFile)), config.crate ?? 'Cargo.toml');
  const cwd = dirname(manifest);
  const metadata = JSON.parse(execFileSync('cargo', ['metadata', '--manifest-path', manifest, '--no-deps', '--format-version', '1'], { cwd }));
  const pkg = metadata.packages.find(pkg => pkg.name === sdk.corePackage);
  const bins = pkg.targets.filter(target => target.kind.includes('bin'));
  const name = pkg.default_run ?? (bins.length === 1 ? bins[0].name : undefined);
  if (!name) throw new Error('Specify the Rust server binary with package.default-run in Cargo.toml');
  const build = execFileSync('cargo', ['build', '--manifest-path', manifest, '--locked', '--release',
    '--bin', name, '--message-format=json-render-diagnostics'], {
    cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, RUST_INSIDE_ROUTES: join(generated, 'routes.rs') },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const binary = build.trimEnd().split('\n').map(line => JSON.parse(line))
    .find(message => message.executable && message.target.name === name && message.package_id === pkg.id).executable;
  const bundle = join(stage, 'server');
  const assets = join(output, 'server');
  await mkdir(bundle);
  await mkdir(assets, { recursive: true });
  await copyFile(binary, join(bundle, basename(binary)));
  const host = execFileSync('rustc', ['--print', 'host-tuple'], { cwd, encoding: 'utf8' }).trim();
  execFileSync('python3', [fileURLToPath(new URL('./source-archive.py', import.meta.url)), bundle,
    join(assets, `${sdk.name}-server-${host}-${version}.tar.gz`)]);
  await copyFile(join(generated, 'openapi.json'), join(assets, 'openapi.json'));
  await packageRpcClients(generated, output, version);
  const plans = await planDistribution({ directory: output, destinations: sdk.repositories, backend: sdk.backend, version, source });
  for (const plan of plans) console.log(`${plan.repository} ${plan.tag}: ${plan.assets.map(a => a.name).join(', ')}`);
} finally {
  await rm(stage, { recursive: true, force: true });
}
