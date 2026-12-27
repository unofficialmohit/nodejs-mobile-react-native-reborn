#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

@protocol NodeRuntimeListener <NSObject>
- (void)nodeDidSendMessage:(NSString *)data onChannel:(NSString *)channel;
- (void)nodeDidExitWithCode:(int)code;
@end

/**
 * Runs Node.js. There is a single instance per process that outlives React
 * Native, because Node.js cannot be restarted when JavaScript is reloaded.
 */
@interface NodeRuntime : NSObject

@property (class, nonatomic, readonly) NodeRuntime *shared;
@property (nonatomic, readonly) BOOL isRunning;

- (instancetype)init NS_UNAVAILABLE;

/** Starts Node.js. The completion receives the error if that is not possible. */
- (void)startWithEntry:(NSString *)entry
              isSource:(BOOL)isSource
                  args:(NSArray<NSString *> *)args
                   env:(NSArray<NSString *> *)env
            completion:(void (^)(NSError *_Nullable error))completion;

- (void)postMessage:(NSString *)data toChannel:(NSString *)channel;

/** Delivers events to this listener, starting with those that were missed. */
- (void)attach:(id<NodeRuntimeListener>)listener;
- (void)detach:(id<NodeRuntimeListener>)listener;

@end

NS_ASSUME_NONNULL_END
