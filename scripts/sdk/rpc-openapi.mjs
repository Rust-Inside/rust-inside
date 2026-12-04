export function wireVariant(name) {
  return name.replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2').replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase();
}

function schema(type) {
  if (type === 'String') return { type: 'string' };
  if (type === 'i32' || type === 'i64') return { type: 'integer', format: type === 'i32' ? 'int32' : 'int64' };
  return { $ref: '#/components/schemas/' + type };
}

function objectSchema(fields) {
  return {
    type: 'object', additionalProperties: false,
    properties: Object.fromEntries(fields.map(([name, type]) => [name, schema(type)])),
    ...(fields.length ? { required: fields.map(([name]) => name) } : {}),
  };
}

export function rpcDocument(sdk, version = sdk.version) {
  const schemas = {};
  for (const record of sdk.records.filter(item => item.name !== 'RpcContext')) {
    schemas[record.name] = objectSchema(record.fields.map(field => [field.name, field.type]));
  }
  for (const item of sdk.enums) {
    schemas[item.name] = { type: 'string', enum: item.variants.map(wireVariant) };
  }
  const paths = {};
  for (const op of sdk.exports) {
    const args = Object.entries(op.args);
    const body = args.filter(([, type]) => type !== 'RpcContext');
    paths['/rpc/' + op.jsName] = { post: {
      operationId: op.jsName,
      ...(args.length !== body.length ? { security: [{ authorization: [] }] } : {}),
      ...(body.length ? { requestBody: { required: true, content: { 'application/json': { schema: objectSchema(body) } } } } : {}),
      responses: {
        '200': { description: 'Success', content: { 'application/json': { schema: schema(op.returns) } } },
        ...(op.httpError ? { default: { description: 'HTTP error returned by the service' } } : {}),
      },
    } };
  }
  return {
    openapi: '3.0.3', info: { title: sdk.name, version }, paths,
    components: { schemas, securitySchemes: {
      authorization: { type: 'apiKey', in: 'header', name: 'Authorization' },
    } },
  };
}
