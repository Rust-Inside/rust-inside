import Foundation

struct ReportMediaClient {
    let origin: URL
    let authorization: String

    struct Policy: Decodable {
        let image_extensions: [String]
        let video_extensions: [String]
        let max_bytes: Int
    }

    enum UploadError: Error {
        case unsupportedExtension, tooLarge, http(Int)
    }

    func policy() async throws -> Policy {
        var request = URLRequest(url: origin.appending(path: "v1/upload-policy"))
        request.setValue(authorization, forHTTPHeaderField: "Authorization")
        let (data, response) = try await URLSession.shared.data(for: request)
        try check(response)
        return try JSONDecoder().decode(Policy.self, from: data)
    }

    func upload(_ file: URL, to reportID: String) async throws -> String {
        let rules = try await policy()
        guard (rules.image_extensions + rules.video_extensions).contains(file.pathExtension.lowercased()) else {
            throw UploadError.unsupportedExtension
        }
        let size = try file.resourceValues(forKeys: [.fileSizeKey]).fileSize
        guard let size, size <= rules.max_bytes else { throw UploadError.tooLarge }
        let url = origin.appending(path: "v1/reports").appending(component: reportID)
            .appending(path: "attachments").appending(queryItems: [URLQueryItem(name: "filename", value: file.lastPathComponent)])
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue(authorization, forHTTPHeaderField: "Authorization")
        request.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
        let (data, response) = try await URLSession.shared.upload(for: request, fromFile: file)
        try check(response)
        struct Receipt: Decodable { let attachment_id: String }
        return try JSONDecoder().decode(Receipt.self, from: data).attachment_id
    }

    private func check(_ response: URLResponse) throws {
        guard let response = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
        guard (200..<300).contains(response.statusCode) else { throw UploadError.http(response.statusCode) }
    }
}
