// swift-tools-version: 6.2
import PackageDescription

let package = Package(
    name: "Haoly",
    platforms: [.macOS(.v26)],
    targets: [
        // Study rules and saved state: no interface, so they can be tested on their own.
        .target(name: "HaolyCore"),
        .executableTarget(
            name: "Haoly",
            dependencies: ["HaolyCore"],
            swiftSettings: [.defaultIsolation(MainActor.self)]
        ),
        .testTarget(name: "HaolyCoreTests", dependencies: ["HaolyCore"]),
    ],
    swiftLanguageModes: [.v6]
)
