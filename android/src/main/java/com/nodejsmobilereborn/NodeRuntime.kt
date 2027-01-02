package com.nodejsmobilereborn

import android.content.Context
import android.net.ConnectivityManager
import android.os.Build
import android.util.Log
import java.io.File
import java.io.FileNotFoundException

/**
 * Runs Node.js. There is a single instance per process that outlives React
 * Native, because Node.js cannot be restarted when JavaScript is reloaded.
 */
internal object NodeRuntime {
  interface Listener {
    fun onMessage(channel: String, data: String)

    fun onExit(code: Int)
  }

  class StartRequest(
    val entry: String,
    val isSource: Boolean,
    val args: List<String>,
    val env: List<String>,
    val redirectOutput: Boolean,
  )

  private enum class State { IDLE, STARTING, RUNNING, EXITED }

  private const val TAG = "NodejsMobile"
  private const val SYSTEM_CHANNEL = "_SYSTEM_"

  /** V8 uses up to 1 MB, which is all that a thread gets by default. */
  private const val STACK_SIZE = 8L * 1024 * 1024

  private val lock = Any()
  private var state = State.IDLE
  private val startCallbacks = mutableListOf<(Throwable?) -> Unit>()
  private var listener: Listener? = null
  private val undelivered = ArrayDeque<(Listener) -> Unit>()

  @Volatile private var acceptsAppEvents = false

  val isRunning: Boolean
    get() = synchronized(lock) { state == State.RUNNING }

  /** Starts Node.js. The callback receives the error if that is not possible. */
  fun start(context: Context, request: StartRequest, callback: (Throwable?) -> Unit) {
    synchronized(lock) {
      when (state) {
        State.RUNNING -> return callback(null)
        State.EXITED ->
          return callback(
            IllegalStateException(
              "Node.js has ended and can only be started again after the app restarts."
            )
          )
        State.STARTING -> {
          startCallbacks.add(callback)
          return
        }
        State.IDLE -> {
          startCallbacks.add(callback)
          state = State.STARTING
        }
      }
    }
    Thread(null, { launch(context, request) }, "nodejs-mobile", STACK_SIZE).start()
  }

  /** Delivers events to this listener, starting with those that were missed. */
  fun attach(newListener: Listener) {
    synchronized(lock) {
      listener = newListener
      while (true) {
        val event = undelivered.removeFirstOrNull() ?: break
        event(newListener)
      }
    }
  }

  fun detach(oldListener: Listener) {
    synchronized(lock) {
      if (listener === oldListener) {
        listener = null
      }
    }
  }

  fun postMessage(channel: String, data: String) {
    if (loadError == null) {
      nativePostMessage(channel, data)
    }
  }

  fun postAppEvent(event: String) {
    if (acceptsAppEvents) {
      postMessage(SYSTEM_CHANNEL, event)
    }
  }

  private val loadError: Throwable? by lazy {
    try {
      System.loadLibrary("nodejsmobilebridge")
      null
    } catch (error: UnsatisfiedLinkError) {
      error
    }
  }

  private fun launch(context: Context, request: StartRequest) {
    val args: List<ByteArray>
    val env: List<ByteArray>
    try {
      loadError?.let {
        throw IllegalStateException(
          "Node.js is not available for this device (${Build.SUPPORTED_ABIS.joinToString()}). " +
            "Supported are arm64-v8a, armeabi-v7a and x86_64.",
          it,
        )
      }
      val project = NodeProject.prepare(context)
      args = arguments(project, request).map(String::encodeToByteArray)
      env = (defaultEnvironment(context, project) + request.env).map(String::encodeToByteArray)
    } catch (error: Throwable) {
      Log.e(TAG, "Cannot start Node.js", error)
      finishStart(State.IDLE, error)
      return
    }
    finishStart(State.RUNNING, null)

    val code =
      nativeRun(
        args.toTypedArray(),
        env.toTypedArray(),
        context.filesDir.absolutePath.encodeToByteArray(),
        request.redirectOutput,
        context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager,
      )
    acceptsAppEvents = false
    Log.i(TAG, "Node.js ended with code $code")
    synchronized(lock) { state = State.EXITED }
    deliver { it.onExit(code) }
  }

  private fun arguments(project: File, request: StartRequest): List<String> {
    val preload = File(project, "node_modules/rn-bridge/preload.js").path
    if (request.isSource) {
      return listOf("node", "-r", preload, "--eval=${request.entry}", "--") + request.args
    }
    val script = File(project, request.entry)
    if (!script.isFile) {
      throw FileNotFoundException(
        "\"${request.entry}\" does not exist in nodejs-assets/nodejs-project."
      )
    }
    return listOf("node", "-r", preload, script.path) + request.args
  }

  private fun defaultEnvironment(context: Context, project: File) =
    listOf(
      "HOME=${context.filesDir}",
      "TMPDIR=${context.cacheDir}",
      "NODE_PATH=$project:$project/node_modules",
      "NODE_COMPILE_CACHE=${context.cacheDir}/nodejs-mobile",
      "NODE_COMPILE_CACHE_PORTABLE=1",
    )

  private fun finishStart(newState: State, error: Throwable?) {
    val callbacks =
      synchronized(lock) {
        state = newState
        startCallbacks.toList().also { startCallbacks.clear() }
      }
    callbacks.forEach { it(error) }
  }

  private fun deliver(event: (Listener) -> Unit) {
    synchronized(lock) {
      val current = listener
      if (current == null) undelivered.addLast(event) else event(current)
    }
  }

  /** Called from C++ on the thread that runs Node.js or one of its workers. */
  @JvmStatic
  private fun onNodeMessage(channel: String, data: String) {
    if (channel != SYSTEM_CHANNEL) {
      deliver { it.onMessage(channel, data) }
    } else if (data == "ready-for-app-events") {
      acceptsAppEvents = true
    }
  }

  @JvmStatic private external fun nativePostMessage(channel: String, data: String)

  @JvmStatic
  private external fun nativeRun(
    args: Array<ByteArray>,
    env: Array<ByteArray>,
    dataDir: ByteArray,
    redirectOutput: Boolean,
    connectivityManager: ConnectivityManager?,
  ): Int
}
