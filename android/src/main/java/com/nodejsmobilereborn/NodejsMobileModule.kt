package com.nodejsmobilereborn

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableArray

internal class NodejsMobileModule(private val context: ReactApplicationContext) :
  NativeNodejsMobileSpec(context), NodeRuntime.Listener, LifecycleEventListener {

  init {
    context.addLifecycleEventListener(this)
  }

  override fun start(
    entry: String,
    isSource: Boolean,
    args: ReadableArray,
    env: ReadableArray,
    redirectOutput: Boolean,
    promise: Promise,
  ) {
    val request =
      NodeRuntime.StartRequest(entry, isSource, args.toStrings(), env.toStrings(), redirectOutput)
    NodeRuntime.start(context.applicationContext, request) { error ->
      if (error == null) {
        promise.resolve(null)
      } else {
        promise.reject("ERR_NODEJS_MOBILE_START", error.message, error)
      }
    }
  }

  override fun attach() = NodeRuntime.attach(this)

  override fun sendMessage(channel: String, data: String) = NodeRuntime.postMessage(channel, data)

  override fun isRunning(): Boolean = NodeRuntime.isRunning

  override fun onMessage(channel: String, data: String) {
    emitOnMessage(
      Arguments.createMap().apply {
        putString("channel", channel)
        putString("data", data)
      }
    )
  }

  override fun onExit(code: Int) {
    emitOnExit(Arguments.createMap().apply { putInt("code", code) })
  }

  override fun onHostPause() = NodeRuntime.postAppEvent("pause|android")

  override fun onHostResume() = NodeRuntime.postAppEvent("resume")

  override fun onHostDestroy() = Unit

  override fun invalidate() {
    context.removeLifecycleEventListener(this)
    NodeRuntime.detach(this)
    super.invalidate()
  }

  private fun ReadableArray.toStrings() = List(size()) { getString(it).orEmpty() }

  companion object {
    const val NAME = NativeNodejsMobileSpec.NAME
  }
}
