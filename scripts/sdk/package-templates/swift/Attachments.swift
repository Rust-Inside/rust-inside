import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

public struct UploadPolicy: Decodable, Sendable {
    public let imageExtensions: [String]
    public let videoExtensions: [String]
    public let maxBytes: Int

    private enum CodingKeys: String, CodingKey {
        case imageExtensions = "image_extensions"
        case videoExtensions = "video_extensions"
        case maxBytes = "max_bytes"
    }
}

public struct AttachmentReceipt: Decodable, Sendable {
    public let attachmentId: String

    private enum CodingKeys: String, CodingKey {
        case attachmentId = "attachment_id"
    }
}

public enum AttachmentError: Error {
    case unsupportedExtension, fileTooLarge
}

extension RpcClient {
    public func uploadPolicy() async throws -> UploadPolicy {
        let url = _baseURL.appending(path: __POLICY_PATH__)
        let (data, response) = try await URLSession.shared.data(for: attachmentRequest(url))
        return try decodeAttachment(data, response: response)
    }

    public func uploadAttachment(_ parentId: String, file: URL) async throws -> AttachmentReceipt {
        let policy = try await uploadPolicy()
        let allowed = policy.imageExtensions + policy.videoExtensions
        guard allowed.contains(file.pathExtension.lowercased()) else { throw AttachmentError.unsupportedExtension }
        guard let size = try file.resourceValues(forKeys: [.fileSizeKey]).fileSize else { throw URLError(.fileDoesNotExist) }
        guard size <= policy.maxBytes else { throw AttachmentError.fileTooLarge }
        let url = __UPLOAD_PATH__.reduce(_baseURL) { $0.appending(component: $1) }
        guard var components = URLComponents(url: url, resolvingAgainstBaseURL: false) else { throw URLError(.badURL) }
        components.queryItems = [URLQueryItem(name: "filename", value: file.lastPathComponent)]
        components.percentEncodedQuery = components.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        guard let destination = components.url else { throw URLError(.badURL) }
        var request = attachmentRequest(destination)
        request.httpMethod = "POST"
        request.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
        let (data, response) = try await URLSession.shared.upload(for: request, fromFile: file)
        return try decodeAttachment(data, response: response)
    }

    private func attachmentRequest(_ url: URL) -> URLRequest {
        var request = URLRequest(url: url)
        request.setValue(_authorization, forHTTPHeaderField: "Authorization")
        return request
    }

    private func decodeAttachment<T: Decodable>(_ data: Data, response: URLResponse) throws -> T {
        guard let http = response as? HTTPURLResponse else { throw RpcError.invalidResponse }
        guard (200..<300).contains(http.statusCode) else { throw RpcError.httpStatus(http.statusCode) }
        return try JSONDecoder().decode(T.self, from: data)
    }
}
