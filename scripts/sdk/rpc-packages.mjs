import { execFileSync } from 'node:child_process';
import { appendFile, copyFile, cp, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { addAttachments } from './rpc-attachments.mjs';
import { addPolicy, insert } from './rpc-policy.mjs';
import { validateVersion } from './distribute.mjs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

// All archives carry normalized metadata so retrying the same release yields identical bytes.
function archive(source, destination) {
  const script = fileURLToPath(new URL('./source-archive.py', import.meta.url));
  execFileSync('python3', [script, source, destination], { stdio: 'inherit' });
}

async function configureAndroidLibrary(client) {
  const gradle = join(client, 'build.gradle');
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

export async function packageRpcClients(generated, output, version) {
  const sdk = JSON.parse(await readFile(join(generated, 'sdk.json'), 'utf8'));
  validateVersion(version);
  const generators = {
    android: ['kotlin', `packageName=${sdk.kotlinPackage},groupId=dev.rustinside,artifactId=${sdk.name}-android,artifactVersion=${version}`],
    flutter: ['dart', `pubName=${sdk.flutterPackage},pubVersion=${version},pubHomepage=https://github.com/${sdk.repositories.flutter}`],
    web: ['typescript-fetch', `npmName=${sdk.name}-web,npmVersion=${version}`],
  };
  const stage = await mkdtemp(join(tmpdir(), 'rust-inside-clients-'));
  try {
    for (const platform of Object.keys(sdk.repositories)) {
      const target = join(output, 'rust-inside-' + platform);
      await mkdir(target, { recursive: true });
      const client = join(stage, platform);
      if (platform === 'ios') {
        await cp(join(generated, 'swift'), client, { recursive: true });
      } else {
        const jar = process.env.OPENAPI_GENERATOR_JAR;
        if (!jar) throw new Error('Set OPENAPI_GENERATOR_JAR to the OpenAPI Generator CLI jar');
        const [owner, repository] = sdk.repositories[platform].split('/');
        const [generator, options] = generators[platform];
        execFileSync('java', ['-jar', jar, 'generate', '-g', generator, '-i', join(generated, 'openapi.json'),
          '-o', client, '--git-user-id', owner, '--git-repo-id', repository, '--additional-properties', options + ',hideGenerationTimestamp=true',
          '--global-property', 'apiDocs=false,modelDocs=false,apiTests=false,modelTests=false'], { stdio: 'inherit' });
      }
      if (sdk.attachments && platform !== 'ios') await addAttachments(platform, client, sdk);
      if (sdk.clientPolicy && platform !== 'ios') {
        await addPolicy(platform, client, sdk, await readFile(join(generated, 'client-policy.wasm')));
      }
      if (platform === 'android' && (sdk.clientPolicy || sdk.attachments)) {
        await configureAndroidLibrary(client);
        execFileSync('bash', ['gradlew', '--no-daemon', 'jar', 'generateMetadataFileForSdkPublication'], { cwd: client, stdio: 'inherit' });
        const jar = sdk.name + '-android-' + version + '.jar';
        await copyFile(join(client, 'build/libs', jar), join(target, jar));
        await copyFile(join(client, 'build/publications/sdk/module.json'), join(target, jar.replace(/\.jar$/, '.module')));
        for (const dir of ['build', '.gradle', '.kotlin']) await rm(join(client, dir), { recursive: true, force: true });
      }
      const license = join(generated, 'LICENSE');
      await cp(license, join(client, 'LICENSE')).catch(error => { if (error.code !== 'ENOENT') throw error; });
      if (platform === 'web') {
        const npm = args => execFileSync('npm', args, { cwd: client, stdio: 'inherit' });
        npm(['install', '--ignore-scripts', '--no-audit', '--no-fund']);
        npm(['run', 'build']);
        npm(['pack', '--ignore-scripts', '--pack-destination', target]);
      } else {
        archive(client, join(target, `${sdk.name}-${platform}-${version}.tar.gz`));
        if (platform === 'ios' || platform === 'flutter') {
          await cp(client, join(target, 'rpc-package'), { recursive: true });
        }
      }
    }
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [generated, output, version] = process.argv.slice(2);
  if (!version) throw new Error('Usage: rpc-packages.mjs <generated> <artifacts> <version>');
  await packageRpcClients(resolve(generated), resolve(output), version);
}
