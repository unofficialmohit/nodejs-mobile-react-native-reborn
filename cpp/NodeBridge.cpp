#include "NodeBridge.h"

#if NODEJS_MOBILE_AVAILABLE

#include <cstring>
#include <mutex>
#include <optional>
#include <utility>

#include <node.h>
#include <uv.h>

#ifdef __APPLE__
// Exported by NodeMobile.framework.
extern "C" int node_start(int argc, char *argv[]);
#endif

namespace nodejsmobile {
namespace {

struct Message {
  std::u16string channel;
  std::u16string data;
};

struct Bridge {
  // Set before Node.js starts, read-only afterwards.
  std::string dataDir;
  MessageHandler onMessage = nullptr;

  // Guarded by the mutex.
  std::mutex mutex;
  std::vector<Message> pending;
  uv_async_t *wakeup = nullptr;
  bool ended = false;

  // Only used on the thread that runs Node.js.
  v8::Global<v8::Context> context;
  v8::Global<v8::Function> listener;
  std::optional<int> exitCode;
};

Bridge &bridge() {
  // Never destroyed, because V8 handles must not outlive their isolate.
  static Bridge *instance = new Bridge();
  return *instance;
}

v8::Local<v8::String> toV8(v8::Isolate *isolate, const std::u16string &text) {
  return v8::String::NewFromTwoByte(
             isolate,
             reinterpret_cast<const uint16_t *>(text.data()),
             v8::NewStringType::kNormal,
             static_cast<int>(text.size()))
      .ToLocalChecked();
}

std::u16string fromV8(v8::Isolate *isolate, v8::Local<v8::Value> value) {
  v8::String::Value text(isolate, value);
  return *text == nullptr
      ? std::u16string()
      : std::u16string(reinterpret_cast<const char16_t *>(*text), text.length());
}

void throwTypeError(v8::Isolate *isolate, const char *message) {
  isolate->ThrowException(v8::Exception::TypeError(
      v8::String::NewFromUtf8(isolate, message).ToLocalChecked()));
}

void deliverPending(uv_async_t *) {
  std::vector<Message> messages;
  {
    std::lock_guard<std::mutex> lock(bridge().mutex);
    messages.swap(bridge().pending);
  }

  v8::Isolate *isolate = v8::Isolate::GetCurrent();
  v8::HandleScope scope(isolate);
  v8::Local<v8::Context> context = bridge().context.Get(isolate);
  v8::Context::Scope contextScope(context);

  for (const Message &message : messages) {
    if (bridge().listener.IsEmpty() || bridge().exitCode.has_value()) {
      return;
    }
    v8::HandleScope messageScope(isolate);
    v8::Local<v8::Value> args[] = {
        toV8(isolate, message.channel),
        toV8(isolate, message.data),
    };
    // MakeCallback also runs microtasks and process.nextTick callbacks, and
    // reports exceptions as uncaught.
    node::MakeCallback(
        isolate, context->Global(), bridge().listener.Get(isolate), 2, args, {0, 0});
  }
}

void stopReceiving(void *) {
  uv_async_t *wakeup = nullptr;
  {
    std::lock_guard<std::mutex> lock(bridge().mutex);
    std::swap(wakeup, bridge().wakeup);
  }
  bridge().listener.Reset();
  bridge().context.Reset();
  if (wakeup != nullptr) {
    uv_close(reinterpret_cast<uv_handle_t *>(wakeup), [](uv_handle_t *handle) {
      delete reinterpret_cast<uv_async_t *>(handle);
    });
  }
}

/** setListener(listener: (channel: string, data: string) => void): void */
void setListener(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  if (args.Length() != 1 || !args[0]->IsFunction()) {
    throwTypeError(isolate, "Expected a function");
    return;
  }
  bridge().listener.Reset(isolate, args[0].As<v8::Function>());

  std::lock_guard<std::mutex> lock(bridge().mutex);
  if (bridge().wakeup == nullptr) {
    bridge().context.Reset(isolate, isolate->GetCurrentContext());
    bridge().wakeup = new uv_async_t();
    uv_async_init(node::GetCurrentEventLoop(isolate), bridge().wakeup, deliverPending);
    node::AddEnvironmentCleanupHook(isolate, stopReceiving, nullptr);
  }
  // Messages may have been queued before Node.js was ready.
  uv_async_send(bridge().wakeup);
}

/** sendMessage(channel: string, data: string): void */
void sendMessage(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  if (args.Length() != 2 || !args[0]->IsString() || !args[1]->IsString()) {
    throwTypeError(isolate, "Expected a channel name and a string");
    return;
  }
  if (bridge().onMessage != nullptr) {
    bridge().onMessage(fromV8(isolate, args[0]), fromV8(isolate, args[1]));
  }
}

/** getDataDir(): string */
void getDataDir(const v8::FunctionCallbackInfo<v8::Value> &args) {
  args.GetReturnValue().Set(
      v8::String::NewFromUtf8(args.GetIsolate(), bridge().dataDir.c_str()).ToLocalChecked());
}

/** exit(code: number): never. Ends Node.js without ending the app process. */
void exitNode(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  if (!bridge().exitCode.has_value()) {
    bridge().exitCode = args.Length() > 0 ? args[0]->Int32Value(context).FromMaybe(0) : 0;
  }
  node::Stop(node::GetCurrentEnvironment(context));
}

void initialize(
    v8::Local<v8::Object> exports,
    v8::Local<v8::Value>,
    v8::Local<v8::Context>,
    void *) {
  NODE_SET_METHOD(exports, "setListener", setListener);
  NODE_SET_METHOD(exports, "sendMessage", sendMessage);
  NODE_SET_METHOD(exports, "getDataDir", getDataDir);
  NODE_SET_METHOD(exports, "exit", exitNode);
}

} // namespace

void configure(std::string dataDir, MessageHandler onMessage) {
  bridge().dataDir = std::move(dataDir);
  bridge().onMessage = onMessage;
}

void postToNode(std::u16string channel, std::u16string data) {
  std::lock_guard<std::mutex> lock(bridge().mutex);
  if (bridge().ended) {
    return;
  }
  bridge().pending.push_back({std::move(channel), std::move(data)});
  if (bridge().wakeup != nullptr) {
    uv_async_send(bridge().wakeup);
  }
}

int runNode(const std::vector<std::string> &args) {
  // libuv requires all arguments to be in contiguous memory. The buffer is
  // never freed because Node.js keeps pointers to it.
  size_t size = 0;
  for (const std::string &arg : args) {
    size += arg.size() + 1;
  }
  char *position = new char[size];
  char **argv = new char *[args.size() + 1];
  for (size_t i = 0; i < args.size(); i++) {
    argv[i] = position;
    std::memcpy(position, args[i].c_str(), args[i].size() + 1);
    position += args[i].size() + 1;
  }
  argv[args.size()] = nullptr;

  const int argc = static_cast<int>(args.size());
#ifdef __APPLE__
  const int code = node_start(argc, argv);
#else
  const int code = node::Start(argc, argv);
#endif

  std::lock_guard<std::mutex> lock(bridge().mutex);
  bridge().ended = true;
  bridge().pending.clear();
  return bridge().exitCode.value_or(code);
}

} // namespace nodejsmobile

NODE_MODULE_CONTEXT_AWARE_X(
    rn_bridge,
    nodejsmobile::initialize,
    nullptr,
    node::ModuleFlags::kLinked)

#else

namespace nodejsmobile {

void configure(std::string, MessageHandler) {}

void postToNode(std::u16string, std::u16string) {}

int runNode(const std::vector<std::string> &) {
  return 1;
}

} // namespace nodejsmobile

#endif
