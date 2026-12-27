#pragma once

#include <string>
#include <vector>

/**
 * Connects an embedded Node.js to the platform code. Text is passed as UTF-16,
 * the native string format of V8, Java and Objective-C, so that any JavaScript
 * string arrives unchanged.
 */
namespace nodejsmobile {

using MessageHandler = void (*)(const std::u16string &channel, const std::u16string &data);

/**
 * Whether there is a Node.js library for this processor. It is missing for iOS
 * simulators on Intel Macs, which release builds in Xcode include by default.
 * The other functions do nothing then.
 */
#if defined(__APPLE__) && defined(__x86_64__)
#define NODEJS_MOBILE_AVAILABLE 0
#else
#define NODEJS_MOBILE_AVAILABLE 1
#endif

/** Must be called before `runNode`. The handler can be called on any thread. */
void configure(std::string dataDir, MessageHandler onMessage);

/** Queues a message for Node.js. Can be called on any thread, at any time. */
void postToNode(std::u16string channel, std::u16string data);

/**
 * Runs Node.js on the calling thread until it ends and returns the exit code.
 * Node.js supports being started once per process.
 */
int runNode(const std::vector<std::string> &args);

} // namespace nodejsmobile
