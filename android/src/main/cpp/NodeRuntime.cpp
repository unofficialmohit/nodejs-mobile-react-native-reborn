#include <jni.h>

#include <android/log.h>
#include <pthread.h>
#include <unistd.h>

#include <cstdlib>
#include <string>
#include <vector>

#include "NodeBridge.h"

// From c-ares, the DNS library inside libnode.so.
extern "C" {
int ares_library_init(int flags);
void ares_library_init_jvm(JavaVM *jvm);
int ares_library_init_android(jobject connectivityManager);
}

namespace {

constexpr const char *kLogTag = "NODEJS-MOBILE";

JavaVM *javaVm = nullptr;
jclass runtimeClass = nullptr;
jmethodID onNodeMessage = nullptr;

/** Returns the environment of this thread and attaches it to Java if needed. */
JNIEnv *currentEnv() {
  JNIEnv *env = nullptr;
  if (javaVm->GetEnv(reinterpret_cast<void **>(&env), JNI_VERSION_1_6) == JNI_OK) {
    return env;
  }
  struct Attachment {
    ~Attachment() {
      javaVm->DetachCurrentThread();
    }
  };
  if (javaVm->AttachCurrentThread(&env, nullptr) != JNI_OK) {
    return nullptr;
  }
  thread_local Attachment attachment;
  return env;
}

std::string toUtf8(JNIEnv *env, jbyteArray bytes) {
  std::string text(env->GetArrayLength(bytes), '\0');
  env->GetByteArrayRegion(
      bytes, 0, static_cast<jsize>(text.size()), reinterpret_cast<jbyte *>(text.data()));
  return text;
}

std::vector<std::string> toUtf8List(JNIEnv *env, jobjectArray array) {
  std::vector<std::string> list;
  const jsize length = env->GetArrayLength(array);
  for (jsize i = 0; i < length; i++) {
    auto item = static_cast<jbyteArray>(env->GetObjectArrayElement(array, i));
    list.push_back(toUtf8(env, item));
    env->DeleteLocalRef(item);
  }
  return list;
}

std::u16string toUtf16(JNIEnv *env, jstring value) {
  std::u16string text(env->GetStringLength(value), u'\0');
  env->GetStringRegion(
      value, 0, static_cast<jsize>(text.size()), reinterpret_cast<jchar *>(text.data()));
  return text;
}

jstring toJava(JNIEnv *env, const std::u16string &text) {
  return env->NewString(
      reinterpret_cast<const jchar *>(text.data()), static_cast<jsize>(text.size()));
}

void handleMessage(const std::u16string &channel, const std::u16string &data) {
  JNIEnv *env = currentEnv();
  if (env == nullptr) {
    return;
  }
  jstring javaChannel = toJava(env, channel);
  jstring javaData = toJava(env, data);
  env->CallStaticVoidMethod(runtimeClass, onNodeMessage, javaChannel, javaData);
  if (env->ExceptionCheck()) {
    env->ExceptionDescribe();
    env->ExceptionClear();
  }
  env->DeleteLocalRef(javaChannel);
  env->DeleteLocalRef(javaData);
}

struct Output {
  int readFd;
  int priority;
};

/** Writes every line that arrives on a pipe to logcat. */
void *forwardOutput(void *argument) {
  // Longer entries are cut off by logcat.
  constexpr size_t kMaxLineLength = 4000;
  auto *output = static_cast<Output *>(argument);
  std::string line;
  char buffer[4096];
  ssize_t size;
  auto flush = [&]() {
    __android_log_write(output->priority, kLogTag, line.c_str());
    line.clear();
  };
  while ((size = read(output->readFd, buffer, sizeof(buffer))) > 0) {
    for (ssize_t i = 0; i < size; i++) {
      if (buffer[i] == '\n') {
        flush();
        continue;
      }
      line.push_back(buffer[i]);
      if (line.size() >= kMaxLineLength) {
        flush();
      }
    }
  }
  delete output;
  return nullptr;
}

void redirectToLogcat(FILE *stream, int fd, int priority) {
  int pipeFds[2];
  if (pipe(pipeFds) != 0) {
    return;
  }
  auto *output = new Output{pipeFds[0], priority};
  pthread_t thread;
  if (pthread_create(&thread, nullptr, forwardOutput, output) != 0) {
    delete output;
    close(pipeFds[0]);
    close(pipeFds[1]);
    return;
  }
  pthread_detach(thread);
  setvbuf(stream, nullptr, _IONBF, 0);
  dup2(pipeFds[1], fd);
  close(pipeFds[1]);
}

/**
 * Only Java knows which DNS servers the phone uses. c-ares can ask for them once
 * it has the JVM and the ConnectivityManager. Without them, dns.resolve() sends
 * its questions to 127.0.0.1, where nothing answers.
 */
void giveDnsServers(jobject connectivityManager) {
  if (connectivityManager == nullptr) {
    return;
  }
  // c-ares counts its users and forgets both when the last one is gone, which
  // could be a worker that ends. This one stays.
  ares_library_init(0);
  ares_library_init_jvm(javaVm);
  if (ares_library_init_android(connectivityManager) != 0) {
    __android_log_write(ANDROID_LOG_WARN, kLogTag, "Cannot read the DNS servers of the phone");
  }
}

void postMessage(JNIEnv *env, jclass, jstring channel, jstring data) {
  nodejsmobile::postToNode(toUtf16(env, channel), toUtf16(env, data));
}

jint run(
    JNIEnv *env,
    jclass,
    jobjectArray args,
    jobjectArray environment,
    jbyteArray dataDir,
    jboolean redirectOutput,
    jobject connectivityManager) {
  const std::string directory = toUtf8(env, dataDir);
  for (const std::string &entry : toUtf8List(env, environment)) {
    const size_t separator = entry.find('=');
    if (separator != std::string::npos) {
      setenv(entry.substr(0, separator).c_str(), entry.c_str() + separator + 1, 1);
    }
  }
  if (redirectOutput) {
    redirectToLogcat(stdout, STDOUT_FILENO, ANDROID_LOG_INFO);
    redirectToLogcat(stderr, STDERR_FILENO, ANDROID_LOG_ERROR);
  }
  // Apps start in "/", where nothing can be written.
  if (chdir(directory.c_str()) != 0) {
    __android_log_print(ANDROID_LOG_WARN, kLogTag, "Cannot change to %s", directory.c_str());
  }
  giveDnsServers(connectivityManager);
  nodejsmobile::configure(directory, handleMessage);
  return nodejsmobile::runNode(toUtf8List(env, args));
}

} // namespace

