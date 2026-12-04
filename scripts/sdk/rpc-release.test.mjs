import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { generateRpc } from './generate-rpc.mjs';
import { planDistribution } from './distribute.mjs';

test('the Rust service and HTTP clients share the authenticated report contract', async t => {
  const output = await mkdtemp(join(tmpdir(), 'report-rpc-'));
  t.after(() => rm(output, { recursive: true, force: true }));
  const manifest = fileURLToPath(new URL('../../examples/rust-report/rust-inside.json', import.meta.url));
  const sdk = await generateRpc(manifest, output);
  assert.equal(sdk.backend, 'rust');
  const doc = JSON.parse(await readFile(join(output, 'openapi.json'), 'utf8'));
  assert.equal(doc.paths['/rpc/canReport'], undefined);
  const policy = doc.paths['/v1/upload-policy'].get;
  assert.equal(policy.operationId, 'uploadPolicy');
  const upload = doc.paths['/v1/reports/{parentId}/attachments'].post;
  assert.equal(upload.requestBody.content['application/octet-stream'].schema.format, 'binary');
  assert.deepEqual(upload.security, [{ authorization: [] }]);
  assert.equal(upload.responses['201'].content['application/json'].schema.$ref, '#/components/schemas/AttachmentReceipt');
  const swift = await readFile(join(output, 'swift/Sources/ReportsSDK/Attachments.swift'), 'utf8');
  assert.match(swift, /public func uploadAttachment/);
  assert.ok(!swift.includes('__UPLOAD_PATH__'));
  const bytes = await readFile(join(output, 'client-policy.wasm'));
  const { instance } = await WebAssembly.instantiate(bytes);
  const canReport = instance.exports[sdk.clientPolicy.export];
  assert.equal(canReport(42, 42), 0);
  assert.equal(canReport(-2147483648, 2147483647), 1);
  const policySource = await readFile(join(output, 'swift/Sources/ReportsSDK/ClientPolicy.swift'), 'utf8');
  assert.ok(policySource.includes(bytes.toString('base64')));
  assert.match(policySource, /public func canReport/);
  const op = doc.paths['/rpc/report'].post;
  assert.deepEqual(op.requestBody.content['application/json'].schema.required, ['target_id', 'reason']);
  assert.equal(op.responses['200'].content['application/json'].schema.$ref, '#/components/schemas/ReportReceipt');
  assert.deepEqual(doc.components.schemas.ReportReason.enum, ['SPAM', 'HARASSMENT', 'OTHER']);
  assert.ok(op.responses.default);
  assert.equal(doc.components.schemas.RpcContext, undefined);
  assert.deepEqual(op.security, [{ authorization: [] }]);
  assert.match(await readFile(join(output, 'routes.rs'), 'utf8'), /\.route\("\/rpc\/report", post\(/);
  assert.match(await readFile(join(output, 'swift/Sources/ReportsSDK/RpcClient.swift'), 'utf8'), /public func `report`/);
});

test('SwiftPM and Dart HTTP packages can share a release tag without native binaries', async t => {
  const output = await mkdtemp(join(tmpdir(), 'http-release-'));
  t.after(() => rm(output, { recursive: true, force: true }));
  for (const [platform, manifest] of [['ios', 'Package.swift'], ['flutter', 'pubspec.yaml']]) {
    const artifact = join(output, 'rust-inside-' + platform);
    await mkdir(join(artifact, 'rpc-package'), { recursive: true });
    await writeFile(join(artifact, 'rpc-package', manifest), 'source manifest');
    await writeFile(join(artifact, `reports-${platform}-1.2.3.tar.gz`), 'archive');
  }
  const [plan] = await planDistribution({
    directory: output, source: 'team/reports@' + 'a'.repeat(40), backend: 'rust', version: '1.2.3',
    destinations: { ios: 'team/clients', flutter: 'team/clients' },
  });
  assert.deepEqual(plan.sourceFiles.map(file => file.path), ['Package.swift', 'flutter/pubspec.yaml']);
  assert.equal(plan.assets.length, 2);
});
