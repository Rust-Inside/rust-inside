// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "RpcExample",
    platforms: [.macOS(.v14)],
    dependencies: [.package(path: "../swift")],
    targets: [
        .binaryTarget(name: "ReportPolicy", path: "vendor/ReportPolicy.xcframework"),
        .executableTarget(
            name: "RpcExample",
            dependencies: ["ReportPolicy", .product(name: "ReportsSDK", package: "swift")]
        )
    ]
)