extern "C" JNIEXPORT jint JNI_OnLoad(JavaVM *vm, void *) {
  javaVm = vm;
  JNIEnv *env = nullptr;
  if (vm->GetEnv(reinterpret_cast<void **>(&env), JNI_VERSION_1_6) != JNI_OK) {
    return JNI_ERR;
  }
  jclass localClass = env->FindClass("com/nodejsmobilereborn/NodeRuntime");
  if (localClass == nullptr) {
    return JNI_ERR;
  }
  runtimeClass = static_cast<jclass>(env->NewGlobalRef(localClass));
  onNodeMessage = env->GetStaticMethodID(
      runtimeClass, "onNodeMessage", "(Ljava/lang/String;Ljava/lang/String;)V");
  const JNINativeMethod methods[] = {
      {"nativePostMessage",
       "(Ljava/lang/String;Ljava/lang/String;)V",
       reinterpret_cast<void *>(postMessage)},
      {"nativeRun",
       "([[B[[B[BZLandroid/net/ConnectivityManager;)I",
       reinterpret_cast<void *>(run)},
  };
  if (onNodeMessage == nullptr || env->RegisterNatives(runtimeClass, methods, 2) != JNI_OK) {
    return JNI_ERR;
  }
  return JNI_VERSION_1_6;
}
