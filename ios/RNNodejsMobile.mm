#import "RNNodejsMobile.h"

#import "NodeRuntime.h"

@interface RNNodejsMobile () <NodeRuntimeListener>
@end

@implementation RNNodejsMobile

RCT_EXPORT_MODULE(NodejsMobile)

- (void)start:(NSString *)entry
          isSource:(BOOL)isSource
              args:(NSArray *)args
               env:(NSArray *)env
    redirectOutput:(BOOL)redirectOutput
           resolve:(RCTPromiseResolveBlock)resolve
            reject:(RCTPromiseRejectBlock)reject
{
  [NodeRuntime.shared startWithEntry:entry
                            isSource:isSource
                                args:args
                                 env:env
                          completion:^(NSError *error) {
                            if (error == nil) {
                              resolve(nil);
                            } else {
                              reject(@"ERR_NODEJS_MOBILE_START", error.localizedDescription, error);
                            }
                          }];
}

- (void)attach
{
  [NodeRuntime.shared attach:self];
}

- (void)sendMessage:(NSString *)channel data:(NSString *)data
{
  [NodeRuntime.shared postMessage:data toChannel:channel];
}

- (NSNumber *)isRunning
{
  return @(NodeRuntime.shared.isRunning);
}

- (void)nodeDidSendMessage:(NSString *)data onChannel:(NSString *)channel
{
  [self emitOnMessage:@{@"channel" : channel, @"data" : data}];
}

- (void)nodeDidExitWithCode:(int)code
{
  [self emitOnExit:@{@"code" : @(code)}];
}

- (void)invalidate
{
  [NodeRuntime.shared detach:self];
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params
{
  return std::make_shared<facebook::react::NativeNodejsMobileSpecJSI>(params);
}

@end
