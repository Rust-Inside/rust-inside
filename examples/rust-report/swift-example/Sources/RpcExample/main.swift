import Foundation
import ReportsSDK

struct Feed: Decodable {
    struct Post: Decodable {
        let id: String
        let author_id: Int32
    }
    let viewer_id: Int32
    let posts: [Post]
}

guard CommandLine.arguments.count == 2,
      let baseURL = URL(string: CommandLine.arguments[1]),
      let token = ProcessInfo.processInfo.environment["SAMPLE_API_TOKEN"] else {
    fatalError("Pass the local Rust server URL and set SAMPLE_API_TOKEN")
}

let auth = "Bearer \(token)"
var request = URLRequest(url: baseURL.appending(path: "v1/report-feed"))
request.setValue(auth, forHTTPHeaderField: "Authorization")
let (bytes, response) = try await URLSession.shared.data(for: request)
guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }

let feed = try JSONDecoder().decode(Feed.self, from: bytes)
let client = RpcClient(baseURL: baseURL, authorization: auth)
for post in feed.posts {
    guard try client.canReport(feed.viewer_id, post.author_id) else {
        print("Skipped \(post.id)")
        continue
    }
    let receipt = try await client.report(post.id, .spam)
    print("Reported \(post.id) \(receipt.reportId)")
    if let path = ProcessInfo.processInfo.environment["SAMPLE_ATTACHMENT"], !path.isEmpty {
        let media = ReportMediaClient(origin: baseURL, authorization: auth)
        let attachment = try await media.upload(URL(fileURLWithPath: path), to: receipt.reportId)
        print("Attachment \(attachment)")
    }
}
