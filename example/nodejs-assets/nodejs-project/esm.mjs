import {
  app as phone,
  channel,
} from 'nodejs-mobile-react-native-reborn/rn-bridge';
import bridge, { channel as sameChannel } from 'rn-bridge';

export const usesSameBridge =
  bridge.app === phone && bridge.channel === channel && channel === sameChannel;
