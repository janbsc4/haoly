// swift-tools-version: 6.2
import PackageDescription

let package = Package(
    name: "Haoly",
    platforms: [.macOS(.v26)],
    dependencies: [
        .package(url: "https://github.com/sparkle-project/Sparkle", exact: "2.11.1"),
    ],
    targets: [
        // Study rules and saved state: no interface, so they can be tested on their own.
        .target(name: "HaolyCore"),
        .executableTarget(
            name: "Haoly",
            dependencies: ["HaolyCore", .product(name: "Sparkle", package: "Sparkle")],
            swiftSettings: [.defaultIsolation(MainActor.self)],
            // Where mac/build.sh puts Sparkle.framework.
            linkerSettings: [.unsafeFlags(["-Xlinker", "-rpath", "-Xlinker", "@executable_path/../Frameworks"])]
        ),
        .testTarget(name: "HaolyCoreTests", dependencies: ["HaolyCore"]),
    ],
    swiftLanguageModes: [.v6]
)
