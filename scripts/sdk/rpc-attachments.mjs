import { join } from 'node:path';
import { insert } from './rpc-policy.mjs';

// Keep authentication, URL construction, transport and receipt decoding in the generated API.
export async function addAttachments(platform, client, sdk) {
  if (platform === 'web') {
    const marker = 'export class DefaultApi extends runtime.BaseAPI {';
    await insert(join(client, 'src/apis/DefaultApi.ts'), marker, `export class AttachmentValidationError extends RangeError {
    constructor(public readonly reason: 'extension' | 'size') {
        super(reason === 'extension' ? 'Unsupported file extension' : 'File exceeds the upload limit');
    }
}

${marker}
    validateAttachment(file: File, policy: UploadPolicy): void {
        const dot = file.name.lastIndexOf('.');
        const extension = file.name.slice(dot + 1).toLowerCase();
        if (dot < 1 || [...policy.imageExtensions, ...policy.videoExtensions].indexOf(extension) === -1) {
            throw new AttachmentValidationError('extension');
        }
        if (file.size > policy.maxBytes) throw new AttachmentValidationError('size');
    }

    async uploadAttachment(parentId: string, file: File): Promise<AttachmentReceipt> {
        this.validateAttachment(file, await this.uploadPolicy());
        return this.sendAttachment({ parentId, filename: file.name, body: file });
    }
`);
  } else if (platform === 'android') {
    const file = join(client, 'src/main/kotlin', ...sdk.kotlinPackage.split('.'), 'apis/DefaultApi.kt');
    const marker = '    companion object {';
    await insert(file, marker, `    fun uploadAttachment(parentId: String, file: java.io.File): AttachmentReceipt {
        val policy = uploadPolicy()
        val allowed = policy.imageExtensions + policy.videoExtensions
        require(file.name.lastIndexOf('.') > 0 && file.extension.lowercase() in allowed) { "Unsupported file extension" }
        require(file.length() <= policy.maxBytes) { "File exceeds the upload limit" }
        return sendAttachment(parentId, file.name, file)
    }

${marker}`);
  } else if (platform === 'flutter') {
    const file = join(client, 'lib/api/default_api.dart');
    const marker = 'class DefaultApi {';
    await insert(file, marker, `${marker}
  Future<AttachmentReceipt> uploadAttachment(String parentId, File file) async {
    final policy = await uploadPolicy();
    if (policy == null) throw StateError('Missing upload policy');
    final name = file.uri.pathSegments.last;
    final dot = name.lastIndexOf('.');
    final allowed = [...policy.imageExtensions, ...policy.videoExtensions];
    if (dot < 1 || !allowed.contains(name.substring(dot + 1).toLowerCase())) {
      throw FormatException('Unsupported file extension');
    }
    final size = await file.length();
    if (size > policy.maxBytes) throw RangeError('File exceeds the upload limit');
    final body = MultipartFile('file', file.openRead(), size, filename: name);
    final receipt = await sendAttachment(parentId, name, body);
    if (receipt == null) throw StateError('Missing attachment receipt');
    return receipt;
  }
`);
    await insert(file, ".replaceAll('{parentId}', parentId)", ".replaceAll('{parentId}', Uri.encodeComponent(parentId))");
  }
}
