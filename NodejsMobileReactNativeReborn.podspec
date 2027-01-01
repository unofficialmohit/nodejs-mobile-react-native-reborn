require "json"
require "pathname"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))
ios_dir = Pathname.new(Pod::Config.instance.installation_root.to_s)

# CocoaPods does not run `prepare_command` for local pods, and the framework has
# to exist when the pod is integrated.
unless system(
  ENV["NODE_BINARY"] || "node",
  File.join(__dir__, "scripts", "fetch-libnode.js"),
  "ios"
)
  raise "nodejs-mobile-react-native-reborn: Node.js for iOS could not be downloaded, see the messages above."
end

# The oldest version that Node.js supports.
min_ios_version = [min_ios_version_supported, "16.5"].max_by { |version| Gem::Version.new(version) }

# There is no Node.js binary for simulators on Intel Macs.
excluded_archs = { "EXCLUDED_ARCHS[sdk=iphonesimulator*]" => "x86_64" }

# Lets the build phase of the app find this package, wherever it is installed.
package_dir = Pathname.new(__dir__).realpath.relative_path_from(ios_dir.realpath)

Pod::Spec.new do |s|
  s.name         = "NodejsMobileReactNativeReborn"
  s.version      = package["version"]
  s.summary      = package["description"]
  s.homepage     = package["homepage"]
  s.license      = package["license"]
  s.authors      = package["author"]

  s.platforms    = { :ios => min_ios_version }
  s.source       = { :http => "https://registry.npmjs.org/nodejs-mobile-react-native-reborn/-/nodejs-mobile-react-native-reborn-#{s.version}.tgz" }

  s.source_files = "ios/*.{h,mm}", "cpp/*.{h,cpp}"
  s.private_header_files = "ios/*.h", "cpp/*.h"
  s.vendored_frameworks = "ios/libnode/NodeMobile.xcframework"

  s.pod_target_xcconfig = excluded_archs.merge(
    "HEADER_SEARCH_PATHS" => "\"$(PODS_TARGET_SRCROOT)/cpp\" \"$(PODS_TARGET_SRCROOT)/ios/libnode/include/node\""
  )
  s.user_target_xcconfig = excluded_archs.merge(
    "NODEJS_MOBILE_PACKAGE_DIR" => "$(PODS_ROOT)/../#{package_dir}"
  )

  install_modules_dependencies(s)
end
