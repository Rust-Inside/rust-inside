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
  if (sdk.attachments) {
    const json = name => ({ 'application/json': { schema: { $ref: '#/components/schemas/' + name } } });
    const security = [{ authorization: [] }];
    const extensions = { type: 'array', items: { type: 'string' } };
    schemas.UploadPolicy = {
      type: 'object', required: ['image_extensions', 'video_extensions', 'max_bytes'],
      properties: { image_extensions: extensions, video_extensions: extensions, max_bytes: { type: 'integer', format: 'int32' } },
    };
    schemas.AttachmentReceipt = objectSchema([['attachment_id', 'String']]);
    const { policyPath, uploadPath } = sdk.attachments;
    if (paths[policyPath] || paths[uploadPath]) throw new Error('Attachment and RPC paths must be distinct');
    paths[policyPath] = { get: {
      operationId: 'uploadPolicy', security,
      responses: { 200: { description: 'Current attachment policy', content: json('UploadPolicy') }, 401: { description: 'Unauthorized' } },
    } };
    paths[uploadPath] = { post: {
      operationId: 'sendAttachment', security,
      parameters: [['parentId', 'path'], ['filename', 'query']].map(([name, location]) =>
        ({ name, in: location, required: true, schema: { type: 'string' } })),
      requestBody: { required: true, content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } } },
      responses: {
        201: { description: 'Attachment saved', content: json('AttachmentReceipt') },
        400: { description: 'Invalid filename' }, 401: { description: 'Unauthorized' }, 404: { description: 'Parent not found' },
        413: { description: 'File exceeds the size limit' }, 415: { description: 'Unsupported file type' },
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
