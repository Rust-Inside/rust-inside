import { execFileSync } from 'node:child_process';
import { appendFile, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

// The supported local predicate ABI is (i32, i32) -> i32 (Rust's C ABI bool).
// Linking this import checks the export's exact Wasm signature without calling it.
const abiProbe = new WebAssembly.Module(Uint8Array.of(
  0, 97, 115, 109, 1, 0, 0, 0,
  1, 7, 1, 96, 2, 127, 127, 1, 127,
  2, 7, 1, 1, 109, 1, 102, 0, 0,
));

export async function buildPolicy(manifestFile, policy, out) {
  const file = await realpath(manifestFile);
  const config = JSON.parse(await readFile(file, 'utf8'));
  const manifest = resolve(dirname(file), config.crate ?? 'Cargo.toml');
  const stdout = execFileSync('cargo', ['build', '--manifest-path', manifest, '--locked',
    '-p', policy.package, '--release', '--lib', '--target', 'wasm32-unknown-unknown', '--message-format=json-render-diagnostics'],
  { cwd: dirname(manifest), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'] });
  const files = stdout.trim().split('\n').map(line => JSON.parse(line))
    .flatMap(message => message.filenames ?? []).filter(file => file.endsWith('.wasm'));
  if (files.length !== 1) throw new Error(`Expected one Wasm cdylib from ${policy.package}`);
  const bytes = await readFile(files[0]);
  const module = new WebAssembly.Module(bytes);
  if (WebAssembly.Module.imports(module).length) throw new Error('Client policy must be self-contained');
  const fn = new WebAssembly.Instance(module).exports[policy.export];
  if (typeof fn !== 'function') throw new Error(`Missing client policy export: ${policy.export}`);
  new WebAssembly.Instance(abiProbe, { m: { f: fn } });
  await writeFile(join(out, 'client-policy.wasm'), bytes);
  return bytes;
}

export function swiftPolicy({ method, export: symbol }, bytes) {
  return `import Foundation
import WasmKit

// WasmKit instances own mutable execution state. Serialize calls across app threads.
private final class LocalPolicy: @unchecked Sendable {
    static let shared = LocalPolicy()
    private let lock = NSLock()
    private let function = Result<Function, Error> {
        let module = try parseWasm(bytes: [UInt8](Data(base64Encoded: "${bytes.toString('base64')}")!))
        let instance = try module.instantiate(store: Store(engine: Engine()))
        guard let function = instance.exports[function: "${symbol}"] else { throw RpcError.invalidPolicy }
        return function
    }

    func check(_ first: Int32, _ second: Int32) throws -> Bool {
        lock.lock()
        defer { lock.unlock() }
        let result = try function.get()([.i32(UInt32(bitPattern: first)), .i32(UInt32(bitPattern: second))])
        guard case .i32(let value) = result.first else { throw RpcError.invalidPolicy }
        return value != 0
    }
}

extension RpcClient {
    public func ${method}(_ first: Int32, _ second: Int32) throws -> Bool {
        try LocalPolicy.shared.check(first, second)
    }
}
`;
}

async function insert(file, anchor, replacement) {
  const source = await readFile(file, 'utf8');
  if (source.split(anchor).length !== 2) throw new Error(`Unexpected OpenAPI generator output in ${file}: ${anchor}`);
  await writeFile(file, source.replace(anchor, () => replacement));
}

export async function addPolicy(platform, client, sdk, bytes) {
  const { method, export: symbol } = sdk.clientPolicy;
  const encoded = bytes.toString('base64');
  if (platform === 'web') {
    const file = join(client, 'src/apis/DefaultApi.ts');
    const anchor = 'export class DefaultApi extends runtime.BaseAPI {';
    await insert(file, anchor, `let policy: ((first: number, second: number) => number) | undefined;

${anchor}
    ${method}(first: number, second: number): boolean {
        if ((first | 0) !== first || (second | 0) !== second) throw new RangeError('Expected signed 32-bit IDs');
        if (!policy) {
            const bytes = Uint8Array.from(atob('${encoded}'), c => c.charCodeAt(0));
            const instance = new WebAssembly.Instance(new WebAssembly.Module(bytes));
            policy = instance.exports['${symbol}'] as typeof policy;
        }
        return policy(first, second) !== 0;
    }
`);
  } else if (platform === 'flutter') {
    const file = join(client, 'lib/api.dart');
    await insert(file, "import 'dart:convert';", "import 'dart:convert';\nimport 'package:wasd/wasm.dart' as wasm;");
    const api = join(client, 'lib/api/default_api.dart');
    await insert(api, 'class DefaultApi {', `class DefaultApi {
  static final _policy = (wasm.Instance(wasm.Module(base64Decode('${encoded}').buffer))
      .exports['${symbol}'] as wasm.FunctionImportExportValue).ref;

  bool ${method}(int first, int second) {
    RangeError.checkValueInInterval(first, -2147483648, 2147483647);
    RangeError.checkValueInInterval(second, -2147483648, 2147483647);
    return _policy([first, second]) != 0;
  }
`);
    const pub = join(client, 'pubspec.yaml');
    await insert(pub, "sdk: '>=2.12.0 <4.0.0'", "sdk: '>=3.11.0 <4.0.0'");
    await insert(pub, '\ndependencies:\n', '\ndependencies:\n  wasd: 0.6.2\n');
  } else if (platform === 'android') {
    const file = join(client, 'src/main/kotlin', ...sdk.kotlinPackage.split('.'), 'apis/DefaultApi.kt');
    const marker = '    companion object {';
    await insert(file, marker, `    fun ${method}(first: Int, second: Int): Boolean = synchronized(policy) {
        policy.apply(first.toLong(), second.toLong()).single() != 0L
    }

${marker}
        private val policy by lazy {
            val bytes = DefaultApi::class.java.getResourceAsStream("/${sdk.name}-policy.wasm")!!.use { it.readBytes() }
            com.dylibso.chicory.runtime.Instance.builder(com.dylibso.chicory.wasm.Parser.parse(bytes))
                .build().export("${symbol}")
        }
`);
    const resources = join(client, 'src/main/resources');
    await mkdir(resources, { recursive: true });
    await writeFile(join(resources, sdk.name + '-policy.wasm'), bytes);
    const gradle = join(client, 'build.gradle');
    await insert(gradle, '\ndependencies {\n', "\ndependencies {\n    implementation 'com.dylibso.chicory:runtime:1.7.5'\n");
    // The generated public constructor exposes OkHttp's Call.Factory.
    await insert(gradle, 'implementation "com.squareup.okhttp3:okhttp:', 'api "com.squareup.okhttp3:okhttp:');
    await insert(gradle, "apply plugin: 'kotlin'", "apply plugin: 'java-library'\napply plugin: 'kotlin'");
    await appendFile(gradle, `
java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}
kotlin.compilerOptions.jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
publishing.publications {
    sdk(MavenPublication) { from components.java }
}
`);
  }
}
