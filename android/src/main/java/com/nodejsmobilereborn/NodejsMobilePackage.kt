package com.nodejsmobilereborn

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider

class NodejsMobilePackage : BaseReactPackage() {
  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? =
    if (name == NodejsMobileModule.NAME) NodejsMobileModule(reactContext) else null

  override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {
    mapOf(
      NodejsMobileModule.NAME to
        // Without parameter names, because React Native 0.76 has different ones.
        ReactModuleInfo(
          NodejsMobileModule.NAME,
          NodejsMobileModule.NAME,
          /* canOverrideExistingModule */ false,
          /* needsEagerInit */ false,
          /* isCxxModule */ false,
          /* isTurboModule */ true,
        )
    )
  }
}
