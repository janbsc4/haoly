// swift-tools-version: 6.2
import PackageDescription

let package = Package(
    name: "HaolyLinux",
    products: [
        // linux/build.sh links this into libhaoly.so, because SwiftPM cannot put the Swift runtime
        // inside a shared library.
        .library(name: "haoly", type: .static, targets: ["HaolyBridge"]),
    ],
    targets: [
        // Links to the Mac app's folders: one copy of the study rules, sync and accounts.
        .target(name: "HaolyCore"),
        .testTarget(name: "HaolyCoreTests", dependencies: ["HaolyCore"]),
        .target(
            name: "HaolyBridge", dependencies: ["HaolyCore"],
            swiftSettings: [.defaultIsolation(MainActor.self)]
        ),
        .testTarget(name: "HaolyBridgeTests", dependencies: ["HaolyBridge"]),
    ],
    swiftLanguageModes: [.v6]
)
