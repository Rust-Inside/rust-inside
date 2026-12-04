import Foundation
import ReportsSDK
import ReportPolicy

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
      let password = ProcessInfo.processInfo.environment["REPORT_DEMO_PASSWORD"] else {
    fatalError("Pass the local Rust server URL and set REPORT_DEMO_PASSWORD")
}

let credential = Data("martin:\(password)".utf8).base64EncodedString()
let auth = "Basic \(credential)"
var request = URLRequest(url: baseURL.appending(path: "v1/report-feed"))
request.setValue(auth, forHTTPHeaderField: "Authorization")
let (bytes, response) = try await URLSession.shared.data(for: request)
guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }

let feed = try JSONDecoder().decode(Feed.self, from: bytes)
let client = RpcClient(baseURL: baseURL, authorization: auth)
for post in feed.posts {
    guard report_can_report(feed.viewer_id, post.author_id) else {
        print("Skipped \(post.id)")
        continue
    }
    let receipt = try await client.report(post.id, .spam)
    print("Reported \(post.id) \(receipt.reportId)")
}
