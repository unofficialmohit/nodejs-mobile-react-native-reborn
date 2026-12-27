import { TurboModuleRegistry, type TurboModule } from 'react-native';

// Codegen recognises event emitters by the plain name `EventEmitter`. Declaring
// it here keeps the spec valid on every supported React Native version, because
// the place React Native exports this type from has changed over time.
type EventEmitter<T> = (handler: (value: T) => void) => { remove(): void };

export type NativeMessage = {
  channel: string;
  data: string;
};

export type NativeExit = {
  code: number;
};

export interface Spec extends TurboModule {
  /**
   * Starts Node.js. `env` holds `KEY=value` entries. When `isSource` is true,
   * `entry` is JavaScript source instead of a file in the Node.js project.
   */
  start(
    entry: string,
    isSource: boolean,
    args: Array<string>,
    env: Array<string>,
    redirectOutput: boolean
  ): Promise<void>;
  /** Signals that JavaScript is ready to receive events. */
  attach(): void;
  sendMessage(channel: string, data: string): void;
  isRunning(): boolean;

  readonly onMessage: EventEmitter<NativeMessage>;
  readonly onExit: EventEmitter<NativeExit>;
}

export default TurboModuleRegistry.get<Spec>('NodejsMobile');
