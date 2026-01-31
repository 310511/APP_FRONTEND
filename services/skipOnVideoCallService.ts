/**
 * SkipOn Video Call Service
 * Handles WebRTC video calling via Socket.IO signaling
 * Platform-aware: uses native implementation for iOS/Android, web for browser
 */

import { Platform } from 'react-native';

// Import platform-specific implementations
let service: any;

if (Platform.OS === 'web') {
  // Web implementation (existing)
  const webService = require('./skipOnVideoCallService.web').default;
  service = webService;
} else {
  // Native implementation (iOS/Android)
  const nativeService = require('./skipOnVideoCallService.native').default;
  service = nativeService;
}

// Re-export the service
export default service;

// Re-export types (same interface for both platforms)
export interface VideoCallCallbacks {
  onIncomingCall?: (callerId: string, roomId: string) => void;
  onCallAccepted?: (roomId: string) => void;
  onCallRejected?: (roomId: string) => void;
  onCallEnded?: (roomId: string) => void;
  onRemoteStream?: (stream: any) => void; // MediaStream type differs between web and native
  onError?: (error: string) => void;
  onNetworkChange?: (isConnected: boolean) => void; // Mobile only
}

// For backward compatibility, export the web service directly if needed
export const webService = Platform.OS === 'web' ? service : null;
