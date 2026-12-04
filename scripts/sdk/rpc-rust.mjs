import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { wireVariant } from './rpc-openapi.mjs';

function rpcEnum({ name, path, variants }) {
  const core = `sdk_core::${path}`;
  const from = variants.map(variant => `            ${core}::${variant} => Self::${variant},`).join('\n');
  const to = variants.map(variant => `            ${name}::${variant} => Self::${variant},`).join('\n');
  return `#[derive(serde::Serialize, serde::Deserialize)]
pub(super) enum ${name} {
${variants.map(variant => `    #[serde(rename = ${JSON.stringify(wireVariant(variant))})]\n    ${variant},`).join('\n')}
}

impl From<${core}> for ${name} {
    fn from(value: ${core}) -> Self {
        match value {
${from}
        }
    }
}

impl From<${name}> for ${core} {
    fn from(value: ${name}) -> Self {
        match value {
${to}
        }
    }
}`;
}

function rpcRecord({ name, path, fields }) {
  const core = `sdk_core::${path}`;
  const assignments = fields.map(({ name, type }) => `            ${name}: ${converted('value.' + name, type)},`).join('\n');
  const convert = (from, to) => `impl From<${from}> for ${to} {
    fn from(value: ${from}) -> Self {
        Self {
${assignments}
        }
    }
}`;
  return `#[derive(serde::Serialize, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct ${name} {
${fields.map(({ name, type }) => `    pub ${name}: ${type},`).join('\n')}
}

${convert(core, name)}

${convert(name, core)}`;
}

const scalars = new Set(['i32', 'i64', 'String']);

function converted(expression, type) {
  return scalars.has(type) ? expression : expression + '.into()';
}

function wireType(type) {
  return scalars.has(type) ? type : 'wire::' + type;
}

function handler(operation, index, sdk) {
  const parameters = Object.entries(operation.args);
  const inputs = parameters.filter(([, type]) => type !== 'RpcContext');
  const context = sdk.records.find(record => record.name === 'RpcContext');
  const authenticated = parameters.length !== inputs.length;
  const args = parameters.map(([name, type]) => type === 'RpcContext' ? 'context' : converted('args.' + name, type));
  const prepareContext = authenticated ? `
    let principal = principal.ok_or(StatusCode::UNAUTHORIZED)?.0;
    let context = sdk_core::${context.path} {
        principal: principal.0,
        request_id: uuid::Uuid::new_v4().to_string(),
    };` : '';
  const recordFields = inputs.filter(([, type]) => sdk.records.some(record => record.name === type));
  const checks = recordFields.map(([name]) => `    if !body.get("${name}").is_some_and(Value::is_object) {
        return Err(StatusCode::BAD_REQUEST);
    }`).join('\n');
  const argumentsType = inputs.length ? `#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Args${index} {
${inputs.map(([name, type]) => `    ${name}: ${wireType(type)},`).join('\n')}
}

` : '';
  const bodyType = inputs.length
    ? 'Result<Json<serde_json::Map<String, Value>>, axum::extract::rejection::JsonRejection>'
    : 'axum::body::Bytes';
  const decode = inputs.length ? `    let Json(body) = body.map_err(|_| StatusCode::BAD_REQUEST)?;
${checks ? checks + '\n' : ''}    let args: Args${index} = serde_json::from_value(Value::Object(body)).map_err(|_| StatusCode::BAD_REQUEST)?;`
    : `    if !body.is_empty() {
        let fields: serde_json::Map<String, Value> = serde_json::from_slice(&body).map_err(|_| StatusCode::BAD_REQUEST)?;
        if !fields.is_empty() { return Err(StatusCode::BAD_REQUEST); }
    }`;
  return `${argumentsType}async fn call_${index}(
    ${authenticated ? 'principal: Option<axum::Extension<Principal>>,\n    ' : ''}body: ${bodyType},
) -> Result<Json<${wireType(operation.returns)}>, StatusCode> {${prepareContext}
${decode}
    let result = tokio::task::spawn_blocking(move || sdk_core::${operation.path}(${args.join(', ')}))
        .await.map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?${operation.fallible ? '\n        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?' : ''};
    Ok(Json(${converted('result', operation.returns)}))
}`;
}

export async function writeRustRoutes(directory, sdk) {
  const routes = sdk.exports.map((op, index) => `        .route("/rpc/${op.jsName}", post(call_${index}))`);
  const wire = [...sdk.enums.map(rpcEnum), ...sdk.records.filter(record => record.name !== 'RpcContext').map(rpcRecord)];
  const definitions = [
    `use ::${sdk.crateLibrary} as sdk_core;
use axum::{http::StatusCode, routing::post, Json, Router};
use serde_json::Value;`,
    ...(sdk.records.some(record => record.name === 'RpcContext') ? ['#[derive(Clone)]\npub struct Principal(pub String);'] : []),
    ...(wire.length ? [`mod wire {\nuse super::sdk_core;\n${wire.join('\n\n')}\n}`] : []),
    ...sdk.exports.map((op, index) => handler(op, index, sdk)),
    `pub fn router() -> Router {\n    Router::new()\n${routes.join('\n')}\n}`,
  ];
  await writeFile(join(directory, 'routes.rs'), definitions.join('\n\n') + '\n');
}
