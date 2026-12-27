#import "NodeRuntime.h"

#import <UIKit/UIKit.h>

#include <cstdlib>
#include <string>
#include <unistd.h>
#include <vector>

#include "NodeBridge.h"

namespace {

NSString *const kSystemChannel = @"_SYSTEM_";
NSString *const kReleasePausePrefix = @"release-pause-event|";

// The stack of secondary threads is 512 KB by default, V8 uses up to 1 MB.
constexpr NSUInteger kStackSize = 8 * 1024 * 1024;

typedef NS_ENUM(NSInteger, NodeState) {
  NodeStateIdle,
  NodeStateRunning,
  NodeStateExited,
};

std::u16string toUtf16(NSString *text)
{
  std::u16string result(text.length, u'\0');
  [text getCharacters:reinterpret_cast<unichar *>(result.data()) range:NSMakeRange(0, text.length)];
  return result;
}

NSString *toNSString(const std::u16string &text)
{
  return [NSString stringWithCharacters:reinterpret_cast<const unichar *>(text.data()) length:text.size()];
}

NSString *directory(NSSearchPathDirectory name)
{
  return NSSearchPathForDirectoriesInDomains(name, NSUserDomainMask, YES).firstObject;
}

NSError *startError(NSString *message)
{
  return [NSError errorWithDomain:@"NodejsMobile" code:1 userInfo:@{NSLocalizedDescriptionKey : message}];
}

} // namespace

@interface NodeRuntime ()
- (void)didReceiveMessage:(NSString *)data onChannel:(NSString *)channel;
@end

/** Called by Node.js on its own thread or on one of its workers. */
static void handleMessage(const std::u16string &channel, const std::u16string &data)
{
  @autoreleasepool {
    [NodeRuntime.shared didReceiveMessage:toNSString(data) onChannel:toNSString(channel)];
  }
}

@implementation NodeRuntime {
  // Everything below is guarded by @synchronized(self).
  NodeState _state;
  BOOL _acceptsAppEvents;
  __weak id<NodeRuntimeListener> _listener;
  NSMutableArray<void (^)(id<NodeRuntimeListener>)> *_undelivered;
  NSMutableDictionary<NSString *, NSNumber *> *_pauseTasks;
}

+ (NodeRuntime *)shared
{
  static NodeRuntime *instance;
  static dispatch_once_t once;
  dispatch_once(&once, ^{
    instance = [[NodeRuntime alloc] initPrivate];
  });
  return instance;
}

- (instancetype)initPrivate
{
  if (self = [super init]) {
    _undelivered = [NSMutableArray new];
    _pauseTasks = [NSMutableDictionary new];
    NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
    [center addObserver:self
               selector:@selector(appDidEnterBackground)
                   name:UIApplicationDidEnterBackgroundNotification
                 object:nil];
    [center addObserver:self
               selector:@selector(appWillEnterForeground)
                   name:UIApplicationWillEnterForegroundNotification
                 object:nil];
  }
  return self;
}

- (BOOL)isRunning
{
  @synchronized(self) {
    return _state == NodeStateRunning;
  }
}

- (void)startWithEntry:(NSString *)entry
              isSource:(BOOL)isSource
                  args:(NSArray<NSString *> *)args
                   env:(NSArray<NSString *> *)env
            completion:(void (^)(NSError *_Nullable))completion
{
  NSError *error = nil;
  @synchronized(self) {
    if (_state == NodeStateExited) {
      error = startError(@"Node.js has ended and can only be started again after the app restarts.");
    } else if (_state == NodeStateIdle) {
      NSString *project = [NSBundle.mainBundle.bundlePath stringByAppendingPathComponent:@"nodejs-project"];
      NSArray<NSString *> *command = [self commandForEntry:entry
                                                  isSource:isSource
                                                      args:args
                                                   project:project
                                                     error:&error];
      if (command != nil) {
        _state = NodeStateRunning;
        NSArray<NSString *> *environment = [[self defaultEnvironmentForProject:project]
            arrayByAddingObjectsFromArray:env];
        NSThread *thread = [[NSThread alloc] initWithBlock:^{
          [self runCommand:command environment:environment];
        }];
        thread.name = @"nodejs-mobile";
        thread.stackSize = kStackSize;
        [thread start];
      }
    }
  }
  completion(error);
}

- (nullable NSArray<NSString *> *)commandForEntry:(NSString *)entry
                                         isSource:(BOOL)isSource
                                             args:(NSArray<NSString *> *)args
                                          project:(NSString *)project
                                            error:(NSError **)error
{
#if !NODEJS_MOBILE_AVAILABLE
  *error = startError(@"Node.js is not available for simulators on Intel Macs. Use a device instead.");
  return nil;
#endif
  NSFileManager *files = NSFileManager.defaultManager;
  NSString *preload = [project stringByAppendingPathComponent:@"node_modules/rn-bridge/preload.js"];
  if (![files fileExistsAtPath:preload]) {
    *error = startError(@"The app was built without a Node.js project. Create nodejs-assets/nodejs-project in the "
                        @"root directory of the app, for example with \"npx nodejs-mobile-react-native-reborn "
                        @"init\", and rebuild the app.");
    return nil;
  }
  NSArray<NSString *> *command;
  if (isSource) {
    command = @[ @"node", @"-r", preload, [@"--eval=" stringByAppendingString:entry], @"--" ];
  } else {
    NSString *script = [project stringByAppendingPathComponent:entry];
    BOOL isDirectory = NO;
    if (![files fileExistsAtPath:script isDirectory:&isDirectory] || isDirectory) {
      *error = startError(
          [NSString stringWithFormat:@"\"%@\" does not exist in nodejs-assets/nodejs-project.", entry]);
      return nil;
    }
    command = @[ @"node", @"-r", preload, script ];
  }
  return [command arrayByAddingObjectsFromArray:args];
}

