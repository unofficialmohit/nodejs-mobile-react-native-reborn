import bridge, { channel } from 'rn-bridge';

export const usesSameBridge = bridge.channel === channel;
