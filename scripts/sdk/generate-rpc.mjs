import { writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generate } from './generate.mjs';
import { writeRustRoutes } from './rpc-rust.mjs';
import { writeSwiftRpcPackage } from './rpc-swift.mjs';
import { rpcDocument } from './rpc-openapi.mjs';
import { buildPolicy } from './rpc-policy.mjs';

export async function generateRpc(manifestFile, outputDirectory, version) {
  const sdk = await generate(manifestFile, outputDirectory, { rpc: true });
  const bytes = sdk.clientPolicy && await buildPolicy(manifestFile, sdk.clientPolicy, outputDirectory);
  await Promise.all([
    writeRustRoutes(outputDirectory, sdk),
    writeSwiftRpcPackage(join(outputDirectory, 'swift'), sdk, bytes),
    writeFile(join(outputDirectory, 'openapi.json'), JSON.stringify(rpcDocument(sdk, version), null, 2) + '\n'),
  ]);
  return sdk;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 4) {
    console.error('Usage: node scripts/sdk/generate-rpc.mjs <rust-inside.json> <empty output directory>');
    process.exitCode = 1;
  } else {
    generateRpc(process.argv[2], process.argv[3]).then(sdk => {
      console.log(`Generated Rust routes, Swift SDK and OpenAPI contract for ${sdk.exports.map(fn => fn.jsName).join(', ')}`);
    }).catch(error => {
      console.error(error.message);
      process.exitCode = 1;
    });
  }
}
