import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { wireVariant } from './rpc-openapi.mjs';
import { swiftPolicy } from './rpc-policy.mjs';

const swiftTypes = new Map([
  ['String', 'String'],
  ['i32', 'Int32'],
  ['i64', 'Int64'],
]);
const swiftType = type => swiftTypes.get(type) ?? `\`${type}\``;
const camelCase = name => name.replace(/_([a-z0-9])/g, (_, next) => next.toUpperCase());

function swiftEnum({ name, variants }) {
  const cases = variants.map(variant => {
    const wire = wireVariant(variant);
    return `    case \`${camelCase(wire.toLowerCase())}\` = ${JSON.stringify(wire)}`;
  });
  return `public enum \`${name}\`: String, Codable, Sendable {
${cases.join('\n')}
}`;
}

function codingKeys(fields, indent) {
  const cases = fields.map(({ name, wire }) => `${indent}    case \`${name}\` = ${JSON.stringify(wire)}`);
  return `${indent}private enum CodingKeys: String, CodingKey {
${cases.join('\n')}
${indent}}`;
}

function swiftRecord({ name, fields }) {
  const properties = fields.map(field => ({ ...field, wire: field.name, name: camelCase(field.name) }));
  const declarations = properties.map(field => `    public let \`${field.name}\`: ${swiftType(field.type)}`);
  const parameters = properties.map(field => `\`${field.name}\`: ${swiftType(field.type)}`).join(', ');
  const assignments = properties.map(field => `        self.\`${field.name}\` = \`${field.name}\``);
  const initializer = `    public init(${parameters}) {
${assignments.join('\n')}
    }`;
  const members = [declarations.join('\n'), initializer, properties.length && codingKeys(properties, '    ')].filter(Boolean);
  return `public struct \`${name}\`: Codable, Sendable {
${members.join('\n\n')}
}`;
}

function swiftMethod(operation, index) {
  const args = Object.entries(operation.args)
    .filter(([, type]) => type !== 'RpcContext')
    .map(([wire, type], index) => ({ name: `argument${index + 1}`, wire, type }));
  const parameters = args.map(field => `_ ${field.name}: ${swiftType(field.type)}`).join(', ');
  const fields = args.map(field => `${field.name}: ${field.name}`).join(', ');
  const type = `_CallArguments${index}`;
  const body = fields ? `${type}(${fields})` : '[String: Int32]()';
  const method = `    public func \`${operation.jsName}\`(${parameters}) async throws -> ${swiftType(operation.returns)} {
        try await call(operation: ${JSON.stringify(operation.jsName)}, arguments: ${body})
    }`;
  if (!args.length) return method;
  const stored = args.map(field => `        let ${field.name}: ${swiftType(field.type)}`).join('\n');
  return `${method}

    private struct ${type}: Encodable {
${stored}

${codingKeys(args, '        ')}
    }`;
}

export async function writeSwiftRpcPackage(directory, sdk, bytes) {
  const source = join(directory, 'Sources', sdk.module);
  // WasmKit 0.2 supports Swift 6.0 and macOS 14. swift-system 1.7 added a conflicting stat() overload.
  const dependencies = bytes ? `dependencies: [
        .package(url: "https://github.com/swiftwasm/WasmKit.git", exact: "0.2.2"),
        .package(url: "https://github.com/apple/swift-system", "1.5.0"..<"1.7.0"),
    ],
    ` : '';
  const policyProducts = bytes ? ', dependencies: [.product(name: "WasmKit", package: "WasmKit"), .product(name: "SystemPackage", package: "swift-system")]' : '';
  const types = [
    ...(sdk.enums ?? []).map(swiftEnum),
    ...(sdk.records ?? []).filter(record => record.name !== 'RpcContext').map(swiftRecord),
  ];
  await mkdir(source, { recursive: true });
  await Promise.all([
    writeFile(join(directory, 'Package.swift'), `// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "${sdk.module}",
    platforms: [.iOS(.v18), .macOS(.v14)],
    products: [.library(name: "${sdk.module}", targets: ["${sdk.module}"])],
    ${dependencies}targets: [.target(name: "${sdk.module}"${policyProducts})]
)
`),
    writeFile(join(source, 'RpcClient.swift'), `import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

public enum RpcError: LocalizedError {
    case invalidResponse${bytes ? '\n    case invalidPolicy' : ''}
    case httpStatus(Int)

    public var errorDescription: String? {
        switch self {
        case .invalidResponse: "The RPC server did not send an HTTP response."${bytes ? '\n        case .invalidPolicy: "Invalid bundled client policy."' : ''}
        case .httpStatus(let code): "The RPC server returned HTTP \\(code)."
        }
    }
}

public struct RpcClient: Sendable {
    let _baseURL: URL
    let _authorization: String?

    public init(baseURL: URL, authorization: String? = nil) {
        self._baseURL = baseURL
        self._authorization = authorization
    }

${sdk.exports.map(swiftMethod).join('\n\n')}

    private func call<Arguments: Encodable, Value: Decodable>(operation: String, arguments: Arguments) async throws -> Value {
        let url = _baseURL.appendingPathComponent("rpc").appendingPathComponent(operation)
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let authorization = _authorization {
            request.setValue(authorization, forHTTPHeaderField: "Authorization")
        }
        request.httpBody = try JSONEncoder().encode(arguments)

        let (data, response) = try await URLSession.shared.data(for: request)
        guard let response = response as? HTTPURLResponse else {
            throw RpcError.invalidResponse
        }
        guard (200..<300).contains(response.statusCode) else {
            throw RpcError.httpStatus(response.statusCode)
        }
        return try JSONDecoder().decode(Value.self, from: data)
    }
}
`),
  ]);
  if (sdk.attachments) {
    const template = await readFile(new URL('./package-templates/swift/Attachments.swift', import.meta.url), 'utf8');
    const segments = sdk.attachments.uploadPath.slice(1).split('/').map(part => part === '{parentId}' ? 'parentId' : JSON.stringify(part));
    await writeFile(join(source, 'Attachments.swift'), template
      .replace('__POLICY_PATH__', JSON.stringify(sdk.attachments.policyPath.slice(1)))
      .replace('__UPLOAD_PATH__', '[' + segments.join(', ') + ']'));
  }
  if (bytes) await writeFile(join(source, 'ClientPolicy.swift'), swiftPolicy(sdk.clientPolicy, bytes));
  if (types.length) await writeFile(join(source, 'RpcTypes.swift'), types.join('\n\n') + '\n');
}