- (NSArray<NSString *> *)defaultEnvironmentForProject:(NSString *)project
{
  // iOS already sets HOME and TMPDIR to directories of the app.
  return @[
    [NSString stringWithFormat:@"NODE_PATH=%@:%@/node_modules", project, project],
    [NSString stringWithFormat:@"NODE_COMPILE_CACHE=%@/nodejs-mobile", directory(NSCachesDirectory)],
    @"NODE_COMPILE_CACHE_PORTABLE=1",
  ];
}

- (void)runCommand:(NSArray<NSString *> *)command environment:(NSArray<NSString *> *)environment
{
  std::vector<std::string> args;
  std::string dataDir;
  @autoreleasepool {
    for (NSString *entry in environment) {
      NSRange separator = [entry rangeOfString:@"="];
      if (separator.location != NSNotFound) {
        setenv(
            [entry substringToIndex:separator.location].UTF8String,
            [entry substringFromIndex:NSMaxRange(separator)].UTF8String,
            1);
      }
    }
    for (NSString *arg in command) {
      args.emplace_back(arg.UTF8String);
    }
    dataDir = directory(NSDocumentDirectory).UTF8String;
  }

  // Apps start in "/", where nothing can be written.
  chdir(dataDir.c_str());
  nodejsmobile::configure(dataDir, handleMessage);
  const int code = nodejsmobile::runNode(args);

  NSLog(@"[nodejs-mobile] Node.js ended with code %d", code);
  @synchronized(self) {
    _state = NodeStateExited;
    _acceptsAppEvents = NO;
    for (NSString *pauseId in _pauseTasks.allKeys) {
      [self endPause:pauseId];
    }
    [self deliver:^(id<NodeRuntimeListener> listener) {
      [listener nodeDidExitWithCode:code];
    }];
  }
}

#pragma mark - Messages

- (void)postMessage:(NSString *)data toChannel:(NSString *)channel
{
  nodejsmobile::postToNode(toUtf16(channel), toUtf16(data));
}

- (void)didReceiveMessage:(NSString *)data onChannel:(NSString *)channel
{
  @synchronized(self) {
    if (![channel isEqualToString:kSystemChannel]) {
      [self deliver:^(id<NodeRuntimeListener> listener) {
        [listener nodeDidSendMessage:data onChannel:channel];
      }];
    } else if ([data isEqualToString:@"ready-for-app-events"]) {
      _acceptsAppEvents = YES;
    } else if ([data hasPrefix:kReleasePausePrefix]) {
      [self endPause:[data substringFromIndex:kReleasePausePrefix.length]];
    }
  }
}

- (void)attach:(id<NodeRuntimeListener>)listener
{
  @synchronized(self) {
    _listener = listener;
    NSArray<void (^)(id<NodeRuntimeListener>)> *events = [_undelivered copy];
    [_undelivered removeAllObjects];
    for (void (^event)(id<NodeRuntimeListener>) in events) {
      event(listener);
    }
  }
}

- (void)detach:(id<NodeRuntimeListener>)listener
{
  @synchronized(self) {
    if (_listener == listener) {
      _listener = nil;
    }
  }
}

- (void)deliver:(void (^)(id<NodeRuntimeListener>))event
{
  id<NodeRuntimeListener> listener = _listener;
  if (listener == nil) {
    [_undelivered addObject:[event copy]];
  } else {
    event(listener);
  }
}

#pragma mark - App lifecycle

- (void)appDidEnterBackground
{
  @synchronized(self) {
    if (!_acceptsAppEvents) {
      return;
    }
    // Keeps the app running until all "pause" listeners of the Node.js project
    // have finished, or until iOS runs out of patience.
    NSString *pauseId = NSUUID.UUID.UUIDString;
    UIBackgroundTaskIdentifier task =
        [UIApplication.sharedApplication beginBackgroundTaskWithName:@"nodejs-mobile pause"
                                                   expirationHandler:^{
                                                     [self endPause:pauseId];
                                                   }];
    _pauseTasks[pauseId] = @(task);
    [self postMessage:[@"pause|" stringByAppendingString:pauseId] toChannel:kSystemChannel];
  }
}

- (void)appWillEnterForeground
{
  @synchronized(self) {
    if (_acceptsAppEvents) {
      [self postMessage:@"resume" toChannel:kSystemChannel];
    }
  }
}

- (void)endPause:(NSString *)pauseId
{
  @synchronized(self) {
    NSNumber *task = _pauseTasks[pauseId];
    if (task != nil) {
      [_pauseTasks removeObjectForKey:pauseId];
      [UIApplication.sharedApplication endBackgroundTask:task.unsignedIntegerValue];
    }
  }
}

@end
