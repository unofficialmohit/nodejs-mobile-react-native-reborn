// swift-tools-version: 6.0

// For apps that use Swift Package Manager instead of CocoaPods. Added to the app
// by scripts/spm-plugin.js, which also downloads NodeMobile.xcframework.
import PackageDescription

// Relative to the link that the plugin creates in build/nodejs-mobile of the app.
let appBuildDirectory = "../.."

let react: [Target.Dependency] = [
    .product(name: "ReactHeaders", package: "ReactNative"),
    .product(name: "ReactNativeHeaders", package: "ReactNative"),
    .product(name: "ReactNativeDependenciesHeaders", package: "ReactNative"),
    .product(name: "ReactAppHeaders", package: "React-GeneratedCode"),
]

let package = Package(
    name: "NodejsMobileReactNativeReborn",
    platforms: [.iOS("16.5")],
    products: [
        .library(
            name: "NodejsMobileReactNativeReborn",
            targets: ["NodejsMobileReactNativeReborn"]
        ),
    ],
    dependencies: [
        .package(name: "ReactNative", path: "\(appBuildDirectory)/xcframeworks"),
        .package(name: "React-GeneratedCode", path: "\(appBuildDirectory)/generated/ios"),
    ],
    targets: [
        .target(
            name: "NodejsMobileReactNativeReborn",
            dependencies: react + ["NodejsMobileBridge"],
            path: "ios",
            exclude: ["libnode"],
            publicHeadersPath: ".",
            cxxSettings: [
                // React Native has a different binary interface in debug builds.
                .define("DEBUG", .when(configuration: .debug)),
                .define("NDEBUG", .when(configuration: .release)),
            ],
            linkerSettings: [.linkedFramework("UIKit")]
        ),
        .target(
            name: "NodejsMobileBridge",
            dependencies: ["NodeMobile"],
            path: "cpp",
            publicHeadersPath: ".",
            cxxSettings: [.headerSearchPath("../ios/libnode/include/node")]
        ),
        .binaryTarget(name: "NodeMobile", path: "ios/libnode/NodeMobile.xcframework"),
    ],
    cxxLanguageStandard: .cxx20
)
